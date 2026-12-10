import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { parseCityGml } from './parseCityGml'

const SRS = 'http://www.opengis.net/def/crs/EPSG/0/6697'

/** Square ring (lat lon h) of `size` degrees, closed like GML. */
const ring = (lat: number, lon: number, size: number, h: number) => {
  const points = [
    [lat, lon],
    [lat, lon + size],
    [lat + size, lon + size],
    [lat + size, lon],
    [lat, lon],
  ]
  return points.map(([a, b]) => `${a} ${b} ${h}`).join(' ')
}

const polygon = (exterior: string, interiors: string[] = []) =>
  `<gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>${exterior}</gml:posList></gml:LinearRing></gml:exterior>${interiors
    .map(
      (inner) =>
        `<gml:interior><gml:LinearRing><gml:posList>${inner}</gml:posList></gml:LinearRing></gml:interior>`,
    )
    .join('')}</gml:Polygon>`

const cityModel = (members: string, srs = SRS) => `<?xml version="1.0"?>
<core:CityModel xmlns:core="c" xmlns:bldg="b" xmlns:gml="g" xmlns:gen="x" xmlns:app="a">
  <gml:boundedBy><gml:Envelope srsName="${srs}" srsDimension="3">
    <gml:lowerCorner>35 139 0</gml:lowerCorner><gml:upperCorner>36 140 100</gml:upperCorner>
  </gml:Envelope></gml:boundedBy>
  ${members}
</core:CityModel>`

const building = `
<core:cityObjectMember>
  <bldg:Building gml:id="bldg_1">
    <gml:name>Tower &amp; Annex</gml:name>
    <bldg:measuredHeight uom="m">40.5</bldg:measuredHeight>
    <gen:stringAttribute name="district"><gen:value>Chiyoda</gen:value></gen:stringAttribute>
    <uro:buildingIDAttribute><uro:BuildingIDAttribute><uro:buildingID>13101-bldg-1</uro:buildingID></uro:BuildingIDAttribute></uro:buildingIDAttribute>
    <app:appearance><app:Appearance><app:theme>rgbTexture</app:theme></app:Appearance></app:appearance>
    <bldg:lod1Solid><gml:Solid><gml:exterior><gml:CompositeSurface>
      <gml:surfaceMember>${polygon(ring(35.68, 139.75, 0.001, 3))}</gml:surfaceMember>
    </gml:CompositeSurface></gml:exterior></gml:Solid></bldg:lod1Solid>
    <bldg:lod2Solid><gml:Solid><gml:exterior><gml:CompositeSurface>
      <gml:surfaceMember xlink:href="#roof"/>
    </gml:CompositeSurface></gml:exterior></gml:Solid></bldg:lod2Solid>
    <bldg:boundedBy><bldg:RoofSurface gml:id="roof_1">
      <gml:name>roof name must not leak</gml:name>
      <bldg:lod2MultiSurface><gml:MultiSurface><gml:surfaceMember>
        ${polygon(ring(35.68, 139.75, 0.001, 43.5), [ring(35.6803, 139.7503, 0.0003, 43.5)])}
      </gml:surfaceMember></gml:MultiSurface></bldg:lod2MultiSurface>
    </bldg:RoofSurface></bldg:boundedBy>
    <bldg:consistsOfBuildingPart><bldg:BuildingPart gml:id="part_1">
      <bldg:measuredHeight uom="m">10</bldg:measuredHeight>
      <bldg:boundedBy><bldg:WallSurface><bldg:lod2MultiSurface><gml:MultiSurface><gml:surfaceMember>
        ${polygon(ring(35.681, 139.751, 0.0002, 50))}
      </gml:surfaceMember></gml:MultiSurface></bldg:lod2MultiSurface></bldg:WallSurface></bldg:boundedBy>
    </bldg:BuildingPart></bldg:consistsOfBuildingPart>
  </bldg:Building>
</core:cityObjectMember>`

describe('parseCityGml', () => {
  it('keeps only the highest LOD, merges parts and keeps holes', () => {
    const result = parseCityGml(cityModel(building))
    expect(result.objects).toHaveLength(1)
    const object = result.objects[0]!
    expect(object.id).toBe('bldg_1')
    expect(object.type).toBe('Building')
    expect(object.lod).toBe(2)
    // roof (exterior + hole) + building-part wall; the LOD1 solid is dropped
    expect([...object.polygonStarts]).toEqual([0, 2, 3])
    // closing vertices removed: 4 + 4 + 4 vertices
    expect([...object.ringStarts]).toEqual([0, 4, 8, 12])
    expect(object.coords).toHaveLength(12 * 3)
    expect(result.polygonCount).toBe(2)
    expect(result.lods).toEqual([2])
    expect(result.crsLabel).toBe('EPSG:6697')
    expect(result.typeCounts).toEqual({ Building: 1 })
  })

  it('collects leaf attributes, generic attributes and units, skipping geometry and appearance', () => {
    const object = parseCityGml(cityModel(building)).objects[0]!
    expect(object.attributes).toEqual([
      ['name', 'Tower & Annex'],
      ['measuredHeight', '40.5 m'],
      ['district', 'Chiyoda'],
      ['buildingID', '13101-bldg-1'],
      ['measuredHeight (2)', '10 m'],
    ])
  })

  it('reports geographic bounds and heights', () => {
    const { bounds } = parseCityGml(cityModel(building))
    expect(bounds?.west).toBeCloseTo(139.75, 6)
    expect(bounds?.south).toBeCloseTo(35.68, 6)
    expect(bounds?.east).toBeCloseTo(139.7512, 6)
    expect(bounds?.minHeight).toBe(43.5)
    expect(bounds?.maxHeight).toBe(50)
  })

  it('writes ECEF coordinates', () => {
    const object = parseCityGml(cityModel(building)).objects[0]!
    const [x, y, z] = object.coords
    const radius = Math.hypot(x!, y!, z!)
    expect(radius).toBeGreaterThan(6_370_000)
    expect(radius).toBeLessThan(6_380_000)
    expect((Math.atan2(y!, x!) * 180) / Math.PI).toBeCloseTo(139.75, 6)
  })

  it('handles 2D coordinates, gml:pos lists and objects without geometry', () => {
    const members = `
      <core:cityObjectMember><tran:Road gml:id="r1">
        <tran:lod1MultiSurface><gml:MultiSurface><gml:surfaceMember>
          <gml:Polygon><gml:exterior><gml:LinearRing>
            <gml:pos>35.0 139.0</gml:pos><gml:pos>35.0 139.001</gml:pos>
            <gml:pos>35.001 139.001</gml:pos><gml:pos>35.0 139.0</gml:pos>
          </gml:LinearRing></gml:exterior></gml:Polygon>
        </gml:surfaceMember></gml:MultiSurface></tran:lod1MultiSurface>
      </tran:Road></core:cityObjectMember>
      <core:cityObjectMember><bldg:Building gml:id="empty"/></core:cityObjectMember>`
    const doc = cityModel(members).replace(
      'srsDimension="3"',
      'srsDimension="2"',
    )
    const result = parseCityGml(doc)
    expect(result.objects.map(({ id }) => id)).toEqual(['r1'])
    expect(result.objects[0]!.ringStarts[1]).toBe(3)
    expect(result.bounds?.maxHeight).toBe(0)
    expect(result.warnings).toEqual([
      'Some city objects have no inline geometry and were skipped.',
    ])
  })

  it('skips degenerate rings', () => {
    const degenerate = `<core:cityObjectMember><bldg:Building gml:id="d">
      <bldg:lod1MultiSurface><gml:MultiSurface><gml:surfaceMember>
        ${polygon('35 139 0 35 139.001 0 35 139 0')}
      </gml:surfaceMember></gml:MultiSurface></bldg:lod1MultiSurface>
    </bldg:Building></core:cityObjectMember>`
    const result = parseCityGml(cityModel(degenerate))
    expect(result.objects).toHaveLength(0)
    expect(result.warnings[0]).toMatch(/degenerate/)
  })

  it('surfaces CRS problems', () => {
    expect(() => parseCityGml(cityModel(building, 'EPSG:2154'))).toThrow(
      /EPSG:2154/,
    )
  })

  it('parses the bundled PLATEAU-style sample', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'public/samples/scene-layers/tokyo-route-buildings.gml',
      ),
      'utf8',
    )
    const progress: number[] = []
    const result = parseCityGml(source, {
      onProgress: (value) => progress.push(value),
    })
    expect(result.typeCounts).toEqual({ Building: 52, Road: 3 })
    expect(result.lods).toEqual([1, 2])
    expect(result.bounds!.west).toBeGreaterThan(139.74)
    expect(result.bounds!.east).toBeLessThan(139.79)
    expect(progress.at(-1)).toBe(1)
    const named = result.objects.find(({ id }) => id === 'bldg_00007')!
    expect(named.attributes).toContainEqual(['district', 'Chiyoda & Chuo'])
  })
})
