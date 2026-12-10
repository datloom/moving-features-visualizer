import { Cartesian3, Cartographic, Matrix4 } from 'cesium'

/**
 * Translation that raises (or lowers) geometry by `offset` metres along the
 * ellipsoid normal at `center`.
 */
export const heightOffsetMatrix = (
  center: Cartesian3,
  offset: number,
  result: Matrix4 = new Matrix4(),
): Matrix4 => {
  if (offset === 0) return Matrix4.clone(Matrix4.IDENTITY, result)
  const cartographic = Cartographic.fromCartesian(center)
  if (!cartographic) return Matrix4.clone(Matrix4.IDENTITY, result)
  const surface = Cartesian3.fromRadians(
    cartographic.longitude,
    cartographic.latitude,
    0,
  )
  const raised = Cartesian3.fromRadians(
    cartographic.longitude,
    cartographic.latitude,
    offset,
  )
  return Matrix4.fromTranslation(
    Cartesian3.subtract(raised, surface, new Cartesian3()),
    result,
  )
}
