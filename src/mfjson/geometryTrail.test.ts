import { describe, expect, it } from 'vitest'

import {
  buildMovingLineStringSurfaces,
  buildMovingLineStringTrail,
  buildMovingPointPath,
  geometryTrailSampleTimes,
  MAX_PATH_CURVE_POINTS,
} from './geometryTrail'
import { geometryAtTime } from './geometryAtTime'
import type {
  GeometryInterpolation,
  MovingLineString,
  MovingPoint,
} from './types'

const point = (interpolation: 'Discrete' | 'Step' | 'Linear'): MovingPoint => ({
  type: 'MovingPoint',
  interpolation,
  samples: [
    { time: 0, longitude: 0, latitude: 0 },
    { time: 10, longitude: 10, latitude: 10 },
  ],
})

const line = (
  interpolation: 'Discrete' | 'Step' | 'Linear',
): MovingLineString => ({
  type: 'MovingLineString',
  interpolation,
  samples: [
    {
      time: 0,
      positions: [
        { longitude: 0, latitude: 0 },
        { longitude: 2, latitude: 2 },
      ],
    },
    {
      time: 10,
      positions: [
        { longitude: 10, latitude: 10 },
        { longitude: 12, latitude: 12 },
      ],
    },
  ],
})

describe('temporal geometry trail preparation', () => {
  it.each(['Discrete', 'Step'] as const)(
    'uses only MovingPoint source markers for %s',
    (interpolation) => {
      const segment = point(interpolation)
      expect(geometryTrailSampleTimes(segment)).toEqual([0, 10])
      expect(buildMovingPointPath(segment)).toEqual([])
    },
  )

  it.each(['Discrete', 'Step'] as const)(
    'uses only source LineString snapshots for %s',
    (interpolation) => {
      expect(
        buildMovingLineStringTrail(line(interpolation)).map(({ time }) => time),
      ).toEqual([0, 10])
    },
  )

  it('includes evaluated intermediate LineString snapshots for continuous curves', () => {
    const trail = buildMovingLineStringTrail(line('Linear'))
    expect(trail.map(({ time }) => time)).toContain(5)
    expect(trail.find(({ time }) => time === 5)?.positions[0]).toEqual({
      longitude: 5,
      latitude: 5,
    })
  })

  it.each(['Quadratic', 'Cubic'] as const)(
    'uses the %s evaluator for both MovingPoint geometry and path samples',
    (interpolation) => {
      const longitudes =
        interpolation === 'Quadratic' ? [0, 10, 0] : [0, 10, 0, 20]
      const segment: MovingPoint = {
        type: 'MovingPoint',
        interpolation,
        samples: longitudes.map((longitude, index) => ({
          time: index * 10,
          longitude,
          latitude: 0,
        })),
      }
      const times = geometryTrailSampleTimes(segment)
      const sampleIndex = times.indexOf(15)
      const geometry = geometryAtTime(segment, 15)
      const path = buildMovingPointPath(segment)
      expect(sampleIndex).toBeGreaterThanOrEqual(0)
      expect(geometry?.type).toBe('MovingPoint')
      expect(path[sampleIndex]?.longitude).toBeCloseTo(
        geometry?.type === 'MovingPoint' ? geometry.position.longitude : NaN,
      )
      expect(path[sampleIndex]?.longitude).not.toBeCloseTo(5)
    },
  )

  it.each(['Quadratic', 'Cubic'] as const)(
    'uses the %s evaluator for both MovingLineString geometry and trail vertices',
    (interpolation: GeometryInterpolation) => {
      const longitudes =
        interpolation === 'Quadratic' ? [0, 10, 0] : [0, 10, 0, 20]
      const segment: MovingLineString = {
        type: 'MovingLineString',
        interpolation,
        samples: longitudes.map((longitude, index) => ({
          time: index * 10,
          positions: [
            { longitude, latitude: 0 },
            { longitude: longitude + 2, latitude: 2 },
          ],
        })),
      }
      const geometry = geometryAtTime(segment, 15)
      const trailVertex = buildMovingLineStringTrail(segment).find(
        ({ time }) => time === 15,
      )?.positions[0]
      expect(geometry?.type).toBe('MovingLineString')
      expect(trailVertex?.longitude).toBeCloseTo(
        geometry?.type === 'MovingLineString'
          ? geometry.positions[0]!.longitude
          : NaN,
      )
      expect(trailVertex?.longitude).not.toBeCloseTo(5)
    },
  )

  it.each(['Discrete', 'Step'] as const)(
    'produces no connecting surface for %s',
    (interpolation) => {
      expect(buildMovingLineStringSurfaces(line(interpolation))).toEqual([])
    },
  )

  it('connects the same evaluated Linear slices used by the trail into swept quads', () => {
    const segment = line('Linear')
    const surfaces = buildMovingLineStringSurfaces(segment)
    const trail = buildMovingLineStringTrail(segment)
    // One quad per edge (1) between every pair of consecutive trail slices.
    expect(surfaces).toHaveLength(trail.length - 1)
    expect(surfaces[0]).toEqual({
      startTime: trail[0]!.time,
      endTime: trail[1]!.time,
      edgeIndex: 0,
      positions: [
        trail[0]!.positions[0],
        trail[1]!.positions[0],
        trail[1]!.positions[1],
        trail[0]!.positions[1],
      ],
    })
  })

  it.each(['Quadratic', 'Cubic'] as const)(
    'uses the shared %s evaluator for swept-surface quads, not naive Linear motion',
    (interpolation: GeometryInterpolation) => {
      const longitudes =
        interpolation === 'Quadratic' ? [0, 10, 0] : [0, 10, 0, 20]
      const segment: MovingLineString = {
        type: 'MovingLineString',
        interpolation,
        samples: longitudes.map((longitude, index) => ({
          time: index * 10,
          positions: [
            { longitude, latitude: 0 },
            { longitude: longitude + 2, latitude: 2 },
          ],
        })),
      }
      const surfaces = buildMovingLineStringSurfaces(segment)
      const geometry = geometryAtTime(segment, 15)
      const quadTouchingT15 = surfaces.find(
        ({ startTime, endTime }) => startTime === 15 || endTime === 15,
      )!
      const vertexAtT15 =
        quadTouchingT15.startTime === 15
          ? quadTouchingT15.positions[0]
          : quadTouchingT15.positions[1]
      expect(geometry?.type).toBe('MovingLineString')
      expect(vertexAtT15?.longitude).toBeCloseTo(
        geometry?.type === 'MovingLineString'
          ? geometry.positions[0]!.longitude
          : NaN,
      )
      // A naive Linear sweep between the raw t=0/t=10 samples would place
      // this vertex at longitude 5; the nonlinear evaluator must not.
      expect(vertexAtT15?.longitude).not.toBeCloseTo(5)
    },
  )

  it('falls back to no surface for incompatible topology', () => {
    const incompatible: MovingLineString = {
      type: 'MovingLineString',
      interpolation: 'Linear',
      samples: [
        {
          time: 0,
          positions: [
            { longitude: 0, latitude: 0 },
            { longitude: 1, latitude: 1 },
          ],
        },
        { time: 10, positions: [{ longitude: 1, latitude: 1 }] },
      ],
    }
    expect(buildMovingLineStringSurfaces(incompatible)).toEqual([])
  })

  it('falls back to source LineString snapshots for incompatible topology', () => {
    const incompatible: MovingLineString = {
      type: 'MovingLineString',
      interpolation: 'Cubic',
      samples: [
        {
          time: 0,
          positions: [
            { longitude: 0, latitude: 0 },
            { longitude: 1, latitude: 1 },
          ],
        },
        { time: 10, positions: [{ longitude: 1, latitude: 1 }] },
        {
          time: 20,
          positions: [
            { longitude: 2, latitude: 2 },
            { longitude: 3, latitude: 3 },
          ],
        },
        {
          time: 30,
          positions: [
            { longitude: 3, latitude: 3 },
            { longitude: 4, latitude: 4 },
          ],
        },
      ],
    }
    expect(buildMovingLineStringTrail(incompatible)).toEqual(
      incompatible.samples,
    )
  })
})

describe('Time Query window integration', () => {
  it('clips the MovingPoint path to the window using evaluated boundaries', () => {
    const segment: MovingPoint = {
      type: 'MovingPoint',
      interpolation: 'Linear',
      samples: [
        { time: 0, longitude: 0, latitude: 0 },
        { time: 10, longitude: 10, latitude: 10 },
        { time: 20, longitude: 20, latitude: 20 },
      ],
    }
    const path = buildMovingPointPath(segment, { start: 5, end: 15 })
    expect(path[0]).toEqual({ longitude: 5, latitude: 5 })
    expect(path.at(-1)).toEqual({ longitude: 15, latitude: 15 })
    expect(path.every(({ longitude }) => longitude >= 5 && longitude <= 15)).toBe(
      true,
    )
  })

  it('omits a MovingPoint path entirely when the window misses the segment', () => {
    const segment = point('Linear')
    expect(buildMovingPointPath(segment, { start: 100, end: 200 })).toEqual([])
  })

  it('clips the MovingLineString trail to the window using evaluated boundaries', () => {
    const segment = line('Linear')
    const trail = buildMovingLineStringTrail(segment, { start: 2, end: 8 })
    expect(trail[0]!.time).toBe(2)
    expect(trail.at(-1)!.time).toBe(8)
    expect(trail.every(({ time }) => time >= 2 && time <= 8)).toBe(true)
  })

  it('clips a topologically-incompatible MovingLineString trail by raw sample time', () => {
    const incompatible: MovingLineString = {
      type: 'MovingLineString',
      interpolation: 'Linear',
      samples: [
        {
          time: 0,
          positions: [
            { longitude: 0, latitude: 0 },
            { longitude: 1, latitude: 1 },
          ],
        },
        { time: 10, positions: [{ longitude: 1, latitude: 1 }] },
        {
          time: 20,
          positions: [
            { longitude: 2, latitude: 2 },
            { longitude: 3, latitude: 3 },
          ],
        },
      ],
    }
    expect(
      buildMovingLineStringTrail(incompatible, { start: 5, end: 25 }).map(
        ({ time }) => time,
      ),
    ).toEqual([10, 20])
  })

  it('clips MovingLineString swept surfaces to the window', () => {
    const segment = line('Linear')
    const surfaces = buildMovingLineStringSurfaces(segment, {
      start: 2,
      end: 8,
    })
    expect(surfaces.length).toBeGreaterThan(0)
    expect(
      surfaces.every(
        ({ startTime, endTime }) => startTime >= 2 && endTime <= 8,
      ),
    ).toBe(true)
  })

  it.each(['Quadratic', 'Cubic'] as const)(
    'uses the shared %s evaluator for a windowed MovingPoint path boundary',
    (interpolation: GeometryInterpolation) => {
      const longitudes =
        interpolation === 'Quadratic' ? [0, 10, 0] : [0, 10, 0, 20]
      const segment: MovingPoint = {
        type: 'MovingPoint',
        interpolation,
        samples: longitudes.map((longitude, index) => ({
          time: index * 10,
          longitude,
          latitude: 0,
        })),
      }
      const path = buildMovingPointPath(segment, { start: 15, end: 20 })
      const geometry = geometryAtTime(segment, 15)
      expect(path[0]?.longitude).toBeCloseTo(
        geometry?.type === 'MovingPoint' ? geometry.position.longitude : NaN,
      )
      expect(path[0]?.longitude).not.toBeCloseTo(5)
    },
  )
})

describe('MovingPoint path fidelity', () => {
  // A road-like zigzag: every source vertex is a turn the marker passes.
  const zigzag = (
    interpolation: GeometryInterpolation,
    count: number,
  ): MovingPoint => ({
    type: 'MovingPoint',
    interpolation,
    samples: Array.from({ length: count }, (_, index) => ({
      time: index * 1000,
      longitude: 139 + index * 0.0001,
      latitude: 35 + (index % 2) * 0.0001,
    })),
  })
  const vertices = (segment: MovingPoint) =>
    segment.samples.map(({ longitude, latitude }) => ({ longitude, latitude }))

  it('follows every source vertex of a long Linear trajectory', () => {
    const segment = zigzag('Linear', 3000)
    expect(buildMovingPointPath(segment)).toEqual(vertices(segment))
  })

  it('keeps every vertex inside a Time Query window', () => {
    const segment = zigzag('Linear', 3000)
    const path = buildMovingPointPath(segment, { start: 1500, end: 2_000_500 })
    expect(path[0]!.longitude).toBeCloseTo(139.00015, 9)
    expect(path[0]!.latitude).toBeCloseTo(35.00005, 9)
    expect(path.slice(1, -1)).toEqual(vertices(segment).slice(2, 2001))
    expect(path).toHaveLength(2001)
  })

  it.each(['Quadratic', 'Cubic'] as const)(
    'keeps every vertex of a long %s trajectory within the curve budget',
    (interpolation) => {
      const segment = zigzag(interpolation, 3000)
      const path = buildMovingPointPath(segment)
      const drawn = new Set(
        path.map(({ longitude, latitude }) => `${longitude},${latitude}`),
      )
      const missing = vertices(segment).filter(
        ({ longitude, latitude }) => !drawn.has(`${longitude},${latitude}`),
      )
      expect(missing).toEqual([])
      expect(path.length).toBeLessThanOrEqual(3000 + MAX_PATH_CURVE_POINTS)
    },
  )

  it('adds curve points between vertices of a short Cubic trajectory', () => {
    const segment = zigzag('Cubic', 5)
    const path = buildMovingPointPath(segment)
    expect(path).toHaveLength(1 + 4 * 4)
    const geometry = geometryAtTime(segment, 1500)
    expect(path[6]!.longitude).toBeCloseTo(
      geometry?.type === 'MovingPoint' ? geometry.position.longitude : NaN,
    )
  })
})

