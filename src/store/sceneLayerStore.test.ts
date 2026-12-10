import { beforeEach, describe, expect, it } from 'vitest'

import {
  initialSceneLayerState,
  MAX_HEIGHT_OFFSET,
  useSceneLayerStore,
} from './sceneLayerStore'

const store = () => useSceneLayerStore.getState()
const layer = (id: string) => store().layers.find((item) => item.id === id)!

describe('sceneLayerStore', () => {
  beforeEach(() => useSceneLayerStore.setState(initialSceneLayerState))

  it('adds layers visible, opaque, unshifted and loading', () => {
    const id = store().addLayer({
      name: '  City  ',
      kind: '3d-tiles',
      origin: 'url',
    })
    expect(layer(id)).toMatchObject({
      name: 'City',
      visible: true,
      opacity: 1,
      heightOffset: 0,
      status: { state: 'loading' },
    })
    expect(
      store().addLayer({ name: ' ', kind: 'citygml', origin: 'local' }),
    ).not.toBe(id)
    expect(store().layers.at(-1)!.name).toBe('Untitled layer')
  })

  it('creates ids that start with a base-36 timestamp', () => {
    const id = store().addLayer({ name: 'x', kind: 'citygml', origin: 'local' })
    const created = parseInt(id.split('-', 1)[0]!, 36)
    expect(Math.abs(Date.now() - created)).toBeLessThan(60_000)
  })

  it('clamps opacity and height offset and ignores non-finite values', () => {
    const id = store().addLayer({ name: 'x', kind: 'citygml', origin: 'local' })
    store().setLayerOpacity(id, 1.7)
    expect(layer(id).opacity).toBe(1)
    store().setLayerOpacity(id, -1)
    expect(layer(id).opacity).toBe(0)
    store().setLayerOpacity(id, Number.NaN)
    expect(layer(id).opacity).toBe(0)
    store().setLayerHeightOffset(id, 99_999)
    expect(layer(id).heightOffset).toBe(MAX_HEIGHT_OFFSET)
    store().setLayerHeightOffset(id, 36.5)
    expect(layer(id).heightOffset).toBe(36.5)
  })

  it('keeps the layer array identity for no-op updates', () => {
    const id = store().addLayer({ name: 'x', kind: 'citygml', origin: 'local' })
    const before = store().layers
    store().setLayerVisible(id, true)
    store().setLayerOpacity(id, 1)
    store().setLayerHeightOffset(id, 0)
    expect(store().layers).toBe(before)
  })

  it('clears the picked object when its layer is hidden or removed', () => {
    const a = store().addLayer({ name: 'a', kind: '3d-tiles', origin: 'url' })
    const picked = {
      layerId: a,
      layerName: 'a',
      kind: '3d-tiles' as const,
      title: 'Tower',
      attributes: [],
    }
    store().setPickedObject(picked)
    expect(store().pickedObject).toBe(picked)
    store().setLayerVisible(a, false)
    expect(store().pickedObject).toBeUndefined()

    store().setLayerVisible(a, true)
    store().setPickedObject(picked)
    store().removeLayer(a)
    expect(store().pickedObject).toBeUndefined()
    expect(store().layers).toHaveLength(0)
  })

  it('ignores picks for unknown layers', () => {
    store().setPickedObject({
      layerId: 'nope',
      layerName: 'n',
      kind: 'citygml',
      title: 't',
      attributes: [],
    })
    expect(store().pickedObject).toBeUndefined()
  })

  it('issues focus requests with increasing nonces and drops them on removal', () => {
    const id = store().addLayer({ name: 'x', kind: 'citygml', origin: 'local' })
    store().requestFocus(id)
    store().requestFocus(id)
    expect(store().focusRequest).toEqual({ layerId: id, nonce: 2 })
    store().removeLayer(id)
    expect(store().focusRequest).toBeUndefined()
  })

  it('toggles moving-feature display options', () => {
    store().setMovingFeaturesVisible(false)
    store().setMovingFeaturesOnTop(false)
    expect(store()).toMatchObject({
      movingFeaturesVisible: false,
      movingFeaturesOnTop: false,
    })
  })
})
