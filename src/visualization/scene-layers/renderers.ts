import {
  BoundingSphere,
  Cartesian3,
  Cesium3DTileset,
  Cesium3DTileStyle,
  Color,
  ColorGeometryInstanceAttribute,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryInstance,
  HeadingPitchRange,
  Matrix4,
  PerInstanceColorAppearance,
  Primitive,
  PrimitiveCollection,
  PrimitiveType,
  type Viewer,
} from 'cesium'

import type {
  CityGmlParseResult,
  CityObject,
} from '../../services/scene-layers/citygml/parseCityGml'
import type { SceneLayer } from '../../store/sceneLayerStore'
import { countObjectVertices, triangulateCityObject } from './cityObjectMesh'
import { heightOffsetMatrix } from './heightOffset'
import { cityObjectColor, SCENE_HIGHLIGHT_COLOR } from './style'

export interface PickInfo {
  readonly title: string
  readonly subtitle?: string
  readonly attributes: readonly (readonly [string, string])[]
}

export interface RendererCallbacks {
  readonly onError: (message: string) => void
  readonly onProgress: (fraction: number) => void
  readonly onReady: () => void
}

export interface RenderContext {
  /** Primitive model matrices are only allowed in 3D scene mode. */
  readonly scene3D: boolean
}

export interface SceneLayerRenderer {
  apply(layer: SceneLayer, context: RenderContext): void
  /** Called after every rendered frame. */
  tick(context: RenderContext): void
  /** Returns false while the layer cannot be framed yet. */
  focus(viewer: Viewer): boolean
  /** Returns pick details when `picked` belongs to this layer. */
  pick(picked: unknown): PickInfo | undefined
  setHighlight(picked: unknown): void
  clearHighlight(): void
  destroy(): void
}

const TITLE_KEYS = [
  'name',
  'gml:name',
  'title',
  '名称',
  'building_name',
  'gml_id',
  'gml:id',
  'id',
]

const formatValue = (value: unknown): string => {
  if (value === undefined || value === null) return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value)
  try {
    return JSON.stringify(value) ?? 'Unserializable value'
  } catch {
    return 'Unserializable value'
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

interface TilesetFeatureLike {
  readonly tileset?: unknown
  getPropertyIds(results?: string[]): string[]
  getProperty(name: string): unknown
  color: Color
}

const isTilesetFeature = (value: unknown): value is TilesetFeatureLike =>
  isRecord(value) &&
  typeof value.getPropertyIds === 'function' &&
  typeof value.getProperty === 'function' &&
  'tileset' in value

/* -------------------------------------------------------------------------- */
/*                                   3D Tiles                                 */
/* -------------------------------------------------------------------------- */

export class TilesetRenderer implements SceneLayerRenderer {
  private tileset: Cesium3DTileset | undefined
  private destroyed = false
  private baseCenter: Cartesian3 | undefined
  private highlighted: TilesetFeatureLike | undefined
  private opacity = 1
  private appliedOffset: number | undefined
  private lastLayer: SceneLayer | undefined
  private lastContext: RenderContext | undefined
  private failedTiles = 0

  constructor(
    private readonly viewer: Viewer,
    url: string,
    callbacks: RendererCallbacks,
  ) {
    Cesium3DTileset.fromUrl(url)
      .then((tileset) => {
        if (this.destroyed || viewer.isDestroyed()) {
          tileset.destroy()
          return
        }
        this.tileset = tileset
        this.baseCenter = Cartesian3.clone(tileset.boundingSphere.center)
        tileset.tileFailed.addEventListener((error: { message?: string }) => {
          this.failedTiles += 1
          if (this.failedTiles === 1) {
            console.warn('3D Tiles content failed to load:', error.message)
          }
        })
        tileset.style = this.createStyle()
        viewer.scene.primitives.add(tileset)
        if (this.lastLayer && this.lastContext) {
          this.apply(this.lastLayer, this.lastContext)
        }
        callbacks.onReady()
      })
      .catch((error: unknown) => {
        if (this.destroyed) return
        const detail =
          error instanceof Error && error.message
            ? ` (${error.message.replace(/\.$/, '')})`
            : ''
        callbacks.onError(
          `The tileset could not be opened${detail}. Check the URL, CORS settings, or the uploaded files.`,
        )
      })
  }

  /** CPU-evaluated style: layer opacity, plus the picked feature in teal. */
  private createStyle(): Cesium3DTileStyle {
    const style = new Cesium3DTileStyle()
    const color = {
      evaluate: (feature: unknown) => color.evaluateColor(feature, new Color()),
      evaluateColor: (feature: unknown, result?: Color) => {
        const target = result ?? new Color()
        if (feature !== undefined && feature === this.highlighted) {
          return Color.clone(
            SCENE_HIGHLIGHT_COLOR.withAlpha(Math.max(this.opacity, 0.85)),
            target,
          )
        }
        return Color.fromAlpha(Color.WHITE, this.opacity, target)
      },
    }
    style.color = color
    return style
  }

  apply(layer: SceneLayer, context: RenderContext): void {
    this.lastLayer = layer
    this.lastContext = context
    const tileset = this.tileset
    if (!tileset) return
    tileset.show = layer.visible
    if (layer.opacity !== this.opacity) {
      this.opacity = layer.opacity
      tileset.makeStyleDirty()
    }
    if (this.baseCenter && layer.heightOffset !== this.appliedOffset) {
      this.appliedOffset = layer.heightOffset
      tileset.modelMatrix = heightOffsetMatrix(
        this.baseCenter,
        layer.heightOffset,
      )
    }
  }

  tick(): void {}

  focus(viewer: Viewer): boolean {
    if (!this.tileset) return false
    void viewer.flyTo(this.tileset, { duration: 1.2 })
    return true
  }

  pick(picked: unknown): PickInfo | undefined {
    if (!this.tileset) return undefined
    if (isTilesetFeature(picked) && picked.tileset === this.tileset) {
      const ids = picked.getPropertyIds()
      const attributes = ids.map(
        (id) => [id, formatValue(picked.getProperty(id))] as const,
      )
      const titleKey = TITLE_KEYS.find((key) => ids.includes(key))
      return {
        title: titleKey
          ? formatValue(picked.getProperty(titleKey))
          : '3D Tiles feature',
        subtitle: '3D Tiles feature',
        attributes,
      }
    }
    if (isRecord(picked) && picked.primitive === this.tileset) {
      return {
        title: '3D Tiles content',
        subtitle: 'No feature attributes',
        attributes: [],
      }
    }
    return undefined
  }

  setHighlight(picked: unknown): void {
    this.highlighted = isTilesetFeature(picked) ? picked : undefined
    this.tileset?.makeStyleDirty()
  }

  clearHighlight(): void {
    if (!this.highlighted) return
    this.highlighted = undefined
    this.tileset?.makeStyleDirty()
  }

  destroy(): void {
    this.destroyed = true
    const tileset = this.tileset
    this.tileset = undefined
    if (tileset && !this.viewer.isDestroyed()) {
      this.viewer.scene.primitives.remove(tileset) // destroys it
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                                   CityGML                                  */
/* -------------------------------------------------------------------------- */

export interface CityObjectPickId {
  readonly sceneLayerId: string
  readonly objectIndex: number
}

const isCityObjectPickId = (value: unknown): value is CityObjectPickId =>
  isRecord(value) &&
  typeof value.sceneLayerId === 'string' &&
  typeof value.objectIndex === 'number'

interface Chunk {
  readonly primitive: Primitive
  readonly ids: CityObjectPickId[]
  appliedStyleVersion: number
}

const CHUNK_VERTEX_BUDGET = 60_000
const CHUNK_OBJECT_BUDGET = 2_000

const createAppearance = (translucent: boolean) =>
  new PerInstanceColorAppearance({ translucent, closed: false, flat: false })

export const boundsSphere = (result: CityGmlParseResult): BoundingSphere => {
  const b = result.bounds
  if (!b) return new BoundingSphere(Cartesian3.ZERO, 1)
  const corners = [
    [b.west, b.south],
    [b.west, b.north],
    [b.east, b.south],
    [b.east, b.north],
  ].flatMap(([lon, lat]) => [
    Cartesian3.fromDegrees(lon!, lat!, b.minHeight),
    Cartesian3.fromDegrees(lon!, lat!, b.maxHeight),
  ])
  return BoundingSphere.fromPoints(corners)
}

export class CityGmlRenderer implements SceneLayerRenderer {
  private readonly collection = new PrimitiveCollection()
  private readonly chunks: Chunk[] = []
  private readonly chunkOfObject: Int32Array
  private readonly objects: readonly CityObject[]
  private readonly sphere: BoundingSphere
  private nextObject = 0
  private pending: Primitive | undefined
  private readyReported = false
  private styleVersion = 0
  private opacity = 1
  private visible = true
  private heightOffset = 0
  private modelMatrix = Matrix4.clone(Matrix4.IDENTITY)
  private highlightedIndex: number | undefined
  private destroyed = false

  constructor(
    private readonly viewer: Viewer,
    private readonly layerId: string,
    data: CityGmlParseResult,
    private readonly callbacks: RendererCallbacks,
  ) {
    this.objects = data.objects
    this.chunkOfObject = new Int32Array(this.objects.length).fill(-1)
    this.sphere = boundsSphere(data)
    viewer.scene.primitives.add(this.collection)
  }

  private colorFor(index: number): Color {
    const object = this.objects[index]!
    if (index === this.highlightedIndex) {
      return SCENE_HIGHLIGHT_COLOR.withAlpha(Math.max(this.opacity, 0.85))
    }
    return cityObjectColor(object.type).withAlpha(this.opacity)
  }

  private buildNextChunk(): void {
    const instances: GeometryInstance[] = []
    const ids: CityObjectPickId[] = []
    let vertices = 0
    const chunkIndex = this.chunks.length
    while (
      this.nextObject < this.objects.length &&
      vertices < CHUNK_VERTEX_BUDGET &&
      instances.length < CHUNK_OBJECT_BUDGET
    ) {
      const index = this.nextObject++
      const object = this.objects[index]!
      const mesh = triangulateCityObject(object)
      if (!mesh) continue
      vertices += countObjectVertices(object)
      const id: CityObjectPickId = {
        sceneLayerId: this.layerId,
        objectIndex: index,
      }
      const geometry = new Geometry({
        attributes: {
          position: new GeometryAttribute({
            componentDatatype: ComponentDatatype.DOUBLE,
            componentsPerAttribute: 3,
            values: mesh.positions,
          }),
          normal: new GeometryAttribute({
            componentDatatype: ComponentDatatype.FLOAT,
            componentsPerAttribute: 3,
            values: mesh.normals,
          }),
        } as unknown as ConstructorParameters<typeof Geometry>[0]['attributes'],
        indices: mesh.indices,
        primitiveType: PrimitiveType.TRIANGLES,
        boundingSphere: BoundingSphere.fromVertices(mesh.positions),
      })
      instances.push(
        new GeometryInstance({
          geometry,
          id,
          attributes: {
            color: ColorGeometryInstanceAttribute.fromColor(
              this.colorFor(index),
            ),
          },
        }),
      )
      ids.push(id)
      this.chunkOfObject[index] = chunkIndex
    }
    if (instances.length === 0) return

    const primitive = new Primitive({
      geometryInstances: instances,
      appearance: createAppearance(this.opacity < 1),
      asynchronous: false,
      modelMatrix: this.modelMatrix,
      show: true,
    })
    this.collection.add(primitive)
    this.chunks.push({ primitive, ids, appliedStyleVersion: this.styleVersion })
    this.pending = primitive
  }

  tick(context: RenderContext): void {
    if (this.destroyed) return
    // Primitive.modelMatrix must be the identity outside 3D (Cesium throws).
    if (
      !context.scene3D &&
      !Matrix4.equals(this.modelMatrix, Matrix4.IDENTITY)
    ) {
      this.setModelMatrix(Matrix4.IDENTITY)
    }
    if (this.pending) {
      if (!this.pending.ready) return
      this.pending = undefined
    }
    if (this.nextObject < this.objects.length) {
      try {
        this.buildNextChunk()
      } catch (error) {
        this.nextObject = this.objects.length
        this.callbacks.onError(
          `3D geometry could not be built${error instanceof Error ? `: ${error.message}` : '.'}`,
        )
        return
      }
      this.callbacks.onProgress(this.nextObject / this.objects.length)
      return
    }
    if (!this.readyReported) {
      this.readyReported = true
      this.callbacks.onReady()
    }
    this.applyStyleToReadyChunks()
  }

  private applyStyleToReadyChunks(): void {
    for (const chunk of this.chunks) {
      if (chunk.appliedStyleVersion === this.styleVersion) continue
      if (!chunk.primitive.ready) continue
      for (const id of chunk.ids) {
        const attributes = chunk.primitive.getGeometryInstanceAttributes(id) as
          { color: Uint8Array } | undefined
        if (!attributes) continue
        attributes.color = ColorGeometryInstanceAttribute.toValue(
          this.colorFor(id.objectIndex),
          attributes.color,
        )
      }
      chunk.appliedStyleVersion = this.styleVersion
    }
  }

  apply(layer: SceneLayer, context: RenderContext): void {
    if (this.visible !== layer.visible) {
      this.visible = layer.visible
      this.collection.show = layer.visible
    }
    if (this.opacity !== layer.opacity) {
      const translucencyChanged = this.opacity < 1 !== layer.opacity < 1
      this.opacity = layer.opacity
      this.styleVersion += 1
      if (translucencyChanged) {
        for (const chunk of this.chunks) {
          chunk.primitive.appearance = createAppearance(this.opacity < 1)
        }
      }
    }
    this.heightOffset = layer.heightOffset
    this.setModelMatrix(
      context.scene3D
        ? heightOffsetMatrix(this.sphere.center, layer.heightOffset)
        : Matrix4.IDENTITY,
    )
    this.applyStyleToReadyChunks()
  }

  private setModelMatrix(matrix: Matrix4): void {
    if (Matrix4.equals(matrix, this.modelMatrix)) return
    this.modelMatrix = Matrix4.clone(matrix)
    for (const chunk of this.chunks) {
      chunk.primitive.modelMatrix = Matrix4.clone(matrix)
    }
  }

  focus(viewer: Viewer): boolean {
    const center = Cartesian3.add(
      this.sphere.center,
      Matrix4.getTranslation(
        heightOffsetMatrix(this.sphere.center, this.heightOffset),
        new Cartesian3(),
      ),
      new Cartesian3(),
    )
    viewer.camera.flyToBoundingSphere(
      new BoundingSphere(center, Math.max(this.sphere.radius, 50)),
      {
        duration: 1.2,
        offset: new HeadingPitchRange(
          0,
          -0.55,
          Math.max(this.sphere.radius, 50) * 2.4,
        ),
      },
    )
    return true
  }

  pick(picked: unknown): PickInfo | undefined {
    if (!isRecord(picked) || !isCityObjectPickId(picked.id)) return undefined
    if (picked.id.sceneLayerId !== this.layerId) return undefined
    const object = this.objects[picked.id.objectIndex]
    if (!object) return undefined
    const name = object.attributes.find(([key]) => key === 'name')?.[1]
    return {
      title: name ?? object.id,
      subtitle: `${object.type}${object.lod !== undefined ? ` · LOD${object.lod}` : ''}`,
      attributes: [['gml:id', object.id], ...object.attributes],
    }
  }

  setHighlight(picked: unknown): void {
    const index =
      isRecord(picked) && isCityObjectPickId(picked.id)
        ? picked.id.objectIndex
        : undefined
    this.setHighlightIndex(index)
  }

  clearHighlight(): void {
    this.setHighlightIndex(undefined)
  }

  private setHighlightIndex(index: number | undefined): void {
    if (index === this.highlightedIndex) return
    const previous = this.highlightedIndex
    this.highlightedIndex = index
    for (const objectIndex of [previous, index]) {
      if (objectIndex === undefined) continue
      const chunk = this.chunks[this.chunkOfObject[objectIndex] ?? -1]
      if (!chunk?.primitive.ready) continue
      const attributes = chunk.primitive.getGeometryInstanceAttributes(
        chunk.ids.find((id) => id.objectIndex === objectIndex),
      ) as { color: Uint8Array } | undefined
      if (attributes) {
        attributes.color = ColorGeometryInstanceAttribute.toValue(
          this.colorFor(objectIndex),
          attributes.color,
        )
      }
    }
  }

  destroy(): void {
    this.destroyed = true
    if (!this.viewer.isDestroyed()) {
      this.viewer.scene.primitives.remove(this.collection) // destroys children
    }
  }
}
