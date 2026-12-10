import proj4 from 'proj4'

/**
 * Coordinate reference systems for CityGML input.
 *
 * GML writes coordinates in the axis order of the CRS definition. For EPSG
 * geographic CRSs that is latitude, longitude (+ height); for the Japanese
 * plane rectangular systems it is northing (X), easting (Y). Heights are kept
 * as written (usually orthometric) — the layer's height offset aligns them
 * with the ellipsoid used by the map.
 */

export type AxisOrderOption = 'auto' | 'lat-lon' | 'lon-lat'

export interface CrsOptions {
  /** EPSG code ("6697", "EPSG:6677") or a proj4 definition; overrides srsName. */
  readonly override?: string
  readonly axisOrder?: AxisOrderOption
}

export interface CoordinateTransform {
  readonly label: string
  /** Converts one source tuple (as written in the file) to [lon, lat, height]. */
  toLonLatHeight(a: number, b: number, c: number): [number, number, number]
}

type AxisOrder = 'lat-lon' | 'lon-lat'

interface CrsDefinition {
  readonly label: string
  /** undefined => geographic, no projection needed (datum ≈ WGS 84). */
  readonly proj4?: string
  readonly axis: AxisOrder
  /** Central meridian for transverse Mercator systems, used to detect swapped axes. */
  readonly centralMeridian?: number
}

const GEOGRAPHIC_LAT_FIRST = new Set([
  4326, 4979, 4258, 4937, 4269, 4283, 4167, 4490, 4612, 4019, 6668, 6697,
])

/** Japan Plane Rectangular CS zones I–XIX: [lat_0, lon_0]. */
const JAPAN_ZONE_ORIGINS: readonly (readonly [number, number])[] = [
  [33, 129.5],
  [33, 131],
  [36, 132 + 1 / 6],
  [33, 133.5],
  [36, 134 + 1 / 3],
  [36, 136],
  [36, 137 + 1 / 6],
  [36, 138.5],
  [36, 139 + 5 / 6],
  [40, 140 + 5 / 6],
  [44, 140.25],
  [44, 142.25],
  [44, 144.25],
  [26, 142],
  [26, 127.5],
  [26, 124],
  [26, 131],
  [20, 136],
  [26, 154],
]

const romanZone = (index: number): string =>
  [
    'I',
    'II',
    'III',
    'IV',
    'V',
    'VI',
    'VII',
    'VIII',
    'IX',
    'X',
    'XI',
    'XII',
    'XIII',
    'XIV',
    'XV',
    'XVI',
    'XVII',
    'XVIII',
    'XIX',
  ][index] ?? String(index + 1)

const utm = (
  zone: number,
  south: boolean,
  datum: string,
  label: string,
): CrsDefinition => ({
  label,
  proj4: `+proj=utm +zone=${zone}${south ? ' +south' : ''} ${datum} +units=m +no_defs`,
  axis: 'lon-lat',
  centralMeridian: zone * 6 - 183,
})

export const lookupEpsg = (code: number): CrsDefinition | undefined => {
  if (GEOGRAPHIC_LAT_FIRST.has(code)) {
    return { label: `EPSG:${code}`, axis: 'lat-lon' }
  }
  for (const [first, datum] of [
    [2443, 'JGD2000'],
    [6669, 'JGD2011'],
  ] as const) {
    const zone = code - first
    const origin = JAPAN_ZONE_ORIGINS[zone]
    if (zone >= 0 && origin) {
      return {
        label: `EPSG:${code} (${datum} / Japan Plane Rectangular CS ${romanZone(zone)})`,
        proj4: `+proj=tmerc +lat_0=${origin[0]} +lon_0=${origin[1]} +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs`,
        axis: 'lat-lon', // X = northing first
        centralMeridian: origin[1],
      }
    }
  }
  if (code >= 32601 && code <= 32660)
    return utm(
      code - 32600,
      false,
      '+datum=WGS84',
      `EPSG:${code} (WGS 84 / UTM)`,
    )
  if (code >= 32701 && code <= 32760)
    return utm(
      code - 32700,
      true,
      '+datum=WGS84',
      `EPSG:${code} (WGS 84 / UTM)`,
    )
  if (code >= 25828 && code <= 25838)
    return utm(
      code - 25800,
      false,
      '+ellps=GRS80',
      `EPSG:${code} (ETRS89 / UTM)`,
    )
  if (code >= 26901 && code <= 26923)
    return utm(
      code - 26900,
      false,
      '+datum=NAD83',
      `EPSG:${code} (NAD83 / UTM)`,
    )
  if (code >= 3097 && code <= 3101)
    return utm(
      code - 3046,
      false,
      '+ellps=GRS80',
      `EPSG:${code} (JGD2000 / UTM)`,
    )
  if (code >= 6688 && code <= 6692)
    return utm(
      code - 6637,
      false,
      '+ellps=GRS80',
      `EPSG:${code} (JGD2011 / UTM)`,
    )
  if (code >= 31466 && code <= 31469) {
    const zone = code - 31464
    return {
      label: `EPSG:${code} (DHDN / Gauss-Kruger zone ${zone})`,
      proj4: `+proj=tmerc +lat_0=0 +lon_0=${zone * 3} +k=1 +x_0=${zone * 1_000_000 + 500_000} +y_0=0 +datum=potsdam +units=m +no_defs`,
      axis: 'lat-lon', // EPSG axis order: northing, easting
      centralMeridian: zone * 3,
    }
  }
  if (code === 3857 || code === 900913) {
    return {
      label: `EPSG:${code} (Web Mercator)`,
      proj4:
        '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +no_defs',
      axis: 'lon-lat',
    }
  }
  return undefined
}

/**
 * Extracts the horizontal EPSG code from GML srsName forms such as
 * "EPSG:6697", "urn:ogc:def:crs:EPSG::6697",
 * "urn:ogc:def:crs,crs:EPSG::6677,crs:EPSG::6697" (compound) and
 * "http://www.opengis.net/def/crs/EPSG/0/6697".
 */
export const parseSrsName = (
  srsName: string,
): { readonly epsg?: number; readonly crs84?: boolean } => {
  if (/CRS:?84/i.test(srsName)) return { crs84: true }
  const match = /EPSG(?:\/0\/|:+(?:[\d.]*:)?)(\d+)/i.exec(srsName)
  if (match?.[1]) return { epsg: Number(match[1]) }
  const bare = /^\s*(\d{4,6})\s*$/.exec(srsName)
  if (bare?.[1]) return { epsg: Number(bare[1]) }
  return {}
}

const isProjString = (value: string): boolean =>
  /^\s*\+proj=/.test(value) ||
  /^\s*(PROJCS|GEOGCS|PROJCRS|GEOGCRS)\[/i.test(value)

export class UnsupportedCrsError extends Error {}

const resolveDefinition = (
  srsName: string | undefined,
  override: string | undefined,
): CrsDefinition => {
  const source = override?.trim() || srsName?.trim()
  if (!source) {
    throw new UnsupportedCrsError(
      'The file does not declare a coordinate reference system (srsName). Specify one in the CityGML options.',
    )
  }
  if (isProjString(source)) {
    const geographic = /\+proj=(longlat|latlong)/.test(source)
    return {
      label: geographic ? 'Custom geographic CRS' : 'Custom projected CRS',
      proj4:
        geographic && !/\+(datum|towgs84)/.test(source) ? undefined : source,
      axis: 'lon-lat',
    }
  }
  const parsed = parseSrsName(source)
  if (parsed.crs84) return { label: 'OGC:CRS84', axis: 'lon-lat' }
  if (parsed.epsg !== undefined) {
    const definition = lookupEpsg(parsed.epsg)
    if (definition) return definition
    throw new UnsupportedCrsError(
      `EPSG:${parsed.epsg} is not built in. Provide its proj4 definition in the CityGML options.`,
    )
  }
  throw new UnsupportedCrsError(
    `Unrecognized coordinate reference system "${source}". Provide an EPSG code or proj4 definition in the CityGML options.`,
  )
}

const validLonLat = (lon: number, lat: number): boolean =>
  Number.isFinite(lon) &&
  Number.isFinite(lat) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lon) <= 180

const angularDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

export const createCoordinateTransform = (
  srsName: string | undefined,
  options: CrsOptions = {},
): CoordinateTransform => {
  const definition = resolveDefinition(srsName, options.override)
  const forced = options.axisOrder && options.axisOrder !== 'auto'
  let axis: AxisOrder | undefined = forced ? options.axisOrder : undefined

  const converter = definition.proj4
    ? proj4(definition.proj4, 'WGS84')
    : undefined

  const project = (first: number, second: number): [number, number] => {
    if (!converter) return [first, second] // already lon, lat
    const [lon, lat] = converter.forward([first, second])
    return [lon, lat]
  }

  const convert = (a: number, b: number, order: AxisOrder) =>
    order === 'lat-lon' ? project(b, a) : project(a, b)

  /** Decides the axis order from the first coordinate when not forced. */
  const detectAxis = (a: number, b: number): AxisOrder => {
    const declared = definition.axis
    const other: AxisOrder = declared === 'lat-lon' ? 'lon-lat' : 'lat-lon'
    const [lon1, lat1] = convert(a, b, declared)
    const [lon2, lat2] = convert(a, b, other)
    const declaredValid = validLonLat(lon1, lat1)
    const otherValid = validLonLat(lon2, lat2)
    if (declaredValid !== otherValid) return declaredValid ? declared : other
    if (declaredValid && definition.centralMeridian !== undefined) {
      const d1 = angularDistance(lon1, definition.centralMeridian)
      const d2 = angularDistance(lon2, definition.centralMeridian)
      if (d1 > 12 && d2 <= 12) return other
    }
    return declared
  }

  return {
    label: definition.label,
    toLonLatHeight: (a, b, c) => {
      axis ??= detectAxis(a, b)
      const [lon, lat] = convert(a, b, axis)
      return [lon, lat, Number.isFinite(c) ? c : 0]
    },
  }
}

const WGS84_A = 6378137
const WGS84_E2 = 6.69437999014e-3
const DEG = Math.PI / 180

/** Geodetic (degrees, metres) to Earth-centred Earth-fixed (WGS 84) coordinates. */
export const geodeticToEcef = (
  lon: number,
  lat: number,
  height: number,
  out: Float64Array,
  offset: number,
): void => {
  const phi = lat * DEG
  const lambda = lon * DEG
  const sinPhi = Math.sin(phi)
  const cosPhi = Math.cos(phi)
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinPhi * sinPhi)
  out[offset] = (n + height) * cosPhi * Math.cos(lambda)
  out[offset + 1] = (n + height) * cosPhi * Math.sin(lambda)
  out[offset + 2] = (n * (1 - WGS84_E2) + height) * sinPhi
}
