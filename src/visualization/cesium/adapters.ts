import {
  Cartesian3,
  CallbackPositionProperty,
  CallbackProperty,
  Color,
  Entity,
  JulianDate,
  LinearApproximation,
  PolygonHierarchy,
  SampledPositionProperty,
  TimeInterval,
  TimeIntervalCollection,
} from 'cesium'

import {
  geometryAtTime,
  geometryAtVisualTime,
} from '../../mfjson/geometryAtTime'
import {
  buildMovingLineStringSurfaces,
  buildMovingLineStringTrail,
  buildMovingPointPath,
  movingLineStringTopologyCompatible,
  resolveGeometrySampleTimes,
} from '../../mfjson/geometryTrail'
import {
  buildMovingPolygonBoundaryPaths,
  buildMovingPolygonSurfaces,
  buildMovingPolygonTrail,
  movingPolygonTopologyCompatible,
} from '../../mfjson/movingPolygonTrail'
import type { TemporalWindow } from '../../mfjson/temporalWindow'
import type {
  MovingFeature,
  MovingPointModel,
  PositionSample,
  TemporalGeometry,
  Timestamp,
} from '../../mfjson/types'
import type { Bounds3 } from '../../services/gltfBounds'
import { movingPointModelGraphics } from './movingPointModelGraphics'
import { CURRENT_OBJECT_COLOR, featureColor } from './style'

export const temporalGeometryStyle = {
  point: {
    currentPixelSize: 11,
    selectedPixelSize: 15,
    samplePixelSize: 7,
    selectedSamplePixelSize: 9,
    sampleOpacity: 0.55,
    selectedSampleOpacity: 0.7,
    pathWidth: 2,
    selectedPathWidth: 4,
    pathOpacity: 0.5,
    selectedPathOpacity: 0.75,
  },
  lineString: {
    currentWidth: 4,
    selectedCurrentWidth: 6,
    trailWidth: 1.5,
    selectedTrailWidth: 2,
    currentOpacity: 0.85,
    selectedCurrentOpacity: 1,
    trailOpacity: 0.18,
    selectedTrailOpacity: 0.3,
    surfaceOpacity: 0.08,
    selectedSurfaceOpacity: 0.18,
  },
  polygon: {
    currentFillOpacity: 0.34,
    selectedCurrentFillOpacity: 0.5,
    trailFillOpacity: 0.045,
    selectedTrailFillOpacity: 0.08,
    currentOutlineWidth: 3,
    selectedCurrentOutlineWidth: 5,
    currentOutlineOpacity: 0.9,
    pathWidth: 1.5,
    selectedPathWidth: 2.5,
    pathOpacity: 0.3,
    selectedPathOpacity: 0.52,
    surfaceOpacity: 0.1,
    selectedSurfaceOpacity: 0.22,
  },
} as const

export const timestampToJulianDate = (timestamp: Timestamp): JulianDate => {
  if (!Number.isFinite(timestamp)) {
    throw new RangeError('timestamp must be a finite number.')
  }

  return JulianDate.fromDate(new Date(timestamp))
}

export const coordinateToCartesian3 = (
  coordinate: Pick<PositionSample, 'longitude' | 'latitude' | 'height'>,
): Cartesian3 => {
  const { longitude, latitude, height = 0 } = coordinate

  if (
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(height)
  ) {
    throw new RangeError('coordinate values must be finite numbers.')
  }

  return Cartesian3.fromDegrees(longitude, latitude, height)
}

export const samplesToPositionProperty = (
  samples: readonly PositionSample[],
): SampledPositionProperty => {
  const property = new SampledPositionProperty()
  property.setInterpolationOptions({
    interpolationAlgorithm: LinearApproximation,
    interpolationDegree: 1,
  })

  for (const sample of samples) {
    property.addSample(
      timestampToJulianDate(sample.time),
      coordinateToCartesian3(sample),
    )
  }

  return property
}

export interface FeatureTimeRange {
  readonly startTime: Timestamp
  readonly endTime: Timestamp
}

export const getFeatureTimeRange = (
  feature: MovingFeature,
): FeatureTimeRange => {
  let firstTime: Timestamp | undefined
  let lastTime: Timestamp | undefined
  for (const segment of feature.temporalGeometry.segments) {
    for (const sample of segment.samples) {
      if (firstTime === undefined || sample.time < firstTime)
        firstTime = sample.time
      if (lastTime === undefined || sample.time > lastTime)
        lastTime = sample.time
    }
  }

  if (firstTime === undefined || lastTime === undefined) {
    throw new RangeError('Temporal geometry must contain samples.')
  }

  return { startTime: firstTime, endTime: lastTime }
}

export const movingFeatureToEntity = (feature: MovingFeature): Entity => {
  const entity = movingFeatureToEntities(feature)[0]
  if (!entity) throw new RangeError('Temporal geometry must contain samples.')
  return entity
}

export const geometrySegmentEntityId = (
  featureId: string,
  segment: TemporalGeometry,
  segmentIndex: number,
): string =>
  `${featureId}--geometry--${segment.id ? encodeURIComponent(segment.id) : segmentIndex + 1}`

export const geometrySegmentTrajectoryEntityId = (
  featureId: string,
  segment: TemporalGeometry,
  segmentIndex: number,
): string =>
  `${geometrySegmentEntityId(featureId, segment, segmentIndex)}--trajectory`

/** The glTF model drawn for a MovingPoint with an MF-JSON `base`. */
export const geometrySegmentModelEntityId = (
  featureId: string,
  segment: TemporalGeometry,
  segmentIndex: number,
): string =>
  `${geometrySegmentEntityId(featureId, segment, segmentIndex)}--model`

export const geometrySegmentPositionEntityId = (
  featureId: string,
  segment: TemporalGeometry,
  segmentIndex: number,
): string =>
  `${geometrySegmentEntityId(featureId, segment, segmentIndex)}--position`

export const geometrySegmentTrailEntityId = (
  featureId: string,
  segment: TemporalGeometry,
  segmentIndex: number,
  timestamp: Timestamp,
): string =>
  `${geometrySegmentEntityId(featureId, segment, segmentIndex)}--trail--${timestamp}`

export const geometrySegmentOutlineEntityId = (
  featureId: string,
  segment: TemporalGeometry,
  segmentIndex: number,
  ringIndex: number,
): string =>
  `${geometrySegmentEntityId(featureId, segment, segmentIndex)}--outline--${ringIndex}`

export const geometrySegmentBoundaryPathEntityId = (
  featureId: string,
  segment: TemporalGeometry,
  segmentIndex: number,
  ringIndex: number,
  vertexIndex: number,
): string =>
  `${geometrySegmentEntityId(featureId, segment, segmentIndex)}--boundary-path--${ringIndex}--${vertexIndex}`

/** Identifies one swept-surface quad connecting consecutive evaluated slices. */
export const geometrySegmentSurfaceEntityId = (
  featureId: string,
  segment: TemporalGeometry,
  segmentIndex: number,
  startTime: Timestamp,
  edgeIndex: number,
  ringIndex?: number,
): string =>
  `${geometrySegmentEntityId(featureId, segment, segmentIndex)}--surface--${
    ringIndex === undefined ? '' : `${ringIndex}--`
  }${startTime}--${edgeIndex}`

const ringsToPolygonHierarchy = (
  rings: readonly (readonly Pick<
    PositionSample,
    'longitude' | 'latitude' | 'height'
  >[])[],
): PolygonHierarchy | undefined => {
  const outer = rings[0]
  if (!outer) return undefined
  return new PolygonHierarchy(
    outer.map(coordinateToCartesian3),
    rings
      .slice(1)
      .map((hole) => new PolygonHierarchy(hole.map(coordinateToCartesian3))),
  )
}

export const movingFeatureEntityIds = (
  feature: MovingFeature,
  options: {
    readonly selected?: boolean
    readonly window?: TemporalWindow
  } = {},
): readonly string[] => {
  const { window } = options
  return feature.temporalGeometry.segments.flatMap((segment, index) => {
    if (segment.type === 'MovingPoint') {
      return [
        geometrySegmentEntityId(feature.id, segment, index),
        ...(segment.model
          ? [geometrySegmentModelEntityId(feature.id, segment, index)]
          : []),
        ...(segment.interpolation === 'Discrete' ||
        segment.interpolation === 'Step'
          ? resolveGeometrySampleTimes(segment, window).map((time) =>
              geometrySegmentTrailEntityId(feature.id, segment, index, time),
            )
          : [geometrySegmentTrajectoryEntityId(feature.id, segment, index)]),
      ]
    }
    if (segment.type === 'MovingLineString') {
      return [
        geometrySegmentEntityId(feature.id, segment, index),
        ...resolveGeometrySampleTimes(segment, window).map((time) =>
          geometrySegmentTrailEntityId(feature.id, segment, index, time),
        ),
        ...buildMovingLineStringSurfaces(segment, window).map((quad) =>
          geometrySegmentSurfaceEntityId(
            feature.id,
            segment,
            index,
            quad.startTime,
            quad.edgeIndex,
          ),
        ),
      ]
    }
    if (segment.type === 'MovingPolygon') {
      return [
        geometrySegmentEntityId(feature.id, segment, index),
        ...segment.samples[0]!.rings.map((_, ringIndex) =>
          geometrySegmentOutlineEntityId(feature.id, segment, index, ringIndex),
        ),
        ...buildMovingPolygonTrail(segment, { window }).map(({ time }) =>
          geometrySegmentTrailEntityId(feature.id, segment, index, time),
        ),
        ...buildMovingPolygonBoundaryPaths(segment, { window }).map(
          ({ ringIndex, vertexIndex }) =>
            geometrySegmentBoundaryPathEntityId(
              feature.id,
              segment,
              index,
              ringIndex,
              vertexIndex,
            ),
        ),
        ...buildMovingPolygonSurfaces(segment, { window }).map((quad) =>
          geometrySegmentSurfaceEntityId(
            feature.id,
            segment,
            index,
            quad.startTime,
            quad.edgeIndex,
            quad.ringIndex,
          ),
        ),
      ]
    }
    return [geometrySegmentEntityId(feature.id, segment, index)]
  })
}

export const movingFeatureToEntities = (
  feature: MovingFeature,
  options: {
    readonly selected?: boolean
    readonly getCurrentTime?: () => Timestamp
    /** Current playback rate, used only to widen the Discrete visual-visibility window (see `discreteVisualWindow.ts`). */
    readonly getPlaybackRate?: () => number
    readonly window?: TemporalWindow
    /**
     * Whether a MovingPoint's 3D model (MF-JSON `base`) is drawn in place of
     * its point right now. Read every frame; without it points are drawn.
     */
    readonly showModel?: (model: MovingPointModel) => boolean
    /** The glTF bounding box of a model, once it is known. */
    readonly getModelBounds?: (model: MovingPointModel) => Bounds3 | undefined
  } = {},
): readonly Entity[] =>
  feature.temporalGeometry.segments.flatMap(
    (segment, index): readonly Entity[] => {
      const samples = segment.samples
      const first = samples[0]
      const last = samples.at(-1)
      if (!first || !last) {
        throw new RangeError('Temporal geometry must contain samples.')
      }
      const startTime = first.time
      const endTime = last.time
      const { window } = options
      const trailColor = featureColor(options.selected === true)
      const availability = new TimeIntervalCollection([
        new TimeInterval({
          start: timestampToJulianDate(startTime),
          stop: timestampToJulianDate(endTime),
        }),
      ])

      if (segment.type === 'MovingLineString') {
        const getCurrentTime = options.getCurrentTime ?? (() => startTime)
        const getPlaybackRate = options.getPlaybackRate ?? (() => 1)
        const trail = buildMovingLineStringTrail(segment, window)
        const topologyCompatible = movingLineStringTopologyCompatible(segment)
        return [
          new Entity({
            id: geometrySegmentEntityId(feature.id, segment, index),
            name: feature.id,
            availability,
            polyline: {
              positions: new CallbackProperty(() => {
                if (!topologyCompatible) return undefined
                const evaluated = geometryAtVisualTime(
                  segment,
                  getCurrentTime(),
                  getPlaybackRate(),
                )
                return evaluated?.type === 'MovingLineString'
                  ? evaluated.positions.map(coordinateToCartesian3)
                  : undefined
              }, false),
              material: CURRENT_OBJECT_COLOR.withAlpha(
                options.selected
                  ? temporalGeometryStyle.lineString.selectedCurrentOpacity
                  : temporalGeometryStyle.lineString.currentOpacity,
              ),
              width: options.selected
                ? temporalGeometryStyle.lineString.selectedCurrentWidth
                : temporalGeometryStyle.lineString.currentWidth,
            },
          }),
          ...trail.map(
            (snapshot) =>
              new Entity({
                id: geometrySegmentTrailEntityId(
                  feature.id,
                  segment,
                  index,
                  snapshot.time,
                ),
                name: feature.id,
                polyline: {
                  positions: snapshot.positions.map(coordinateToCartesian3),
                  material: trailColor.withAlpha(
                    options.selected
                      ? temporalGeometryStyle.lineString.selectedTrailOpacity
                      : temporalGeometryStyle.lineString.trailOpacity,
                  ),
                  width: options.selected
                    ? temporalGeometryStyle.lineString.selectedTrailWidth
                    : temporalGeometryStyle.lineString.trailWidth,
                },
              }),
          ),
          ...buildMovingLineStringSurfaces(segment, window).map(
            (quad) =>
              new Entity({
                id: geometrySegmentSurfaceEntityId(
                  feature.id,
                  segment,
                  index,
                  quad.startTime,
                  quad.edgeIndex,
                ),
                name: feature.id,
                polygon: {
                  hierarchy: new PolygonHierarchy(
                    quad.positions.map(coordinateToCartesian3),
                  ),
                  material: trailColor.withAlpha(
                    options.selected
                      ? temporalGeometryStyle.lineString.selectedSurfaceOpacity
                      : temporalGeometryStyle.lineString.surfaceOpacity,
                  ),
                  outline: false,
                  perPositionHeight: true,
                },
              }),
          ),
        ]
      }

      if (segment.type === 'MovingPolygon') {
        const getCurrentTime = options.getCurrentTime ?? (() => startTime)
        const getPlaybackRate = options.getPlaybackRate ?? (() => 1)
        const trail = buildMovingPolygonTrail(segment, { window })
        const boundaryPaths = buildMovingPolygonBoundaryPaths(segment, {
          window,
        })
        const topologyCompatible = movingPolygonTopologyCompatible(segment)
        const polygonFirst = segment.samples[0]!
        return [
          new Entity({
            id: geometrySegmentEntityId(feature.id, segment, index),
            name: feature.id,
            availability,
            polygon: {
              hierarchy: new CallbackProperty(() => {
                if (!topologyCompatible) return undefined
                const evaluated = geometryAtVisualTime(
                  segment,
                  getCurrentTime(),
                  getPlaybackRate(),
                )
                return evaluated?.type === 'MovingPolygon'
                  ? ringsToPolygonHierarchy(evaluated.rings)
                  : undefined
              }, false),
              material: CURRENT_OBJECT_COLOR.withAlpha(
                options.selected
                  ? temporalGeometryStyle.polygon.selectedCurrentFillOpacity
                  : temporalGeometryStyle.polygon.currentFillOpacity,
              ),
              outline: false,
              perPositionHeight: true,
            },
          }),
          ...polygonFirst.rings.map(
            (_, ringIndex) =>
              new Entity({
                id: geometrySegmentOutlineEntityId(
                  feature.id,
                  segment,
                  index,
                  ringIndex,
                ),
                name: feature.id,
                availability,
                polyline: {
                  positions: new CallbackProperty(() => {
                    if (!topologyCompatible) return undefined
                    const evaluated = geometryAtVisualTime(
                      segment,
                      getCurrentTime(),
                      getPlaybackRate(),
                    )
                    return evaluated?.type === 'MovingPolygon'
                      ? evaluated.rings[ringIndex]?.map(coordinateToCartesian3)
                      : undefined
                  }, false),
                  material: CURRENT_OBJECT_COLOR.withAlpha(
                    temporalGeometryStyle.polygon.currentOutlineOpacity,
                  ),
                  width: options.selected
                    ? temporalGeometryStyle.polygon.selectedCurrentOutlineWidth
                    : temporalGeometryStyle.polygon.currentOutlineWidth,
                },
              }),
          ),
          ...trail.map(
            (snapshot) =>
              new Entity({
                id: geometrySegmentTrailEntityId(
                  feature.id,
                  segment,
                  index,
                  snapshot.time,
                ),
                name: feature.id,
                polygon: {
                  hierarchy: ringsToPolygonHierarchy(snapshot.rings),
                  material: trailColor.withAlpha(
                    options.selected
                      ? temporalGeometryStyle.polygon.selectedTrailFillOpacity
                      : temporalGeometryStyle.polygon.trailFillOpacity,
                  ),
                  outline: false,
                  perPositionHeight: true,
                },
              }),
          ),
          ...boundaryPaths.map(
            (path) =>
              new Entity({
                id: geometrySegmentBoundaryPathEntityId(
                  feature.id,
                  segment,
                  index,
                  path.ringIndex,
                  path.vertexIndex,
                ),
                name: feature.id,
                polyline: {
                  positions: path.positions.map(coordinateToCartesian3),
                  material: trailColor.withAlpha(
                    options.selected
                      ? temporalGeometryStyle.polygon.selectedPathOpacity
                      : temporalGeometryStyle.polygon.pathOpacity,
                  ),
                  width: options.selected
                    ? temporalGeometryStyle.polygon.selectedPathWidth
                    : temporalGeometryStyle.polygon.pathWidth,
                },
              }),
          ),
          ...buildMovingPolygonSurfaces(segment, { window }).map(
            (quad) =>
              new Entity({
                id: geometrySegmentSurfaceEntityId(
                  feature.id,
                  segment,
                  index,
                  quad.startTime,
                  quad.edgeIndex,
                  quad.ringIndex,
                ),
                name: feature.id,
                polygon: {
                  hierarchy: new PolygonHierarchy(
                    quad.positions.map(coordinateToCartesian3),
                  ),
                  material: trailColor.withAlpha(
                    options.selected
                      ? temporalGeometryStyle.polygon.selectedSurfaceOpacity
                      : temporalGeometryStyle.polygon.surfaceOpacity,
                  ),
                  outline: false,
                  perPositionHeight: true,
                },
              }),
          ),
        ]
      }

      const positionAt = (time: Timestamp) => {
        const evaluated = geometryAtVisualTime(
          segment,
          time,
          options.getPlaybackRate?.() ?? 1,
        )
        return evaluated?.type === 'MovingPoint'
          ? coordinateToCartesian3(evaluated.position)
          : undefined
      }
      const motionCurvePosition = new CallbackPositionProperty(
        (time) =>
          time ? positionAt(JulianDate.toDate(time).getTime()) : undefined,
        false,
      )
      const { model } = segment
      const modelGraphics = model
        ? movingPointModelGraphics({
            segment,
            model,
            selected: options.selected === true,
            selectedColor: CURRENT_OBJECT_COLOR,
            isShown: () => options.showModel?.(model) ?? false,
            getBounds: () => options.getModelBounds?.(model),
            positionAt,
            toPosition: coordinateToCartesian3,
          })
        : undefined

      return [
        new Entity({
          id: geometrySegmentEntityId(feature.id, segment, index),
          name: feature.id,
          availability,
          position: motionCurvePosition,
          point: {
            ...(modelGraphics
              ? {
                  distanceDisplayCondition:
                    modelGraphics.pointDistanceDisplayCondition,
                }
              : {}),
            color: CURRENT_OBJECT_COLOR,
            outlineColor: Color.fromCssColorString('#071b1c'),
            outlineWidth: options.selected ? 4 : 3,
            pixelSize: options.selected
              ? temporalGeometryStyle.point.selectedPixelSize
              : temporalGeometryStyle.point.currentPixelSize,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        }),
        ...(modelGraphics
          ? [
              new Entity({
                id: geometrySegmentModelEntityId(feature.id, segment, index),
                name: feature.id,
                availability,
                ...modelGraphics.entity,
              }),
            ]
          : []),
        ...(segment.interpolation === 'Discrete' ||
        segment.interpolation === 'Step'
          ? resolveGeometrySampleTimes(segment, window).flatMap((time) => {
              const evaluated = geometryAtTime(segment, time)
              if (evaluated?.type !== 'MovingPoint') return []
              return [
                new Entity({
                  id: geometrySegmentTrailEntityId(
                    feature.id,
                    segment,
                    index,
                    time,
                  ),
                  name: feature.id,
                  position: coordinateToCartesian3(evaluated.position),
                  point: {
                    color: trailColor.withAlpha(
                      options.selected
                        ? temporalGeometryStyle.point.selectedSampleOpacity
                        : temporalGeometryStyle.point.sampleOpacity,
                    ),
                    outlineColor: Color.fromCssColorString('#071b1c'),
                    outlineWidth: 2,
                    pixelSize: options.selected
                      ? temporalGeometryStyle.point.selectedSamplePixelSize
                      : temporalGeometryStyle.point.samplePixelSize,
                    disableDepthTestDistance: Number.POSITIVE_INFINITY,
                  },
                }),
              ]
            })
          : [
              new Entity({
                id: geometrySegmentTrajectoryEntityId(
                  feature.id,
                  segment,
                  index,
                ),
                name: feature.id,
                polyline: {
                  positions: buildMovingPointPath(segment, window).map(
                    coordinateToCartesian3,
                  ),
                  material: trailColor.withAlpha(
                    options.selected
                      ? temporalGeometryStyle.point.selectedPathOpacity
                      : temporalGeometryStyle.point.pathOpacity,
                  ),
                  width: options.selected
                    ? temporalGeometryStyle.point.selectedPathWidth
                    : temporalGeometryStyle.point.pathWidth,
                },
              }),
            ]),
      ]
    },
  )
