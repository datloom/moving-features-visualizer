import {
  CallbackProperty,
  Cartesian3,
  Color,
  ColorMaterialProperty,
  Entity,
  JulianDate,
} from 'cesium'
import { describe, expect, it } from 'vitest'

import { applyMovingFeatureDepthPolicy } from './depthPolicy'

const now = JulianDate.now()

const staticTrajectory = () =>
  new Entity({
    polyline: {
      positions: [Cartesian3.fromDegrees(0, 0), Cartesian3.fromDegrees(1, 1)],
      material: Color.RED.withAlpha(0.8),
    },
  })

describe('applyMovingFeatureDepthPolicy', () => {
  it('draws points over everything when on top and depth-tests them otherwise', () => {
    const entity = new Entity({ point: { pixelSize: 5 } })
    applyMovingFeatureDepthPolicy(entity, true)
    expect(entity.point!.disableDepthTestDistance!.getValue(now)).toBe(
      Number.POSITIVE_INFINITY,
    )
    applyMovingFeatureDepthPolicy(entity, false)
    expect(entity.point!.disableDepthTestDistance).toBeUndefined()
  })

  it('gives static polylines a dimmed depth-fail material', () => {
    const entity = staticTrajectory()
    applyMovingFeatureDepthPolicy(entity, true)
    const material = entity.polyline!.depthFailMaterial as ColorMaterialProperty
    const color = material.color!.getValue(now) as Color
    expect(color.red).toBe(1)
    expect(color.alpha).toBeCloseTo(0.8 * 0.55, 6)
    applyMovingFeatureDepthPolicy(entity, false)
    expect(entity.polyline!.depthFailMaterial).toBeUndefined()
  })

  it('leaves dynamic polylines alone', () => {
    const entity = new Entity({
      polyline: {
        positions: new CallbackProperty(() => [], false),
        material: Color.RED,
      },
    })
    applyMovingFeatureDepthPolicy(entity, true)
    expect(entity.polyline!.depthFailMaterial).toBeUndefined()
  })
})
