import { create } from 'zustand'

/** A dataset load (local file or server collection) that has not finished. */
export interface PendingDatasetLoad {
  readonly name: string
}

interface DatasetLoadState {
  readonly pendingLoad?: PendingDatasetLoad
}

export const useDatasetLoadStore = create<DatasetLoadState>(() => ({
  pendingLoad: undefined,
}))
