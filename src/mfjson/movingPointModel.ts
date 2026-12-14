import { resolveMotionCurveInterval } from './motionCurve'
import type {
  GeometryInterpolation,
  ModelOrientationSample,
  MovingPointModel,
  Timestamp,
  Vector3,
} from './types'

/**
 * MF-JSON lets a MovingPoint carry a 3D model (`base`) and one orientation
 * per datetime (`orientations`). A model that cannot be used never rejects
 * the feature: it is drawn as a point, and the reason is kept for display.
 */
export interface MovingPointModelParseResult {
  readonly model?: MovingPointModel
  readonly issue?: string
}

const GITHUB_FILE_PAGE =
  /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/

/**
 * A github.com file page is an HTML page, not the file. Point it at
 * raw.githubusercontent.com, which serves the file itself (with CORS), so
 * the glTF and the files it references load.
 */
export const resolveModelHref = (href: string): string => {
  const match = GITHUB_FILE_PAGE.exec(href)
  if (!match) return href
  const [, owner, repository, refAndPath] = match
  return `https://raw.githubusercontent.com/${owner}/${repository}/${refAndPath}`
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const toVector3 = (value: unknown): Vector3 | undefined =>
  Array.isArray(value) &&
  value.length === 3 &&
  value.every((item) => typeof item === 'number' && Number.isFinite(item))
    ? [value[0] as number, value[1] as number, value[2] as number]
    : undefined

const parseOrientations = (
  orientations: unknown,
  datetimes: readonly string[],
): { samples?: ModelOrientationSample[]; issue?: string } => {
  if (orientations === undefined) return {}
  if (!Array.isArray(orientations)) {
    return { issue: 'orientations must be an array' }
  }
  if (orientations.length !== datetimes.length) {
    return {
      issue: `${orientations.length} orientations for ${datetimes.length} datetimes`,
    }
  }
  const samples: ModelOrientationSample[] = []
  for (const [index, orientation] of orientations.entries()) {
    const scales = isRecord(orientation)
      ? toVector3(orientation.scales)
      : undefined
    const angles = isRecord(orientation)
      ? toVector3(orientation.angles)
      : undefined
    if (!scales || !angles) {
      return {
        issue: `orientations[${index}] needs three numbers in scales and in angles`,
      }
    }
    samples.push({ time: Date.parse(datetimes[index]!), scales, angles })
  }
  return { samples }
}

export const parseMovingPointModel = (
  base: unknown,
  orientations: unknown,
  datetimes: readonly string[],
): MovingPointModelParseResult => {
  if (base === undefined) return {}
  if (!isRecord(base)) {
    return { issue: '3D model ignored: base must be an object.' }
  }
  if (typeof base.type !== 'string' || base.type.toLowerCase() !== 'gltf') {
    return { issue: '3D model ignored: base.type must be "glTF".' }
  }
  if (typeof base.href !== 'string' || base.href.trim() === '') {
    return { issue: '3D model ignored: base.href must be a non-empty string.' }
  }

  const sourceHref = base.href.trim()
  const parsed = parseOrientations(orientations, datetimes)
  const model: MovingPointModel = {
    type: 'glTF',
    href: resolveModelHref(sourceHref),
    sourceHref,
    ...(parsed.samples ? { orientations: parsed.samples } : {}),
  }
  return parsed.issue
    ? {
        model,
        issue: `Orientations ignored: ${parsed.issue}. The model faces its direction of travel instead.`,
      }
    : { model }
}

export interface ModelOrientation {
  readonly scales: Vector3
  readonly angles: Vector3
}

const lerpVector = (from: Vector3, to: Vector3, ratio: number): Vector3 => [
  from[0] + (to[0] - from[0]) * ratio,
  from[1] + (to[1] - from[1]) * ratio,
  from[2] + (to[2] - from[2]) * ratio,
]

const orientationTimeCache = new WeakMap<
  readonly ModelOrientationSample[],
  readonly Timestamp[]
>()

/** Sample times, cached per orientations array: this runs every frame. */
const orientationTimes = (
  samples: readonly ModelOrientationSample[],
): readonly Timestamp[] => {
  let times = orientationTimeCache.get(samples)
  if (!times) {
    times = samples.map((sample) => sample.time)
    orientationTimeCache.set(samples, times)
  }
  return times
}

/**
 * The model's orientation at `time`. Linear, Quadratic and Cubic motion
 * interpolate linearly between samples; Step and Discrete hold the last
 * sample. Angles are interpolated as written: data that counts turns past
 * 360° (e.g. 350° then 370°) keeps turning the same way.
 */
export const modelOrientationAtTime = (
  model: MovingPointModel,
  interpolation: GeometryInterpolation,
  time: Timestamp,
): ModelOrientation | undefined => {
  const samples = model.orientations
  if (!samples || samples.length === 0) return undefined
  const resolved = resolveMotionCurveInterval(orientationTimes(samples), time)
  if (!resolved) return undefined
  if (resolved.exactIndex !== undefined) {
    const { scales, angles } = samples[resolved.exactIndex]!
    return { scales, angles }
  }

  const from = samples[resolved.intervalIndex!]!
  if (interpolation === 'Step' || interpolation === 'Discrete') {
    return { scales: from.scales, angles: from.angles }
  }
  const to = samples[resolved.intervalIndex! + 1]!
  const ratio =
    resolved.duration! > 0 ? resolved.elapsed! / resolved.duration! : 0
  return {
    scales: lerpVector(from.scales, to.scales, ratio),
    angles: lerpVector(from.angles, to.angles, ratio),
  }
}
