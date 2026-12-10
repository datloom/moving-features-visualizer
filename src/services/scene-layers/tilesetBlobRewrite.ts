import {
  isAbsoluteUri,
  readBlobText,
  resolveRelativeUri,
  type LocalFileSet,
} from './fileSet'

/**
 * Fallback hosting for local 3D Tiles when no Service Worker is available
 * (e.g. the app is served over plain HTTP from a non-localhost address).
 *
 * Blob URLs cannot be resolved relatively, so every JSON document that
 * references other files (tileset JSON, external tilesets, .gltf) is rewritten
 * so that each reference points at its own blob URL. Implicit tiling uses URI
 * templates that cannot be rewritten ahead of time and is therefore rejected.
 */

export class UnsupportedInFallbackError extends Error {}

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export interface BlobUrlFactory {
  create(blob: Blob): string
  revoke(url: string): void
}

export const browserBlobUrls: BlobUrlFactory = {
  create: (blob) => URL.createObjectURL(blob),
  revoke: (url) => URL.revokeObjectURL(url),
}

export interface BlobTilesetResult {
  readonly url: string
  readonly dispose: () => void
}

const isGltfJson = (json: Json): boolean =>
  isRecord(json.asset) &&
  ('buffers' in json || 'images' in json || 'meshes' in json)

const isTilesetJson = (json: Json): boolean =>
  isRecord(json.asset) && isRecord(json.root)

export const buildBlobTileset = async (
  files: LocalFileSet,
  rootPath: string,
  urls: BlobUrlFactory = browserBlobUrls,
): Promise<BlobTilesetResult> => {
  const created: string[] = []
  const memo = new Map<string, Promise<string>>()

  const createUrl = (blob: Blob) => {
    const url = urls.create(blob)
    created.push(url)
    return url
  }

  const urlForPath = (path: string): Promise<string> => {
    let pending = memo.get(path)
    if (!pending) {
      pending = createUrlForPath(path)
      memo.set(path, pending)
    }
    return pending
  }

  const rewriteUri = async (
    fromPath: string,
    uri: unknown,
  ): Promise<unknown> => {
    if (typeof uri !== 'string' || uri.startsWith('data:')) return uri
    if (isAbsoluteUri(uri)) return uri
    return urlForPath(resolveRelativeUri(fromPath, uri))
  }

  const rewriteTile = async (path: string, tile: Json): Promise<void> => {
    if (isRecord(tile.implicitTiling)) {
      throw new UnsupportedInFallbackError(
        'This tileset uses implicit tiling, which needs the Service Worker loader (open the app via localhost or HTTPS).',
      )
    }
    const contents = [
      ...(isRecord(tile.content) ? [tile.content] : []),
      ...(Array.isArray(tile.contents) ? tile.contents.filter(isRecord) : []),
    ]
    for (const content of contents) {
      if ('uri' in content) content.uri = await rewriteUri(path, content.uri)
      if ('url' in content) content.url = await rewriteUri(path, content.url)
    }
    if (Array.isArray(tile.children)) {
      for (const child of tile.children) {
        if (isRecord(child)) await rewriteTile(path, child)
      }
    }
  }

  const rewriteTileset = async (path: string, json: Json): Promise<void> => {
    // Cesium appends `?v=<tilesetVersion>` to content requests, which blob
    // URLs do not tolerate.
    if (isRecord(json.asset)) delete json.asset.tilesetVersion
    if (typeof json.schemaUri === 'string') {
      json.schemaUri = await rewriteUri(path, json.schemaUri)
    }
    await rewriteTile(path, json.root as Json)
  }

  const rewriteGltf = async (path: string, json: Json): Promise<void> => {
    for (const key of ['buffers', 'images'] as const) {
      const items = json[key]
      if (!Array.isArray(items)) continue
      for (const item of items) {
        if (isRecord(item) && 'uri' in item) {
          item.uri = await rewriteUri(path, item.uri)
        }
      }
    }
  }

  const createUrlForPath = async (path: string): Promise<string> => {
    const blob = files.get(path)
    if (!blob) throw new Error(`Referenced file is missing: ${path}`)
    const lower = path.toLowerCase()
    if (!lower.endsWith('.json') && !lower.endsWith('.gltf')) {
      return createUrl(blob)
    }
    let json: unknown
    try {
      json = JSON.parse(await readBlobText(blob))
    } catch {
      return createUrl(blob)
    }
    if (!isRecord(json)) return createUrl(blob)
    if (isTilesetJson(json)) await rewriteTileset(path, json)
    else if (isGltfJson(json)) await rewriteGltf(path, json)
    return createUrl(
      new Blob([JSON.stringify(json)], { type: 'application/json' }),
    )
  }

  const dispose = () => {
    for (const url of created.splice(0)) urls.revoke(url)
  }

  try {
    const url = await urlForPath(rootPath)
    return { url, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
