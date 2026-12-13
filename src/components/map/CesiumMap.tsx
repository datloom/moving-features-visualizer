import { useEffect, useRef, useState } from 'react'
import {
  Cartesian3,
  type Entity,
  ImageryLayer,
  OpenStreetMapImageryProvider,
  Viewer,
} from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'

import type { MovingFeature } from '../../mfjson/types'
import { useFeatureStore } from '../../store/featureStore'
import {
  isModelReady,
  modelBounds,
  useModelDisplayStore,
} from '../../store/modelDisplayStore'
import { useTimeStore } from '../../store/timeStore'
import {
  getFeatureTimeRange,
  movingFeatureEntityIds,
  movingFeatureToEntities,
  timestampToJulianDate,
} from '../../visualization/cesium/adapters'
import { attachSceneLayers } from '../../visualization/scene-layers/SceneLayerController'

const INITIAL_CAMERA = Cartesian3.fromDegrees(0, 20, 20_000_000)
const OPEN_STREET_MAP_URL = 'https://tile.openstreetmap.org/'
const EMPTY_FEATURES: readonly MovingFeature[] = []
const EMPTY_HIDDEN_FEATURE_IDS: readonly string[] = []
const SCENE_MORPH_DURATION_SECONDS = 0.5
const FOCUS_FLIGHT_DURATION_SECONDS = 1.2

export type MapMode = '2d' | '3d'

export interface CesiumMapProps {
  readonly features?: readonly MovingFeature[]
  /** Features to leave off the map; they still count for the time range. */
  readonly hiddenFeatureIds?: readonly string[]
  readonly selectedFeatureId?: string
  readonly focusRevision?: number
  readonly mapMode?: MapMode
}

export function CesiumMap({
  features = EMPTY_FEATURES,
  hiddenFeatureIds = EMPTY_HIDDEN_FEATURE_IDS,
  selectedFeatureId,
  focusRevision = 0,
  mapMode = '3d',
}: CesiumMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<Viewer | null>(null)
  const featureEntitiesRef = useRef<Map<string, Entity>>(new Map())
  const renderedSelectionRef = useRef<Map<string, boolean>>(new Map())
  const renderedFeatureIdsRef = useRef('')
  const previousMapModeRef = useRef(mapMode)
  // Read every frame by the entities: models only on the 3D map.
  const mapModeRef = useRef(mapMode)
  mapModeRef.current = mapMode
  const handledFocusRevisionRef = useRef(focusRevision)
  const [imageryFailed, setImageryFailed] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const featureEntities = featureEntitiesRef.current
    const renderedSelection = renderedSelectionRef.current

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
      sceneModePicker: false,
      selectionIndicator: false,
      timeline: false,
    })

    viewerRef.current = viewer
    viewer.camera.setView({ destination: INITIAL_CAMERA })
    viewer.clock.currentTime = timestampToJulianDate(
      useTimeStore.getState().currentTime,
    )

    const unsubscribe = useTimeStore.subscribe((state) => {
      viewer.clock.currentTime = timestampToJulianDate(state.currentTime)
    })

    // Cesium only resizes its canvas on `window` resize events by default —
    // toggling a workspace panel changes this container's size without the
    // window itself resizing, so the viewer needs to be told explicitly.
    const resizeObserver = new ResizeObserver(() => {
      if (!viewer.isDestroyed()) viewer.resize()
    })
    resizeObserver.observe(container)

    // 3D Tiles / CityGML layers, picking and moving-feature display options.
    const detachSceneLayers = attachSceneLayers(viewer)

    return () => {
      detachSceneLayers()
      removeImageryErrorListener()
      unsubscribe()
      resizeObserver.disconnect()
      viewerRef.current = null
      featureEntities.clear()
      renderedSelection.clear()
      if (!viewer.isDestroyed()) viewer.destroy()
    }
  }, [])

  const queryActive = useTimeStore((state) => state.queryActive)
  const datasetGeneration = useFeatureStore((state) => state.datasetGeneration)
  const renderedGenerationRef = useRef(datasetGeneration)
  const windowStart = useTimeStore((state) => state.startTime)
  const windowEnd = useTimeStore((state) => state.endTime)

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    const window = queryActive
      ? { start: windowStart, end: windowEnd }
      : undefined

    // A new dataset may reuse Feature IDs with different data: start over
    // instead of keeping entities cached by ID, and zoom to the new data.
    if (renderedGenerationRef.current !== datasetGeneration) {
      renderedGenerationRef.current = datasetGeneration
      for (const entity of featureEntitiesRef.current.values()) {
        viewer.entities.remove(entity)
      }
      featureEntitiesRef.current.clear()
      renderedSelectionRef.current = new Map()
      renderedFeatureIdsRef.current = ''
    }

    const seenFeatureIds = new Set<string>()
    const uniqueFeatures = features.filter((feature) => {
      if (seenFeatureIds.has(feature.id)) return false
      seenFeatureIds.add(feature.id)
      return true
    })
    const hidden = new Set(hiddenFeatureIds)
    const desiredEntityIds = new Set<string>()
    const nextSelection = new Map<string, boolean>()
    for (const feature of uniqueFeatures) {
      if (hidden.has(feature.id)) continue
      const selected = feature.id === selectedFeatureId
      const selectionChanged =
        renderedSelectionRef.current.get(feature.id) !== selected
      const entityIds = movingFeatureEntityIds(feature, { selected, window })
      entityIds.forEach((id) => desiredEntityIds.add(id))
      if (selectionChanged) {
        for (const [id, existing] of featureEntitiesRef.current) {
          if (!id.startsWith(`${feature.id}--geometry--`)) continue
          viewer.entities.remove(existing)
          featureEntitiesRef.current.delete(id)
        }
      }
      for (const entity of movingFeatureToEntities(feature, {
        selected,
        getCurrentTime: () => useTimeStore.getState().currentTime,
        getPlaybackRate: () => useTimeStore.getState().playbackRate,
        window,
        showModel: (model) =>
          mapModeRef.current === '3d' &&
          useModelDisplayStore.getState().showModels &&
          isModelReady(model.href),
        getModelBounds: (model) => modelBounds(model.href),
      })) {
        const id = String(entity.id)
        if (!featureEntitiesRef.current.has(id)) {
          featureEntitiesRef.current.set(id, viewer.entities.add(entity))
        }
      }
      nextSelection.set(feature.id, selected)
      for (const segment of feature.temporalGeometry.segments) {
        if (segment.type === 'MovingPoint' && segment.model) {
          useModelDisplayStore.getState().checkModel(segment.model.href)
        }
      }
    }
    for (const [id, entity] of featureEntitiesRef.current) {
      if (!desiredEntityIds.has(id)) {
        viewer.entities.remove(entity)
        featureEntitiesRef.current.delete(id)
      }
    }
    renderedSelectionRef.current = nextSelection
    const entities = [...featureEntitiesRef.current.values()]
    const featureIds = uniqueFeatures.map(({ id }) => id).join('\u0000')
    const featureSetChanged = renderedFeatureIdsRef.current !== featureIds
    renderedFeatureIdsRef.current = featureIds

    if (uniqueFeatures.length > 0) {
      const ranges = uniqueFeatures.map(getFeatureTimeRange)
      const startTime = Math.min(...ranges.map((range) => range.startTime))
      const endTime = Math.max(...ranges.map((range) => range.endTime))
      useTimeStore.getState().setRange(startTime, endTime)
      // Zoom for a new set of Features, not when one is shown or hidden.
      if (featureSetChanged && entities.length > 0) void viewer.zoomTo(entities)
    }
  }, [
    datasetGeneration,
    features,
    hiddenFeatureIds,
    selectedFeatureId,
    queryActive,
    windowStart,
    windowEnd,
  ])

  useEffect(() => {
    if (previousMapModeRef.current === mapMode) return
    previousMapModeRef.current = mapMode

    const scene = viewerRef.current?.scene
    if (!scene) return
    if (mapMode === '2d') {
      scene.morphTo2D(SCENE_MORPH_DURATION_SECONDS)
    } else {
      scene.morphTo3D(SCENE_MORPH_DURATION_SECONDS)
    }
  }, [mapMode])

  useEffect(() => {
    // Move only for a new focus request (Feature Explorer click, "Fit
    // selected trajectory"), not on every selection change or remount.
    if (focusRevision === handledFocusRevisionRef.current) return
    handledFocusRevisionRef.current = focusRevision
    const viewer = viewerRef.current
    if (!viewer || featureEntitiesRef.current.size === 0) return
    const renderedEntities = [...featureEntitiesRef.current.values()]
    const selectedEntities = selectedFeatureId
      ? renderedEntities.filter((entity) => {
          const entityId = String(entity.id)
          return entityId.startsWith(`${selectedFeatureId}--geometry--`)
        })
      : renderedEntities
    if (selectedEntities.length === 0) return
    void viewer.flyTo(selectedEntities, {
      duration: FOCUS_FLIGHT_DURATION_SECONDS,
    })
  }, [focusRevision, selectedFeatureId])

  return (
    <>
      <div
        aria-label="Moving features map"
        className="cesium-map"
        ref={containerRef}
        role="application"
      />
      {imageryFailed ? (
        <div className="map-imagery-error" role="status">
          OpenStreetMap imagery is temporarily unavailable.
        </div>
      ) : null}
    </>
  )
}
