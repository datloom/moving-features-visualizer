import {
  createCoordinateTransform,
  geodeticToEcef,
  type CoordinateTransform,
  type CrsOptions,
} from './crs'
import { decodeXmlEntities, localName, scanXml } from './xmlScanner'

/**
 * Extracts renderable surfaces and attributes from CityGML 1.0/2.0/3.0.
 *
 * Every direct member of the city model (Building, Bridge, Road, Relief, …)
 * becomes one CityObject. Nested parts (BuildingPart, thematic surfaces) are
 * merged into their parent. For each object only the polygons of the highest
 * level of detail found are kept, converted to ECEF (WGS 84) coordinates.
 */

export interface CityObject {
  readonly id: string
  /** Element local name, e.g. "Building". */
  readonly type: string
  readonly lod?: number
  readonly attributes: readonly (readonly [string, string])[]
  /** ECEF xyz triples of every ring vertex (ring closing vertex removed). */
  readonly coords: Float64Array
  /** Vertex start index of each ring; length = rings + 1. */
  readonly ringStarts: Uint32Array
  /** Ring start index of each polygon (first ring is exterior); length = polygons + 1. */
  readonly polygonStarts: Uint32Array
}

export interface CityGmlBounds {
  readonly west: number
  readonly south: number
  readonly east: number
  readonly north: number
  readonly minHeight: number
  readonly maxHeight: number
}

export interface CityGmlParseResult {
  readonly objects: CityObject[]
  readonly bounds?: CityGmlBounds
  readonly crsLabel?: string
  readonly typeCounts: Readonly<Record<string, number>>
  readonly polygonCount: number
  readonly lods: readonly number[]
  readonly warnings: readonly string[]
}

const MEMBER_ELEMENTS = new Set([
  'cityObjectMember',
  'featureMember',
  'member',
  'featureMembers',
])
const POLYGON_ELEMENTS = new Set(['Polygon', 'Triangle', 'Rectangle'])
const EXTERIOR_ELEMENTS = new Set(['exterior', 'outerBoundaryIs'])
const INTERIOR_ELEMENTS = new Set(['interior', 'innerBoundaryIs'])
/** Subtrees whose leaf values are not object attributes. */
const SUPPRESSED_ELEMENTS = new Set([
  'boundedBy',
  'appearance',
  'Appearance',
  'surfaceDataMember',
  'lowerCorner',
  'upperCorner',
  'Envelope',
])
const GEOMETRY_LEAVES = new Set(['posList', 'pos', 'coordinates'])
const MAX_ATTRIBUTES = 80
const LOD_ELEMENT = /^lod(\d)/

interface Frame {
  readonly local: string
  readonly srsName?: string
  readonly srsDimension?: number
  readonly lod?: number
  readonly suppressed: boolean
  /** gen:*Attribute name, applied to its child <gen:value>. */
  readonly genericName?: string
  readonly uom?: string
  readonly isObject: boolean
  hasChildren: boolean
  text: string
}

interface PolygonBuilder {
  rings: number[][]
  exteriorSeen: boolean
  readonly lod: number
  readonly srsName?: string
  readonly srsDimension: number
}

interface ObjectBuilder {
  readonly id: string
  readonly type: string
  readonly attributes: [string, string][]
  readonly attributeKeys: Set<string>
  /** lod (-1 = unknown) -> polygons in lon/lat/h source tuples */
  readonly polygons: Map<
    number,
    { rings: number[][]; srsName?: string; dim: number }[]
  >
}

export interface CityGmlParseOptions extends CrsOptions {
  /** Called with 0..1 while scanning. */
  readonly onProgress?: (fraction: number) => void
}

const parseNumbers = (text: string): number[] => {
  const values: number[] = []
  for (const token of text.trim().split(/[\s,]+/)) {
    if (token === '') continue
    values.push(Number(token))
  }
  return values
}

export class CityGmlBuilder {
  private readonly objects: CityObject[] = []
  private readonly typeCounts: Record<string, number> = {}
  private readonly warnings = new Set<string>()
  private readonly transforms = new Map<string, CoordinateTransform>()
  private readonly lods = new Set<number>()
  private polygonCount = 0
  private west = Infinity
  private south = Infinity
  private east = -Infinity
  private north = -Infinity
  private minHeight = Infinity
  private maxHeight = -Infinity
  private crsLabel: string | undefined
  private anonymousCounter = 0

  constructor(private readonly options: CrsOptions = {}) {}

  /** Scans one CityGML document; may be called for several files. */
  addDocument(source: string, onProgress?: (fraction: number) => void): void {
    const stack: Frame[] = []
    let documentSrs: string | undefined
    let current: ObjectBuilder | undefined
    let objectDepth = -1
    let polygon: PolygonBuilder | undefined
    let ring: number[] | undefined
    let ringIsInterior = false
    let lastReport = 0
    const reportEvery = Math.max(1, Math.floor(source.length / 40))

    const top = () => stack[stack.length - 1]

    scanXml(source, {
      open: (name, attributes) => {
        const local = localName(name)
        const parent = top()
        if (parent) parent.hasChildren = true

        const srsName = attributes.srsName ?? parent?.srsName
        documentSrs ??= attributes.srsName
        const dimensionAttribute = attributes.srsDimension
        const srsDimension = dimensionAttribute
          ? Number(dimensionAttribute)
          : parent?.srsDimension
        const lodMatch = LOD_ELEMENT.exec(local)
        const lod = lodMatch ? Number(lodMatch[1]) : parent?.lod

        const startsObject =
          !current &&
          parent !== undefined &&
          MEMBER_ELEMENTS.has(parent.local) &&
          !local.endsWith('Appearance')
        if (startsObject) {
          const id =
            attributes['gml:id'] ??
            attributes.id ??
            `${local}-${++this.anonymousCounter}`
          current = {
            id,
            type: local,
            attributes: [],
            attributeKeys: new Set(),
            polygons: new Map(),
          }
          objectDepth = stack.length
        }

        const isGeometry =
          lodMatch !== null ||
          POLYGON_ELEMENTS.has(local) ||
          GEOMETRY_LEAVES.has(local)
        stack.push({
          local,
          srsName,
          srsDimension,
          lod,
          suppressed:
            (parent?.suppressed ?? false) ||
            SUPPRESSED_ELEMENTS.has(local) ||
            isGeometry,
          genericName: local.endsWith('Attribute')
            ? attributes.name
            : undefined,
          uom: attributes.uom,
          isObject: startsObject,
          hasChildren: false,
          text: '',
        })

        if (!current) return
        if (POLYGON_ELEMENTS.has(local)) {
          polygon = {
            rings: [],
            exteriorSeen: false,
            lod: lod ?? -1,
            srsName: srsName ?? documentSrs,
            srsDimension: srsDimension ?? 3,
          }
        } else if (polygon && EXTERIOR_ELEMENTS.has(local)) {
          ringIsInterior = false
        } else if (polygon && INTERIOR_ELEMENTS.has(local)) {
          ringIsInterior = true
        } else if (polygon && local === 'LinearRing') {
          ring = []
        }
      },
      text: (text, start, end) => {
        if (onProgress && start - lastReport >= reportEvery) {
          lastReport = start
          onProgress(start / source.length)
        }
        const frame = top()
        if (!frame || !current) return
        // Only leaves need their text; skip whitespace between elements.
        if (frame.hasChildren) return
        frame.text += text.slice(start, end)
      },
      close: () => {
        const frame = stack.pop()
        if (!frame) return
        if (current) {
          if (
            ring &&
            (frame.local === 'posList' || frame.local === 'coordinates')
          ) {
            for (const value of parseNumbers(frame.text)) ring.push(value)
          } else if (ring && frame.local === 'pos') {
            const values = parseNumbers(frame.text)
            const dim = polygon?.srsDimension ?? 3
            for (let i = 0; i < dim; i++) ring.push(values[i] ?? 0)
          } else if (frame.local === 'LinearRing' && ring && polygon) {
            if (ringIsInterior) {
              if (polygon.exteriorSeen) polygon.rings.push(ring)
            } else if (!polygon.exteriorSeen) {
              polygon.rings.unshift(ring)
              polygon.exteriorSeen = true
            }
            ring = undefined
          } else if (POLYGON_ELEMENTS.has(frame.local) && polygon) {
            if (polygon.exteriorSeen) {
              const bucket = current.polygons.get(polygon.lod) ?? []
              bucket.push({
                rings: polygon.rings,
                srsName: polygon.srsName,
                dim: polygon.srsDimension,
              })
              current.polygons.set(polygon.lod, bucket)
            }
            polygon = undefined
          } else if (
            !frame.hasChildren &&
            !frame.suppressed &&
            !frame.isObject
          ) {
            this.addAttribute(current, frame, top())
          }
        }

        if (frame.isObject && current && stack.length === objectDepth) {
          this.finishObject(current, documentSrs)
          current = undefined
          objectDepth = -1
          polygon = undefined
          ring = undefined
        }
      },
    })
    onProgress?.(1)
  }

  private addAttribute(
    object: ObjectBuilder,
    frame: Frame,
    parent: Frame | undefined,
  ): void {
    if (object.attributes.length >= MAX_ATTRIBUTES) return
    const raw = decodeXmlEntities(frame.text.trim())
    if (raw === '') return
    let key = frame.local
    if (frame.local === 'value' && parent?.genericName) key = parent.genericName
    else if (frame.genericName) key = frame.genericName
    const value = frame.uom ? `${raw} ${frame.uom}` : raw
    let unique = key
    for (let n = 2; object.attributeKeys.has(unique); n++)
      unique = `${key} (${n})`
    object.attributeKeys.add(unique)
    object.attributes.push([unique, value])
  }

  private transformFor(srsName: string | undefined): CoordinateTransform {
    const key = this.options.override ? '\u0000override' : (srsName ?? '')
    let transform = this.transforms.get(key)
    if (!transform) {
      transform = createCoordinateTransform(srsName, this.options)
      this.transforms.set(key, transform)
      this.crsLabel ??= transform.label
    }
    return transform
  }

  private finishObject(object: ObjectBuilder, documentSrs: string | undefined) {
    const lodKeys = [...object.polygons.keys()]
    if (lodKeys.length === 0) {
      this.warnings.add(
        'Some city objects have no inline geometry and were skipped.',
      )
      return
    }
    const lod = Math.max(...lodKeys)
    const polygons = object.polygons.get(lod) ?? []

    const coords: number[] = []
    const ringStarts: number[] = [0]
    const polygonStarts: number[] = [0]
    const scratch = new Float64Array(3)
    let vertexCount = 0

    for (const candidate of polygons) {
      const transform = this.transformFor(candidate.srsName ?? documentSrs)
      const dim = candidate.dim >= 2 && candidate.dim <= 4 ? candidate.dim : 3
      let ringsAdded = 0
      for (const [ringIndex, values] of candidate.rings.entries()) {
        const points: number[] = []
        for (let i = 0; i + dim - 1 < values.length; i += dim) {
          const a = values[i]!
          const b = values[i + 1]!
          const c = dim >= 3 ? values[i + 2]! : 0
          const [lon, lat, h] = transform.toLonLatHeight(a, b, c)
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
          points.push(lon, lat, h)
        }
        // drop the closing vertex that repeats the first one
        const n = points.length
        if (
          n >= 6 &&
          points[0] === points[n - 3] &&
          points[1] === points[n - 2] &&
          points[2] === points[n - 1]
        ) {
          points.length = n - 3
        }
        if (points.length < 9) {
          if (ringIndex === 0) break // unusable exterior => skip polygon
          continue
        }
        for (let i = 0; i < points.length; i += 3) {
          const lon = points[i]!
          const lat = points[i + 1]!
          const h = points[i + 2]!
          this.west = Math.min(this.west, lon)
          this.east = Math.max(this.east, lon)
          this.south = Math.min(this.south, lat)
          this.north = Math.max(this.north, lat)
          this.minHeight = Math.min(this.minHeight, h)
          this.maxHeight = Math.max(this.maxHeight, h)
          geodeticToEcef(lon, lat, h, scratch, 0)
          coords.push(scratch[0]!, scratch[1]!, scratch[2]!)
          vertexCount += 1
        }
        ringStarts.push(vertexCount)
        ringsAdded += 1
      }
      if (ringsAdded > 0) {
        polygonStarts.push(ringStarts.length - 1)
        this.polygonCount += 1
      }
    }

    if (polygonStarts.length === 1) {
      this.warnings.add(
        'Some city objects had only degenerate polygons and were skipped.',
      )
      return
    }

    if (lod >= 0) this.lods.add(lod)
    this.typeCounts[object.type] = (this.typeCounts[object.type] ?? 0) + 1
    this.objects.push({
      id: object.id,
      type: object.type,
      lod: lod >= 0 ? lod : undefined,
      attributes: object.attributes,
      coords: new Float64Array(coords),
      ringStarts: new Uint32Array(ringStarts),
      polygonStarts: new Uint32Array(polygonStarts),
    })
  }

  result(): CityGmlParseResult {
    const hasBounds = Number.isFinite(this.west)
    return {
      objects: this.objects,
      bounds: hasBounds
        ? {
            west: this.west,
            south: this.south,
            east: this.east,
            north: this.north,
            minHeight: this.minHeight,
            maxHeight: this.maxHeight,
          }
        : undefined,
      crsLabel: this.crsLabel,
      typeCounts: { ...this.typeCounts },
      polygonCount: this.polygonCount,
      lods: [...this.lods].sort((a, b) => a - b),
      warnings: [...this.warnings],
    }
  }
}

export const parseCityGml = (
  source: string,
  options: CityGmlParseOptions = {},
): CityGmlParseResult => {
  const builder = new CityGmlBuilder(options)
  builder.addDocument(source, options.onProgress)
  return builder.result()
}
