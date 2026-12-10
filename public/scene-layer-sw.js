/*
 * Serves locally uploaded 3D Tiles to Cesium.
 *
 * The page copies every uploaded file into Cache Storage under
 * `<base>__scene-layers/<layerId>/<path>` (cache name `mf-scene-layer-<layerId>`).
 * This worker answers requests for that virtual path from the cache, so
 * relative references between tileset JSON, tile contents, textures and
 * implicit-tiling subtrees resolve exactly like on a web server.
 * Any other request is left untouched.
 */
const VIRTUAL_SEGMENT = '__scene-layers/'
const CACHE_PREFIX = 'mf-scene-layer-'
const scopePath = new URL(self.registration.scope).pathname
const virtualRoot = `${scopePath}${VIRTUAL_SEGMENT}`

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const canonicalPath = (pathname) =>
  pathname
    .split('/')
    .map((segment) => encodeURIComponent(safeDecode(segment)))
    .join('/')

self.addEventListener('install', () => {
  void self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'claim') {
    event.waitUntil(self.clients.claim())
  }
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  if (!url.pathname.startsWith(virtualRoot)) return

  const rest = url.pathname.slice(virtualRoot.length)
  const layerId = safeDecode(rest.split('/', 1)[0] || '')
  const key = `${url.origin}${canonicalPath(url.pathname)}`

  event.respondWith(
    caches
      .match(key, {
        cacheName: `${CACHE_PREFIX}${layerId}`,
        ignoreSearch: true,
      })
      .then(
        (response) =>
          response ||
          new Response('Not found in uploaded scene layer', { status: 404 }),
      ),
  )
})
