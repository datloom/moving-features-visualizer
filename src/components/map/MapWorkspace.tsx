import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

import type { MovingFeature } from '../../mfjson/types'
import { useFeatureStore } from '../../store/featureStore'
import { useModelDisplayStore } from '../../store/modelDisplayStore'
import { useSceneLayerStore } from '../../store/sceneLayerStore'
import {
  TIME_AXIS_SCALE_VALUES,
  type TimeAxisScale,
} from '../../visualization/space-time/transform'
import { SelectedFeatureInfo } from '../feature/SelectedFeatureInfo'
import { ScenePickInfo } from '../scene/ScenePickInfo'
import {
  SCENE_LAYERS_PANEL_ID,
  SceneLayersPanel,
} from '../scene/SceneLayersPanel'
import { Icon } from '../ui/Icon'
import { CesiumMap, type MapMode } from './CesiumMap'
import { SpaceTimeMap } from './SpaceTimeMap'

type VisualizationMode = 'map' | 'space-time'

export function MapWorkspace({
  feature,
  features,
  showFeatureExplorer,
  onToggleFeatureExplorer,
  showTemporalProperties,
  onToggleTemporalProperties,
  selectedFeatureRef,
}: {
  readonly feature: MovingFeature
  readonly features: readonly MovingFeature[]
  readonly showFeatureExplorer: boolean
  readonly onToggleFeatureExplorer: () => void
  readonly showTemporalProperties: boolean
  readonly onToggleTemporalProperties: () => void
  /** Forwarded to SelectedFeatureInfo so the floating Image viewer can anchor below its actual rendered bounds. */
  readonly selectedFeatureRef: RefObject<HTMLElement | null>
}) {
  const focusRevision = useFeatureStore((state) => state.focusRevision)
  const hiddenFeatureIds = useFeatureStore((state) => state.hiddenFeatureIds)
  const [mapMode, setMapMode] = useState<MapMode>('3d')
  const [visualizationMode, setVisualizationMode] =
    useState<VisualizationMode>('map')
  const [timeAxisScale, setTimeAxisScale] = useState<TimeAxisScale>('auto')
  const [sceneLayersOpen, setSceneLayersOpen] = useState(false)
  const showModels = useModelDisplayStore((state) => state.showModels)
  const hasModels = features.some((candidate) =>
    candidate.temporalGeometry.segments.some(
      (segment) => segment.type === 'MovingPoint' && segment.model,
    ),
  )
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [toolbarWidth, setToolbarWidth] = useState<number>()
  const visibleSceneLayerCount = useSceneLayerStore(
    (state) =>
      state.layers.filter(
        (layer) => layer.visible && layer.status.state !== 'error',
      ).length,
  )

  // The scene layers panel opens to the left of the toolbar, whose width
  // depends on its widest control.
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    if (!sceneLayersOpen || !toolbar) return
    const measure = () => setToolbarWidth(toolbar.offsetWidth || undefined)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(toolbar)
    return () => observer.disconnect()
  }, [sceneLayersOpen])
  return (
    <section aria-label="Primary map workspace" className="map-workspace">
      {visualizationMode === 'map' ? (
        <CesiumMap
          features={features}
          focusRevision={focusRevision}
          hiddenFeatureIds={hiddenFeatureIds}
          mapMode={mapMode}
          selectedFeatureId={feature.id}
        />
      ) : (
        <SpaceTimeMap timeAxisScale={timeAxisScale} />
      )}
      <SelectedFeatureInfo feature={feature} ref={selectedFeatureRef} />
      <div className="map-toolbar" ref={toolbarRef}>
        <div
          aria-label="Visualization"
          className="visualization-mode-control"
          role="group"
        >
          {(['map', 'space-time'] as const).map((mode) => (
            <button
              aria-pressed={visualizationMode === mode}
              className={visualizationMode === mode ? 'is-active' : ''}
              key={mode}
              onClick={() => setVisualizationMode(mode)}
              type="button"
            >
              {mode === 'map' ? 'Map' : 'Space-Time'}
            </button>
          ))}
        </div>
        <div aria-label="Workspace panels" className="panel-visibility-control" role="group">
          <button
            aria-label={
              showFeatureExplorer ? 'Hide Feature Explorer' : 'Show Feature Explorer'
            }
            aria-pressed={showFeatureExplorer}
            className={`map-tool-button ${showFeatureExplorer ? 'is-active' : ''}`}
            onClick={onToggleFeatureExplorer}
            title={
              showFeatureExplorer ? 'Hide Feature Explorer' : 'Show Feature Explorer'
            }
            type="button"
          >
            <Icon name="menu" />
          </button>
          <button
            aria-label={
              showTemporalProperties
                ? 'Hide Temporal Properties'
                : 'Show Temporal Properties'
            }
            aria-pressed={showTemporalProperties}
            className={`map-tool-button ${showTemporalProperties ? 'is-active' : ''}`}
            onClick={onToggleTemporalProperties}
            title={
              showTemporalProperties
                ? 'Hide Temporal Properties'
                : 'Show Temporal Properties'
            }
            type="button"
          >
            <Icon name="activity" />
          </button>
        </div>
        {visualizationMode === 'map' ? (
          <>
            <button
              aria-label="Fit selected trajectory"
              className="map-tool-button"
              onClick={() => useFeatureStore.getState().requestFeatureFocus()}
              title="Fit selected trajectory"
              type="button"
            >
              <Icon name="crosshair" />
            </button>
            <button
              aria-controls={sceneLayersOpen ? SCENE_LAYERS_PANEL_ID : undefined}
              aria-expanded={sceneLayersOpen}
              aria-label="Scene layers"
              className={`map-tool-button ${sceneLayersOpen ? 'is-active' : ''}`}
              onClick={() => setSceneLayersOpen((open) => !open)}
              title="Scene layers (3D Tiles, CityGML)"
              type="button"
            >
              <Icon name="layers" />
              {visibleSceneLayerCount > 0 ? (
                <span aria-hidden="true" className="map-tool-badge">
                  {visibleSceneLayerCount}
                </span>
              ) : null}
            </button>
            {hasModels ? (
              <button
                aria-label="3D models"
                aria-pressed={showModels}
                className={`map-tool-button ${showModels && mapMode === '3d' ? 'is-active' : ''}`}
                disabled={mapMode === '2d'}
                onClick={() =>
                  useModelDisplayStore.getState().setShowModels(!showModels)
                }
                title={
                  mapMode === '2d'
                    ? '3D models are shown on the 3D map'
                    : showModels
                      ? 'Show points instead of 3D models'
                      : 'Show 3D models'
                }
                type="button"
              >
                <Icon name="cube" />
              </button>
            ) : null}
            <div
              aria-label="Map mode"
              className="map-mode-control"
              role="group"
            >
              {(['2d', '3d'] as const).map((mode) => (
                <button
                  aria-pressed={mapMode === mode}
                  className={mapMode === mode ? 'is-active' : ''}
                  key={mode}
                  onClick={() => setMapMode(mode)}
                  type="button"
                >
                  {mode.toUpperCase()}
                </button>
              ))}
            </div>
          </>
        ) : (
          <label className="time-axis-scale-control">
            <span>Time Axis Scale</span>
            <select
              aria-label="Time Axis Scale"
              onChange={(event) => {
                const value = event.currentTarget.value
                const manualScale = TIME_AXIS_SCALE_VALUES.find(
                  (scale) => String(scale) === value,
                )
                setTimeAxisScale(manualScale ?? 'auto')
              }}
              value={timeAxisScale}
            >
              <option value="auto">Auto</option>
              {TIME_AXIS_SCALE_VALUES.map((scale) => (
                <option key={scale} value={scale}>
                  {scale}×
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {visualizationMode === 'map' && sceneLayersOpen ? (
        <SceneLayersPanel
          onClose={() => setSceneLayersOpen(false)}
          toolbarWidth={toolbarWidth}
        />
      ) : null}
      {visualizationMode === 'map' ? <ScenePickInfo /> : null}
      <div className="map-attribution">
        {visualizationMode === 'map'
          ? `${mapMode.toUpperCase()} map · WGS 84${
              visibleSceneLayerCount > 0
                ? ` · ${visibleSceneLayerCount} scene ${visibleSceneLayerCount === 1 ? 'layer' : 'layers'}`
                : ''
            }`
          : 'Columbus View · time-height axis'}
      </div>
    </section>
  )
}
