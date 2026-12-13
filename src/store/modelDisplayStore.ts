import { create } from 'zustand'

import {
  gltfBounds,
  readGltfDocument,
  type Bounds3,
} from '../services/gltfBounds'

export type ModelStatus =
  | { readonly state: 'loading' }
  | {
      readonly state: 'ready'
      /** Bounding box in glTF axes, used to fit the model into 1 m. */
      readonly bounds?: Bounds3
    }
  | { readonly state: 'failed'; readonly reason: string }

/**
 * Display state for MF-JSON 3D models (`base`). Each model URL is checked
 * once; until it is known to be a glTF the feature stays a point, and if it
 * cannot be loaded the feature stays a point for good.
 */
export interface ModelDisplayState {
  /** The user's choice: models (true) or points (false) on the 3D map. */
  readonly showModels: boolean
  readonly statuses: Readonly<Record<string, ModelStatus>>
}

export interface ModelDisplayActions {
  readonly setShowModels: (showModels: boolean) => void
  /** Starts checking `href` unless it was checked already. */
  readonly checkModel: (href: string) => void
}

const describeError = (error: unknown) =>
  error instanceof Error && error.message ? error.message : String(error)

export const useModelDisplayStore = create<
  ModelDisplayState & ModelDisplayActions
>()((set, get) => {
  const setStatus = (href: string, status: ModelStatus) =>
    set((state) => ({ statuses: { ...state.statuses, [href]: status } }))

  return {
    showModels: true,
    statuses: {},
    setShowModels: (showModels) => set({ showModels }),
    checkModel: (href) => {
      if (get().statuses[href]) return
      setStatus(href, { state: 'loading' })
      void (async () => {
        try {
          const response = await fetch(href)
          if (!response.ok) {
            throw new Error(`The server answered ${response.status}.`)
          }
          const document = readGltfDocument(await response.arrayBuffer())
          if (!document) throw new Error('The file is not a glTF model.')
          const bounds = gltfBounds(document)
          setStatus(
            href,
            bounds ? { state: 'ready', bounds } : { state: 'ready' },
          )
        } catch (error) {
          setStatus(href, {
            state: 'failed',
            reason: describeError(error),
          })
        }
      })()
    },
  }
})

export const isModelReady = (href: string): boolean =>
  useModelDisplayStore.getState().statuses[href]?.state === 'ready'

/** The model's glTF bounding box, once it is known to load. */
export const modelBounds = (href: string): Bounds3 | undefined => {
  const status = useModelDisplayStore.getState().statuses[href]
  return status?.state === 'ready' ? status.bounds : undefined
}
