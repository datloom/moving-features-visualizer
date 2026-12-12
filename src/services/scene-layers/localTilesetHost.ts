import { contentTypeFor, encodePath, type LocalFileSet } from './fileSet'
import { buildBlobTileset } from './tilesetBlobRewrite'

/**
 * Makes an uploaded 3D Tiles folder loadable by Cesium through a URL.
 *
 * Preferred: copy the files into Cache Storage and let
 * `public/scene-layer-sw.js` serve them from a virtual path, which keeps every
 * relative reference (including implicit tiling) working. When Service
 * Workers are unavailable (non-secure contexts), fall back to rewriting the
 * tileset JSON to blob URLs.
 */

export const SCENE_LAYER_CACHE_PREFIX = 'mf-scene-layer-'
const VIRTUAL_SEGMENT = '__scene-layers/'
const SERVICE_WORKER_FILE = 'scene-layer-sw.js'
const CONTROLLER_TIMEOUT_MS = 4000
const STALE_CACHE_AGE_MS = 12 * 60 * 60 * 1000
const WRITE_CONCURRENCY = 8

export interface HostedTileset {
  readonly url: string
  readonly mode: 'service-worker' | 'blob'
  readonly dispose: () => Promise<void>
}

export type HostProgress = (completed: number, total: number) => void

const baseUrl = (): string => {
  const base = import.meta.env.BASE_URL || '/'
  return base.endsWith('/') ? base : `${base}/`
}

export const virtualFileUrl = (
  origin: string,
  layerId: string,
  path: string,
): string =>
  `${origin}${baseUrl()}${VIRTUAL_SEGMENT}${encodeURIComponent(layerId)}/${encodePath(path)}`

const waitForController = (): Promise<boolean> =>
  new Promise((resolve) => {
    if (navigator.serviceWorker.controller) {
      resolve(true)
      return
    }
    const timer = window.setTimeout(() => {
      navigator.serviceWorker.removeEventListener('controllerchange', onChange)
      resolve(Boolean(navigator.serviceWorker.controller))
    }, CONTROLLER_TIMEOUT_MS)
    const onChange = () => {
      window.clearTimeout(timer)
      navigator.serviceWorker.removeEventListener('controllerchange', onChange)
      resolve(true)
    }
    navigator.serviceWorker.addEventListener('controllerchange', onChange)
  })

/** Deletes caches left behind by earlier sessions (layer ids embed a base-36 timestamp). */
const deleteStaleCaches = async (): Promise<void> => {
  const now = Date.now()
  for (const name of await caches.keys()) {
    if (!name.startsWith(SCENE_LAYER_CACHE_PREFIX)) continue
    const created = parseInt(
      name.slice(SCENE_LAYER_CACHE_PREFIX.length).split('-', 1)[0] ?? '',
      36,
    )
    if (!Number.isFinite(created) || now - created > STALE_CACHE_AGE_MS) {
      await caches.delete(name)
    }
  }
}

let serviceWorkerReady: Promise<boolean> | undefined

/** Registers the scene-layer Service Worker once; resolves false when unusable. */
export const ensureSceneLayerServiceWorker = (): Promise<boolean> => {
  serviceWorkerReady ??= (async () => {
    if (
      typeof window === 'undefined' ||
      !window.isSecureContext ||
      !('serviceWorker' in navigator) ||
      typeof caches === 'undefined'
    ) {
      return false
    }
    try {
      const registration = await navigator.serviceWorker.register(
        `${baseUrl()}${SERVICE_WORKER_FILE}`,
        { scope: baseUrl() },
      )
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller) {
        // e.g. after a hard reload the page is not controlled until claimed.
        ;(registration.active ?? registration.waiting)?.postMessage({
          type: 'claim',
        })
      }
      const controlled = await waitForController()
      if (controlled) void deleteStaleCaches().catch(() => undefined)
      return controlled
    } catch (error) {
      console.warn('Scene layer Service Worker unavailable:', error)
      return false
    }
  })()
  return serviceWorkerReady
}

const hostWithServiceWorker = async (
  layerId: string,
  files: LocalFileSet,
  rootPath: string,
  onProgress?: HostProgress,
): Promise<HostedTileset> => {
  const cacheName = `${SCENE_LAYER_CACHE_PREFIX}${layerId}`
  const cache = await caches.open(cacheName)
  const entries = [...files.entries()]
  let completed = 0
  let next = 0
  const origin = window.location.origin

  const worker = async () => {
    while (next < entries.length) {
      const [path, blob] = entries[next++]!
      await cache.put(
        virtualFileUrl(origin, layerId, path),
        new Response(blob, {
          headers: { 'Content-Type': contentTypeFor(path) },
        }),
      )
      completed += 1
      onProgress?.(completed, entries.length)
    }
  }

  try {
    await Promise.all(
      Array.from(
        { length: Math.min(WRITE_CONCURRENCY, entries.length) },
        worker,
      ),
    )
  } catch (error) {
    await caches.delete(cacheName)
    const quota =
      error instanceof DOMException && error.name === 'QuotaExceededError'
    throw new Error(
      quota
        ? 'Browser storage quota exceeded while preparing the tileset.'
        : `Could not prepare the tileset files${error instanceof Error ? `: ${error.message}` : '.'}`,
      { cause: error },
    )
  }

  return {
    url: virtualFileUrl(origin, layerId, rootPath),
    mode: 'service-worker',
    dispose: async () => {
      await caches.delete(cacheName)
    },
  }
}

export const hostLocalTileset = async (
  layerId: string,
  files: LocalFileSet,
  rootPath: string,
  onProgress?: HostProgress,
): Promise<HostedTileset> => {
  if (await ensureSceneLayerServiceWorker()) {
    return hostWithServiceWorker(layerId, files, rootPath, onProgress)
  }
  const hosted = await buildBlobTileset(files, rootPath)
  onProgress?.(files.size, files.size)
  return {
    url: hosted.url,
    mode: 'blob',
    dispose: () => {
      hosted.dispose()
      return Promise.resolve()
    },
  }
}

/** Best-effort removal of this page's cached layers when the page goes away. */
export const releaseHostedLayersOnPageHide = (
  getLayerIds: () => readonly string[],
): (() => void) => {
  if (typeof window === 'undefined' || typeof caches === 'undefined') {
    return () => undefined
  }
  const onPageHide = (event: PageTransitionEvent) => {
    if (event.persisted) return
    for (const id of getLayerIds()) {
      void caches.delete(`${SCENE_LAYER_CACHE_PREFIX}${id}`)
    }
  }
  window.addEventListener('pagehide', onPageHide)
  return () => window.removeEventListener('pagehide', onPageHide)
}
