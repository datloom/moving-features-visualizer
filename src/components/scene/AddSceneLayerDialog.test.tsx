import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const loader = vi.hoisted(() => ({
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

import { AddSceneLayerDialog } from './AddSceneLayerDialog'

const fileOfSize = (name: string, size: number) => {
  const file = new File(['x'], name)
  Object.defineProperty(file, 'size', { value: size })
  return file
}

const renderDialog = () => {
  const onClose = vi.fn()
  render(<AddSceneLayerDialog onClose={onClose} />)
  return onClose
}

describe('AddSceneLayerDialog', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('validates and submits a tileset URL with the optional name', () => {
    const onClose = renderDialog()
    const submit = screen.getByRole('button', { name: 'Add tileset' })
    expect(submit).toBeDisabled()

    const urlInput = screen.getByPlaceholderText(
      'https://example.com/city/tileset.json',
    )
    fireEvent.change(urlInput, {
      target: { value: 'ftp://example.com/tileset.json' },
    })
    fireEvent.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an http(s) URL')
    expect(loader.addTilesetFromUrl).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Layer name (optional)'), {
      target: { value: 'City' },
    })
    fireEvent.change(urlInput, {
      target: { value: '  https://example.com/tileset.json ' },
    })
    fireEvent.click(submit)
    expect(loader.addTilesetFromUrl).toHaveBeenCalledWith(
      'https://example.com/tileset.json',
      'City',
    )
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('accepts a 3D Tiles ZIP and a folder selection', () => {
    renderDialog()
    const zip = new File(['zip'], 'towers.zip')
    fireEvent.change(screen.getByLabelText('Choose 3D Tiles ZIP archive'), {
      target: { files: [zip] },
    })
    expect(loader.addTilesetFromFiles).toHaveBeenCalledWith(
      { type: 'zip', file: zip },
      '',
    )

    const folder = screen.getByLabelText('Choose 3D Tiles folder')
    expect(folder).toHaveAttribute('webkitdirectory')
    const tileset = new File(['{}'], 'tileset.json')
    Object.defineProperty(tileset, 'webkitRelativePath', {
      value: 'towers/tileset.json',
    })
    fireEvent.change(folder, { target: { files: [tileset] } })
    expect(loader.addTilesetFromFiles).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'files', label: '3D Tiles' }),
      '',
    )
  })

  it('closes on Escape and from the close button', () => {
    const onClose = renderDialog()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(
      screen.getByRole('button', { name: 'Close add 3D layer dialog' }),
    )
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('converts CityGML with the coordinate system options', () => {
    const onClose = renderDialog()
    fireEvent.click(screen.getByRole('tab', { name: 'CityGML' }))
    expect(screen.getByRole('tab', { name: 'CityGML' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    const input = screen.getByLabelText('Choose CityGML files')
    expect(input).not.toHaveAttribute('webkitdirectory')

    fireEvent.change(input, {
      target: { files: [new File(['x'], 'notes.txt')] },
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose .gml, .xml or .zip',
    )
    expect(loader.addCityGml).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('CRS override'), {
      target: { value: ' 6677 ' },
    })
    fireEvent.change(screen.getByLabelText('Axis order'), {
      target: { value: 'lon-lat' },
    })
    const gml = new File(['<x/>'], 'city.gml')
    fireEvent.change(input, {
      target: { files: [gml, new File(['x'], 'readme.txt')] },
    })
    expect(loader.addCityGml).toHaveBeenCalledWith(
      [gml],
      { override: '6677', axisOrder: 'lon-lat' },
      '',
    )
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('asks before converting very large CityGML', () => {
    renderDialog()
    fireEvent.click(screen.getByRole('tab', { name: 'CityGML' }))
    const big = fileOfSize('city.zip', 200 * 1024 * 1024)
    fireEvent.change(screen.getByLabelText('Choose CityGML files'), {
      target: { files: [big] },
    })
    expect(loader.addCityGml).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Large CityGML (200 MB)',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Convert anyway' }))
    expect(loader.addCityGml).toHaveBeenCalledWith(
      [big],
      { override: undefined, axisOrder: 'auto' },
      '',
    )
  })

  it('clears errors and pending files when switching tabs', () => {
    renderDialog()
    fireEvent.click(screen.getByRole('tab', { name: 'CityGML' }))
    fireEvent.change(screen.getByLabelText('Choose CityGML files'), {
      target: { files: [new File(['x'], 'notes.txt')] },
    })
    expect(screen.getByRole('alert')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '3D Tiles' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
