import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import {
  contentTypeFor,
  encodePath,
  fileSetFromEntries,
  fileSetFromFileList,
  fileSetFromZip,
  findTilesetRoot,
  isAbsoluteUri,
  normalizePath,
  readBlobText,
  resolveRelativeUri,
} from './fileSet'

const blob = (text: string) => new Blob([text])

describe('paths', () => {
  it('normalizes separators, dots and parents', () => {
    expect(normalizePath('/a\\b/./c/../d.json')).toBe('a/b/d.json')
    expect(normalizePath('../x')).toBe('x')
  })

  it('resolves percent-encoded relative URIs and drops queries', () => {
    expect(
      resolveRelativeUri('city/tileset.json', 'tiles/my%20tile.b3dm?v=1'),
    ).toBe('city/tiles/my tile.b3dm')
    expect(resolveRelativeUri('city/sub/t.json', '../shared/a.glb#x')).toBe(
      'city/shared/a.glb',
    )
    expect(resolveRelativeUri('tileset.json', '%E6%9D%B1%E4%BA%AC.b3dm')).toBe(
      '東京.b3dm',
    )
  })

  it('encodes paths segment by segment without double-encoding', () => {
    expect(encodePath('city/東京 1.b3dm')).toBe(
      'city/%E6%9D%B1%E4%BA%AC%201.b3dm',
    )
    expect(encodePath('a%20b/c')).toBe('a%20b/c')
  })

  it('recognizes absolute URIs', () => {
    expect(isAbsoluteUri('https://x/y')).toBe(true)
    expect(isAbsoluteUri('data:application/json,{}')).toBe(true)
    expect(isAbsoluteUri('/root.json')).toBe(true)
    expect(isAbsoluteUri('tiles/0.b3dm')).toBe(false)
  })

  it('maps content types by extension', () => {
    expect(contentTypeFor('a/tileset.JSON')).toBe('application/json')
    expect(contentTypeFor('a/b.glb')).toBe('model/gltf-binary')
    expect(contentTypeFor('a/b.b3dm')).toBe('application/octet-stream')
  })
})

describe('file sets', () => {
  it('drops OS metadata and empty paths', () => {
    const files = fileSetFromEntries([
      ['__MACOSX/city/._tileset.json', blob('x')],
      ['city/.DS_Store', blob('x')],
      ['city/tileset.json', blob('{}')],
      ['', blob('x')],
    ])
    expect([...files.keys()]).toEqual(['city/tileset.json'])
  })

  it('uses webkitRelativePath for folder uploads', () => {
    const file = new File(['{}'], 'tileset.json')
    Object.defineProperty(file, 'webkitRelativePath', {
      value: 'city/tileset.json',
    })
    expect([...fileSetFromFileList([file]).keys()]).toEqual([
      'city/tileset.json',
    ])
  })

  it('extracts ZIP archives', async () => {
    const zip = zipSync({
      'city/': new Uint8Array(),
      'city/tileset.json': strToU8('{"asset":{},"root":{}}'),
      'city/tiles/0.b3dm': new Uint8Array([1, 2, 3]),
      '__MACOSX/city/._tileset.json': new Uint8Array([0]),
    })
    const files = await fileSetFromZip(new Blob([zip]))
    expect([...files.keys()].sort()).toEqual([
      'city/tiles/0.b3dm',
      'city/tileset.json',
    ])
    expect(await readBlobText(files.get('city/tileset.json')!)).toBe(
      '{"asset":{},"root":{}}',
    )
  })

  it('reports unreadable ZIP archives', async () => {
    await expect(fileSetFromZip(new Blob(['not a zip']))).rejects.toThrow(
      /ZIP archive could not be read/,
    )
  })
})

describe('findTilesetRoot', () => {
  it('prefers the shallowest tileset.json', async () => {
    const files = fileSetFromEntries([
      ['city/sub/tileset.json', blob('{}')],
      ['city/tileset.json', blob('{}')],
    ])
    expect(await findTilesetRoot(files)).toBe('city/tileset.json')
  })

  it('falls back to any JSON with asset and root', async () => {
    const files = fileSetFromEntries([
      ['data/meta.json', blob('{"name":"x"}')],
      ['data/broken.json', blob('{')],
      ['data/city.json', blob('{"asset":{"version":"1.1"},"root":{}}')],
    ])
    expect(await findTilesetRoot(files)).toBe('data/city.json')
    expect(
      await findTilesetRoot(fileSetFromEntries([['a.b3dm', blob('')]])),
    ).toBeUndefined()
  })
})
