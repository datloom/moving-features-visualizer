import {
  CallbackPositionProperty,
  CallbackProperty,
  type Cartesian3,
  type Color,
  DistanceDisplayCondition,
  JulianDate,
  Matrix3,
} from 'cesium'

import { geometryAtTime } from '../../mfjson/geometryAtTime'
import { modelOrientationAtTime } from '../../mfjson/movingPointModel'
import type {
  MovingPoint,
  MovingPointModel,
  Timestamp,
} from '../../mfjson/types'
import type { Bounds3 } from '../../services/gltfBounds'
import {
  mfJsonAnglesToLocalRotation,
  mfJsonModelScale,
  modelFrameBounds,
  modelPose,
  travelYaw,
  type ModelPose,
} from './modelOrientation'

export const movingPointModelStyle = {
  /** Models are never drawn smaller than this, however small the glTF is. */
  minimumPixelSize: 48,
  /** Beyond this camera distance the model gives way to the point. */
  maximumModelDistance: 10_000,
  selectedSilhouetteSize: 2,
} as const

const ALWAYS = new DistanceDisplayCondition(0, Number.POSITIVE_INFINITY)
const BEYOND_MODELS = new DistanceDisplayCondition(
  movingPointModelStyle.maximumModelDistance,
  Number.POSITIVE_INFINITY,
)
const WITHIN_MODEL_DISTANCE = new DistanceDisplayCondition(
  0,
  movingPointModelStyle.maximumModelDistance,
)
/** How far ahead (or back, at the end) the direction of travel is read. */
const TRAVEL_LOOKAHEAD_MS = 1_000

type ToPosition = (position: {
  longitude: number
  latitude: number
  height?: number
}) => Cartesian3

export interface MovingPointModelGraphicsOptions {
  readonly segment: MovingPoint
  readonly model: MovingPointModel
  readonly selected: boolean
  readonly selectedColor: Color
  /** Whether the model is drawn now (3D map, models on, model loaded). */
  readonly isShown: () => boolean
  /** The model's glTF bounding box, once known. */
  readonly getBounds: () => Bounds3 | undefined
  /** The moving point's position at a time, as drawn. */
  readonly positionAt: (time: Timestamp) => Cartesian3 | undefined
  readonly toPosition: ToPosition
}

/**
 * The glTF model drawn for a MovingPoint with an MF-JSON `base`: its own
 * entity, posed from `orientations` (or the direction of travel when there
 * are none), plus the distance condition for the point, which then shows
 * only where the model does not.
 */
export const movingPointModelGraphics = ({
  segment,
  model,
  selected,
  selectedColor,
  isShown,
  getBounds,
  positionAt,
  toPosition,
}: MovingPointModelGraphicsOptions) => {
  const end = segment.samples.at(-1)!.time
  let lastYaw = 0
  let cachedTime: Timestamp | undefined
  let cachedBounds: Bounds3 | undefined
  let cachedPose: ModelPose | undefined

  const travelRotation = (time: Timestamp, anchor: Cartesian3) => {
    const ahead = time + TRAVEL_LOOKAHEAD_MS <= end
    const evaluated = geometryAtTime(
      segment,
      ahead ? time + TRAVEL_LOOKAHEAD_MS : time - TRAVEL_LOOKAHEAD_MS,
    )
    const other =
      evaluated?.type === 'MovingPoint'
        ? toPosition(evaluated.position)
        : undefined
    const yaw = other
      ? ahead
        ? travelYaw(anchor, other)
        : travelYaw(other, anchor)
      : undefined
    if (yaw !== undefined) lastYaw = yaw
    return Matrix3.fromRotationZ(lastYaw)
  }

  const poseAt = (time: Timestamp): ModelPose | undefined => {
    // The bounds arrive after the model file loads; a pose computed before
    // that must not be reused once they are known (e.g. while paused).
    const gltf = getBounds()
    if (time === cachedTime && gltf === cachedBounds) return cachedPose
    const anchor = positionAt(time)
    if (!anchor) return undefined
    const bounds = gltf ? modelFrameBounds(gltf) : undefined
    const fromData = modelOrientationAtTime(model, segment.interpolation, time)
    cachedTime = time
    cachedBounds = gltf
    cachedPose = fromData
      ? modelPose({
          anchor,
          localRotation: mfJsonAnglesToLocalRotation(fromData.angles),
          scale: mfJsonModelScale(fromData.scales),
          bounds,
          normalize: true,
        })
      : // Without orientations there is no size either: keep the model's
        // own size (glTF units are meters).
        modelPose({
          anchor,
          localRotation: travelRotation(time, anchor),
          scale: 1,
          bounds,
          normalize: false,
        })
    return cachedPose
  }

  const at = (time: JulianDate | undefined) =>
    time ? poseAt(JulianDate.toDate(time).getTime()) : undefined

  return {
    entity: {
      position: new CallbackPositionProperty(
        (time) => at(time)?.position,
        false,
      ),
      orientation: new CallbackProperty((time) => at(time)?.orientation, false),
      model: {
        uri: model.href,
        show: new CallbackProperty(() => isShown(), false),
        scale: new CallbackProperty((time) => at(time)?.scale ?? 1, false),
        minimumPixelSize: movingPointModelStyle.minimumPixelSize,
        distanceDisplayCondition: WITHIN_MODEL_DISTANCE,
        ...(selected
          ? {
              silhouetteColor: selectedColor,
              silhouetteSize: movingPointModelStyle.selectedSilhouetteSize,
            }
          : {}),
      },
    },
    pointDistanceDisplayCondition: new CallbackProperty(
      () => (isShown() ? BEYOND_MODELS : ALWAYS),
      false,
    ),
  }
}
