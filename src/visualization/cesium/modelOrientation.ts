import {
  Cartesian3,
  Math as CesiumMath,
  Matrix3,
  Matrix4,
  Quaternion,
  Transforms,
} from 'cesium'

import type { Vector3 } from '../../mfjson/types'
import type { Bounds3 } from '../../services/gltfBounds'

/**
 * MF-JSON poses a 3D model in a local frame with +X forward, +Y to the
 * model's left and +Z up, scaled to fit -0.5..0.5 on every axis, in meters
 * (OGC MF-JSON, TemporalPrimitiveGeometry "base" and "orientations"). Its
 * x/y/z are taken as east/north/up at the model's position.
 *
 * Cesium already turns glTF models (+Y up, +Z forward, +X left) into
 * exactly that frame before an entity's orientation applies:
 * Axis.Y_UP_TO_Z_UP * Axis.Z_UP_TO_X_UP maps x -> y, y -> z and z -> x
 * (Cesium's typings do not expose those constants; the tests compare
 * against them). So an entity orientation is just the MF-JSON rotation in
 * the local east-north-up frame.
 */
// prettier-ignore
const GLTF_TO_MODEL_FRAME = new Matrix3(
  0, 0, 1,
  1, 0, 0,
  0, 1, 0,
)

/** Exposed for tests: glTF axes to the MF-JSON (and Cesium) model frame. */
export const gltfToModelFrame = (): Matrix3 =>
  Matrix3.clone(GLTF_TO_MODEL_FRAME)

/** A glTF bounding box in the model frame (+X forward, +Y left, +Z up). */
export const modelFrameBounds = ({ min, max }: Bounds3): Bounds3 => ({
  min: [min[2], min[0], min[1]],
  max: [max[2], max[0], max[1]],
})

const localToFixedRotation = (position: Cartesian3): Matrix3 =>
  Matrix4.getMatrix3(
    Transforms.eastNorthUpToFixedFrame(position),
    new Matrix3(),
  )

/**
 * The MF-JSON rotation: roll about x, pitch about y, then yaw about z, in
 * degrees, by the right-hand rule (yaw 90° turns the front from east to
 * north). The same rotation as the standard's quaternion formula.
 */
export const mfJsonAnglesToLocalRotation = (angles: Vector3): Matrix3 => {
  const [x, y, z] = angles.map(CesiumMath.toRadians) as [number, number, number]
  const rotation = Matrix3.multiply(
    Matrix3.fromRotationZ(z),
    Matrix3.fromRotationY(y),
    new Matrix3(),
  )
  return Matrix3.multiply(rotation, Matrix3.fromRotationX(x), rotation)
}

/**
 * The yaw that turns the front from `position` toward `next`, upright:
 * radians counter-clockwise from east. Undefined when the two positions
 * coincide on the ground.
 */
export const travelYaw = (
  position: Cartesian3,
  next: Cartesian3,
): number | undefined => {
  const toLocal = Matrix3.transpose(
    localToFixedRotation(position),
    new Matrix3(),
  )
  const step = Matrix3.multiplyByVector(
    toLocal,
    Cartesian3.subtract(next, position, new Cartesian3()),
    new Cartesian3(),
  )
  if (Math.hypot(step.x, step.y) < 1e-6) return undefined
  return Math.atan2(step.y, step.x)
}

/**
 * Cesium entities scale models uniformly, so MF-JSON `scales` become one
 * factor: their mean (exact for the usual equal scales).
 */
export const mfJsonModelScale = (scales: Vector3): number =>
  (Math.abs(scales[0]) + Math.abs(scales[1]) + Math.abs(scales[2])) / 3

export interface ModelPose {
  readonly position: Cartesian3
  readonly orientation: Quaternion
  readonly scale: number
}

export interface ModelPoseInput {
  /** The moving point. */
  readonly anchor: Cartesian3
  /** Rotation in the local east-north-up frame. */
  readonly localRotation: Matrix3
  /** Size in meters of the -0.5..0.5 box, or the model's own scale. */
  readonly scale: number
  /** Model-frame bounds of the glTF, when known. */
  readonly bounds?: Bounds3
  /** Fit the model into the -0.5..0.5 box before scaling (MF-JSON). */
  readonly normalize: boolean
}

/**
 * Entity position, orientation and scale for a model. The model is fitted
 * into the -0.5..0.5 box keeping its proportions (its largest side becomes
 * 1), then centered on the point horizontally with its bottom on the
 * point, so vehicles sit on the road rather than half below it.
 */
export const modelPose = ({
  anchor,
  localRotation,
  scale,
  bounds,
  normalize,
}: ModelPoseInput): ModelPose => {
  const largestSide = bounds
    ? Math.max(
        bounds.max[0] - bounds.min[0],
        bounds.max[1] - bounds.min[1],
        bounds.max[2] - bounds.min[2],
      )
    : 0
  const entityScale = normalize && largestSide > 0 ? scale / largestSide : scale
  const rotation = Matrix3.multiply(
    localToFixedRotation(anchor),
    localRotation,
    new Matrix3(),
  )
  const origin = bounds
    ? new Cartesian3(
        (bounds.min[0] + bounds.max[0]) / 2,
        (bounds.min[1] + bounds.max[1]) / 2,
        bounds.min[2],
      )
    : new Cartesian3()
  const offset = Matrix3.multiplyByVector(
    rotation,
    Cartesian3.multiplyByScalar(origin, entityScale, origin),
    new Cartesian3(),
  )
  return {
    position: Cartesian3.subtract(anchor, offset, offset),
    orientation: Quaternion.fromRotationMatrix(rotation),
    scale: entityScale,
  }
}
