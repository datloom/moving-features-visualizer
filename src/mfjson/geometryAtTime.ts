import { resolveDiscreteVisualTime } from './discreteVisualWindow'
import {
  checkMotionCurve,
  evaluateCheckedMotionCurve,
  resolveMotionCurveInterval,
  type Position,
} from './motionCurve'
import type { TemporalGeometry, Timestamp } from './types'

export type EvaluatedTemporalGeometry =
  | { readonly type: 'MovingPoint'; readonly position: Position }
  | {
      readonly type: 'MovingLineString'
      readonly positions: readonly Position[]
    }
  | {
      readonly type: 'MovingPolygon'
      readonly rings: readonly (readonly Position[])[]
    }

/**
 * What `geometryAtTime` needs from a segment, built once per segment.
 * Segments are never mutated, so the timestamps, the per-vertex
 * trajectories and the structure checks are reused on every frame instead
 * of being rebuilt from all samples on each call.
 */
interface PreparedRing {
  readonly trajectories: readonly (readonly Position[])[]
  readonly closed: boolean
}

type PreparedSegment =
  | {
      readonly type: 'MovingPoint'
      readonly times: readonly Timestamp[]
      readonly trajectory: readonly Position[]
    }
  | {
      readonly type: 'MovingLineString'
      readonly times: readonly Timestamp[]
      readonly trajectories: readonly (readonly Position[])[]
    }
  | {
      readonly type: 'MovingPolygon'
      readonly times: readonly Timestamp[]
      readonly rings: readonly PreparedRing[]
    }

const preparedSegments = new WeakMap<TemporalGeometry, PreparedSegment>()
const segmentTimeCache = new WeakMap<TemporalGeometry, readonly Timestamp[]>()

/** The sample times of a segment, cached per segment. */
export const segmentTimes = (
  segment: TemporalGeometry,
): readonly Timestamp[] => {
  let times = segmentTimeCache.get(segment)
  if (!times) {
    times = segment.samples.map((sample) => sample.time)
    segmentTimeCache.set(segment, times)
  }
  return times
}

const vertexTrajectories = (
  times: readonly Timestamp[],
  samples: readonly (readonly Position[])[],
  interpolation: TemporalGeometry['interpolation'],
): readonly (readonly Position[])[] => {
  const first = samples[0]
  if (!first) return []
  const positionCount = first.length
  if (samples.some((sample) => sample.length !== positionCount)) {
    throw new RangeError(
      'Temporal geometry samples require matching structure.',
    )
  }
  const trajectories: Position[][] = []
  for (
    let positionIndex = 0;
    positionIndex < positionCount;
    positionIndex += 1
  ) {
    const trajectory = samples.map((sample) => sample[positionIndex]!)
    checkMotionCurve(times, trajectory, interpolation)
    trajectories.push(trajectory)
  }
  return trajectories
}

const prepareSegment = (segment: TemporalGeometry): PreparedSegment => {
  const times = segmentTimes(segment)
  if (segment.type === 'MovingPoint') {
    if (segment.samples.length > 0) {
      checkMotionCurve(times, segment.samples, segment.interpolation)
    }
    return { type: 'MovingPoint', times, trajectory: segment.samples }
  }
  if (segment.type === 'MovingLineString') {
    return {
      type: 'MovingLineString',
      times,
      trajectories: vertexTrajectories(
        times,
        segment.samples.map((sample) => sample.positions),
        segment.interpolation,
      ),
    }
  }
  const ringCount = segment.samples[0]?.rings.length ?? 0
  if (segment.samples.some((sample) => sample.rings.length !== ringCount)) {
    throw new RangeError('MovingPolygon samples require matching ring counts.')
  }
  const rings: PreparedRing[] = []
  for (let ringIndex = 0; ringIndex < ringCount; ringIndex += 1) {
    const sourceRings = segment.samples.map(
      (sample) => sample.rings[ringIndex]!,
    )
    const sourceFirst = sourceRings[0]?.[0]
    const sourceLast = sourceRings[0]?.at(-1)
    rings.push({
      trajectories: vertexTrajectories(
        times,
        sourceRings,
        segment.interpolation,
      ),
      closed:
        sourceFirst !== undefined &&
        sourceLast !== undefined &&
        sourceFirst.longitude === sourceLast.longitude &&
        sourceFirst.latitude === sourceLast.latitude &&
        sourceFirst.height === sourceLast.height,
    })
  }
  return { type: 'MovingPolygon', times, rings }
}

const preparedSegment = (segment: TemporalGeometry): PreparedSegment => {
  let prepared = preparedSegments.get(segment)
  if (!prepared) {
    // A segment that fails the checks throws here and is not cached, so
    // every call keeps reporting the same error.
    prepared = prepareSegment(segment)
    preparedSegments.set(segment, prepared)
  }
  return prepared
}

const evaluateTrajectories = (
  times: readonly Timestamp[],
  trajectories: readonly (readonly Position[])[],
  interpolation: TemporalGeometry['interpolation'],
  resolved: NonNullable<ReturnType<typeof resolveMotionCurveInterval>>,
): Position[] | undefined => {
  const evaluated: Position[] = []
  for (const trajectory of trajectories) {
    const position = evaluateCheckedMotionCurve(
      times,
      trajectory,
      interpolation,
      resolved,
    )
    if (!position) return undefined
    evaluated.push(position)
  }
  return evaluated
}

/** Evaluates one temporal-geometry segment without bridging segment gaps. */
export const geometryAtTime = (
  segment: TemporalGeometry,
  time: Timestamp,
): EvaluatedTemporalGeometry | undefined => {
  const resolved = resolveMotionCurveInterval(segmentTimes(segment), time)
  if (!resolved) return undefined
  const prepared = preparedSegment(segment)
  if (prepared.type === 'MovingPoint') {
    const position = evaluateCheckedMotionCurve(
      prepared.times,
      prepared.trajectory,
      segment.interpolation,
      resolved,
    )
    return position ? { type: 'MovingPoint', position } : undefined
  }
  if (prepared.type === 'MovingLineString') {
    const positions = evaluateTrajectories(
      prepared.times,
      prepared.trajectories,
      segment.interpolation,
      resolved,
    )
    return positions ? { type: 'MovingLineString', positions } : undefined
  }
  if (segment.samples.length === 0) return undefined
  const rings: Position[][] = []
  for (const preparedRing of prepared.rings) {
    const ring = evaluateTrajectories(
      prepared.times,
      preparedRing.trajectories,
      segment.interpolation,
      resolved,
    )
    if (!ring) return undefined
    if (preparedRing.closed && ring.length > 1) {
      ring[ring.length - 1] = ring[0]!
    }
    rings.push(ring)
  }
  return { type: 'MovingPolygon', rings }
}

/**
 * Evaluates a segment for CURRENT-geometry display, applying the shared
 * Discrete visual-visibility window (see `discreteVisualWindow.ts`) on top
 * of the strict domain evaluator above. `geometryAtTime` itself is left
 * untouched — Discrete domain semantics (exists only at its exact
 * timestamp) are unchanged; this only widens the presentation window for
 * the most recently reached sample, snapping `time` to that sample's own
 * timestamp so the strict evaluator still returns its exact, unmodified
 * geometry (never interpolated, never moved).
 *
 * Non-Discrete segments pass `time` straight through to `geometryAtTime`.
 */
export const geometryAtVisualTime = (
  segment: TemporalGeometry,
  time: Timestamp,
  playbackRate = 1,
): EvaluatedTemporalGeometry | undefined => {
  if (segment.interpolation !== 'Discrete') return geometryAtTime(segment, time)

  const visualTime = resolveDiscreteVisualTime(
    segmentTimes(segment),
    time,
    playbackRate,
  )
  return visualTime === undefined
    ? undefined
    : geometryAtTime(segment, visualTime)
}
