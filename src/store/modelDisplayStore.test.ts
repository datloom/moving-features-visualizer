import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  isModelReady,
  modelBounds,
  useModelDisplayStore,
} from './modelDisplayStore'

const respond = (body: BodyInit, status = 200) =>
  vi.fn(() => Promise.resolve(new Response(body, { status })))

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('modelDisplayStore', () => {
  beforeEach(() => {
    useModelDisplayStore.setState({ showModels: true, statuses: {} })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows models by default and remembers the choice', () => {
    expect(useModelDisplayStore.getState().showModels).toBe(true)
    useModelDisplayStore.getState().setShowModels(false)
    expect(useModelDisplayStore.getState().showModels).toBe(false)
  })

  it('marks a glTF JSON model ready', async () => {
    vi.stubGlobal('fetch', respond('{"asset":{"version":"2.0"}}'))

    useModelDisplayStore.getState().checkModel('https://example.com/car.gltf')
    expect(
      useModelDisplayStore.getState().statuses['https://example.com/car.gltf'],
    ).toEqual({ state: 'loading' })
    await settle()

    expect(isModelReady('https://example.com/car.gltf')).toBe(true)
    expect(modelBounds('https://example.com/car.gltf')).toBeUndefined()
  })

  it('keeps the bounding box of the model', async () => {
    vi.stubGlobal(
      'fetch',
      respond(
        JSON.stringify({
          asset: { version: '2.0' },
          scenes: [{ nodes: [0] }],
          nodes: [{ mesh: 0 }],
          meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
          accessors: [{ min: [-1, 0, -2], max: [1, 1.5, 2] }],
        }),
      ),
    )

    useModelDisplayStore.getState().checkModel('car.gltf')
    await settle()

    expect(modelBounds('car.gltf')).toEqual({
      min: [-1, 0, -2],
      max: [1, 1.5, 2],
    })
  })

  it('marks a binary glTF model ready', async () => {
    const json = new TextEncoder().encode('{"asset":{"version":"2.0"}}  ')
    const glb = new Uint8Array(20 + json.length)
    const view = new DataView(glb.buffer)
    view.setUint32(0, 0x46546c67, true)
    view.setUint32(4, 2, true)
    view.setUint32(8, glb.length, true)
    view.setUint32(12, json.length, true)
    view.setUint32(16, 0x4e4f534a, true)
    glb.set(json, 20)
    vi.stubGlobal('fetch', respond(glb))

    useModelDisplayStore.getState().checkModel('car.glb')
    await settle()

    expect(isModelReady('car.glb')).toBe(true)
  })

  it('keeps the reason when a model cannot be used', async () => {
    vi.stubGlobal('fetch', respond('<!doctype html><html></html>'))
    useModelDisplayStore.getState().checkModel('page.gltf')
    await settle()
    expect(useModelDisplayStore.getState().statuses['page.gltf']).toEqual({
      state: 'failed',
      reason: 'The file is not a glTF model.',
    })

    vi.stubGlobal('fetch', respond('missing', 404))
    useModelDisplayStore.getState().checkModel('missing.glb')
    await settle()
    expect(useModelDisplayStore.getState().statuses['missing.glb']).toEqual({
      state: 'failed',
      reason: 'The server answered 404.',
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )
    useModelDisplayStore.getState().checkModel('offline.glb')
    await settle()
    expect(isModelReady('offline.glb')).toBe(false)
    expect(useModelDisplayStore.getState().statuses['offline.glb']).toEqual({
      state: 'failed',
      reason: 'Failed to fetch',
    })
  })

  it('checks each model once', async () => {
    const fetchMock = respond('{"asset":{"version":"2.0"}}')
    vi.stubGlobal('fetch', fetchMock)

    useModelDisplayStore.getState().checkModel('car.gltf')
    useModelDisplayStore.getState().checkModel('car.gltf')
    await settle()
    useModelDisplayStore.getState().checkModel('car.gltf')

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
