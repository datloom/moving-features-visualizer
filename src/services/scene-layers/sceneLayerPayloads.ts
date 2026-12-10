import type { CityGmlParseResult } from './citygml/parseCityGml'

/**
 * Heavy per-layer data kept outside React state. Entries are created by the
 * loader once a layer's data is ready and read by the Cesium controller.
 */
export type SceneLayerPayload =
  | {
      readonly kind: '3d-tiles'
      readonly url: string
      readonly dispose?: () => Promise<void> | void
    }
  | {
      readonly kind: 'citygml'
      readonly data: CityGmlParseResult
    }

const payloads = new Map<string, SceneLayerPayload>()

export const getSceneLayerPayload = (
  id: string,
): SceneLayerPayload | undefined => payloads.get(id)

export const setSceneLayerPayload = (
  id: string,
  payload: SceneLayerPayload,
): void => {
  payloads.set(id, payload)
}

export const deleteSceneLayerPayload = async (id: string): Promise<void> => {
  const payload = payloads.get(id)
  payloads.delete(id)
  if (payload?.kind === '3d-tiles') await payload.dispose?.()
}
