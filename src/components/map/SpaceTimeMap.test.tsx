import { StrictMode } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MovingFeature } from '../../mfjson/types'

const {
  buildEntities,
  destroy,
  imageryLayer,
  ImageryLayer,
  OpenStreetMapImageryProvider,
  removeImageryErrorListener,
  Viewer,
  zoomTo,
} = vi.hoisted(() => {
  const add = vi.fn((entity: unknown) => entity)
  const remove = vi.fn()
  const destroy = vi.fn()
  const zoomTo = vi.fn(() => Promise.resolve(true))
  const removeImageryErrorListener = vi.fn()
  const imageryLayer = { kind: 'osm' }
  const OpenStreetMapImageryProvider = vi.fn(function () {
    return {
      errorEvent: {
        addEventListener: vi.fn(() => removeImageryErrorListener),
      },
    }
  })
  const ImageryLayer = vi.fn(function () {
    return imageryLayer
  })
  const Viewer = vi.fn(function () {
    return {
      destroy,
      entities: { add, remove },
      isDestroyed: vi.fn(() => false),
      zoomTo,
    }
  })
  const buildEntities = vi.fn(() => ({
    entities: [{ id: 'trajectory' }],
    currentGeometryEntities: [],
    currentPositionEntities: new Map(),
  }))
  return {
    add,
    buildEntities,
    destroy,
    imageryLayer,
    ImageryLayer,
    OpenStreetMapImageryProvider,
    remove,
    removeImageryErrorListener,
    Viewer,
    zoomTo,
  }
})

vi.mock('cesium', () => ({
  ConstantPositionProperty: vi.fn(),
  ImageryLayer,
  OpenStreetMapImageryProvider,
  SceneMode: { COLUMBUS_VIEW: 'columbus-view' },
  Viewer,
}))

vi.mock('../../visualization/space-time/cesiumAdapter', () => ({
  buildSpaceTimeCesiumEntities: buildEntities,
  spaceTimeSampleToCartesian: vi.fn(),
}))

import { SpaceTimeMap } from './SpaceTimeMap'
import { initialFeatureState, useFeatureStore } from '../../store/featureStore'
import { initialTimeState, useTimeStore } from '../../store/timeStore'

const feature: MovingFeature = {
  id: 'one',
  type: 'MovingFeature',
  temporalGeometry: {
    segments: [
      {
        type: 'MovingPoint',
        interpolation: 'Linear',
        samples: [
          { time: 1_000, longitude: 1, latitude: 2 },
          { time: 2_000, longitude: 2, latitude: 3 },
        ],
      },
    ],
  },
  temporalProperties: [],
  properties: {},
}

describe('SpaceTimeMap', () => {
  beforeEach(() => {
    useFeatureStore.setState(initialFeatureState)
    useFeatureStore.getState().replaceFeatures([feature])
    useTimeStore.setState(initialTimeState)
    useTimeStore.getState().setRange(1_000, 2_000)
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('creates a Columbus View Viewer and applies reactive time-axis scale', () => {
    const { container, rerender, unmount } = render(<SpaceTimeMap />)

    expect(Viewer).toHaveBeenCalledWith(
      container.querySelector('.cesium-map'),
      expect.objectContaining({
        baseLayer: imageryLayer,
        sceneMode: 'columbus-view',
      }),
    )
    expect(OpenStreetMapImageryProvider).toHaveBeenCalledWith({
      url: 'https://tile.openstreetmap.org/',
    })
    expect(buildEntities).toHaveBeenCalledWith(
      [feature],
      { minTime: 1_000, maxTime: 2_000 },
      expect.objectContaining({ tickCount: 6 }),
    )
    expect(screen.getByText('Vertical axis: UTC time')).toBeInTheDocument()
    expect(screen.getByText('Time scale: Auto (1×)')).toBeInTheDocument()

    rerender(<SpaceTimeMap timeAxisScale={4} />)
    expect(buildEntities).toHaveBeenLastCalledWith(
      [feature],
      { minTime: 1_000, maxTime: 2_000 },
      expect.objectContaining({ timeAxisScale: 4 }),
    )
    expect(screen.getByText('Time scale: 4×')).toBeInTheDocument()
    expect(Viewer).toHaveBeenCalledOnce()

    unmount()
    expect(removeImageryErrorListener).toHaveBeenCalledOnce()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('shrinks the Auto time axis of a small extent', () => {
    useFeatureStore.getState().replaceFeatures([
      {
        ...feature,
        temporalGeometry: {
          segments: [
            {
              type: 'MovingPoint',
              interpolation: 'Linear',
              samples: [
                { time: 1_000, longitude: 139.7, latitude: 35.68 },
                { time: 2_000, longitude: 139.704, latitude: 35.6828 },
              ],
            },
          ],
        },
      },
    ])
    render(<SpaceTimeMap />)

    expect(screen.getByText('Time scale: Auto (1/64×)')).toBeInTheDocument()
    expect(buildEntities).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ timeAxisScale: 1 / 64 }),
    )
  })

  it('draws only visible Features on the full time axis', () => {
    const later: MovingFeature = {
      ...feature,
      id: 'two',
      temporalGeometry: {
        segments: [
          {
            type: 'MovingPoint',
            interpolation: 'Linear',
            samples: [
              { time: 1_500, longitude: 1, latitude: 2 },
              { time: 3_000, longitude: 2, latitude: 3 },
            ],
          },
        ],
      },
    }
    useFeatureStore.getState().replaceFeatures([feature, later])
    useTimeStore.getState().setRange(1_000, 3_000)
    render(<SpaceTimeMap />)
    zoomTo.mockClear()

    act(() => useFeatureStore.getState().setFeaturesVisible(['two'], false))
    expect(buildEntities).toHaveBeenLastCalledWith(
      [feature],
      { minTime: 1_000, maxTime: 3_000 },
      expect.anything(),
    )
    // Toggling visibility keeps the camera where the user left it.
    expect(zoomTo).not.toHaveBeenCalled()
  })

  it('fits the camera of a viewer recreated by Strict Mode', () => {
    useFeatureStore.getState().replaceFeatures([feature])
    useTimeStore.getState().setRange(1_000, 3_000)
    render(
      <StrictMode>
        <SpaceTimeMap />
      </StrictMode>,
    )
    const lastViewer = Math.max(...Viewer.mock.invocationCallOrder)
    const lastZoom = Math.max(...zoomTo.mock.invocationCallOrder)
    expect(lastZoom).toBeGreaterThan(lastViewer)
  })

  it('keeps the camera when a Feature is selected', () => {
    const second: MovingFeature = { ...feature, id: 'two' }
    useFeatureStore.getState().replaceFeatures([feature, second])
    useTimeStore.getState().setRange(1_000, 3_000)
    render(<SpaceTimeMap />)
    expect(zoomTo).toHaveBeenCalled()
    zoomTo.mockClear()

    act(() => useFeatureStore.getState().selectFeature('two'))
    expect(buildEntities).toHaveBeenLastCalledWith(
      [feature, second],
      expect.anything(),
      expect.objectContaining({ selectedFeatureId: 'two' }),
    )
    expect(zoomTo).not.toHaveBeenCalled()
  })
})
