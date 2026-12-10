import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  initialSceneLayerState,
  useSceneLayerStore,
} from '../../store/sceneLayerStore'
import { ScenePickInfo } from './ScenePickInfo'

const store = () => useSceneLayerStore.getState()

describe('ScenePickInfo', () => {
  beforeEach(() => useSceneLayerStore.setState(initialSceneLayerState))
  afterEach(cleanup)

  it('renders nothing until an object is picked', () => {
    const { container } = render(<ScenePickInfo />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the picked object and closes', () => {
    const layerId = store().addLayer({
      name: 'Plateau',
      kind: 'citygml',
      origin: 'local',
    })
    store().setPickedObject({
      layerId,
      layerName: 'Plateau',
      kind: 'citygml',
      title: 'Survey avenue 1',
      subtitle: 'Road · LOD1',
      attributes: [
        ['gml:id', 'road_1'],
        ['width', '12 m'],
      ],
    })
    render(<ScenePickInfo />)

    const card = screen.getByRole('region', { name: 'Selected 3D object' })
    expect(card).toHaveTextContent('Plateau')
    expect(
      screen.getByRole('heading', { name: 'Survey avenue 1' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Road · LOD1')).toBeInTheDocument()
    expect(screen.getByText('width').nextElementSibling).toHaveTextContent(
      '12 m',
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Close 3D object details' }),
    )
    expect(store().pickedObject).toBeUndefined()
    expect(
      screen.queryByRole('region', { name: 'Selected 3D object' }),
    ).not.toBeInTheDocument()
  })

  it('says when there are no attributes', () => {
    const layerId = store().addLayer({
      name: 'Towers',
      kind: '3d-tiles',
      origin: 'url',
    })
    store().setPickedObject({
      layerId,
      layerName: 'Towers',
      kind: '3d-tiles',
      title: 'Feature 3',
      attributes: [],
    })
    render(<ScenePickInfo />)
    expect(
      screen.getByText('This object has no attributes.'),
    ).toBeInTheDocument()
  })
})
