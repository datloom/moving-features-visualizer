import { useState } from 'react'

import type { MovingFeature } from '../../mfjson/types'
import { useFeatureStore } from '../../store/featureStore'
import { Icon } from '../ui/Icon'
import { ServerCollectionStatus } from './ServerCollectionStatus'

const featureLabel = (feature: MovingFeature): string =>
  typeof feature.properties.label === 'string'
    ? feature.properties.label
    : feature.id

export interface FeatureExplorerProps {
  readonly features: readonly MovingFeature[]
  readonly onClose: () => void
  readonly onSelect: (featureId: string) => void
  readonly open: boolean
  readonly selectedFeatureId?: string
  /** Collapsed from the workspace layout (freeing map width) — distinct from the mobile drawer's `open`. */
  readonly collapsed?: boolean
}

export function FeatureExplorer({
  features,
  onClose,
  onSelect,
  open,
  selectedFeatureId,
  collapsed = false,
}: FeatureExplorerProps) {
  const [query, setQuery] = useState('')
  const hiddenFeatureIds = useFeatureStore((state) => state.hiddenFeatureIds)
  const setFeaturesVisible = useFeatureStore(
    (state) => state.setFeaturesVisible,
  )
  const hidden = new Set(hiddenFeatureIds)
  const filteredFeatures = features.filter((feature) =>
    `${feature.id} ${featureLabel(feature)}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  )
  const filteredIds = filteredFeatures.map(({ id }) => id)
  const filteredHidden = filteredIds.filter((id) => hidden.has(id)).length
  const visibleCount = features.filter(({ id }) => !hidden.has(id)).length
  // With a search, Show/Hide apply to the matching Features only.
  const scope =
    query.trim() === '' ? 'all' : `${filteredFeatures.length} matching`

  return (
    <aside
      aria-hidden={collapsed}
      aria-label="Feature Explorer"
      className={`feature-explorer ${open ? 'is-open' : ''}`}
      inert={collapsed}
    >
      <header className="panel-heading">
        <div>
          <h2>Feature Explorer</h2>
          <span>
            {visibleCount === features.length
              ? `${features.length} moving features`
              : `${visibleCount} of ${features.length} visible`}
          </span>
        </div>
        <button
          aria-label="Close feature explorer"
          className="icon-button explorer-close"
          onClick={onClose}
          type="button"
        >
          <Icon name="x" />
        </button>
      </header>
      <label className="feature-search">
        <Icon name="search" />
        <span className="visually-hidden">Search features</span>
        <input
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="Search features"
          type="search"
          value={query}
        />
      </label>
      {features.length > 0 ? (
        <div
          aria-label="Feature visibility"
          className="feature-visibility-actions"
          role="group"
        >
          <button
            disabled={filteredHidden === 0}
            onClick={() => setFeaturesVisible(filteredIds, true)}
            type="button"
          >
            <Icon name="eye" size={13} />
            Show {scope}
          </button>
          <button
            disabled={filteredHidden === filteredIds.length}
            onClick={() => setFeaturesVisible(filteredIds, false)}
            type="button"
          >
            <Icon name="eyeOff" size={13} />
            Hide {scope}
          </button>
        </div>
      ) : null}
      <ul className="feature-list">
        {filteredFeatures.map((feature) => {
          const selected = feature.id === selectedFeatureId
          const visible = !hidden.has(feature.id)
          const label = featureLabel(feature)
          return (
            <li
              className={`feature-row-item ${visible ? '' : 'is-hidden'}`}
              key={feature.id}
            >
              <button
                aria-label={`Select ${label}`}
                aria-current={selected ? 'true' : undefined}
                className={`feature-row ${selected ? 'is-selected' : ''}`}
                onClick={() => onSelect(feature.id)}
                type="button"
              >
                <span className="feature-symbol">
                  <Icon name="crosshair" size={15} />
                </span>
                <span className="feature-row-copy">
                  <strong>{label}</strong>
                  <small>{feature.id}</small>
                </span>
                <span className="feature-samples">
                  {feature.temporalGeometry.segments.reduce(
                    (count, segment) => count + segment.samples.length,
                    0,
                  )}
                  <small>samples</small>
                </span>
              </button>
              <button
                aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}
                className="feature-visibility-toggle"
                onClick={() => setFeaturesVisible([feature.id], !visible)}
                title={visible ? 'Hide on map' : 'Show on map'}
                type="button"
              >
                <Icon name={visible ? 'eye' : 'eyeOff'} size={15} />
              </button>
            </li>
          )
        })}
      </ul>
      {filteredFeatures.length === 0 ? (
        <p className="compact-empty">No matching features.</p>
      ) : null}
      <ServerCollectionStatus />
    </aside>
  )
}
