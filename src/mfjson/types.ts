/** Unix epoch time in milliseconds. */
export type Timestamp = number

export type GeometryInterpolation =
  'Discrete' | 'Step' | 'Linear' | 'Quadratic' | 'Cubic'

export type MeasureInterpolation = 'Discrete' | 'Step' | 'Linear' | 'Regression'
export type TextInterpolation = 'Discrete' | 'Step'
export type ImageInterpolation = 'Discrete' | 'Step'

export type TemporalPropertyType = 'Measure' | 'Text' | 'Image'

export interface PositionSample {
  readonly time: Timestamp
  readonly longitude: number
  readonly latitude: number
  readonly height?: number
}

export type Vector3 = readonly [number, number, number]

/** One MF-JSON `orientations` entry, paired with its geometry datetime. */
export interface ModelOrientationSample {
  readonly time: Timestamp
  readonly scales: Vector3
  /** Degrees about the x, y and z axes, as written (not wrapped to 360). */
  readonly angles: Vector3
}

/** The MF-JSON `base` 3D model of a MovingPoint, with its orientations. */
export interface MovingPointModel {
  readonly type: 'glTF'
  /** The URL the model loads from (a GitHub file page becomes its raw URL). */
  readonly href: string
  /** `base.href` as written in the data. */
  readonly sourceHref: string
  /** Absent when the data has none or they could not be used. */
  readonly orientations?: readonly ModelOrientationSample[]
}

export interface MovingPoint {
  readonly id?: string
  readonly type: 'MovingPoint'
  readonly interpolation: GeometryInterpolation
  readonly samples: readonly PositionSample[]
  /** Drawn in place of the point on the 3D map. */
  readonly model?: MovingPointModel
  /** Why the data's `base` or `orientations` were not used, if they were not. */
  readonly modelIssue?: string
}

export interface LineStringSample {
  readonly time: Timestamp
  readonly positions: readonly Omit<PositionSample, 'time'>[]
}

export interface MovingLineString {
  readonly id?: string
  readonly type: 'MovingLineString'
  readonly interpolation: GeometryInterpolation
  readonly samples: readonly LineStringSample[]
}

export interface PolygonSample {
  readonly time: Timestamp
  readonly rings: readonly (readonly Omit<PositionSample, 'time'>[])[]
}

export interface MovingPolygon {
  readonly id?: string
  readonly type: 'MovingPolygon'
  readonly interpolation: GeometryInterpolation
  readonly samples: readonly PolygonSample[]
}

/**
 * Union of normalized temporal geometries. Add future geometry variants here
 * while keeping consumers exhaustive through the `type` discriminator.
 */
export type TemporalGeometry = MovingPoint | MovingLineString | MovingPolygon

export interface TemporalGeometryTrack {
  readonly segments: readonly TemporalGeometry[]
}

export interface TemporalPropertySample<Value extends number | string> {
  readonly time: Timestamp
  readonly value: Value
}

export interface MeasureTemporalProperty {
  readonly type: 'Measure'
  readonly name: string
  readonly interpolation: MeasureInterpolation
  readonly unit?: string
  readonly form?: string
  readonly samples: readonly TemporalPropertySample<number>[]
}

export interface TextTemporalProperty {
  readonly type: 'Text'
  readonly name: string
  readonly interpolation: TextInterpolation
  readonly form?: string
  readonly samples: readonly TemporalPropertySample<string>[]
}

export interface ImageTemporalProperty {
  readonly type: 'Image'
  readonly name: string
  readonly interpolation: ImageInterpolation
  readonly form?: string
  readonly samples: readonly TemporalPropertySample<string>[]
}

export type TemporalProperty =
  MeasureTemporalProperty | TextTemporalProperty | ImageTemporalProperty

export interface MovingFeature {
  readonly id: string
  readonly type: 'MovingFeature'
  readonly temporalGeometry: TemporalGeometryTrack
  readonly temporalProperties: readonly TemporalProperty[]
  readonly properties: Readonly<Record<string, unknown>>
}
