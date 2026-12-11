import { useRef, useState, type DragEvent } from 'react'

import type { ValidationIssue } from '../../mfjson/validator'
import { FileDataSource } from '../../services/data-source/FileDataSource'
import {
  loadMovingFeatures,
  type MovingFeatureLoadError,
} from '../../services/loadMovingFeatures'
import { useDatasetLoadStore } from '../../store/datasetLoadStore'
import {
  beginDatasetLoad,
  captureWorkspaceSnapshot,
  endDatasetLoad,
  MAX_DATASETS,
  useDatasetStore,
  useWorkspaceBusy,
} from '../../store/datasetStore'
import { useServerCollectionStore } from '../../store/serverCollectionStore'
import { Icon } from '../ui/Icon'
import { ServerDataSourcePanel } from './ServerDataSourcePanel'

type UploadState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading'; readonly filename: string }
  | {
      readonly status: 'success'
      readonly filename: string
      readonly count: number
    }
  | {
      readonly status: 'error'
      readonly filename?: string
      readonly error: MovingFeatureLoadError
    }

const formatDetail = (value: unknown): string => {
  if (value === undefined) return '—'
  try {
    if (typeof value === 'string') return value
    const serialized = JSON.stringify(value)
    return serialized ?? 'Unserializable value'
  } catch {
    return 'Unserializable value'
  }
}

function ValidationIssueList({
  issues,
}: {
  readonly issues: readonly ValidationIssue[]
}) {
  return (
    <ul className="upload-issues">
      {issues.map((issue, index) => (
        <li key={`${issue.path}-${issue.code}-${index}`}>
          <div>
            <strong>{issue.featureId ?? 'Dataset'}</strong>
            <code>{issue.path}</code>
          </div>
          <p>{issue.message}</p>
          {issue.expected !== undefined || issue.actual !== undefined ? (
            <small>
              Expected: {formatDetail(issue.expected)} · Actual:{' '}
              {formatDetail(issue.actual)}
            </small>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

export interface LocalFileLoaderProps {
  readonly onClose: () => void
  readonly onLoaded: (filename: string) => void
  readonly open: boolean
}

export function LocalFileLoader({
  onClose,
  onLoaded,
  open,
}: LocalFileLoaderProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [source, setSource] = useState<'file' | 'server'>('file')
  const [state, setState] = useState<UploadState>({ status: 'idle' })
  const [serverLoading, setServerLoading] = useState(false)
  const pendingLoad = useDatasetLoadStore((store) => store.pendingLoad)
  const workspaceBusy = useWorkspaceBusy()
  // Busy for a reason this dialog is not already showing: a load that kept
  // running after the dialog closed, or server data still arriving.
  const busyElsewhere =
    workspaceBusy && state.status !== 'loading' && !serverLoading
  const datasets = useDatasetStore((store) => store.datasets)
  const activeDatasetId = useDatasetStore((store) => store.activeId)
  const datasetListFull = datasets.length >= MAX_DATASETS
  const leastRecentlyUsed = datasets
    .filter((dataset) => dataset.id !== activeDatasetId)
    .reduce<(typeof datasets)[number] | undefined>(
      (oldest, dataset) =>
        !oldest || dataset.lastUsedAt < oldest.lastUsedAt ? dataset : oldest,
      undefined,
    )

  if (!open) return null

  const processFile = async (file: File) => {
    // Hold switching and other loads until this one settles, even if the
    // dialog closes meanwhile.
    if (!beginDatasetLoad(file.name)) return
    setState({ status: 'loading', filename: file.name })
    try {
      // Park the current dataset before a successful load replaces it.
      const previous = captureWorkspaceSnapshot()
      const result = await loadMovingFeatures(new FileDataSource(file))
      if (result.success) {
        useServerCollectionStore.getState().clearSession()
        useDatasetStore
          .getState()
          .addLoadedDataset({ name: file.name, source: 'file' }, previous)
        setState({
          status: 'success',
          filename: file.name,
          count: result.features.length,
        })
        onLoaded(file.name)
      } else {
        setState({ status: 'error', filename: file.name, error: result.error })
      }
    } finally {
      endDatasetLoad()
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragOver(false)
    const file = event.dataTransfer.files[0]
    if (file) void processFile(file)
  }

  const issues =
    state.status === 'error' && 'issues' in state.error
      ? state.error.issues
      : undefined

  return (
    <div className="upload-backdrop" role="presentation">
      <section
        aria-labelledby="local-file-title"
        aria-modal="true"
        className="upload-dialog"
        role="dialog"
      >
        <header className="upload-dialog-header">
          <div>
            <span>Open Data</span>
            <h2 id="local-file-title">Choose a data source</h2>
          </div>
          <button
            aria-label="Close local file dialog"
            className="icon-button"
            onClick={onClose}
            type="button"
          >
            <Icon name="x" />
          </button>
        </header>

        <div
          aria-label="Data source"
          className="data-source-tabs"
          role="tablist"
        >
          <button
            aria-selected={source === 'file'}
            onClick={() => setSource('file')}
            role="tab"
            type="button"
          >
            Local File
          </button>
          <button
            aria-selected={source === 'server'}
            onClick={() => setSource('server')}
            role="tab"
            type="button"
          >
            Server
          </button>
        </div>

        {busyElsewhere ? (
          <div className="upload-status dataset-busy-note" role="status">
            <span className="loading-spinner" />
            <div>
              <strong>
                {pendingLoad
                  ? `Loading ${pendingLoad.name}`
                  : 'Server data is loading'}
              </strong>
              <p>New datasets can be opened once it finishes.</p>
            </div>
          </div>
        ) : null}

        {datasetListFull ? (
          <div className="upload-status dataset-limit-note" role="alert">
            <Icon name="alert" />
            <div>
              <strong>Dataset list is full</strong>
              <p>
                Up to {MAX_DATASETS} datasets can be kept at once. Remove one
                from the Dataset list in the header first
                {leastRecentlyUsed
                  ? ` (least recently used: ${leastRecentlyUsed.name})`
                  : ''}
                .
              </p>
            </div>
          </div>
        ) : source === 'file' ? (
          <>
            <div
              className={`file-drop-zone ${dragOver ? 'is-drag-over' : ''}`}
              onDragEnter={(event) => {
                event.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={handleDrop}
            >
              <Icon name="upload" size={24} />
              <strong>
                {dragOver ? 'Drop file to open' : 'Drop an MF-JSON file here'}
              </strong>
              <span>or choose a local file</span>
              <button
                disabled={state.status === 'loading'}
                onClick={() => inputRef.current?.click()}
                type="button"
              >
                Browse files
              </button>
              <input
                accept=".json,.mfjson,application/json"
                aria-label="Choose local MF-JSON file"
                className="visually-hidden"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  if (file) void processFile(file)
                  event.currentTarget.value = ''
                }}
                ref={inputRef}
                type="file"
              />
              <small>Accepted formats: .json, .mfjson</small>
            </div>

            <div aria-live="polite" className="upload-status">
              {state.status === 'loading' ? (
                <>
                  <span className="loading-spinner" />
                  <div>
                    <strong>Loading {state.filename}</strong>
                    <p>Reading, validating, and normalizing moving features…</p>
                  </div>
                </>
              ) : null}
              {state.status === 'success' ? (
                <>
                  <span className="upload-success">
                    <Icon name="activity" />
                  </span>
                  <div>
                    <strong>{state.filename} loaded</strong>
                    <p>
                      {state.count} moving{' '}
                      {state.count === 1 ? 'feature' : 'features'} added as a
                      new dataset.
                    </p>
                  </div>
                </>
              ) : null}
              {state.status === 'error' ? (
                <>
                  <Icon name="alert" />
                  <div>
                    <strong>Could not load {state.filename}</strong>
                    <p>{state.error.message}</p>
                  </div>
                </>
              ) : null}
            </div>
            {issues ? <ValidationIssueList issues={issues} /> : null}
          </>
        ) : (
          <ServerDataSourcePanel
            onLoaded={onLoaded}
            onLoadingChange={setServerLoading}
          />
        )}
      </section>
    </div>
  )
}
