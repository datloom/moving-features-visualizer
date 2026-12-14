import { geometryAtTime } from './geometryAtTime'
import type { Position } from './motionCurve'
import {
  buildLineStringSweptQuads,
  type SweptQuad,
  type SweptSurfaceAdapter,
} from './sweptSurface'
import {
  boundedSelection,
  clipWindowToSegment,
  DEFAULT_SUBDIVISIONS,
  MAX_GEOMETRY_TRAIL_SNAPSHOTS,
  windowedGeometrySampleTimes,
  type TemporalWindow,
} from './temporalWindow'
import type {
  MovingLineString,
  MovingPoint,
  PositionSample,
  TemporalGeometry,
  Timestamp,
} from './types'

export { MAX_GEOMETRY_TRAIL_SNAPSHOTS } from './temporalWindow'

/**
 * Shared vertical-component accessor for the swept-surface topology in
 * `sweptSurface.ts`: `Position.height` is real, optional altitude (unlike
 * Space-Time's always-present temporal height), so positions without an
 * altitude stay flat rather than gaining a synthetic one.
 */
export const POSITION_SURFACE_ADAPTER: SweptSurfaceAdapter<Position> = {
  heightOf: (position) => position.height ?? 0,
  withHeight: (position, height) =>
    position.height === undefined ? position : { ...position, height },
}

export const geometryTrailSampleTimes = (
  segment: TemporalGeometry,
  maximum = MAX_GEOMETRY_TRAIL_SNAPSHOTS,
): readonly Timestamp[] => {
  if (!Number.isInteger(maximum) || maximum < 2) {
    throw new RangeError(
      'maximum trail snapshots must be an integer of at least 2.',
    )
  }
  const sourceTimes = segment.samples.map((sample) => sample.time)
  if (
    segment.interpolation === 'Discrete' ||
    segment.interpolation === 'Step'
  ) {
    return boundedSelection(sourceTimes, maximum)
  }
  const times: Timestamp[] = []
  for (let index = 0; index < sourceTimes.length - 1; index += 1) {
    const start = sourceTimes[index]!
    const end = sourceTimes[index + 1]!
    if (index === 0) times.push(start)
    for (
      let subdivision = 1;
      subdivision <= DEFAULT_SUBDIVISIONS;
      subdivision += 1
    ) {
      times.push(start + ((end - start) * subdivision) / DEFAULT_SUBDIVISIONS)
    }
  }
  return boundedSelection(times, maximum)
}

/**
 * Sample times for a segment, optionally clipped to a Time Query window.
 * The single dispatch point every trail/path builder below uses, so
 * windowing logic lives in one place rather than in each renderer.
 */
export const resolveGeometrySampleTimes = (
  segment: TemporalGeometry,
  window?: TemporalWindow,
): readonly Timestamp[] =>
  window
    ? windowedGeometrySampleTimes(segment, window)
    : geometryTrailSampleTimes(segment)

/**
 * Most curve points a Quadratic/Cubic MovingPoint path adds between its
 * source samples. Each one costs a full curve evaluation, so long
 * trajectories get fewer in-between points; source samples are never
 * dropped.
 */
export const MAX_PATH_CURVE_POINTS = 2048

const toPathSample = (
  time: Timestamp,
  { longitude, latitude, height }: Position,
): PositionSample => ({
  time,
  longitude,
  latitude,
  ...(height === undefined ? {} : { height }),
})

/**
 * The route a MovingPoint's marker travels, as timed positions. Every source
 * sample inside the (optional) Time Query window is kept, so the line turns
 * exactly where the marker does: Linear paths are the samples themselves,
 * and Quadratic/Cubic paths add evaluated curve points between them.
 * Discrete and Step points have no continuous path.
 */
export const buildMovingPointPathSamples = (
  segment: MovingPoint,
  window?: TemporalWindow,
): readonly PositionSample[] => {
  if (segment.interpolation === 'Discrete' || segment.interpolation === 'Step')
    return []
  const { samples } = segment
  if (samples.length < 2) return []
  const range = window
    ? clipWindowToSegment(segment, window)
    : { start: samples[0]!.time, end: samples.at(-1)!.time }
  if (!range) return []
  const { start, end } = range

  const path: PositionSample[] = []
  const pushEvaluated = (time: Timestamp) => {
    const evaluated = geometryAtTime(segment, time)
    if (evaluated?.type === 'MovingPoint')
      path.push(toPathSample(time, evaluated.position))
  }
  const lastTime = () => path.at(-1)?.time ?? Number.NEGATIVE_INFINITY

  let intervals = 0
  for (let index = 0; index < samples.length - 1; index += 1) {
    if (samples[index + 1]!.time > start && samples[index]!.time < end)
      intervals += 1
  }
  const curvePoints =
    segment.interpolation === 'Linear'
      ? 0
      : Math.min(
          DEFAULT_SUBDIVISIONS - 1,
          Math.floor(MAX_PATH_CURVE_POINTS / Math.max(intervals, 1)),
        )

  pushEvaluated(start)
  for (let index = 0; index < samples.length - 1; index += 1) {
    const from = samples[index]!
    const to = samples[index + 1]!
    if (to.time <= start || from.time >= end) continue
    for (let point = 1; point <= curvePoints; point += 1) {
      const time =
        from.time + ((to.time - from.time) * point) / (curvePoints + 1)
      if (time > lastTime() && time < end) pushEvaluated(time)
    }
    if (to.time > lastTime() && to.time < end)
      path.push(toPathSample(to.time, to))
  }
  if (end > lastTime()) pushEvaluated(end)
  return path
}

export const buildMovingPointPath = (
  segment: MovingPoint,
  window?: TemporalWindow,
): readonly Position[] =>
  buildMovingPointPathSamples(segment, window).map(
    ({ longitude, latitude, height }) => ({
      longitude,
      latitude,
      ...(height === undefined ? {} : { height }),
    }),
  )

export interface MovingLineStringTrailSnapshot {
  readonly time: Timestamp
  readonly positions: readonly Position[]
}

const movingLineStringTopologyCompatibleCache = new WeakMap<
  MovingLineString,
  boolean
>()

/** Cached per segment: segments are never mutated and this runs every frame. */
export const movingLineStringTopologyCompatible = (
  segment: MovingLineString,
): boolean => {
  let compatible = movingLineStringTopologyCompatibleCache.get(segment)
  if (compatible === undefined) {
    compatible = checkMovingLineStringTopologyCompatible(segment)
    movingLineStringTopologyCompatibleCache.set(segment, compatible)
  }
  return compatible
}

const checkMovingLineStringTopologyCompatible = (
  segment: MovingLineString,
): boolean => {
  const first = segment.samples[0]
  if (!first || first.positions.length < 2) return false
  return segment.samples.every(
    ({ positions }) =>
      positions.length === first.positions.length &&
      positions.every(
        ({ longitude, latitude, height }, index) =>
          Number.isFinite(longitude) &&
          Number.isFinite(latitude) &&
          (height === undefined) ===
            (first.positions[index]?.height === undefined) &&
          (height === undefined || Number.isFinite(height)),
      ),
  )
}

export const buildMovingLineStringTrail = (
  segment: MovingLineString,
  window?: TemporalWindow,
): readonly MovingLineStringTrailSnapshot[] => {
  if (!movingLineStringTopologyCompatible(segment)) {
    const samples = window
      ? segment.samples.filter(
          ({ time }) => time >= window.start && time <= window.end,
        )
      : segment.samples
    return samples.map(({ time, positions }) => ({ time, positions }))
  }
  return resolveGeometrySampleTimes(segment, window).flatMap((time) => {
    const evaluated = geometryAtTime(segment, time)
    return evaluated?.type === 'MovingLineString'
      ? [{ time, positions: evaluated.positions }]
      : []
  })
}

/**
 * Connects corresponding edges of consecutive evaluated LineString slices
 * into swept-surface quads, mirroring the Space-Time temporal surface for
 * the 2D/3D map. Only defined for continuous interpolation with compatible
 * topology: Discrete has no connecting surface, and Step cannot be swept
 * without implying motion it doesn't have.
 */
export const buildMovingLineStringSurfaces = (
  segment: MovingLineString,
  window?: TemporalWindow,
): readonly SweptQuad<Position>[] => {
  if (
    segment.interpolation === 'Discrete' ||
    segment.interpolation === 'Step' ||
    !movingLineStringTopologyCompatible(segment)
  )
    return []
  return buildLineStringSweptQuads(
    buildMovingLineStringTrail(segment, window),
    false,
    POSITION_SURFACE_ADAPTER,
  )
}
