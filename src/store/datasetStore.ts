import { create } from 'zustand'

import type { MovingFeature } from '../mfjson/types'
import { useFeatureStore } from './featureStore'
import {
  useFeatureTemporalPaginationStore,
  type FeatureTemporalPaginationState,
} from './featureTemporalPaginationStore'
import { useImageViewerStore } from './imageViewerStore'
import {
  useServerCollectionStore,
  type ServerCollectionSession,
} from './serverCollectionStore'
import { useTimeStore, type TimeState } from './timeStore'

/** Datasets kept in memory at once; more must be removed before adding. */
export const MAX_DATASETS = 10

export const SAMPLE_DATASET_NAME = 'Tokyo field survey'

export type DatasetSource = 'sample' | 'file' | 'server'

/**
 * Everything that belongs to one dataset. The active dataset lives in the
 * workspace stores; the others are parked as snapshots.
 */
export interface DatasetSnapshot {
  readonly features: readonly MovingFeature[]
  readonly selectedFeatureId?: string
  readonly time: Pick<
    TimeState,
    | 'startTime'
    | 'endTime'
    | 'fullStartTime'
    | 'fullEndTime'
    | 'queryActive'
    | 'currentTime'
  >
  readonly serverSession?: ServerCollectionSession
  readonly temporalPagination: Readonly<
    Record<string, FeatureTemporalPaginationState>
  >
}

export interface DatasetEntry {
  readonly id: string
  readonly name: string
  readonly source: DatasetSource
  /** Used to suggest which dataset to remove when the list is full. */
  readonly lastUsedAt: number
  /** Present for parked datasets, absent for the active one. */
  readonly snapshot?: DatasetSnapshot
}

export interface DatasetState {
  readonly datasets: readonly DatasetEntry[]
  readonly activeId: string
}

export interface DatasetActions {
  /**
   * Parks the dataset that was active before a load (`previous`, captured
   * with captureWorkspaceSnapshot before the workspace was replaced) and
   * makes the newly loaded workspace a new active entry.
   */
  addLoadedDataset: (
    dataset: { readonly name: string; readonly source: DatasetSource },
    previous: DatasetSnapshot,
  ) => string
  /** Returns false when the switch is not possible (unknown id or busy). */
  switchDataset: (id: string) => boolean
  /** The last remaining dataset cannot be removed. */
  removeDataset: (id: string) => boolean
}

export type DatasetStore = DatasetState & DatasetActions

let datasetCounter = 0
const createDatasetId = () =>
  `dataset-${Date.now().toString(36)}-${++datasetCounter}`

export const initialDatasetState: DatasetState = {
  datasets: [
    {
      id: 'sample',
      name: SAMPLE_DATASET_NAME,
      source: 'sample',
      lastUsedAt: 0,
    },
  ],
  activeId: 'sample',
}

/** Appends " (2)", " (3)", … when the name is already in the list. */
export const uniqueDatasetName = (
  name: string,
  datasets: readonly DatasetEntry[],
): string => {
  const base = name.trim() || 'Untitled dataset'
  const taken = new Set(datasets.map((dataset) => dataset.name))
  if (!taken.has(base)) return base
  let index = 2
  while (taken.has(`${base} (${index})`)) index += 1
  return `${base} (${index})`
}

/**
 * True while server requests may still write into the workspace stores;
 * switching then would mix their results into another dataset.
 */
export const isWorkspaceBusy = (): boolean => {
  if (useServerCollectionStore.getState().loadingMore) return true
  return Object.values(
    useFeatureTemporalPaginationStore.getState().features,
  ).some(
    (feature) =>
      feature.refreshing ||
      feature.geometry.loading ||
      feature.properties.loading,
  )
}

/** Copies the active dataset's state out of the workspace stores. */
export const captureWorkspaceSnapshot = (): DatasetSnapshot => {
  const { features, selectedFeatureId } = useFeatureStore.getState()
  const time = useTimeStore.getState()
  const pagination = useFeatureTemporalPaginationStore.getState().features
  return {
    features,
    selectedFeatureId,
    time: {
      startTime: time.startTime,
      endTime: time.endTime,
      fullStartTime: time.fullStartTime,
      fullEndTime: time.fullEndTime,
      queryActive: time.queryActive,
      currentTime: time.currentTime,
    },
    serverSession: useServerCollectionStore.getState().session,
    // In-flight flags cannot be resumed later, so park them as idle.
    temporalPagination: Object.fromEntries(
      Object.entries(pagination).map(([id, feature]) => [
        id,
        {
          ...feature,
          refreshing: false,
          geometry: { ...feature.geometry, loading: false },
          properties: { ...feature.properties, loading: false },
        },
      ]),
    ),
  }
}

/** Puts a parked dataset back into the workspace stores. */
export const restoreWorkspaceSnapshot = (snapshot: DatasetSnapshot): void => {
  useImageViewerStore.getState().close()
  useTimeStore.setState({ ...snapshot.time, playing: false })
  useServerCollectionStore.setState({
    session: snapshot.serverSession,
    loadingMore: false,
    error: undefined,
  })
  useFeatureTemporalPaginationStore.setState((state) => ({
    features: snapshot.temporalPagination,
    // Keep query keys unique across datasets.
    queryRevision: state.queryRevision + 1,
  }))
  useFeatureStore
    .getState()
    .restoreFeatures(snapshot.features, snapshot.selectedFeatureId)
}

export const useDatasetStore = create<DatasetStore>((set, get) => ({
  ...initialDatasetState,
  addLoadedDataset: (dataset, previous) => {
    const id = createDatasetId()
    const now = Date.now()
    set((state) => ({
      activeId: id,
      datasets: [
        ...state.datasets.map((entry) =>
          entry.id === state.activeId
            ? { ...entry, snapshot: previous, lastUsedAt: now }
            : entry,
        ),
        {
          id,
          name: uniqueDatasetName(dataset.name, state.datasets),
          source: dataset.source,
          lastUsedAt: now,
        },
      ],
    }))
    return id
  },
  switchDataset: (id) => {
    const { activeId, datasets } = get()
    if (id === activeId) return true
    const target = datasets.find((entry) => entry.id === id)
    if (!target?.snapshot || isWorkspaceBusy()) return false
    const parked = captureWorkspaceSnapshot()
    restoreWorkspaceSnapshot(target.snapshot)
    const now = Date.now()
    set({
      activeId: id,
      datasets: datasets.map((entry) => {
        if (entry.id === activeId) {
          return { ...entry, snapshot: parked, lastUsedAt: now }
        }
        if (entry.id === id) {
          return {
            id: entry.id,
            name: entry.name,
            source: entry.source,
            lastUsedAt: now,
          }
        }
        return entry
      }),
    })
    return true
  },
  removeDataset: (id) => {
    const { activeId, datasets } = get()
    const index = datasets.findIndex((entry) => entry.id === id)
    if (index < 0 || datasets.length <= 1) return false
    if (id === activeId) {
      const next = datasets[index + 1] ?? datasets[index - 1]
      if (!next || !get().switchDataset(next.id)) return false
    }
    set((state) => ({
      datasets: state.datasets.filter((entry) => entry.id !== id),
    }))
    return true
  },
}))
