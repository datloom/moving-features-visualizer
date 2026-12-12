import { unzipSync } from 'fflate'

import type { ZipWorkerResponse } from './zip.worker'

/**
 * A set of uploaded files keyed by their normalized relative path
 * ("city/tileset.json", "city/data/0.b3dm"). Paths always use "/" and never
 * start with "/" or "./".
 */
export type LocalFileSet = ReadonlyMap<string, Blob>

const IGNORED_SEGMENTS = new Set(['__MACOSX', '.DS_Store', 'Thumbs.db'])

/** Normalizes a relative path: "/", "\\", "./" and ".." are resolved. */
export const normalizePath = (path: string): string => {
  const segments: string[] = []
  for (const segment of path.replace(/\\/g, '/').split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return segments.join('/')
}

export const dirname = (path: string): string => {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index)
}

export const basename = (path: string): string =>
  path.slice(path.lastIndexOf('/') + 1)

export const stripExtension = (name: string): string =>
  name.replace(/\.[^./]+$/, '')

const isIgnoredPath = (path: string): boolean =>
  path.split('/').some((segment) => IGNORED_SEGMENTS.has(segment))

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const ABSOLUTE_URI = /^[a-z][a-z\d+.-]*:/i

/** True for URIs that must not be resolved against the local file set. */
export const isAbsoluteUri = (uri: string): boolean =>
  ABSOLUTE_URI.test(uri) || uri.startsWith('/') || uri.startsWith('//')

/**
 * Resolves a (percent-encoded) relative URI found inside a file at
 * `fromPath` to a file-set path. Query strings and fragments are ignored.
 */
export const resolveRelativeUri = (fromPath: string, uri: string): string => {
  const withoutQuery = uri.split(/[?#]/, 1)[0] ?? ''
  const decoded = withoutQuery.split('/').map(safeDecode).join('/')
  const base = dirname(fromPath)
  return normalizePath(base ? `${base}/${decoded}` : decoded)
}

/** Percent-encodes every path segment (inverse of `resolveRelativeUri`). */
export const encodePath = (path: string): string =>
  path
    .split('/')
    .map((segment) => encodeURIComponent(safeDecode(segment)))
    .join('/')

export const fileSetFromEntries = (
  entries: Iterable<readonly [string, Blob]>,
): LocalFileSet => {
  const files = new Map<string, Blob>()
  for (const [rawPath, blob] of entries) {
    const path = normalizePath(rawPath)
    if (!path || isIgnoredPath(path)) continue
    files.set(path, blob)
  }
  return files
}

export const fileSetTotalBytes = (files: LocalFileSet): number => {
  let total = 0
  for (const blob of files.values()) total += blob.size
  return total
}

export const readBytes = async (blob: Blob): Promise<Uint8Array> => {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer())
  }
  // jsdom / older engines
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error ?? new Error('Read failed.'))
    reader.readAsArrayBuffer(blob)
  })
}

const unzipInWorker = (zip: Blob): Promise<[string, Uint8Array][]> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./zip.worker.ts', import.meta.url), {
      type: 'module',
    })
    worker.onmessage = (event: MessageEvent<ZipWorkerResponse>) => {
      worker.terminate()
      if (event.data.type === 'result') resolve(event.data.entries)
      else reject(new Error(event.data.message))
    }
    worker.onerror = (event) => {
      event.preventDefault()
      worker.terminate()
      reject(new Error(event.message || 'ZIP extraction failed.'))
    }
    worker.postMessage({ file: zip })
  })

const unzipEntries = async (zip: Blob): Promise<[string, Uint8Array][]> => {
  if (typeof Worker !== 'undefined') return unzipInWorker(zip)
  return Object.entries(unzipSync(await readBytes(zip)))
}

export const readBlobText = async (blob: Blob): Promise<string> => {
  if (typeof blob.text === 'function') return blob.text()
  return new TextDecoder().decode(await readBytes(blob))
}

/** Extracts a ZIP archive. Directory entries and OS metadata are skipped. */
export const fileSetFromZip = async (zip: Blob): Promise<LocalFileSet> => {
  let entries: [string, Uint8Array][]
  try {
    entries = await unzipEntries(zip)
  } catch (error) {
    throw new Error(
      `The ZIP archive could not be read${error instanceof Error ? ` (${error.message})` : ''}.`,
      { cause: error },
    )
  }
  return fileSetFromEntries(
    entries
      .filter(([path]) => !path.endsWith('/'))
      .map(
        ([path, bytes]) =>
          [path, new Blob([bytes as Uint8Array<ArrayBuffer>])] as const,
      ),
  )
}

/** Files chosen through `<input webkitdirectory>` carry `webkitRelativePath`. */
export const fileSetFromFileList = (files: Iterable<File>): LocalFileSet =>
  fileSetFromEntries(
    [...files].map(
      (file) => [file.webkitRelativePath || file.name, file] as const,
    ),
  )

const readAllDirectoryEntries = async (
  directory: FileSystemDirectoryEntry,
): Promise<FileSystemEntry[]> => {
  const reader = directory.createReader()
  const entries: FileSystemEntry[] = []
  // readEntries returns results in batches until an empty batch.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    )
    if (batch.length === 0) return entries
    entries.push(...batch)
  }
}

const entryFile = (entry: FileSystemFileEntry): Promise<File> =>
  new Promise((resolve, reject) => entry.file(resolve, reject))

/**
 * Collects files from drag-and-drop entries (folders are traversed). The
 * entries must be obtained synchronously inside the drop handler.
 */
export const fileSetFromDroppedEntries = async (
  roots: readonly FileSystemEntry[],
): Promise<LocalFileSet> => {
  const collected: [string, Blob][] = []
  const visit = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      collected.push([
        entry.fullPath || entry.name,
        await entryFile(entry as FileSystemFileEntry),
      ])
      return
    }
    if (entry.isDirectory) {
      for (const child of await readAllDirectoryEntries(
        entry as FileSystemDirectoryEntry,
      )) {
        await visit(child)
      }
    }
  }
  for (const root of roots) await visit(root)
  return fileSetFromEntries(collected)
}

const depth = (path: string): number => path.split('/').length

/**
 * Finds the root tileset JSON: the shallowest "tileset.json"; otherwise the
 * shallowest JSON whose content declares `asset` and `root`.
 */
export const findTilesetRoot = async (
  files: LocalFileSet,
): Promise<string | undefined> => {
  const byDepth = (a: string, b: string) =>
    depth(a) - depth(b) || a.localeCompare(b)
  const named = [...files.keys()]
    .filter((path) => basename(path).toLowerCase() === 'tileset.json')
    .sort(byDepth)
  if (named[0]) return named[0]

  const jsonPaths = [...files.keys()]
    .filter((path) => path.toLowerCase().endsWith('.json'))
    .sort(byDepth)
    .slice(0, 20)
  for (const path of jsonPaths) {
    try {
      const parsed: unknown = JSON.parse(await readBlobText(files.get(path)!))
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'asset' in parsed &&
        'root' in parsed
      ) {
        return path
      }
    } catch {
      // not JSON — keep looking
    }
  }
  return undefined
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  json: 'application/json',
  gltf: 'model/gltf+json',
  glb: 'model/gltf-binary',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ktx2: 'image/ktx2',
  bin: 'application/octet-stream',
}

export const contentTypeFor = (path: string): string =>
  CONTENT_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ??
  'application/octet-stream'
