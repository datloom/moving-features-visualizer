import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  initialSceneLayerState,
  useSceneLayerStore,
} from '../../store/sceneLayerStore'
import {
  addCityGml,
  addTilesetFromFiles,
  addTilesetFromUrl,
  formatBytes,
  isHttpUrl,
  nameFromTilesetUrl,
  removeSceneLayer,
} from './sceneLayerLoader'
import { getSceneLayerPayload } from './sceneLayerPayloads'

const store = () => useSceneLayerStore.getState()
const layer = (id: string) => store().layers.find((item) => item.id === id)

const SAMPLE_GML = readFileSync(
  resolve(
    process.cwd(),
    'public/samples/scene-layers/tokyo-route-buildings.gml',
  ),
)

const revokeObjectURL = vi.fn()

describe('sceneLayerLoader', () => {
  beforeEach(() => {
    useSceneLayerStore.setState(initialSceneLayerState)
    revokeObjectURL.mockReset()
    let counter = 0
    class TestURL extends URL {
      static override createObjectURL = vi.fn(() => `blob:test/${++counter}`)
      static override revokeObjectURL = revokeObjectURL
    }
    vi.stubGlobal('URL', TestURL)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('derives names and validates URLs', () => {
    expect(nameFromTilesetUrl('https://x.org/data/shinjuku/tileset.json')).toBe(
      'shinjuku',
    )
    expect(nameFromTilesetUrl('https://x.org/data/city.json?key=1')).toBe(
      'city',
    )
    expect(nameFromTilesetUrl('not a url')).toBe('Remote tileset')
    expect(isHttpUrl('https://x.org/t.json')).toBe(true)
    expect(isHttpUrl('file:///t.json')).toBe(false)
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(6_500)).toBe('6.3 KB')
    expect(formatBytes(250 * 1024 * 1024)).toBe('250 MB')
  })

  it('adds a URL tileset as ready and requests focus', () => {
    const id = addTilesetFromUrl(' https://x.org/city/tileset.json ')
    expect(layer(id)).toMatchObject({
      name: 'city',
      kind: '3d-tiles',
      origin: 'url',
      status: { state: 'ready' },
      summary: 'x.org',
    })
    expect(getSceneLayerPayload(id)).toEqual({
      kind: '3d-tiles',
      url: 'https://x.org/city/tileset.json',
    })
    expect(store().focusRequest?.layerId).toBe(id)
  })

  it('reports a ZIP without tileset.json', async () => {
    const zip = new File(
      [zipSync({ 'a/readme.txt': strToU8('hi') })],
      'bundle.zip',
    )
    const id = addTilesetFromFiles({ type: 'zip', file: zip })
    expect(layer(id)?.name).toBe('bundle')
    await vi.waitFor(() => expect(layer(id)?.status.state).toBe('error'))
    expect(layer(id)?.status).toMatchObject({
      message: 'No tileset.json was found in the uploaded data.',
    })
  })

  it('hosts a local tileset (blob fallback outside secure contexts) and releases it on removal', async () => {
    const zip = new File(
      [
        zipSync({
          'towers/tileset.json': strToU8(
            JSON.stringify({
              asset: { version: '1.0' },
              root: { content: { uri: 't.b3dm' } },
            }),
          ),
          'towers/t.b3dm': new Uint8Array([1, 2]),
        }),
      ],
      'towers.zip',
    )
    const id = addTilesetFromFiles({ type: 'zip', file: zip }, 'My towers')
    await vi.waitFor(() => expect(layer(id)?.status.state).toBe('ready'))
    expect(layer(id)).toMatchObject({
      name: 'My towers',
      summary: '2 files · 65 B',
    })
    expect(layer(id)?.warnings?.[0]).toMatch(/without the Service Worker/)
    const payload = getSceneLayerPayload(id)
    expect(payload).toMatchObject({ kind: '3d-tiles', url: 'blob:test/2' })

    removeSceneLayer(id)
    expect(layer(id)).toBeUndefined()
    await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledTimes(2))
    expect(getSceneLayerPayload(id)).toBeUndefined()
  })

  it('converts CityGML and hands geometry building to the map', async () => {
    const id = addCityGml(
      [new File([SAMPLE_GML], 'tokyo-route-buildings.gml')],
      {},
    )
    expect(layer(id)?.name).toBe('tokyo-route-buildings')
    await vi.waitFor(() =>
      expect(layer(id)?.status).toMatchObject({
        message: 'Building 3D geometry…',
      }),
    )
    expect(layer(id)?.summary).toBe(
      '52 buildings, 3 roads · LOD1/2 · EPSG:6697',
    )
    const payload = getSceneLayerPayload(id)
    expect(payload?.kind).toBe('citygml')
    expect(store().focusRequest?.layerId).toBe(id)
  })

  it('reads CityGML from ZIP archives and names multi-file layers', async () => {
    const zip = new File(
      [
        zipSync({
          'udx/bldg/a.gml': new Uint8Array(SAMPLE_GML),
          'udx/readme.txt': strToU8('x'),
        }),
      ],
      'plateau.zip',
    )
    const other = new File([SAMPLE_GML], 'b.gml')
    const id = addCityGml([zip, other], {})
    expect(layer(id)?.name).toBe('plateau +1')
    await vi.waitFor(() =>
      expect(layer(id)?.summary).toBe(
        '104 buildings, 6 roads · LOD1/2 · EPSG:6697',
      ),
    )
  })

  it('reports CityGML failures in the layer status', async () => {
    const id = addCityGml([new File(['<CityModel/>'], 'empty.gml')], {})
    await vi.waitFor(() => expect(layer(id)?.status.state).toBe('error'))
    expect(layer(id)?.status).toMatchObject({
      message: expect.stringMatching(/No renderable surfaces/) as unknown,
    })
  })

  it('discards results of layers removed while loading', async () => {
    const id = addCityGml([new File([SAMPLE_GML], 'a.gml')], {})
    removeSceneLayer(id)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(getSceneLayerPayload(id)).toBeUndefined()
    expect(store().layers).toHaveLength(0)
  })
})
