import { describe, expect, it } from 'vitest'

import { fileSetFromEntries, readBlobText } from './fileSet'
import {
  buildBlobTileset,
  UnsupportedInFallbackError,
  type BlobUrlFactory,
} from './tilesetBlobRewrite'

const fakeUrls = () => {
  const blobs = new Map<string, Blob>()
  const revoked: string[] = []
  let counter = 0
  const factory: BlobUrlFactory = {
    create: (blob) => {
      const url = `blob:test/${++counter}`
      blobs.set(url, blob)
      return url
    },
    revoke: (url) => revoked.push(url),
  }
  const json = async (url: string) =>
    JSON.parse(await readBlobText(blobs.get(url)!)) as Record<string, unknown>
  return { factory, blobs, revoked, json }
}

const json = (value: unknown) => new Blob([JSON.stringify(value)])

describe('buildBlobTileset', () => {
  it('rewrites content, external tilesets and glTF resources to blob URLs', async () => {
    const files = fileSetFromEntries([
      [
        'city/tileset.json',
        json({
          asset: { version: '1.0', tilesetVersion: '7' },
          root: {
            content: { uri: 'tiles/root.b3dm?x=1' },
            children: [
              { content: { url: 'sub/tileset.json' } },
              {
                contents: [
                  { uri: 'https://cdn.example/remote.glb' },
                  { uri: 'model.gltf' },
                ],
              },
            ],
          },
        }),
      ],
      ['city/tiles/root.b3dm', new Blob([new Uint8Array([1])])],
      [
        'city/sub/tileset.json',
        json({
          asset: { version: '1.0' },
          root: { content: { uri: '../tiles/root.b3dm' } },
        }),
      ],
      [
        'city/model.gltf',
        json({
          asset: { version: '2.0' },
          buffers: [{ uri: 'model.bin' }],
          images: [{ uri: 'data:image/png;base64,AA==' }],
        }),
      ],
      ['city/model.bin', new Blob([new Uint8Array([2])])],
    ])
    const urls = fakeUrls()
    const result = await buildBlobTileset(
      files,
      'city/tileset.json',
      urls.factory,
    )

    const root = await urls.json(result.url)
    expect(
      (root.asset as Record<string, unknown>).tilesetVersion,
    ).toBeUndefined()
    const tile = root.root as {
      content: { uri: string }
      children: [{ content: { url: string } }, { contents: { uri: string }[] }]
    }
    const b3dmUrl = tile.content.uri
    expect(b3dmUrl).toMatch(/^blob:test\//)
    expect(tile.children[1].contents[0]!.uri).toBe(
      'https://cdn.example/remote.glb',
    )

    const external = await urls.json(tile.children[0].content.url)
    // the same file is blobbed once
    expect((external.root as { content: { uri: string } }).content.uri).toBe(
      b3dmUrl,
    )

    const gltf = await urls.json(tile.children[1].contents[1]!.uri)
    expect((gltf.buffers as { uri: string }[])[0]!.uri).toMatch(/^blob:test\//)
    expect((gltf.images as { uri: string }[])[0]!.uri).toMatch(/^data:/)

    result.dispose()
    expect(urls.revoked).toHaveLength(urls.blobs.size)
  })

  it('rejects implicit tiling', async () => {
    const files = fileSetFromEntries([
      [
        'tileset.json',
        json({
          asset: { version: '1.1' },
          root: { implicitTiling: { subtrees: {} } },
        }),
      ],
    ])
    await expect(
      buildBlobTileset(files, 'tileset.json', fakeUrls().factory),
    ).rejects.toThrow(UnsupportedInFallbackError)
  })

  it('reports missing files and releases what it created', async () => {
    const files = fileSetFromEntries([
      [
        'tileset.json',
        json({
          asset: { version: '1.0' },
          root: {
            children: [
              { content: { uri: 'a.b3dm' } },
              { content: { uri: 'missing.b3dm' } },
            ],
          },
        }),
      ],
      ['a.b3dm', new Blob([new Uint8Array([1])])],
    ])
    const urls = fakeUrls()
    await expect(
      buildBlobTileset(files, 'tileset.json', urls.factory),
    ).rejects.toThrow('Referenced file is missing: missing.b3dm')
    expect(urls.revoked).toEqual([...urls.blobs.keys()])
  })
})
