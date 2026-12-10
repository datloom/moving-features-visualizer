import {
  type Entity,
  type EntityCollection,
  SceneMode,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  type Cartesian2,
  type Viewer,
} from 'cesium'

import { getSceneLayerPayload } from '../../services/scene-layers/sceneLayerPayloads'
import {
  useSceneLayerStore,
  type SceneLayerState,
} from '../../store/sceneLayerStore'
import { applyMovingFeatureDepthPolicy } from './depthPolicy'
import {
  CityGmlRenderer,
  TilesetRenderer,
  type RenderContext,
  type RendererCallbacks,
  type SceneLayerRenderer,
} from './renderers'

/**
 * Keeps a Cesium viewer in sync with `sceneLayerStore`: creates and destroys
 * layer renderers, applies visibility / opacity / height offset, handles
 * camera focus requests, object picking, and the moving-feature display
 * options. One controller exists per map viewer; layers survive viewer
 * re-creation because their payloads live outside React.
 */
class SceneLayerController {
  private readonly renderers = new Map<string, SceneLayerRenderer>()
  private readonly clickHandler: ScreenSpaceEventHandler
  private readonly cleanups: (() => void)[] = []
  private lastFocusNonce: number | undefined
  private pendingFocus: string | undefined
  private highlightedLayer: string | undefined
  private onTop: boolean | undefined
  /** Cesium raises morphStart before it switches the scene mode. */
  private morphing = false
  private syncing = false
  private syncAgain = false
  private destroyed = false

  constructor(private readonly viewer: Viewer) {
    // A focus request issued before this viewer existed is not replayed.
    this.lastFocusNonce = useSceneLayerStore.getState().focusRequest?.nonce
    this.cleanups.push(useSceneLayerStore.subscribe(() => this.sync()))

    const scene = viewer.scene
    this.cleanups.push(
      scene.morphStart.addEventListener(() => {
        this.morphing = true
        this.sync()
      }),
    )
    this.cleanups.push(
      scene.morphComplete.addEventListener(() => {
        this.morphing = false
        this.sync()
      }),
    )
    this.cleanups.push(scene.postRender.addEventListener(() => this.tick()))
    this.cleanups.push(
      viewer.entities.collectionChanged.addEventListener(
        (_collection: EntityCollection, added: Entity[]) => {
          if (this.onTop === undefined) return
          for (const entity of added) {
            applyMovingFeatureDepthPolicy(entity, this.onTop)
          }
        },
      ),
    )

    this.clickHandler = new ScreenSpaceEventHandler(scene.canvas)
    this.clickHandler.setInputAction(
      (movement: { position: Cartesian2 }) =>
        this.handleClick(movement.position),
      ScreenSpaceEventType.LEFT_CLICK,
    )

    this.sync()
  }

  private callbacksFor(layerId: string): RendererCallbacks {
    const store = () => useSceneLayerStore.getState()
    const exists = () => store().layers.some((layer) => layer.id === layerId)
    return {
      onError: (message) => {
        if (exists())
          store().setLayerStatus(layerId, { state: 'error', message })
      },
      onProgress: (fraction) => {
        if (exists()) {
          store().setLayerStatus(layerId, {
            state: 'loading',
            message: 'Building 3D geometry…',
            progress: fraction,
          })
        }
      },
      onReady: () => {
        const layer = store().layers.find(({ id }) => id === layerId)
        if (layer && layer.status.state !== 'ready') {
          store().setLayerStatus(layerId, { state: 'ready' })
        }
      },
    }
  }

  private createRenderer(layerId: string): SceneLayerRenderer | undefined {
    const payload = getSceneLayerPayload(layerId)
    if (!payload) return undefined
    const callbacks = this.callbacksFor(layerId)
    return payload.kind === '3d-tiles'
      ? new TilesetRenderer(this.viewer, payload.url, callbacks)
      : new CityGmlRenderer(this.viewer, layerId, payload.data, callbacks)
  }

  private sync(): void {
    if (this.destroyed || this.viewer.isDestroyed()) return
    // Renderer callbacks update the store, which re-enters sync.
    if (this.syncing) {
      this.syncAgain = true
      return
    }
    this.syncing = true
    try {
      do {
        this.syncAgain = false
        this.syncOnce(useSceneLayerStore.getState())
      } while (this.syncAgain)
    } finally {
      this.syncing = false
    }
  }

  private syncOnce(state: SceneLayerState): void {
    const context = this.renderContext()
    const wanted = new Set<string>()
    for (const layer of state.layers) {
      if (layer.status.state === 'error') continue
      wanted.add(layer.id)
      let renderer = this.renderers.get(layer.id)
      if (!renderer) {
        renderer = this.createRenderer(layer.id)
        if (!renderer) continue
        this.renderers.set(layer.id, renderer)
      }
      renderer.apply(layer, context)
    }
    for (const [id, renderer] of this.renderers) {
      if (wanted.has(id)) continue
      renderer.destroy()
      this.renderers.delete(id)
      if (this.highlightedLayer === id) this.highlightedLayer = undefined
      if (this.pendingFocus === id) this.pendingFocus = undefined
    }

    this.viewer.entities.show = state.movingFeaturesVisible
    if (this.onTop !== state.movingFeaturesOnTop) {
      this.onTop = state.movingFeaturesOnTop
      for (const entity of this.viewer.entities.values) {
        applyMovingFeatureDepthPolicy(entity, this.onTop)
      }
    }

    if (
      state.focusRequest &&
      state.focusRequest.nonce !== this.lastFocusNonce
    ) {
      this.lastFocusNonce = state.focusRequest.nonce
      this.pendingFocus = state.focusRequest.layerId
      this.tryFocus()
    }

    if (!state.pickedObject && this.highlightedLayer) {
      this.renderers.get(this.highlightedLayer)?.clearHighlight()
      this.highlightedLayer = undefined
    }
  }

  private renderContext(): RenderContext {
    return {
      scene3D: !this.morphing && this.viewer.scene.mode === SceneMode.SCENE3D,
    }
  }

  private tryFocus(): void {
    if (!this.pendingFocus) return
    const renderer = this.renderers.get(this.pendingFocus)
    if (renderer?.focus(this.viewer)) this.pendingFocus = undefined
  }

  private tick(): void {
    if (this.destroyed) return
    const context = this.renderContext()
    for (const renderer of this.renderers.values()) renderer.tick(context)
    this.tryFocus()
  }

  private handleClick(position: Cartesian2): void {
    const store = useSceneLayerStore.getState()
    const picked: unknown = this.viewer.scene.pick(position)
    for (const [layerId, renderer] of this.renderers) {
      const info = renderer.pick(picked)
      if (!info) continue
      const layer = store.layers.find(({ id }) => id === layerId)
      if (!layer) continue
      if (this.highlightedLayer && this.highlightedLayer !== layerId) {
        this.renderers.get(this.highlightedLayer)?.clearHighlight()
      }
      renderer.setHighlight(picked)
      this.highlightedLayer = layerId
      store.setPickedObject({
        ...info,
        layerId,
        layerName: layer.name,
        kind: layer.kind,
      })
      return
    }
    if (store.pickedObject) store.setPickedObject(undefined)
  }

  destroy(): void {
    this.destroyed = true
    for (const cleanup of this.cleanups.splice(0)) cleanup()
    if (!this.clickHandler.isDestroyed()) this.clickHandler.destroy()
    for (const renderer of this.renderers.values()) renderer.destroy()
    this.renderers.clear()
    // The map no longer shows the picked object.
    if (useSceneLayerStore.getState().pickedObject) {
      useSceneLayerStore.getState().setPickedObject(undefined)
    }
  }
}

/** Attaches scene-layer rendering to a map viewer; returns a detach function. */
export const attachSceneLayers = (viewer: Viewer): (() => void) => {
  const controller = new SceneLayerController(viewer)
  return () => controller.destroy()
}
