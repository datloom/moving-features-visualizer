import {
  Axis,
  Cartesian3,
  Matrix3,
  Matrix4,
  Quaternion,
  Transforms,
} from 'cesium'
import { describe, expect, it } from 'vitest'

import {
  gltfToModelFrame,
  mfJsonAnglesToLocalRotation,
  mfJsonModelScale,
  modelFrameBounds,
  modelPose,
  travelYaw,
} from './modelOrientation'

const POSITION = Cartesian3.fromDegrees(139.767, 35.681, 0)
const X = new Cartesian3(1, 0, 0)
const Y = new Cartesian3(0, 1, 0)
const Z = new Cartesian3(0, 0, 1)

const frame = Matrix4.getMatrix3(
  Transforms.eastNorthUpToFixedFrame(POSITION),
  new Matrix3(),
)
const east = Matrix3.getColumn(frame, 0, new Cartesian3())
const north = Matrix3.getColumn(frame, 1, new Cartesian3())
const up = Matrix3.getColumn(frame, 2, new Cartesian3())

const times = (matrix: Matrix3, vector: Cartesian3) =>
  Matrix3.multiplyByVector(matrix, vector, new Cartesian3())
const scaled = (vector: Cartesian3, factor: number) =>
  Cartesian3.multiplyByScalar(vector, factor, new Cartesian3())
const sum = (...vectors: Cartesian3[]) =>
  vectors.reduce((total, v) => Cartesian3.add(total, v, new Cartesian3()))

const expectClose = (actual: Cartesian3, expected: Cartesian3, digits = 6) => {
  expect(actual.x).toBeCloseTo(expected.x, digits)
  expect(actual.y).toBeCloseTo(expected.y, digits)
  expect(actual.z).toBeCloseTo(expected.z, digits)
}

/** Where Cesium draws a direction given in glTF axes. */
const drawn = (orientation: Quaternion, gltfDirection: Cartesian3) =>
  times(
    Matrix3.fromQuaternion(orientation),
    times(gltfToModelFrame(), gltfDirection),
  )

describe('gltfToModelFrame', () => {
  it('matches the axis correction Cesium applies to glTF models', () => {
    // Not in Cesium's typings, but present at runtime.
    const axis = Axis as unknown as Record<
      'Y_UP_TO_Z_UP' | 'Z_UP_TO_X_UP',
      Matrix4
    >
    const cesium = Matrix4.getMatrix3(
      Matrix4.multiplyTransformation(
        axis.Y_UP_TO_Z_UP,
        axis.Z_UP_TO_X_UP,
        new Matrix4(),
      ),
      new Matrix3(),
    )
    expect(Matrix3.equalsEpsilon(gltfToModelFrame(), cesium, 1e-12)).toBe(true)
  })

  it('makes the glTF front +X, its left +Y and its up +Z', () => {
    expectClose(times(gltfToModelFrame(), Z), X)
    expectClose(times(gltfToModelFrame(), X), Y)
    expectClose(times(gltfToModelFrame(), Y), Z)
  })

  it('carries bounding boxes over the same way', () => {
    expect(modelFrameBounds({ min: [-1, -2, -3], max: [1, 2, 3] })).toEqual({
      min: [-3, -1, -2],
      max: [3, 1, 2],
    })
  })
})

describe('mfJsonAnglesToLocalRotation', () => {
  it('turns the front counter-clockwise from east by the yaw (z)', () => {
    const rotation = mfJsonAnglesToLocalRotation([0, 0, 30])
    expectClose(times(rotation, X), new Cartesian3(Math.sqrt(3) / 2, 0.5, 0))
    expectClose(times(rotation, Z), Z)
  })

  it('rolls about the front (x) and pitches about the left (y)', () => {
    // Roll 90°: the model's up turns to its right side.
    expectClose(
      times(mfJsonAnglesToLocalRotation([90, 0, 0]), Z),
      scaled(Y, -1),
    )
    // Pitch 90°: the nose turns down.
    expectClose(
      times(mfJsonAnglesToLocalRotation([0, 90, 0]), X),
      scaled(Z, -1),
    )
  })

  it('applies roll, then pitch, then yaw', () => {
    // Roll leaves the front alone; yaw then turns it to north.
    expectClose(times(mfJsonAnglesToLocalRotation([90, 0, 90]), X), Y)
    // Roll 90° turns up to -Y; yaw 90° then turns -Y to +X.
    expectClose(times(mfJsonAnglesToLocalRotation([90, 0, 90]), Z), X)
  })

  it('matches the quaternion of the MF-JSON standard', () => {
    const [roll, pitch, yaw] = [20, -35, 130].map(
      (degrees) => (degrees * Math.PI) / 180,
    ) as [number, number, number]
    const c = (angle: number) => Math.cos(angle / 2)
    const s = (angle: number) => Math.sin(angle / 2)
    const standard = new Quaternion(
      s(roll) * c(pitch) * c(yaw) - c(roll) * s(pitch) * s(yaw),
      c(roll) * s(pitch) * c(yaw) + s(roll) * c(pitch) * s(yaw),
      c(roll) * c(pitch) * s(yaw) - s(roll) * s(pitch) * c(yaw),
      c(roll) * c(pitch) * c(yaw) + s(roll) * s(pitch) * s(yaw),
    )
    expect(
      Matrix3.equalsEpsilon(
        mfJsonAnglesToLocalRotation([20, -35, 130]),
        Matrix3.fromQuaternion(standard),
        1e-12,
      ),
    ).toBe(true)
  })
})

describe('modelPose', () => {
  it('turns a glTF model by MF-JSON angles in the local frame', () => {
    const pose = modelPose({
      anchor: POSITION,
      localRotation: mfJsonAnglesToLocalRotation([0, 0, 90]),
      scale: 1,
      normalize: false,
    })
    // glTF front (+Z) to north, glTF up (+Y) stays up.
    expectClose(drawn(pose.orientation, Z), north)
    expectClose(drawn(pose.orientation, Y), up)
    expect(pose.scale).toBe(1)
    expectClose(pose.position, POSITION, 3)
  })

  it('fits the model into the 1 m box, then scales it to meters', () => {
    const pose = modelPose({
      anchor: POSITION,
      localRotation: Matrix3.IDENTITY,
      scale: 4.4,
      bounds: { min: [-0.02, -0.01, 0], max: [0.02, 0.01, 0.015] },
      normalize: true,
    })
    // Largest side 0.04 -> 1, then 4.4 m.
    expect(pose.scale).toBeCloseTo(110)
  })

  it('centers the model on the point with its bottom on the ground', () => {
    const pose = modelPose({
      anchor: POSITION,
      localRotation: mfJsonAnglesToLocalRotation([0, 0, 90]),
      scale: 2,
      bounds: { min: [0, -1, -0.5], max: [2, 1, 0.5] },
      normalize: true,
    })
    // Largest side 2 -> 1, then 2 m: entity scale 1. The model frame origin
    // goes 1 m behind the front-back center and 0.5 m below the bottom; the
    // front faces north, so "behind" is south.
    expect(pose.scale).toBeCloseTo(1)
    expectClose(
      pose.position,
      sum(POSITION, scaled(north, -1), scaled(up, 0.5)),
      6,
    )
  })

  it('keeps the model size when not normalizing', () => {
    const pose = modelPose({
      anchor: POSITION,
      localRotation: Matrix3.IDENTITY,
      scale: 1,
      bounds: { min: [-2, -1, 0], max: [2, 1, 1.5] },
      normalize: false,
    })
    expect(pose.scale).toBe(1)
  })
})

describe('travelYaw', () => {
  it('is counter-clockwise from east, ignoring height', () => {
    const northEast = sum(POSITION, scaled(east, 10), scaled(north, 10))
    expect(travelYaw(POSITION, northEast)).toBeCloseTo(Math.PI / 4, 6)
    const climbingNorth = sum(POSITION, scaled(north, 5), scaled(up, 5))
    expect(travelYaw(POSITION, climbingNorth)).toBeCloseTo(Math.PI / 2, 6)
  })

  it('gives nothing when standing still', () => {
    expect(travelYaw(POSITION, POSITION)).toBeUndefined()
  })
})

describe('mfJsonModelScale', () => {
  it('uses the mean of the three scales', () => {
    expect(mfJsonModelScale([4.4, 4.4, 4.4])).toBeCloseTo(4.4)
    expect(mfJsonModelScale([1, 2, 3])).toBe(2)
  })
})
