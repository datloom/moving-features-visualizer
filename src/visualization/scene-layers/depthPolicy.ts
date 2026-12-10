import { Color, ColorMaterialProperty, JulianDate, type Entity } from 'cesium'

/**
 * Controls whether moving-feature entities stay visible when 3D layers are
 * in front of them.
 *
 * - on top: points ignore the depth test; static polylines draw their hidden
 *   parts with a dimmed copy of their colour.
 * - occluded: everything is depth tested, so buildings hide what is behind.
 */
const DEPTH_FAIL_ALPHA_FACTOR = 0.55
const now = new JulianDate()

const depthFailMaterialFor = (
  entity: Entity,
): ColorMaterialProperty | undefined => {
  const material = entity.polyline?.material
  if (!(material instanceof ColorMaterialProperty) || !material.color)
    return undefined
  const color = material.color.getValue(now) as Color | undefined
  if (!color) return undefined
  return new ColorMaterialProperty(
    color.withAlpha(color.alpha * DEPTH_FAIL_ALPHA_FACTOR),
  )
}

export const applyMovingFeatureDepthPolicy = (
  entity: Entity,
  onTop: boolean,
): void => {
  if (entity.point) {
    entity.point.disableDepthTestDistance = onTop
      ? (Number.POSITIVE_INFINITY as unknown as typeof entity.point.disableDepthTestDistance)
      : undefined
  }
  const polyline = entity.polyline
  // Depth-fail materials are only supported for static polylines.
  if (polyline && polyline.positions?.isConstant !== false) {
    polyline.depthFailMaterial = (onTop
      ? depthFailMaterialFor(entity)
      : undefined) as unknown as typeof polyline.depthFailMaterial
  }
}
