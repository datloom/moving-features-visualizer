import { create } from 'zustand'

/**
 * Session-only registry of 3D "scene layers" (3D Tiles, CityGML) rendered
 * together with the moving features on the Cesium map. The store holds only
 * UI-facing metadata; heavy payloads (files, meshes) live in
 * `services/scene-layers/sceneLayerPayloads` keyed by the same layer id.
 */

export type SceneLayerKind = '3d-tiles' | 'citygml'
export type SceneLayerOrigin = 'url' | 'local'

export type SceneLayerStatus =
  | {
      readonly state: 'loading'
      readonly message: string
      /** 0..1 when the step is measurable. */
      readonly progress?: number
    }
  | { readonly state: 'ready' }
  | { readonly state: 'error'; readonly message: string }

export interface SceneLayer {
  readonly id: string
  readonly name: string
  readonly kind: SceneLayerKind
  readonly origin: SceneLayerOrigin
  readonly visible: boolean
  /** 0..1 */
  readonly opacity: number
  /** Vertical offset in metres applied on top of the source heights. */
  readonly heightOffset: number
  readonly status: SceneLayerStatus
  /** Short human-readable description, e.g. "2,314 objects · LOD2 · EPSG:6697". */
  readonly summary?: string
  /** Non-fatal issues reported while loading. */
  readonly warnings?: readonly string[]
}

export interface PickedSceneObject {
  readonly layerId: string
  readonly layerName: string
  readonly kind: SceneLayerKind
  readonly title: string
  readonly subtitle?: string
  readonly attributes: readonly (readonly [string, string])[]
}

export interface SceneLayerState {
  readonly layers: readonly SceneLayer[]
  /** Show/hide all moving-feature entities on the map. */
  readonly movingFeaturesVisible: boolean
  /** Draw moving features over 3D layers instead of letting buildings occlude them. */
  readonly movingFeaturesOnTop: boolean
  readonly pickedObject?: PickedSceneObject
  /** Camera fly-to request; `nonce` changes on every request. */
  readonly focusRequest?: { readonly layerId: string; readonly nonce: number }
}

export interface NewSceneLayer {
  readonly id?: string
  readonly name: string
  readonly kind: SceneLayerKind
  readonly origin: SceneLayerOrigin
  readonly status?: SceneLayerStatus
}

export interface SceneLayerActions {
  addLayer: (layer: NewSceneLayer) => string
  removeLayer: (id: string) => void
  setLayerStatus: (id: string, status: SceneLayerStatus) => void
  updateLayerInfo: (
    id: string,
    info: Pick<SceneLayer, 'summary' | 'warnings'>,
  ) => void
  setLayerVisible: (id: string, visible: boolean) => void
  setLayerOpacity: (id: string, opacity: number) => void
  setLayerHeightOffset: (id: string, heightOffset: number) => void
  requestFocus: (id: string) => void
  setMovingFeaturesVisible: (visible: boolean) => void
  setMovingFeaturesOnTop: (onTop: boolean) => void
  setPickedObject: (picked: PickedSceneObject | undefined) => void
}

export type SceneLayerStore = SceneLayerState & SceneLayerActions

export const initialSceneLayerState: SceneLayerState = {
  layers: [],
  movingFeaturesVisible: true,
  movingFeaturesOnTop: true,
  pickedObject: undefined,
  focusRequest: undefined,
}

export const MAX_HEIGHT_OFFSET = 10_000

let idCounter = 0
/** Ids embed their creation time so stale browser caches can be expired. */
export const createSceneLayerId = (): string => {
  idCounter += 1
  const random = Math.random().toString(36).slice(2, 8)
  return `${Date.now().toString(36)}-${idCounter.toString(36)}${random}`
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max)

const updateLayer = (
  layers: readonly SceneLayer[],
  id: string,
  update: (layer: SceneLayer) => SceneLayer,
): readonly SceneLayer[] => {
  let changed = false
  const next = layers.map((layer) => {
    if (layer.id !== id) return layer
    const updated = update(layer)
    if (updated !== layer) changed = true
    return updated
  })
  return changed ? next : layers
}

/** Clears the picked object when it belongs to a layer that is gone or hidden. */
const reconcilePicked = (
  picked: PickedSceneObject | undefined,
  layers: readonly SceneLayer[],
): PickedSceneObject | undefined => {
  if (!picked) return undefined
  const layer = layers.find(({ id }) => id === picked.layerId)
  return layer?.visible ? picked : undefined
}

export const useSceneLayerStore = create<SceneLayerStore>((set) => ({
  ...initialSceneLayerState,
  addLayer: ({ id = createSceneLayerId(), name, kind, origin, status }) => {
    set((state) => ({
      layers: [
        ...state.layers,
        {
          id,
          name: name.trim() || 'Untitled layer',
          kind,
          origin,
          visible: true,
          opacity: 1,
          heightOffset: 0,
          status: status ?? { state: 'loading', message: 'Preparing…' },
        },
      ],
    }))
    return id
  },
  removeLayer: (id) =>
    set((state) => {
      const layers = state.layers.filter((layer) => layer.id !== id)
      if (layers.length === state.layers.length) return state
      return {
        layers,
        pickedObject: reconcilePicked(state.pickedObject, layers),
        focusRequest:
          state.focusRequest?.layerId === id ? undefined : state.focusRequest,
      }
    }),
  setLayerStatus: (id, status) =>
    set((state) => ({
      layers: updateLayer(state.layers, id, (layer) => ({ ...layer, status })),
    })),
  updateLayerInfo: (id, info) =>
    set((state) => ({
      layers: updateLayer(state.layers, id, (layer) => ({ ...layer, ...info })),
    })),
  setLayerVisible: (id, visible) =>
    set((state) => {
      const layers = updateLayer(state.layers, id, (layer) =>
        layer.visible === visible ? layer : { ...layer, visible },
      )
      return {
        layers,
        pickedObject: reconcilePicked(state.pickedObject, layers),
      }
    }),
  setLayerOpacity: (id, opacity) => {
    if (!Number.isFinite(opacity)) return
    const value = clamp(opacity, 0, 1)
    set((state) => ({
      layers: updateLayer(state.layers, id, (layer) =>
        layer.opacity === value ? layer : { ...layer, opacity: value },
      ),
    }))
  },
  setLayerHeightOffset: (id, heightOffset) => {
    if (!Number.isFinite(heightOffset)) return
    const value = clamp(heightOffset, -MAX_HEIGHT_OFFSET, MAX_HEIGHT_OFFSET)
    set((state) => ({
      layers: updateLayer(state.layers, id, (layer) =>
        layer.heightOffset === value
          ? layer
          : { ...layer, heightOffset: value },
      ),
    }))
  },
  requestFocus: (id) =>
    set((state) => ({
      focusRequest: {
        layerId: id,
        nonce: (state.focusRequest?.nonce ?? 0) + 1,
      },
    })),
  setMovingFeaturesVisible: (movingFeaturesVisible) =>
    set({ movingFeaturesVisible }),
  setMovingFeaturesOnTop: (movingFeaturesOnTop) => set({ movingFeaturesOnTop }),
  setPickedObject: (pickedObject) =>
    set((state) =>
      pickedObject &&
      !state.layers.some(({ id }) => id === pickedObject.layerId)
        ? state
        : { pickedObject },
    ),
}))
