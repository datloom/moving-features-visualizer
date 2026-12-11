import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MovingFeature } from '../../mfjson/types'

vi.mock('./CesiumMap', () => ({
  CesiumMap: ({
    focusRevision,
    mapMode,
  }: {
    readonly focusRevision: number
    readonly mapMode: string
  }) => (
    <div data-focus-revision={focusRevision} data-testid="cesium-map-mode">
      {mapMode}
    </div>
  ),
}))

vi.mock('./SpaceTimeMap', () => ({
  SpaceTimeMap: ({ timeAxisScale }: { readonly timeAxisScale: string }) => (
    <div data-testid="space-time-map">{timeAxisScale}</div>
  ),
}))

vi.mock('../feature/SelectedFeatureInfo', () => ({
  SelectedFeatureInfo: () => null,
}))

import { initialFeatureState, useFeatureStore } from '../../store/featureStore'
import {
  initialSceneLayerState,
  useSceneLayerStore,
} from '../../store/sceneLayerStore'
import { MapWorkspace } from './MapWorkspace'

const feature: MovingFeature = {
  id: 'height-test',
  type: 'MovingFeature',
  temporalGeometry: {
    segments: [
      {
        type: 'MovingPoint',
        interpolation: 'Linear',
        samples: [{ time: 1, longitude: 1, latitude: 2, height: 300 }],
      },
    ],
  },
  temporalProperties: [],
  properties: {},
}

const panelVisibilityProps = () => ({
  onToggleFeatureExplorer: vi.fn(),
  onToggleTemporalProperties: vi.fn(),
  selectedFeatureRef: { current: null },
  showFeatureExplorer: true,
  showTemporalProperties: true,
})

describe('MapWorkspace map mode control', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('defaults to 3D and switches between 2D and 3D', () => {
    render(
      <MapWorkspace
        feature={feature}
        features={[feature]}
        {...panelVisibilityProps()}
      />,
    )

    expect(screen.getByTestId('cesium-map-mode')).toHaveTextContent('3d')
    expect(screen.getByRole('button', { name: '3D' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    fireEvent.click(screen.getByRole('button', { name: '2D' }))
    expect(screen.getByTestId('cesium-map-mode')).toHaveTextContent('2d')
    expect(screen.getByText('2D map · WGS 84')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '3D' }))
    expect(screen.getByTestId('cesium-map-mode')).toHaveTextContent('3d')
  })

  it('mounts only the selected Cesium visualization', () => {
    render(
      <MapWorkspace
        feature={feature}
        features={[feature]}
        {...panelVisibilityProps()}
      />,
    )
    expect(screen.getByTestId('cesium-map-mode')).toBeInTheDocument()
    expect(screen.queryByTestId('space-time-map')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Space-Time' }))
    expect(screen.queryByTestId('cesium-map-mode')).not.toBeInTheDocument()
    expect(screen.getByTestId('space-time-map')).toBeInTheDocument()
    expect(
      screen.getByText('Columbus View · time-height axis'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Time Axis Scale')).toHaveValue('auto')

    fireEvent.change(screen.getByLabelText('Time Axis Scale'), {
      target: { value: '8' },
    })
    expect(screen.getByTestId('space-time-map')).toHaveTextContent('8')
  })
})

describe('MapWorkspace panel visibility controls', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('labels each toggle by current visibility and invokes its callback', () => {
    const onToggleFeatureExplorer = vi.fn()
    const onToggleTemporalProperties = vi.fn()
    render(
      <MapWorkspace
        feature={feature}
        features={[feature]}
        onToggleFeatureExplorer={onToggleFeatureExplorer}
        onToggleTemporalProperties={onToggleTemporalProperties}
        selectedFeatureRef={{ current: null }}
        showFeatureExplorer={true}
        showTemporalProperties={false}
      />,
    )

    const explorerToggle = screen.getByRole('button', {
      name: 'Hide Feature Explorer',
    })
    const temporalToggle = screen.getByRole('button', {
      name: 'Show Temporal Properties',
    })
    expect(explorerToggle).toHaveAttribute('aria-pressed', 'true')
    expect(temporalToggle).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(explorerToggle)
    fireEvent.click(temporalToggle)
    expect(onToggleFeatureExplorer).toHaveBeenCalledTimes(1)
    expect(onToggleTemporalProperties).toHaveBeenCalledTimes(1)
  })
})

describe('MapWorkspace scene layers', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    useSceneLayerStore.setState(initialSceneLayerState)
  })

  const renderWorkspace = () =>
    render(
      <MapWorkspace
        feature={feature}
        features={[feature]}
        {...panelVisibilityProps()}
      />,
    )

  it('toggles the scene layers panel from the toolbar', () => {
    renderWorkspace()
    const button = screen.getByRole('button', { name: 'Scene layers' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(
      screen.queryByRole('region', { name: 'Scene layers' }),
    ).not.toBeInTheDocument()

    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(button).toHaveAttribute('aria-controls', 'scene-layers-panel')
    expect(
      screen.getByRole('region', { name: 'Scene layers' }),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Close scene layers' }))
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(
      screen.queryByRole('region', { name: 'Scene layers' }),
    ).not.toBeInTheDocument()
  })

  it('counts visible, non-failed layers in the badge and attribution', () => {
    const store = useSceneLayerStore.getState()
    const ready = store.addLayer({
      name: 'Towers',
      kind: '3d-tiles',
      origin: 'local',
    })
    store.setLayerStatus(ready, { state: 'ready' })
    const hidden = store.addLayer({
      name: 'City',
      kind: 'citygml',
      origin: 'local',
    })
    store.setLayerVisible(hidden, false)
    const failed = store.addLayer({
      name: 'Bad',
      kind: '3d-tiles',
      origin: 'url',
    })
    store.setLayerStatus(failed, { state: 'error', message: 'nope' })

    renderWorkspace()
    expect(
      screen.getByRole('button', { name: 'Scene layers' }),
    ).toHaveTextContent('1')
    expect(
      screen.getByText('3D map · WGS 84 · 1 scene layer'),
    ).toBeInTheDocument()
  })

  it('hides the scene layers panel in Space-Time mode and restores it', () => {
    renderWorkspace()
    fireEvent.click(screen.getByRole('button', { name: 'Scene layers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Space-Time' }))
    expect(
      screen.queryByRole('region', { name: 'Scene layers' }),
    ).not.toBeInTheDocument()
  })
})

describe('MapWorkspace feature focus', () => {
  afterEach(() => {
    cleanup()
    useFeatureStore.setState(initialFeatureState)
  })

  it('passes focus requests from the store and the fit button to the map', () => {
    render(
      <MapWorkspace
        feature={feature}
        features={[feature]}
        {...panelVisibilityProps()}
      />,
    )
    const map = screen.getByTestId('cesium-map-mode')
    expect(map).toHaveAttribute('data-focus-revision', '0')

    fireEvent.click(
      screen.getByRole('button', { name: 'Fit selected trajectory' }),
    )
    expect(map).toHaveAttribute('data-focus-revision', '1')

    act(() => useFeatureStore.getState().focusFeature('height-test'))
    expect(map).toHaveAttribute('data-focus-revision', '2')
  })
})
