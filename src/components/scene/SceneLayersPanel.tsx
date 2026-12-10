import { useState } from 'react'

import { removeSceneLayer } from '../../services/scene-layers/sceneLayerLoader'
import { useFeatureStore } from '../../store/featureStore'
import {
  MAX_HEIGHT_OFFSET,
  useSceneLayerStore,
  type SceneLayer,
} from '../../store/sceneLayerStore'
import { Icon } from '../ui/Icon'
import { AddSceneLayerDialog } from './AddSceneLayerDialog'

export const SCENE_LAYERS_PANEL_ID = 'scene-layers-panel'

const KIND_LABELS: Readonly<Record<SceneLayer['kind'], string>> = {
  '3d-tiles': '3D Tiles',
  citygml: 'CityGML',
}

function VisibilityToggle({
  label,
  visible,
  onChange,
}: {
  readonly label: string
  readonly visible: boolean
  readonly onChange: (visible: boolean) => void
}) {
  return (
    <button
      aria-label={visible ? `Hide ${label}` : `Show ${label}`}
      aria-pressed={visible}
      className={`scene-layer-icon-button ${visible ? 'is-on' : ''}`}
      onClick={() => onChange(!visible)}
      title={visible ? 'Hide layer' : 'Show layer'}
      type="button"
    >
      <Icon name={visible ? 'eye' : 'eyeOff'} size={15} />
    </button>
  )
}

function LayerStatus({ layer }: { readonly layer: SceneLayer }) {
  const { status } = layer
  if (status.state === 'loading') {
    return (
      <small className="scene-layer-status is-loading" role="status">
        <span className="loading-spinner" />
        {status.message}
        {status.progress !== undefined
          ? ` ${Math.round(status.progress * 100)}%`
          : ''}
      </small>
    )
  }
  if (status.state === 'error') {
    return (
      <small
        className="scene-layer-status is-error"
        role="alert"
        title={status.message}
      >
        <Icon name="alert" size={12} />
        {status.message}
      </small>
    )
  }
  return layer.summary ? (
    <small className="scene-layer-status" title={layer.summary}>
      {layer.summary}
    </small>
  ) : null
}

function LayerSettings({ layer }: { readonly layer: SceneLayer }) {
  const store = useSceneLayerStore.getState()
  const [offsetDraft, setOffsetDraft] = useState(String(layer.heightOffset))
  const [lastOffset, setLastOffset] = useState(layer.heightOffset)
  if (lastOffset !== layer.heightOffset) {
    // Follow external changes (reset, clamping) without disturbing a draft
    // such as "3." that already equals the stored value.
    setLastOffset(layer.heightOffset)
    if (Number(offsetDraft) !== layer.heightOffset) {
      setOffsetDraft(String(layer.heightOffset))
    }
  }
  const commitOffset = (value: string) => {
    const parsed = Number(value)
    if (value.trim() !== '' && Number.isFinite(parsed)) {
      store.setLayerHeightOffset(layer.id, parsed)
    } else {
      setOffsetDraft(String(layer.heightOffset))
    }
  }
  const opacityPercent = Math.round(layer.opacity * 100)

  return (
    <div
      className="scene-layer-settings"
      id={`scene-layer-settings-${layer.id}`}
    >
      <label className="scene-layer-setting">
        <span>Opacity</span>
        <input
          aria-label={`Opacity of ${layer.name}`}
          max={100}
          min={0}
          onChange={(event) =>
            store.setLayerOpacity(
              layer.id,
              Number(event.currentTarget.value) / 100,
            )
          }
          step={5}
          type="range"
          value={opacityPercent}
        />
        <output>{opacityPercent}%</output>
      </label>
      <label className="scene-layer-setting">
        <span>Height offset</span>
        <span className="scene-layer-offset">
          <input
            aria-label={`Height offset of ${layer.name} in metres`}
            inputMode="decimal"
            max={MAX_HEIGHT_OFFSET}
            min={-MAX_HEIGHT_OFFSET}
            onBlur={(event) => commitOffset(event.currentTarget.value)}
            onChange={(event) => {
              const value = event.currentTarget.value
              setOffsetDraft(value)
              const parsed = Number(value)
              if (value.trim() !== '' && Number.isFinite(parsed)) {
                store.setLayerHeightOffset(layer.id, parsed)
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitOffset(event.currentTarget.value)
            }}
            step={0.5}
            type="number"
            value={offsetDraft}
          />
          <span aria-hidden="true">m</span>
          <button
            disabled={layer.heightOffset === 0}
            onClick={() => store.setLayerHeightOffset(layer.id, 0)}
            type="button"
          >
            Reset
          </button>
        </span>
      </label>
      {layer.kind === 'citygml' ? (
        <small className="scene-layer-hint">
          CityGML heights are usually above sea level. In Japan (PLATEAU), an
          offset of about +35 to +40 m aligns them with the WGS 84 ellipsoid.
        </small>
      ) : null}
      {layer.warnings?.map((warning) => (
        <small className="scene-layer-hint is-warning" key={warning}>
          {warning}
        </small>
      ))}
    </div>
  )
}

function SceneLayerRow({ layer }: { readonly layer: SceneLayer }) {
  const [expanded, setExpanded] = useState(false)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const store = useSceneLayerStore.getState()
  const ready = layer.status.state === 'ready'

  return (
    <li
      className={`scene-layer-row ${layer.visible ? '' : 'is-hidden'} ${layer.status.state === 'error' ? 'has-error' : ''}`}
    >
      <div className="scene-layer-main">
        <VisibilityToggle
          label={layer.name}
          onChange={(visible) => store.setLayerVisible(layer.id, visible)}
          visible={layer.visible}
        />
        <div className="scene-layer-copy">
          <span className="scene-layer-title">
            <span className="scene-layer-kind">{KIND_LABELS[layer.kind]}</span>
            <strong title={layer.name}>{layer.name}</strong>
          </span>
          <LayerStatus layer={layer} />
        </div>
        <div className="scene-layer-actions">
          <button
            aria-label={`Zoom to ${layer.name}`}
            className="scene-layer-icon-button"
            disabled={!ready}
            onClick={() => store.requestFocus(layer.id)}
            title="Zoom to layer"
            type="button"
          >
            <Icon name="crosshair" size={15} />
          </button>
          <button
            aria-controls={`scene-layer-settings-${layer.id}`}
            aria-expanded={expanded}
            aria-label={`Settings for ${layer.name}`}
            className={`scene-layer-icon-button ${expanded ? 'is-on' : ''}`}
            onClick={() => setExpanded((value) => !value)}
            title="Layer settings"
            type="button"
          >
            <Icon name="sliders" size={15} />
          </button>
          <button
            aria-label={`Remove ${layer.name}`}
            className="scene-layer-icon-button is-danger"
            onClick={() => setConfirmingRemove(true)}
            title="Remove layer"
            type="button"
          >
            <Icon name="trash" size={15} />
          </button>
        </div>
      </div>
      {confirmingRemove ? (
        <div
          className="scene-layer-confirm"
          role="group"
          aria-label="Confirm removal"
        >
          <span>
            Remove this layer?
            {layer.origin === 'local' ? ' Uploaded files are discarded.' : ''}
          </span>
          <button onClick={() => setConfirmingRemove(false)} type="button">
            Cancel
          </button>
          <button
            className="is-danger"
            onClick={() => removeSceneLayer(layer.id)}
            type="button"
          >
            Remove
          </button>
        </div>
      ) : null}
      {expanded ? <LayerSettings layer={layer} /> : null}
    </li>
  )
}

const MAP_EDGE_GAP = 14
const TOOLBAR_GAP = 8

export function SceneLayersPanel({
  onClose,
  toolbarWidth,
}: {
  readonly onClose: () => void
  /** Measured width of the map toolbar; the panel opens to its left. */
  readonly toolbarWidth?: number
}) {
  const layers = useSceneLayerStore((state) => state.layers)
  const movingFeaturesVisible = useSceneLayerStore(
    (state) => state.movingFeaturesVisible,
  )
  const movingFeaturesOnTop = useSceneLayerStore(
    (state) => state.movingFeaturesOnTop,
  )
  const featureCount = useFeatureStore((state) => state.features.length)
  const [addOpen, setAddOpen] = useState(false)
  const store = useSceneLayerStore.getState()

  return (
    <section
      aria-label="Scene layers"
      className="scene-layers-panel"
      id={SCENE_LAYERS_PANEL_ID}
      style={
        toolbarWidth
          ? { right: MAP_EDGE_GAP + toolbarWidth + TOOLBAR_GAP }
          : undefined
      }
    >
      <header className="scene-layers-header">
        <div>
          <span className="selection-kicker">
            <span />
            Scene Layers
          </span>
          <small>
            {layers.length} 3D {layers.length === 1 ? 'layer' : 'layers'}
          </small>
        </div>
        <button
          aria-label="Add 3D layer"
          className="scene-layer-icon-button is-primary"
          onClick={() => setAddOpen(true)}
          title="Add 3D layer"
          type="button"
        >
          <Icon name="plus" size={15} />
        </button>
        <button
          aria-label="Close scene layers"
          className="scene-layer-icon-button"
          onClick={onClose}
          title="Close"
          type="button"
        >
          <Icon name="x" size={15} />
        </button>
      </header>

      <ul className="scene-layer-list">
        <li
          className={`scene-layer-row is-base ${movingFeaturesVisible ? '' : 'is-hidden'}`}
        >
          <div className="scene-layer-main">
            <VisibilityToggle
              label="Moving Features"
              onChange={store.setMovingFeaturesVisible}
              visible={movingFeaturesVisible}
            />
            <div className="scene-layer-copy">
              <span className="scene-layer-title">
                <span className="scene-layer-kind is-primary">MF-JSON</span>
                <strong>Moving Features</strong>
              </span>
              <small className="scene-layer-status">
                {featureCount} {featureCount === 1 ? 'feature' : 'features'} ·
                trajectories
              </small>
            </div>
            <button
              aria-pressed={movingFeaturesOnTop}
              className={`scene-layer-chip ${movingFeaturesOnTop ? 'is-on' : ''}`}
              onClick={() => store.setMovingFeaturesOnTop(!movingFeaturesOnTop)}
              title={
                movingFeaturesOnTop
                  ? 'Moving features stay visible through 3D layers. Click to let buildings occlude them.'
                  : 'Buildings occlude moving features. Click to draw them on top.'
              }
              type="button"
            >
              On top
            </button>
          </div>
        </li>
        {layers.map((layer) => (
          <SceneLayerRow key={layer.id} layer={layer} />
        ))}
      </ul>

      {layers.length === 0 ? (
        <div className="scene-layers-empty">
          <Icon name="cube" size={20} />
          <p>
            Add 3D Tiles or CityGML to show buildings and terrain around the
            moving features.
          </p>
          <button onClick={() => setAddOpen(true)} type="button">
            <Icon name="plus" size={14} />
            Add 3D layer
          </button>
        </div>
      ) : null}

      {addOpen ? (
        <AddSceneLayerDialog onClose={() => setAddOpen(false)} />
      ) : null}
    </section>
  )
}
