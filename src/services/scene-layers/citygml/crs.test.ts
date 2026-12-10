import { describe, expect, it } from 'vitest'

import {
  createCoordinateTransform,
  geodeticToEcef,
  lookupEpsg,
  parseSrsName,
  UnsupportedCrsError,
} from './crs'

describe('parseSrsName', () => {
  it.each([
    ['EPSG:6697', 6697],
    ['urn:ogc:def:crs:EPSG::6697', 6697],
    ['urn:ogc:def:crs:EPSG:6.6:4326', 4326],
    ['http://www.opengis.net/def/crs/EPSG/0/6697', 6697],
    ['urn:ogc:def:crs,crs:EPSG::6677,crs:EPSG::6697', 6677],
    ['6677', 6677],
  ])('extracts the horizontal EPSG code from %s', (srsName, code) => {
    expect(parseSrsName(srsName)).toEqual({ epsg: code })
  })

  it('recognizes CRS84', () => {
    expect(parseSrsName('urn:ogc:def:crs:OGC:1.3:CRS84')).toEqual({
      crs84: true,
    })
  })
})

describe('createCoordinateTransform', () => {
  it('reads EPSG:6697 (PLATEAU) as latitude, longitude, height', () => {
    const transform = createCoordinateTransform(
      'http://www.opengis.net/def/crs/EPSG/0/6697',
    )
    expect(transform.toLonLatHeight(35.68, 139.75, 12.5)).toEqual([
      139.75, 35.68, 12.5,
    ])
  })

  it('detects longitude-first data written against a latitude-first CRS', () => {
    const transform = createCoordinateTransform('EPSG:4326')
    expect(transform.toLonLatHeight(139.75, 35.68, 3)).toEqual([
      139.75, 35.68, 3,
    ])
  })

  it('honours a forced axis order', () => {
    const transform = createCoordinateTransform('EPSG:4326', {
      axisOrder: 'lon-lat',
    })
    expect(transform.toLonLatHeight(10, 20, 0)).toEqual([10, 20, 0])
  })

  it('projects Japan Plane Rectangular CS IX (northing, easting)', () => {
    const transform = createCoordinateTransform('EPSG:6677')
    const [originLon, originLat] = transform.toLonLatHeight(0, 0, 0)
    expect(originLon).toBeCloseTo(139 + 5 / 6, 6)
    expect(originLat).toBeCloseTo(36, 6)

    const [lon, lat] = transform.toLonLatHeight(-35_000, -7_000, 0)
    expect(lat).toBeCloseTo(35.684, 2)
    expect(lon).toBeCloseTo(139.756, 2)
  })

  it('projects UTM easting/northing', () => {
    const transform = createCoordinateTransform('urn:ogc:def:crs:EPSG::32654')
    const [lon, lat, height] = transform.toLonLatHeight(500_000, 3_950_000, 7)
    expect(lon).toBeCloseTo(141, 6)
    expect(lat).toBeCloseTo(35.69, 1)
    expect(height).toBe(7)
  })

  it('swaps axes when the declared order lands far from the central meridian', () => {
    // EPSG:31467 declares northing first, but files usually write easting first.
    const transform = createCoordinateTransform('EPSG:31467')
    const [lon, lat] = transform.toLonLatHeight(3_500_000, 5_400_000, 0)
    expect(lon).toBeCloseTo(9, 0)
    expect(lat).toBeGreaterThan(48)
    expect(lat).toBeLessThan(49.5)
  })

  it('accepts a proj4 override and ignores srsName', () => {
    const transform = createCoordinateTransform('EPSG:999999', {
      override: '+proj=utm +zone=54 +datum=WGS84 +units=m +no_defs',
    })
    expect(transform.toLonLatHeight(500_000, 0, 0)[0]).toBeCloseTo(141, 6)
    expect(transform.label).toBe('Custom projected CRS')
  })

  it('treats 2D input heights as zero', () => {
    const transform = createCoordinateTransform('EPSG:6668')
    expect(transform.toLonLatHeight(35, 139, Number.NaN)).toEqual([139, 35, 0])
  })

  it('rejects unknown or missing CRSs with an actionable message', () => {
    expect(() => createCoordinateTransform('EPSG:2154')).toThrow(
      UnsupportedCrsError,
    )
    expect(() => createCoordinateTransform('EPSG:2154')).toThrow(
      /proj4 definition/,
    )
    expect(() => createCoordinateTransform(undefined)).toThrow(/srsName/)
    expect(() => createCoordinateTransform('local-engineering-crs')).toThrow(
      UnsupportedCrsError,
    )
  })

  it('knows the built-in families', () => {
    expect(lookupEpsg(2451)?.label).toContain('JGD2000')
    expect(lookupEpsg(6687)?.label).toContain('XIX')
    expect(lookupEpsg(6690)?.proj4).toContain('+zone=53')
    expect(lookupEpsg(3099)?.proj4).toContain('+zone=53')
    expect(lookupEpsg(25832)?.proj4).toContain('+zone=32')
    expect(lookupEpsg(32733)?.proj4).toContain('+south')
    expect(lookupEpsg(1234)).toBeUndefined()
  })
})

describe('geodeticToEcef', () => {
  it('converts WGS 84 geodetic coordinates to ECEF', () => {
    const out = new Float64Array(6)
    geodeticToEcef(0, 0, 0, out, 0)
    geodeticToEcef(0, 90, 0, out, 3)
    expect(out[0]).toBeCloseTo(6_378_137, 3)
    expect(out[1]).toBeCloseTo(0, 6)
    expect(out[5]).toBeCloseTo(6_356_752.314, 2)
  })
})
