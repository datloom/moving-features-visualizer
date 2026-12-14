import {
  Cartesian3,
  DistanceDisplayCondition,
  type Entity,
  JulianDate,
  Matrix3,
  Matrix4,
  Quaternion,
  Transforms,
} from 'cesium'
import { describe, expect, it } from 'vitest'

import type { MovingFeature, MovingPoint } from '../../mfjson/types'
import {
  coordinateToCartesian3,
  movingFeatureEntityIds,
  movingFeatureToEntities,
} from './adapters'
import { gltfToModelFrame } from './modelOrientation'
import { movingPointModelStyle } from './movingPointModelGraphics'

const T0 = Date.parse('2026-03-02T00:00:00Z')
const T1 = T0 + 10_000
const START = { longitude: 139.7, latitude: 35.6 }
const BOUNDS = { min: [-1, 0, -2], max: [1, 1.5, 2] } as const

const carWith = (segment: Partial<MovingPoint>): MovingFeature => ({
  id: 'car',
  type: 'MovingFeature',
  properties: {},
  temporalProperties: [],
  temporalGeometry: {
    segments: [
      {
        type: 'MovingPoint',
        interpolation: 'Linear',
        samples: [
          { time: T0, ...START },
          // Due north of START.
          { time: T1, longitude: 139.7, latitude: 35.601 },
        ],
        ...segment,
      },
    ],
  },
})

const model = {
  type: 'glTF' as const,
  href: 'car.glb',
  sourceHref: 'car.glb',
}
const car = carWith({
  model: {
    ...model,
    orientations: [
      { time: T0, scales: [4, 4, 4], angles: [0, 0, 0] },
      { time: T1, scales: [4, 4, 4], angles: [0, 0, 90] },
    ],
  },
})

const at = (time: number) => JulianDate.fromDate(new Date(time))
const byId = (entities: readonly Entity[], id: string) =>
  entities.find((entity) => entity.id === id)!

/** Where the model's glTF front (+Z) points, in east-north-up terms. */
const frontInLocalFrame = (entity: Entity, time: number) => {
  const orientation = entity.orientation!.getValue(at(time)) as Quaternion
  const position = entity.position!.getValue(at(time))!
  const toLocal = Matrix3.transpose(
    Matrix4.getMatrix3(
      Transforms.eastNorthUpToFixedFrame(position),
      new Matrix3(),
    ),
    new Matrix3(),
  )
  const front = Matrix3.multiplyByVector(
    Matrix3.fromQuaternion(orientation),
    Matrix3.multiplyByVector(
      gltfToModelFrame(),
      new Cartesian3(0, 0, 1),
      new Cartesian3(),
    ),
    new Cartesian3(),
  )
  return Matrix3.multiplyByVector(toLocal, front, new Cartesian3())
}

describe('MovingPoint 3D models', () => {
  it('adds a model entity next to the point for a MovingPoint with a base', () => {
    const entities = movingFeatureToEntities(car)
    expect(entities.map((entity) => entity.id)).toEqual(
      movingFeatureEntityIds(car),
    )
    expect(movingFeatureEntityIds(car)).toContain('car--geometry--1--model')
    const modelEntity = byId(entities, 'car--geometry--1--model')
    expect(modelEntity.name).toBe('car')
    expect(modelEntity.model?.uri?.getValue(at(T0))).toBe('car.glb')
    expect(modelEntity.model?.minimumPixelSize?.getValue(at(T0))).toBe(
      movingPointModelStyle.minimumPixelSize,
    )
  })

  it('adds nothing for a MovingPoint without a base', () => {
    const plain = carWith({})
    expect(movingFeatureEntityIds(plain)).not.toContain(
      'car--geometry--1--model',
    )
    const point = byId(movingFeatureToEntities(plain), 'car--geometry--1')
    expect(point.point?.distanceDisplayCondition).toBeUndefined()
  })

  it('shows the model, and the point only beyond it, while showModel allows', () => {
    let shown = true
    const entities = movingFeatureToEntities(car, { showModel: () => shown })
    const modelEntity = byId(entities, 'car--geometry--1--model')
    const point = byId(entities, 'car--geometry--1')
    const pointRange = () =>
      point.point!.distanceDisplayCondition!.getValue(
        at(T0),
      ) as DistanceDisplayCondition

    expect(modelEntity.model!.show!.getValue(at(T0))).toBe(true)
    expect(pointRange().near).toBe(movingPointModelStyle.maximumModelDistance)

    shown = false
    expect(modelEntity.model!.show!.getValue(at(T0))).toBe(false)
    expect(pointRange().near).toBe(0)
  })

  it('poses the model from its orientations, fitted to 1 m and scaled', () => {
    const entities = movingFeatureToEntities(car, {
      getModelBounds: () => BOUNDS,
    })
    const modelEntity = byId(entities, 'car--geometry--1--model')

    // Largest side 4 (glTF z) -> 1 m, then scales 4 -> 4 m: entity scale 1.
    expect(modelEntity.model!.scale!.getValue(at(T0))).toBeCloseTo(1)
    // Yaw 0 -> 90 halfway: the front faces north-east.
    const front = frontInLocalFrame(modelEntity, T0 + 5_000)
    expect(front.x).toBeCloseTo(Math.SQRT1_2, 6)
    expect(front.y).toBeCloseTo(Math.SQRT1_2, 6)
    expect(front.z).toBeCloseTo(0, 6)
    // Centered on the point (the box is centered on x/y, bottom at 0).
    const point = byId(entities, 'car--geometry--1')
    expect(
      Cartesian3.distance(
        modelEntity.position!.getValue(at(T0))!,
        point.position!.getValue(at(T0))!,
      ),
    ).toBeLessThan(1e-6)
  })

  it('refits a paused model once its bounds arrive', () => {
    const loaded: { bounds?: typeof BOUNDS } = {}
    const entities = movingFeatureToEntities(car, {
      getModelBounds: () => loaded.bounds,
    })
    const modelEntity = byId(entities, 'car--geometry--1--model')

    // Before the file loads: scales 4 as written, not yet fitted.
    expect(modelEntity.model!.scale!.getValue(at(T0))).toBeCloseTo(4)
    loaded.bounds = BOUNDS
    // Same time (paused): the pose must not come from the old cache.
    expect(modelEntity.model!.scale!.getValue(at(T0))).toBeCloseTo(1)
  })

  it('faces the direction of travel when there are no orientations', () => {
    const entities = movingFeatureToEntities(carWith({ model }), {
      getModelBounds: () => BOUNDS,
    })
    const modelEntity = byId(entities, 'car--geometry--1--model')

    const front = frontInLocalFrame(modelEntity, T0 + 5_000)
    expect(front.x).toBeCloseTo(0, 3)
    expect(front.y).toBeCloseTo(1, 3)
    // Its own size: glTF units are meters.
    expect(modelEntity.model!.scale!.getValue(at(T0))).toBe(1)
    // Still facing north at the last sample.
    expect(frontInLocalFrame(modelEntity, T1).y).toBeCloseTo(1, 3)
  })

  it('places the model at the point', () => {
    const modelEntity = byId(
      movingFeatureToEntities(car),
      'car--geometry--1--model',
    )
    expect(
      Cartesian3.distance(
        modelEntity.position!.getValue(at(T0))!,
        coordinateToCartesian3(START),
      ),
    ).toBeLessThan(1e-6)
  })
})
