import { Cartesian2 } from 'cesium'
// @ts-expect-error -- exported at runtime, omitted from Cesium's public typings
import { PolygonPipeline } from 'cesium'

import type { CityObject } from '../../services/scene-layers/citygml/parseCityGml'

/**
 * Cesium's earcut-based triangulator. It is exported at runtime but omitted
 * from Cesium's public type definitions, hence the typed wrapper.
 */
type Triangulate = (positions: Cartesian2[], holes?: number[]) => number[]
const triangulate: Triangulate = (positions, holes) => {
  const pipeline = PolygonPipeline as { triangulate?: Triangulate } | undefined
  if (!pipeline?.triangulate) {
    throw new Error('Cesium.PolygonPipeline.triangulate is unavailable.')
  }
  return pipeline.triangulate(positions, holes)
}

/**
 * Triangulates the planar (possibly vertical, possibly holed) polygons of a
 * CityGML object into one flat-shaded mesh: positions (ECEF, float64),
 * per-vertex face normals and triangle indices.
 */
export interface CityObjectMesh {
  readonly positions: Float64Array
  readonly normals: Float32Array
  readonly indices: Uint32Array
}

/** Newell's method: robust normal of a (non-convex) 3D polygon ring. */
const newellNormal = (
  coords: Float64Array,
  start: number,
  end: number,
): [number, number, number] => {
  let nx = 0
  let ny = 0
  let nz = 0
  const ox = coords[start * 3]!
  const oy = coords[start * 3 + 1]!
  const oz = coords[start * 3 + 2]!
  for (let i = start; i < end; i++) {
    const j = i + 1 === end ? start : i + 1
    const x1 = coords[i * 3]! - ox
    const y1 = coords[i * 3 + 1]! - oy
    const z1 = coords[i * 3 + 2]! - oz
    const x2 = coords[j * 3]! - ox
    const y2 = coords[j * 3 + 1]! - oy
    const z2 = coords[j * 3 + 2]! - oz
    nx += (y1 - y2) * (z1 + z2)
    ny += (z1 - z2) * (x1 + x2)
    nz += (x1 - x2) * (y1 + y2)
  }
  return [nx, ny, nz]
}

export const countObjectVertices = (object: CityObject): number =>
  object.ringStarts[object.ringStarts.length - 1] ?? 0

export const triangulateCityObject = (
  object: CityObject,
): CityObjectMesh | undefined => {
  const { coords, ringStarts, polygonStarts } = object
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []

  for (let p = 0; p + 1 < polygonStarts.length; p++) {
    const firstRing = polygonStarts[p]!
    const lastRing = polygonStarts[p + 1]!
    const exteriorStart = ringStarts[firstRing]!
    const exteriorEnd = ringStarts[firstRing + 1]!
    if (exteriorEnd - exteriorStart < 3) continue

    let [nx, ny, nz] = newellNormal(coords, exteriorStart, exteriorEnd)
    const length = Math.hypot(nx, ny, nz)
    if (!(length > 1e-9)) continue // degenerate (collinear) polygon
    nx /= length
    ny /= length
    nz /= length

    // Orthonormal basis (u, v) of the polygon plane.
    const helper: [number, number, number] =
      Math.abs(nz) < 0.9 ? [0, 0, 1] : [1, 0, 0]
    let ux = helper[1] * nz - helper[2] * ny
    let uy = helper[2] * nx - helper[0] * nz
    let uz = helper[0] * ny - helper[1] * nx
    const uLength = Math.hypot(ux, uy, uz)
    ux /= uLength
    uy /= uLength
    uz /= uLength
    const vx = ny * uz - nz * uy
    const vy = nz * ux - nx * uz
    const vz = nx * uy - ny * ux

    const ox = coords[exteriorStart * 3]!
    const oy = coords[exteriorStart * 3 + 1]!
    const oz = coords[exteriorStart * 3 + 2]!
    const flat: Cartesian2[] = []
    const holes: number[] = []
    const baseVertex = positions.length / 3

    for (let r = firstRing; r < lastRing; r++) {
      const start = ringStarts[r]!
      const end = ringStarts[r + 1]!
      if (r > firstRing) holes.push(flat.length)
      for (let i = start; i < end; i++) {
        const x = coords[i * 3]!
        const y = coords[i * 3 + 1]!
        const z = coords[i * 3 + 2]!
        const dx = x - ox
        const dy = y - oy
        const dz = z - oz
        flat.push(
          new Cartesian2(
            dx * ux + dy * uy + dz * uz,
            dx * vx + dy * vy + dz * vz,
          ),
        )
        positions.push(x, y, z)
        normals.push(nx, ny, nz)
      }
    }

    const triangles = triangulate(flat, holes)
    for (const index of triangles) indices.push(baseVertex + index)
  }

  if (indices.length === 0) return undefined
  return {
    positions: new Float64Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  }
}
