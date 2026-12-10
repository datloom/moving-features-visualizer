import { describe, expect, it } from 'vitest'

import type { CityObject } from '../../services/scene-layers/citygml/parseCityGml'
import { countObjectVertices, triangulateCityObject } from './cityObjectMesh'

const object = (rings: number[][][], polygonStarts: number[]): CityObject => {
  const ringStarts = [0]
  const coords: number[] = []
  for (const ring of rings) {
    for (const point of ring) coords.push(...point)
    ringStarts.push(coords.length / 3)
  }
  return {
    id: 'o',
    type: 'Building',
    attributes: [],
    coords: new Float64Array(coords),
    ringStarts: new Uint32Array(ringStarts),
    polygonStarts: new Uint32Array(polygonStarts),
  }
}

// Arbitrary ECEF-like offset so precision issues would show.
const O = [-3_957_000, 3_310_000, 3_704_000]
const p = (x: number, y: number, z: number) => [O[0]! + x, O[1]! + y, O[2]! + z]

describe('triangulateCityObject', () => {
  it('triangulates a horizontal square with a hole', () => {
    const outer = [p(0, 0, 0), p(10, 0, 0), p(10, 10, 0), p(0, 10, 0)]
    const hole = [p(4, 4, 0), p(6, 4, 0), p(6, 6, 0), p(4, 6, 0)]
    const mesh = triangulateCityObject(object([outer, hole], [0, 2]))!
    expect(mesh.positions).toHaveLength(8 * 3)
    // ring with a quad hole => 8 triangles
    expect(mesh.indices).toHaveLength(8 * 3)
    expect(Math.abs(mesh.normals[2]!)).toBeCloseTo(1, 6)
  })

  it('triangulates vertical walls and offsets indices per polygon', () => {
    const wallA = [p(0, 0, 0), p(10, 0, 0), p(10, 0, 5), p(0, 0, 5)]
    const wallB = [p(0, 0, 0), p(0, 10, 0), p(0, 10, 5), p(0, 0, 5)]
    const mesh = triangulateCityObject(object([wallA, wallB], [0, 1, 2]))!
    expect(mesh.indices).toHaveLength(4 * 3)
    expect(Math.max(...mesh.indices)).toBe(7)
    expect(Math.min(...mesh.indices.slice(6))).toBe(4)
    expect(Math.abs(mesh.normals[1]!)).toBeCloseTo(1, 6) // wall A faces ±y
    expect(Math.abs(mesh.normals[12]!)).toBeCloseTo(1, 6) // wall B faces ±x
    expect(countObjectVertices(object([wallA, wallB], [0, 1, 2]))).toBe(8)
  })

  it('returns undefined for collinear polygons', () => {
    const line = [p(0, 0, 0), p(5, 0, 0), p(10, 0, 0)]
    expect(triangulateCityObject(object([line], [0, 1]))).toBeUndefined()
  })
})
