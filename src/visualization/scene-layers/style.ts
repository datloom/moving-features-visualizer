import { Color } from 'cesium'

/** Neutral city-model palette that stays distinct from the teal trajectories. */
const CITY_OBJECT_COLORS: Readonly<Record<string, string>> = {
  Building: '#d9dee0',
  BuildingPart: '#d9dee0',
  Bridge: '#c4b59a',
  BridgePart: '#c4b59a',
  Tunnel: '#a99a8a',
  Road: '#8b979c',
  Railway: '#8a8178',
  Track: '#9a9183',
  Square: '#a3abae',
  TransportationComplex: '#8b979c',
  ReliefFeature: '#a5ad86',
  TINRelief: '#a5ad86',
  LandUse: '#b4c49a',
  WaterBody: '#6ea6cf',
  SolitaryVegetationObject: '#79ad7f',
  PlantCover: '#79ad7f',
  CityFurniture: '#d8bb7a',
}

const DEFAULT_COLOR = '#c3ccd0'
const cache = new Map<string, Color>()

export const cityObjectColor = (type: string): Color => {
  let color = cache.get(type)
  if (!color) {
    color = Color.fromCssColorString(CITY_OBJECT_COLORS[type] ?? DEFAULT_COLOR)
    cache.set(type, color)
  }
  return color
}

/** Same teal as the app's --primary token. */
export const SCENE_HIGHLIGHT_COLOR = Color.fromCssColorString('#46c9bb')
