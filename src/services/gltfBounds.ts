import { Cartesian3, Matrix4, Quaternion } from 'cesium'

export interface Bounds3 {
  readonly min: readonly [number, number, number]
  readonly max: readonly [number, number, number]
}

const GLB_MAGIC = 0x46546c67 // "glTF", little-endian
const GLB_JSON_CHUNK = 0x4e4f534a // "JSON", little-endian

interface GltfNode {
  readonly children?: readonly number[]
  readonly mesh?: number
  readonly matrix?: readonly number[]
  readonly translation?: readonly number[]
  readonly rotation?: readonly number[]
  readonly scale?: readonly number[]
}

interface GltfDocument {
  readonly asset?: { readonly version?: unknown }
  readonly scene?: number
  readonly scenes?: readonly { readonly nodes?: readonly number[] }[]
  readonly nodes?: readonly GltfNode[]
  readonly meshes?: readonly {
    readonly primitives?: readonly {
      readonly attributes?: { readonly POSITION?: number }
    }[]
  }[]
  readonly accessors?: readonly {
    readonly min?: readonly number[]
    readonly max?: readonly number[]
  }[]
}

/** The glTF JSON of a .gltf or .glb file, or undefined if it is neither. */
export const readGltfDocument = (
  bytes: ArrayBuffer,
): GltfDocument | undefined => {
  const view = new DataView(bytes)
  let text: string
  if (bytes.byteLength >= 4 && view.getUint32(0, true) === GLB_MAGIC) {
    if (bytes.byteLength < 20 || view.getUint32(16, true) !== GLB_JSON_CHUNK) {
      return undefined
    }
    const length = view.getUint32(12, true)
    text = new TextDecoder().decode(new Uint8Array(bytes, 20, length))
  } else {
    text = new TextDecoder().decode(bytes)
  }
  try {
    const document = JSON.parse(text) as GltfDocument | null
    return typeof document?.asset?.version === 'string' ? document : undefined
  } catch {
    return undefined
  }
}

const nodeMatrix = (node: GltfNode): Matrix4 => {
  if (node.matrix?.length === 16) {
    return Matrix4.fromColumnMajorArray([...node.matrix])
  }
  const [tx = 0, ty = 0, tz = 0] = node.translation ?? []
  const [rx = 0, ry = 0, rz = 0, rw = 1] = node.rotation ?? []
  const [sx = 1, sy = 1, sz = 1] = node.scale ?? []
  return Matrix4.fromTranslationQuaternionRotationScale(
    new Cartesian3(tx, ty, tz),
    new Quaternion(rx, ry, rz, rw),
    new Cartesian3(sx, sy, sz),
  )
}

/**
 * The bounding box of the default scene in glTF axes, from the POSITION
 * accessors' min/max and the node transforms. Undefined when the file has
 * no scene geometry with min/max (they are required by glTF, but a file
 * may omit them).
 */
export const gltfBounds = (document: GltfDocument): Bounds3 | undefined => {
  const scene = document.scenes?.[document.scene ?? 0]
  if (!scene) return undefined
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const corner = new Cartesian3()

  const visit = (nodeIndex: number, parent: Matrix4, depth: number) => {
    const node = document.nodes?.[nodeIndex]
    if (!node || depth > 64) return
    const world = Matrix4.multiply(parent, nodeMatrix(node), new Matrix4())
    const mesh =
      node.mesh === undefined ? undefined : document.meshes?.[node.mesh]
    for (const primitive of mesh?.primitives ?? []) {
      const position = primitive.attributes?.POSITION
      const accessor =
        position === undefined ? undefined : document.accessors?.[position]
      if (accessor?.min?.length !== 3 || accessor.max?.length !== 3) continue
      for (let i = 0; i < 8; i += 1) {
        Cartesian3.fromElements(
          (i & 1 ? accessor.max : accessor.min)[0]!,
          (i & 2 ? accessor.max : accessor.min)[1]!,
          (i & 4 ? accessor.max : accessor.min)[2]!,
          corner,
        )
        Matrix4.multiplyByPoint(world, corner, corner)
        min[0] = Math.min(min[0]!, corner.x)
        min[1] = Math.min(min[1]!, corner.y)
        min[2] = Math.min(min[2]!, corner.z)
        max[0] = Math.max(max[0]!, corner.x)
        max[1] = Math.max(max[1]!, corner.y)
        max[2] = Math.max(max[2]!, corner.z)
      }
    }
    for (const child of node.children ?? []) visit(child, world, depth + 1)
  }

  for (const root of scene.nodes ?? []) visit(root, Matrix4.IDENTITY, 0)
  if (!Number.isFinite(min[0]!)) return undefined
  return {
    min: [min[0]!, min[1]!, min[2]!],
    max: [max[0]!, max[1]!, max[2]!],
  }
}
