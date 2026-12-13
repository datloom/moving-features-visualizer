import { describe, expect, it } from 'vitest'

import { gltfBounds, readGltfDocument } from './gltfBounds'

const encode = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).buffer

const glb = (json: unknown): ArrayBuffer => {
  let text = JSON.stringify(json)
  while (text.length % 4 !== 0) text += ' '
  const chunk = new TextEncoder().encode(text)
  const bytes = new ArrayBuffer(20 + chunk.length)
  const view = new DataView(bytes)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, bytes.byteLength, true)
  view.setUint32(12, chunk.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  new Uint8Array(bytes, 20).set(chunk)
  return bytes
}

const box = (min: number[], max: number[]) => ({
  asset: { version: '2.0' },
  scenes: [{ nodes: [0] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ min, max }],
})

const expectBounds = (
  actual: ReturnType<typeof gltfBounds>,
  min: number[],
  max: number[],
) => {
  expect(actual).toBeDefined()
  actual!.min.forEach((value, axis) => expect(value).toBeCloseTo(min[axis]!))
  actual!.max.forEach((value, axis) => expect(value).toBeCloseTo(max[axis]!))
}

describe('readGltfDocument', () => {
  it('reads glTF JSON and the JSON chunk of a GLB', () => {
    const json = box([0, 0, 0], [1, 1, 1])
    expect(readGltfDocument(encode(json))?.asset?.version).toBe('2.0')
    expect(readGltfDocument(glb(json))?.asset?.version).toBe('2.0')
  })

  it('returns nothing for other files', () => {
    expect(readGltfDocument(encode({ type: 'Feature' }))).toBeUndefined()
    expect(
      readGltfDocument(new TextEncoder().encode('<html>').buffer),
    ).toBeUndefined()
  })
})

describe('gltfBounds', () => {
  it('applies node scale, rotation and translation', () => {
    const document = {
      ...box([-2, -1, -4], [2, 1, 4]),
      nodes: [
        {
          mesh: 0,
          scale: [0.5, 0.5, 0.5],
          // 90° about x: y -> z, z -> -y
          rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
          translation: [10, 0, 0],
        },
      ],
    }
    expectBounds(gltfBounds(document), [9, -2, -0.5], [11, 2, 0.5])
  })

  it('combines child transforms and several meshes', () => {
    const document = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [
        { mesh: 0, children: [1] },
        { mesh: 1, matrix: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 5, 0, 1] },
      ],
      meshes: [
        { primitives: [{ attributes: { POSITION: 0 } }] },
        { primitives: [{ attributes: { POSITION: 1 } }] },
      ],
      accessors: [
        { min: [0, 0, 0], max: [1, 1, 1] },
        { min: [0, 0, 0], max: [1, 1, 1] },
      ],
    }
    expectBounds(gltfBounds(document), [0, 0, 0], [2, 7, 2])
  })

  it('returns nothing without geometry bounds', () => {
    expect(gltfBounds({ asset: { version: '2.0' } })).toBeUndefined()
    expect(
      gltfBounds({
        ...box([0, 0, 0], [1, 1, 1]),
        nodes: [{ mesh: 0 }],
        accessors: [{}],
      }),
    ).toBeUndefined()
  })
})
