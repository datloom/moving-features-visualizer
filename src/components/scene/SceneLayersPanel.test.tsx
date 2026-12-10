import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const loader = vi.hoisted(() => ({
  removeSceneLayer: vi.fn(),
  addTilesetFromUrl: vi.fn(),
  addTilesetFromFiles: vi.fn(),
  addCityGml: vi.fn(),
}))

vi.mock(
  '../../services/scene-layers/sceneLayerLoader',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('../../services/scene-layers/sceneLayerLoader')
    >()),
    ...loader,
  }),
)

import {
  initialSceneLayerState,
  useSceneLayerStore,
} from '../../store/sceneLayerStore'
import { SceneLayersPanel } from './SceneLayersPanel'

const store = () => useSceneLayerStore.getState()

const addReadyLayer = (
  name: string,
  kind: '3d-tiles' | 'citygml' = '3d-tiles',
) => {
  const id = store().addLayer({ name, kind, origin: 'local' })
  store().setLayerStatus(id, { state: 'ready' })
  store().updateLayerInfo(id, { summary: '2 files · 65 B' })
  return id
}

describe('SceneLayersPanel', () => {
  beforeEach(() => useSceneLayerStore.setState(initialSceneLayerState))
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('shows the empty state and opens the add dialog from it', () => {
    render(<SceneLayersPanel onClose={vi.fn()} />)
    expect(screen.getByText('0 3D layers')).toBeInTheDocument()
    expect(screen.getByText(/Add 3D Tiles or CityGML/)).toBeInTheDocument()

    const addButtons = screen.getAllByRole('button', { name: 'Add 3D layer' })
    expect(addButtons).toHaveLength(2)
    fireEvent.click(addButtons[1]!)
    expect(
      screen.getByRole('dialog', { name: 'Add a 3D layer' }),
    ).toBeInTheDocument()
  })

  it('toggles the moving features and their draw-on-top policy', () => {
    render(<SceneLayersPanel onClose={vi.fn()} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Hide Moving Features' }),
    )
    expect(store().movingFeaturesVisible).toBe(false)
    expect(
      screen.getByRole('button', { name: 'Show Moving Features' }),
    ).toHaveAttribute('aria-pressed', 'false')

    const onTop = screen.getByRole('button', { name: 'On top' })
    expect(onTop).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(onTop)
    expect(store().movingFeaturesOnTop).toBe(false)
  })

  it('lists layers with status and toggles visibility', () => {
    const id = addReadyLayer('Towers')
    const loading = store().addLayer({
      name: 'Plateau',
      kind: 'citygml',
      origin: 'local',
    })
    store().setLayerStatus(loading, {
      state: 'loading',
      message: 'Parsing',
      progress: 0.42,
    })
    render(<SceneLayersPanel onClose={vi.fn()} />)

    expect(screen.getByText('2 3D layers')).toBeInTheDocument()
    expect(screen.getByText('2 files · 65 B')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Parsing 42%')
    expect(screen.getByRole('button', { name: 'Zoom to Towers' })).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Zoom to Plateau' }),
    ).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Hide Towers' }))
    expect(store().layers.find((layer) => layer.id === id)?.visible).toBe(false)
    expect(
      screen.getByRole('button', { name: 'Show Towers' }),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Zoom to Towers' }))
    expect(store().focusRequest?.layerId).toBe(id)
  })

  it('shows load errors', () => {
    const id = store().addLayer({
      name: 'Broken',
      kind: '3d-tiles',
      origin: 'url',
    })
    store().setLayerStatus(id, {
      state: 'error',
      message: 'The tileset could not be opened.',
    })
    render(<SceneLayersPanel onClose={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The tileset could not be opened.',
    )
  })

  it('asks for confirmation before removing a layer', () => {
    const id = addReadyLayer('Towers')
    render(<SceneLayersPanel onClose={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Towers' }))
    const confirm = screen.getByRole('group', { name: 'Confirm removal' })
    expect(confirm).toHaveTextContent('Uploaded files are discarded.')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(
      screen.queryByRole('group', { name: 'Confirm removal' }),
    ).not.toBeInTheDocument()
    expect(loader.removeSceneLayer).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove Towers' }))
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Confirm removal' })).getByRole(
        'button',
        {
          name: 'Remove',
        },
      ),
    )
    expect(loader.removeSceneLayer).toHaveBeenCalledWith(id)
  })

  it('edits opacity and height offset, keeping partial number drafts', () => {
    const id = addReadyLayer('City', 'citygml')
    render(<SceneLayersPanel onClose={vi.fn()} />)
    const settings = screen.getByRole('button', { name: 'Settings for City' })
    expect(settings).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(settings)
    expect(settings).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/PLATEAU/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Opacity of City'), {
      target: { value: '40' },
    })
    const layer = () => store().layers.find((item) => item.id === id)!
    expect(layer().opacity).toBeCloseTo(0.4)
    expect(screen.getByText('40%')).toBeInTheDocument()

    const offset = screen.getByLabelText('Height offset of City in metres')
    const reset = screen.getByRole('button', { name: 'Reset' })
    expect(reset).toBeDisabled()
    fireEvent.change(offset, { target: { value: '37.5' } })
    expect(layer().heightOffset).toBe(37.5)
    expect(reset).toBeEnabled()

    fireEvent.change(offset, { target: { value: '' } })
    expect(layer().heightOffset).toBe(37.5)
    fireEvent.blur(offset)
    expect(offset).toHaveValue(37.5)

    fireEvent.change(offset, { target: { value: '99999' } })
    expect(layer().heightOffset).toBe(10000)

    fireEvent.click(reset)
    expect(layer().heightOffset).toBe(0)
    expect(offset).toHaveValue(0)
  })

  it('shows layer warnings in the settings', () => {
    const id = addReadyLayer('Towers')
    store().updateLayerInfo(id, {
      warnings: ['Served without the Service Worker.'],
    })
    render(<SceneLayersPanel onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Towers' }))
    expect(
      screen.getByText('Served without the Service Worker.'),
    ).toBeInTheDocument()
  })

  it('opens beside the measured toolbar and closes', () => {
    const onClose = vi.fn()
    render(<SceneLayersPanel onClose={onClose} toolbarWidth={118} />)
    expect(screen.getByRole('region', { name: 'Scene layers' })).toHaveStyle({
      right: '140px',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Close scene layers' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
