import { z } from 'zod'

import { normalizeGeometryInterpolation } from './geometryInterpolation'
import { parseMovingPointModel } from './movingPointModel'
import type {
  MovingPoint,
  MovingLineString,
  MovingPolygon,
  PositionSample,
  TemporalGeometryTrack,
} from './types'
import { validateMfJson, type ValidationIssue } from './validator'

type Coordinate = [number, number] | [number, number, number]

// One check per coordinate instead of a union of tuples: for 3D data the
// union first tried (and failed) the 2D tuple on every position.
const positionSchema = z.custom<Coordinate>(
  (value) =>
    Array.isArray(value) &&
    (value.length === 2 || value.length === 3) &&
    value.every((part) => typeof part === 'number' && Number.isFinite(part)),
)

const geometryInterpolationSchema = z.preprocess(
  normalizeGeometryInterpolation,
  z.enum(['Discrete', 'Step', 'Linear', 'Quadratic', 'Cubic']),
)

const movingPointSchema = z.object({
  id: z.string().optional(),
  type: z.literal('MovingPoint'),
  datetimes: z.array(z.string()),
  coordinates: z.array(positionSchema),
  interpolation: geometryInterpolationSchema.optional(),
  // Checked by parseMovingPointModel, which never rejects the feature.
  base: z.unknown().optional(),
  orientations: z.unknown().optional(),
})

const movingLineStringSchema = z.object({
  id: z.string().optional(),
  type: z.literal('MovingLineString'),
  datetimes: z.array(z.string()),
  coordinates: z.array(z.array(positionSchema)),
  interpolation: geometryInterpolationSchema.optional(),
})

const movingPolygonSchema = z.object({
  id: z.string().optional(),
  type: z.literal('MovingPolygon'),
  datetimes: z.array(z.string()),
  coordinates: z.array(z.array(z.array(positionSchema))),
  interpolation: geometryInterpolationSchema.optional(),
})

const temporalGeometrySchema = z.discriminatedUnion('type', [
  movingPointSchema,
  movingLineStringSchema,
  movingPolygonSchema,
])

const movingPointFeatureSchema = z.object({
  temporalGeometry: z.union([
    temporalGeometrySchema,
    z.array(temporalGeometrySchema).min(1),
  ]),
})

export type MovingPointParseResult =
  | { readonly success: true; readonly data: MovingPoint }
  | { readonly success: false; readonly issues: readonly ValidationIssue[] }

export type TemporalGeometryTrackParseResult =
  | { readonly success: true; readonly data: TemporalGeometryTrack }
  | { readonly success: false; readonly issues: readonly ValidationIssue[] }

const schemaIssue = (
  path: PropertyKey[],
  actual: unknown,
): ValidationIssue => ({
  path: `$.${path.map(String).join('.')}`,
  code: 'invalid_type',
  message: 'Validated MovingPoint input could not be narrowed for parsing.',
  actual,
})

export interface ParseOptions {
  /**
   * The caller already ran `validateMfJson` on this exact input and it
   * passed. Validation walks every sample, so skipping a second run
   * matters for large data.
   */
  readonly validated?: boolean
}

export const parseTemporalGeometryTrack = (
  input: unknown,
  options: ParseOptions = {},
): TemporalGeometryTrackParseResult => {
  if (!options.validated) {
    const validation = validateMfJson(input)
    if (!validation.valid) {
      return { success: false, issues: validation.issues }
    }
  }

  const parsedFeature = movingPointFeatureSchema.safeParse(input)
  if (!parsedFeature.success) {
    return {
      success: false,
      issues: parsedFeature.error.issues.map((issue) =>
        schemaIssue(issue.path, issue.input),
      ),
    }
  }

  const geometries = Array.isArray(parsedFeature.data.temporalGeometry)
    ? parsedFeature.data.temporalGeometry
    : [parsedFeature.data.temporalGeometry]
  const segments = geometries.map(
    (geometry): MovingPoint | MovingLineString | MovingPolygon => {
      if (geometry.type === 'MovingPolygon') {
        return {
          id: geometry.id,
          type: geometry.type,
          interpolation: geometry.interpolation ?? 'Linear',
          samples: geometry.datetimes.map((datetime, index) => ({
            time: Date.parse(datetime),
            rings: geometry.coordinates[index]!.map((ring) =>
              ring.map((coordinate) => ({
                longitude: coordinate[0],
                latitude: coordinate[1],
                ...(coordinate.length === 3 ? { height: coordinate[2] } : {}),
              })),
            ),
          })),
        }
      }
      if (geometry.type === 'MovingLineString') {
        return {
          id: geometry.id,
          type: geometry.type,
          interpolation: geometry.interpolation ?? 'Linear',
          samples: geometry.datetimes.map((datetime, index) => ({
            time: Date.parse(datetime),
            positions: geometry.coordinates[index]!.map((coordinate) => ({
              longitude: coordinate[0],
              latitude: coordinate[1],
              ...(coordinate.length === 3 ? { height: coordinate[2] } : {}),
            })),
          })),
        }
      }
      const samples: PositionSample[] = geometry.datetimes.map(
        (datetime, index) => {
          const coordinate = geometry.coordinates[index]!
          const sample: PositionSample = {
            time: Date.parse(datetime),
            longitude: coordinate[0],
            latitude: coordinate[1],
          }

          return coordinate.length === 3
            ? { ...sample, height: coordinate[2] }
            : sample
        },
      )

      const { model, issue } = parseMovingPointModel(
        geometry.base,
        geometry.orientations,
        geometry.datetimes,
      )

      return {
        id: geometry.id,
        type: 'MovingPoint',
        interpolation: geometry.interpolation ?? 'Linear',
        samples,
        ...(model ? { model } : {}),
        ...(issue ? { modelIssue: issue } : {}),
      }
    },
  )

  return {
    success: true,
    data: { segments },
  }
}

export const parseMovingPoint = (input: unknown): MovingPointParseResult => {
  const result = parseTemporalGeometryTrack(input)
  if (!result.success) return result
  const segment = result.data.segments[0]
  return segment?.type === 'MovingPoint'
    ? { success: true, data: segment }
    : {
        success: false,
        issues: [schemaIssue(['temporalGeometry', 'type'], segment?.type)],
      }
}
