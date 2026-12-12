import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type Entity,
  ImageryLayer,
  OpenStreetMapImageryProvider,
  SceneMode,
  Viewer,
} from 'cesium'

import { useFeatureStore } from '../../store/featureStore'
import { useTimeStore } from '../../store/timeStore'
import { buildSpaceTimeCesiumEntities } from '../../visualization/space-time/cesiumAdapter'
import {
  DEFAULT_TIME_AXIS_HEIGHT,
  DEFAULT_TIME_TICK_COUNT,
  resolveTemporalExtent,
  resolveTimeAxisScale,
  type TimeAxisScale,
} from '../../visualization/space-time/transform'

const OPEN_STREET_MAP_URL = 'https://tile.openstreetmap.org/'

export interface SpaceTimeMapProps {
  readonly tickCount?: number
  readonly timeAxisHeight?: number
  readonly timeAxisScale?: TimeAxisScale
}

export function SpaceTimeMap({
  tickCount = DEFAULT_TIME_TICK_COUNT,
  timeAxisHeight = DEFAULT_TIME_AXIS_HEIGHT,
  timeAxisScale = 'auto',
}: SpaceTimeMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<Viewer | null>(null)
  const entitiesRef = useRef<readonly Entity[]>([])
  const [imageryFailed, setImageryFailed] = useState(false)
  const features = useFeatureStore((state) => state.features)
  const hiddenFeatureIds = useFeatureStore((state) => state.hiddenFeatureIds)
  // The time axis and its scale cover every Feature; only visible ones are
  // drawn, so showing or hiding one does not rescale the view.
  const visibleFeatures = useMemo(() => {
    if (hiddenFeatureIds.length === 0) return features
    const hidden = new Set(hiddenFeatureIds)
    return features.filter(({ id }) => !hidden.has(id))
  }, [features, hiddenFeatureIds])
  // Visibility the entities were last built for, so a show/hide alone
  // keeps the camera where the user left it.
  const renderedHiddenRef = useRef(hiddenFeatureIds)
  const selectedFeatureId = useFeatureStore((state) => state.selectedFeatureId)
  const startTime = useTimeStore((state) => state.startTime)
  const endTime = useTimeStore((state) => state.endTime)
  const temporalExtent = useMemo(
    () =>
      resolveTemporalExtent(features, {
        minTime: startTime,
        maxTime: endTime,
      }),
    [endTime, features, startTime],
  )
  const hasTemporalExtent = temporalExtent !== undefined
  const effectiveTimeAxisScale = useMemo(
    () =>
      temporalExtent
        ? resolveTimeAxisScale(
            timeAxisScale,
            features,
            temporalExtent,
            timeAxisHeight,
          )
        : 1,
    [features, temporalExtent, timeAxisHeight, timeAxisScale],
  )

  useEffect(() => {
    if (!hasTemporalExtent) return
    const container = containerRef.current
    if (!container) return
    const imageryProvider = new OpenStreetMapImageryProvider({
      url: OPEN_STREET_MAP_URL,
    })
    const removeImageryErrorListener =
      imageryProvider.errorEvent.addEventListener(() => setImageryFailed(true))
    const viewer = new Viewer(container, {
      animation: false,
      baseLayer: new ImageryLayer(imageryProvider),
      baseLayerPicker: false,
      fullscreenButton: false,
      geocoder: false,
      homeButton: false,
      infoBox: false,
      navigationHelpButton: false,
      sceneMode: SceneMode.COLUMBUS_VIEW,
      sceneModePicker: false,
      selectionIndicator: false,
      timeline: false,
    })
    viewerRef.current = viewer

    return () => {
      removeImageryErrorListener()
      viewerRef.current = null
      if (!viewer.isDestroyed()) viewer.destroy()
    }
  }, [hasTemporalExtent])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !temporalExtent) return
    for (const entity of entitiesRef.current) viewer.entities.remove(entity)

    const collection = buildSpaceTimeCesiumEntities(
      visibleFeatures,
      temporalExtent,
      {
        getCurrentTime: () => useTimeStore.getState().currentTime,
        selectedFeatureId,
        tickCount,
        timeAxisHeight,
        timeAxisScale: effectiveTimeAxisScale,
      },
    )
    const entities = collection.entities.map((entity) =>
      viewer.entities.add(entity),
    )
    entitiesRef.current = entities
    const visibilityChanged = renderedHiddenRef.current !== hiddenFeatureIds
    renderedHiddenRef.current = hiddenFeatureIds
    if (entities.length > 0 && !visibilityChanged) void viewer.zoomTo(entities)

    return () => {
      if (!viewer.isDestroyed()) {
        for (const entity of entities) viewer.entities.remove(entity)
      }
      entitiesRef.current = []
    }
  }, [
    effectiveTimeAxisScale,
    hiddenFeatureIds,
    selectedFeatureId,
    temporalExtent,
    tickCount,
    timeAxisHeight,
    visibleFeatures,
  ])

  if (!temporalExtent) {
    return (
      <div className="space-time-empty" role="status">
        Space-Time view requires temporal geometry samples.
      </div>
    )
  }

  return (
    <>
      <div
        aria-label="Space-Time moving features visualization"
        className="cesium-map"
        ref={containerRef}
        role="application"
      />
      <div className="space-time-legend">
        <strong>Space-Time</strong>
        <span>Vertical axis: UTC time</span>
        <span>
          Time scale:{' '}
          {timeAxisScale === 'auto'
            ? `Auto (${effectiveTimeAxisScale}×)`
            : `${effectiveTimeAxisScale}×`}
        </span>
      </div>
      {imageryFailed ? (
        <div className="map-imagery-error" role="status">
          OpenStreetMap imagery is temporarily unavailable.
        </div>
      ) : null}
    </>
  )
}
