import { useSceneLayerStore } from '../../store/sceneLayerStore'
import type { CrsOptions } from './citygml/crs'
import { loadCityGml } from './citygml/loadCityGml'
import type { CityGmlParseResult } from './citygml/parseCityGml'
import {
  basename,
  fileSetFromZip,
  fileSetTotalBytes,
  findTilesetRoot,
  stripExtension,
  type LocalFileSet,
} from './fileSet'
import {
  hostLocalTileset,
  releaseHostedLayersOnPageHide,
} from './localTilesetHost'
import {
  deleteSceneLayerPayload,
  getSceneLayerPayload,
  setSceneLayerPayload,
} from './sceneLayerPayloads'

/**
 * Entry points used by the UI: each creates a layer in the store right away
 * (status "loading"), prepares its data in the background and publishes the
 * payload. Errors end up in the layer's status, never thrown at the caller.
 */

const store = () => useSceneLayerStore.getState()
const exists = (id: string) => store().layers.some((layer) => layer.id === id)
const numberFormat = new Intl.NumberFormat('en-US')

export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`
}

const fail = (id: string, error: unknown) => {
  if (!exists(id)) return
  store().setLayerStatus(id, {
    state: 'error',
    message: error instanceof Error ? error.message : String(error),
  })
}

let pageHideRegistered = false
const registerPageHide = () => {
  if (pageHideRegistered) return
  pageHideRegistered = true
  releaseHostedLayersOnPageHide(() =>
    store()
      .layers.filter(
        (layer) => layer.kind === '3d-tiles' && layer.origin === 'local',
      )
      .map((layer) => layer.id),
  )
}

export const nameFromTilesetUrl = (url: string): string => {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean)
    const last = parts.at(-1) ?? ''
    const meaningful =
      /^tileset\.json$/i.test(last) || last === '' ? parts.at(-2) : last
    return (
      decodeURIComponent(stripExtension(meaningful ?? '')) || 'Remote tileset'
    )
  } catch {
    return 'Remote tileset'
  }
}

export const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export const addTilesetFromUrl = (url: string, name?: string): string => {
  const trimmed = url.trim()
  const id = store().addLayer({
    name: name?.trim() || nameFromTilesetUrl(trimmed),
    kind: '3d-tiles',
    origin: 'url',
    status: { state: 'loading', message: 'Opening tileset…' },
  })
  store().updateLayerInfo(id, { summary: new URL(trimmed).host })
  setSceneLayerPayload(id, { kind: '3d-tiles', url: trimmed })
  store().setLayerStatus(id, { state: 'ready' })
  store().requestFocus(id)
  return id
}

export type LocalTilesetInput =
  | { readonly type: 'zip'; readonly file: File }
  | {
      readonly type: 'files'
      readonly files: LocalFileSet
      readonly label: string
    }

const topFolderName = (files: LocalFileSet): string | undefined => {
  const first = files.keys().next().value
  return first?.includes('/') ? first.split('/', 1)[0] : undefined
}

export const addTilesetFromFiles = (
  input: LocalTilesetInput,
  name?: string,
): string => {
  const defaultName =
    input.type === 'zip'
      ? stripExtension(input.file.name)
      : (topFolderName(input.files) ?? input.label)
  const id = store().addLayer({
    name: name?.trim() || defaultName,
    kind: '3d-tiles',
    origin: 'local',
    status: { state: 'loading', message: 'Reading files…' },
  })
  registerPageHide()

  void (async () => {
    try {
      let files: LocalFileSet
      if (input.type === 'zip') {
        store().setLayerStatus(id, {
          state: 'loading',
          message: 'Extracting ZIP…',
        })
        files = await fileSetFromZip(input.file)
      } else {
        files = input.files
      }
      if (!exists(id)) return
      const rootPath = await findTilesetRoot(files)
      if (!rootPath) {
        throw new Error('No tileset.json was found in the uploaded data.')
      }
      store().updateLayerInfo(id, {
        summary: `${numberFormat.format(files.size)} files · ${formatBytes(fileSetTotalBytes(files))}`,
      })
      store().setLayerStatus(id, {
        state: 'loading',
        message: 'Preparing tiles…',
        progress: 0,
      })
      let lastReported = 0
      const hosted = await hostLocalTileset(
        id,
        files,
        rootPath,
        (done, total) => {
          const progress = total === 0 ? 1 : done / total
          if (progress - lastReported < 0.02 && done !== total) return
          lastReported = progress
          if (exists(id)) {
            store().setLayerStatus(id, {
              state: 'loading',
              message: 'Preparing tiles…',
              progress,
            })
          }
        },
      )
      if (!exists(id)) {
        await hosted.dispose()
        return
      }
      if (hosted.mode === 'blob') {
        store().updateLayerInfo(id, {
          warnings: [
            'Served without the Service Worker (page is not on localhost/HTTPS); implicit tiling is unavailable.',
          ],
        })
      }
      setSceneLayerPayload(id, {
        kind: '3d-tiles',
        url: hosted.url,
        dispose: hosted.dispose,
      })
      store().setLayerStatus(id, { state: 'ready' })
      store().requestFocus(id)
    } catch (error) {
      fail(id, error)
    }
  })()
  return id
}

const TYPE_LABELS: Readonly<Record<string, string>> = {
  Building: 'buildings',
  Bridge: 'bridges',
  Road: 'roads',
  Railway: 'railways',
  Track: 'tracks',
  Square: 'squares',
  ReliefFeature: 'relief',
  TINRelief: 'relief',
  LandUse: 'land use',
  WaterBody: 'water bodies',
  Tunnel: 'tunnels',
  CityFurniture: 'city furniture',
  SolitaryVegetationObject: 'vegetation',
  PlantCover: 'vegetation',
}

export const summarizeCityGml = (result: CityGmlParseResult): string => {
  const counts = Object.entries(result.typeCounts).sort((a, b) => b[1] - a[1])
  const objects = counts
    .slice(0, 2)
    .map(
      ([type, count]) =>
        `${numberFormat.format(count)} ${TYPE_LABELS[type] ?? type}`,
    )
  if (counts.length > 2) objects.push(`+${counts.length - 2} types`)
  const lod = result.lods.length > 0 ? `LOD${result.lods.join('/')}` : undefined
  const crs = result.crsLabel?.split(' ', 1)[0]
  return [objects.join(', '), lod, crs].filter(Boolean).join(' · ')
}

export const addCityGml = (
  files: readonly File[],
  options: CrsOptions,
  name?: string,
): string => {
  const first = files[0]
  const defaultName = first
    ? `${stripExtension(basename(first.name))}${files.length > 1 ? ` +${files.length - 1}` : ''}`
    : 'CityGML'
  const id = store().addLayer({
    name: name?.trim() || defaultName,
    kind: 'citygml',
    origin: 'local',
    status: { state: 'loading', message: 'Reading files…', progress: 0 },
  })

  void (async () => {
    try {
      let lastReported = -1
      const result = await loadCityGml(files, options, (progress) => {
        if (!exists(id)) return
        if (progress.fraction - lastReported < 0.02 && progress.fraction < 1)
          return
        lastReported = progress.fraction
        store().setLayerStatus(id, {
          state: 'loading',
          message: progress.message,
          progress: progress.fraction,
        })
      })
      if (!exists(id)) return
      store().updateLayerInfo(id, {
        summary: summarizeCityGml(result),
        warnings: result.warnings,
      })
      setSceneLayerPayload(id, { kind: 'citygml', data: result })
      // The map controller finishes the status once meshes are built.
      store().setLayerStatus(id, {
        state: 'loading',
        message: 'Building 3D geometry…',
        progress: 0,
      })
      store().requestFocus(id)
    } catch (error) {
      fail(id, error)
    }
  })()
  return id
}

export const removeSceneLayer = (id: string): void => {
  store().removeLayer(id)
  // A layer that is still loading has no payload yet; its loader notices the
  // removal and releases what it prepared.
  if (getSceneLayerPayload(id)) {
    void deleteSceneLayerPayload(id).catch((error: unknown) =>
      console.warn('Failed to release scene layer data:', error),
    )
  }
}
