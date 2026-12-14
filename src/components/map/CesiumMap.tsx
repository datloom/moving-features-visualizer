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

/**
 * The entities to fit the camera to. 3D model entities are left out: while
 * a model is hidden (2D map, models off, file not loaded) Cesium never
 * finishes measuring it, so zoomTo/flyTo would wait forever and the camera
 * would not move. The point entity at the same place is still included.
 */
const cameraTargets = (entities: Iterable<Entity>): Entity[] =>
  [...entities].filter((entity) => !String(entity.id).endsWith('--model'))

/** What was last drawn for a Feature, to skip unchanged ones. */
interface RenderedFeature {
  readonly feature: MovingFeature
  readonly selected: boolean
  readonly windowKey: string
  readonly entityIds: readonly string[]
}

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
  const renderedFeaturesRef = useRef<Map<string, RenderedFeature>>(new Map())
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
    const renderedFeatures = renderedFeaturesRef.current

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
      renderedFeatures.clear()
      // A new viewer starts with its own default camera: fit it again.
      renderedFeatureIdsRef.current = ''
      if (!viewer.isDestroyed()) viewer.destroy()
    }
  }, [])

  const queryActive = useTimeStore((state) => state.queryActive)
  const datasetGeneration = useFeatureStore((state) => state.datasetGeneration)
  const renderedGenerationRef = useRef(datasetGeneration)
  // The window only matters while a Time Query is applied: loading data
  // also moves start/end, which must not rebuild every entity again.
  const windowStart = useTimeStore((state) =>
    state.queryActive ? state.startTime : undefined,
  )
  const windowEnd = useTimeStore((state) =>
    state.queryActive ? state.endTime : undefined,
  )

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    const window =
      queryActive && windowStart !== undefined && windowEnd !== undefined
        ? { start: windowStart, end: windowEnd }
        : undefined
    const windowKey = window ? `${window.start}/${window.end}` : ''
    const featureEntities = featureEntitiesRef.current
    const renderedFeatures = renderedFeaturesRef.current
    const removeEntity = (id: string) => {
      const entity = featureEntities.get(id)
      if (!entity) return
      viewer.entities.remove(entity)
      featureEntities.delete(id)
    }

    const seenFeatureIds = new Set<string>()
    const uniqueFeatures = features.filter((feature) => {
      if (seenFeatureIds.has(feature.id)) return false
      seenFeatureIds.add(feature.id)
      return true
    })

    // Removals and additions go in two separate batches. Cesium drops a
    // remove and an add of the same entity ID made in one suspended batch
    // without telling its visualizers, which then keep drawing the old
    // entity (e.g. the trajectory from before a Time Query).
    const pendingAdds = new Map<string, Entity>()
    viewer.entities.suspendEvents()
    try {
      // A new dataset may reuse Feature IDs with different data: start
      // over instead of keeping entities cached by ID, and zoom to it.
      if (renderedGenerationRef.current !== datasetGeneration) {
        renderedGenerationRef.current = datasetGeneration
        for (const entity of featureEntities.values()) {
          viewer.entities.remove(entity)
        }
        featureEntities.clear()
        renderedFeatures.clear()
        renderedFeatureIdsRef.current = ''
      }

      const hidden = new Set(hiddenFeatureIds)
      const shownFeatureIds = new Set<string>()
      for (const feature of uniqueFeatures) {
        if (hidden.has(feature.id)) continue
        shownFeatureIds.add(feature.id)
        const selected = feature.id === selectedFeatureId
        const rendered = renderedFeatures.get(feature.id)
        // Unchanged Feature, selection and window: its entities are
        // current, so skip building them again.
        if (
          rendered?.feature === feature &&
          rendered.selected === selected &&
          rendered.windowKey === windowKey
        ) {
          continue
        }
        // Selection and the window change how entities with the same ID
        // look (e.g. the clipped trajectory), so replace them all. New
        // data for the same Feature (pagination) only adds entities.
        const restyled =
          rendered !== undefined &&
          (rendered.selected !== selected || rendered.windowKey !== windowKey)
        if (restyled) rendered.entityIds.forEach(removeEntity)
        const entityIds: string[] = []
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
          entityIds.push(id)
          if (!featureEntities.has(id)) pendingAdds.set(id, entity)
        }
        if (rendered && !restyled) {
          const kept = new Set(entityIds)
          for (const id of rendered.entityIds) {
            if (!kept.has(id)) removeEntity(id)
          }
        }
        renderedFeatures.set(feature.id, {
          feature,
          selected,
          windowKey,
          entityIds,
        })
        for (const segment of feature.temporalGeometry.segments) {
          if (segment.type === 'MovingPoint' && segment.model) {
            useModelDisplayStore.getState().checkModel(segment.model.href)
          }
        }
      }
      for (const [featureId, rendered] of renderedFeatures) {
        if (shownFeatureIds.has(featureId)) continue
        rendered.entityIds.forEach(removeEntity)
        renderedFeatures.delete(featureId)
      }
    } finally {
      viewer.entities.resumeEvents()
    }
    if (pendingAdds.size > 0) {
      viewer.entities.suspendEvents()
      try {
        for (const [id, entity] of pendingAdds) {
          featureEntities.set(id, viewer.entities.add(entity))
        }
      } finally {
        viewer.entities.resumeEvents()
      }
    }

    const entities = cameraTargets(featureEntitiesRef.current.values())
    const featureIds = uniqueFeatures.map(({ id }) => id).join('\u0000')
    const featureSetChanged = renderedFeatureIdsRef.current !== featureIds
    renderedFeatureIdsRef.current = featureIds

    if (uniqueFeatures.length > 0) {
      let startTime = Infinity
      let endTime = -Infinity
      for (const feature of uniqueFeatures) {
        const range = getFeatureTimeRange(feature)
        startTime = Math.min(startTime, range.startTime)
        endTime = Math.max(endTime, range.endTime)
      }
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
    const renderedEntities = cameraTargets(featureEntitiesRef.current.values())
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
