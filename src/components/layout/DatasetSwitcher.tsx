import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

import {
  useDatasetStore,
  type DatasetEntry,
  type DatasetSource,
} from '../../store/datasetStore'
import { useFeatureStore } from '../../store/featureStore'
import { useFeatureTemporalPaginationStore } from '../../store/featureTemporalPaginationStore'
import {
  useServerCollectionStore,
  type ServerCollectionSession,
} from '../../store/serverCollectionStore'
import { useTimeStore } from '../../store/timeStore'
import { Icon } from '../ui/Icon'
import { formatDatasetTimeRange } from './datasetFormat'

export const DATASET_MENU_ID = 'dataset-menu'

const SOURCE_LABELS: Readonly<Record<DatasetSource, string>> = {
  sample: 'Sample',
  file: 'File',
  server: 'Server',
}

const numberFormat = new Intl.NumberFormat('en-US')

const featureCountLabel = (
  count: number,
  session: ServerCollectionSession | undefined,
) => {
  const noun = count === 1 ? 'feature' : 'features'
  const matched = session?.numberMatched
  return matched !== undefined && matched > count
    ? `${numberFormat.format(count)} / ${numberFormat.format(matched)} ${noun}`
    : `${numberFormat.format(count)} ${noun}`
}

interface DatasetSummary {
  readonly featureCount: number
  readonly start: number
  readonly end: number
  readonly session?: ServerCollectionSession
}

const summaryText = (dataset: DatasetEntry, summary: DatasetSummary) =>
  [
    SOURCE_LABELS[dataset.source],
    featureCountLabel(summary.featureCount, summary.session),
    formatDatasetTimeRange(summary.start, summary.end),
  ]
    .filter(Boolean)
    .join(' · ')

/** True while server requests may still write into the active dataset. */
const useWorkspaceBusy = () => {
  const loadingMore = useServerCollectionStore((state) => state.loadingMore)
  const paginationBusy = useFeatureTemporalPaginationStore((state) =>
    Object.values(state.features).some(
      (feature) =>
        feature.refreshing ||
        feature.geometry.loading ||
        feature.properties.loading,
    ),
  )
  return loadingMore || paginationBusy
}

function DatasetRow({
  dataset,
  active,
  busy,
  onlyDataset,
  summary,
  onSwitch,
}: {
  readonly dataset: DatasetEntry
  readonly active: boolean
  readonly busy: boolean
  readonly onlyDataset: boolean
  readonly summary: DatasetSummary
  readonly onSwitch: (id: string) => void
}) {
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const details = summaryText(dataset, summary)

  return (
    <li className={`dataset-row ${active ? 'is-active' : ''}`}>
      <div className="dataset-row-main">
        <button
          aria-current={active ? 'true' : undefined}
          className="dataset-row-select"
          data-dataset-option=""
          disabled={busy && !active}
          onClick={() => onSwitch(dataset.id)}
          title={dataset.name}
          type="button"
        >
          <span aria-hidden="true" className="dataset-row-check">
            {active ? <Icon name="check" size={14} /> : null}
          </span>
          <span className="dataset-row-copy">
            <strong>{dataset.name}</strong>
            <small>{details}</small>
          </span>
        </button>
        <button
          aria-label={`Remove ${dataset.name}`}
          className="scene-layer-icon-button is-danger"
          disabled={onlyDataset || (busy && active)}
          onClick={() => setConfirmingRemove(true)}
          title={
            onlyDataset ? 'At least one dataset is required' : 'Remove dataset'
          }
          type="button"
        >
          <Icon name="trash" size={15} />
        </button>
      </div>
      {confirmingRemove ? (
        <div
          aria-label="Confirm removal"
          className="scene-layer-confirm"
          role="group"
        >
          <span>Remove this dataset?</span>
          <button onClick={() => setConfirmingRemove(false)} type="button">
            Cancel
          </button>
          <button
            className="is-danger"
            disabled={busy}
            onClick={() => {
              useDatasetStore.getState().removeDataset(dataset.id)
              setConfirmingRemove(false)
            }}
            type="button"
          >
            Remove
          </button>
        </div>
      ) : null}
    </li>
  )
}

/** Header control showing the active dataset and switching between loaded ones. */
export function DatasetSwitcher({
  onOpenData,
}: {
  readonly onOpenData: () => void
}) {
  const datasets = useDatasetStore((state) => state.datasets)
  const activeId = useDatasetStore((state) => state.activeId)
  const liveFeatureCount = useFeatureStore((state) => state.features.length)
  const liveStart = useTimeStore((state) => state.fullStartTime)
  const liveEnd = useTimeStore((state) => state.fullEndTime)
  const liveSession = useServerCollectionStore((state) => state.session)
  const busy = useWorkspaceBusy()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const active = datasets.find((dataset) => dataset.id === activeId)
  const activeName = active?.name ?? 'Dataset'

  const summaryFor = (dataset: DatasetEntry): DatasetSummary =>
    dataset.snapshot
      ? {
          featureCount: dataset.snapshot.features.length,
          start: dataset.snapshot.time.fullStartTime,
          end: dataset.snapshot.time.fullEndTime,
          session: dataset.snapshot.serverSession,
        }
      : {
          featureCount: liveFeatureCount,
          start: liveStart,
          end: liveEnd,
          session: liveSession,
        }

  const close = (returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    // Escape closes the list wherever focus is (e.g. after a removal).
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  // Keep keyboard focus in the list: start at the active dataset, and come
  // back to it when the focused row disappears (removal).
  useEffect(() => {
    const menu = menuRef.current
    if (!open || !menu || menu.contains(document.activeElement)) return
    menu.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus()
  }, [open, datasets, activeId])

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const options = [
      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[data-dataset-option]:not(:disabled)',
      ) ?? []),
    ]
    if (options.length === 0) return
    event.preventDefault()
    const index = options.indexOf(document.activeElement as HTMLButtonElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next =
      options[(index + step + options.length) % options.length] ?? options[0]
    next?.focus()
  }

  const switchTo = (id: string) => {
    if (useDatasetStore.getState().switchDataset(id)) close(true)
  }

  return (
    <div className="dataset-control" ref={rootRef}>
      <Icon name="database" />
      <span className="dataset-control-label">Dataset</span>
      <button
        aria-controls={open ? DATASET_MENU_ID : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Dataset: ${activeName}. ${datasets.length} loaded. Switch dataset`}
        className={`dataset-switcher-button ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((value) => !value)}
        ref={triggerRef}
        title={activeName}
        type="button"
      >
        <Icon name="database" size={14} />
        <span className="dataset-name">{activeName}</span>
        <span aria-hidden="true" className="dataset-count">
          {datasets.length}
        </span>
        <Icon name="chevronDown" size={14} />
      </button>

      {open ? (
        <div
          aria-label="Datasets"
          className="dataset-menu"
          id={DATASET_MENU_ID}
          onKeyDown={onMenuKeyDown}
          ref={menuRef}
          role="dialog"
        >
          <header className="dataset-menu-header">
            <span className="selection-kicker">
              <span />
              Datasets · {datasets.length}
            </span>
          </header>
          {busy ? (
            <p className="dataset-menu-note" role="status">
              Switching is unavailable while server data is loading.
            </p>
          ) : null}
          <ul className="dataset-list">
            {datasets.map((dataset) => (
              <DatasetRow
                active={dataset.id === activeId}
                busy={busy}
                dataset={dataset}
                key={dataset.id}
                onSwitch={switchTo}
                onlyDataset={datasets.length <= 1}
                summary={summaryFor(dataset)}
              />
            ))}
          </ul>
          <footer className="dataset-menu-footer">
            <button
              onClick={() => {
                setOpen(false)
                onOpenData()
              }}
              type="button"
            >
              <Icon name="plus" size={14} />
              Open data…
            </button>
          </footer>
        </div>
      ) : null}
    </div>
  )
}
