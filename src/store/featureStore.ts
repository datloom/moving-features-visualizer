import { create } from 'zustand'

import type {
  MovingFeature,
  TemporalGeometry,
  TemporalProperty,
} from '../mfjson/types'
import {
  isDerivedMeasureSegment,
  type DerivedMeasureSegment,
} from '../services/moving-features-api/derivedMeasureProperty'

export interface FeatureState {
  readonly features: readonly MovingFeature[]
  readonly selectedFeatureId?: string
  /**
   * Incremented whenever the map should move the camera to the selected
   * feature (Feature Explorer click, "Fit selected trajectory").
   */
  readonly focusRevision: number
  /**
   * Incremented whenever the whole dataset is replaced (load or dataset
   * switch), so views rebuild even when Feature IDs repeat across datasets.
   */
  readonly datasetGeneration: number
  /**
   * Features left off the map and Space-Time view, in dataset order. Hidden
   * Features stay in the dataset: they keep their place in the list, the
   * timeline range and the charts.
   */
  readonly hiddenFeatureIds: readonly string[]
}

export interface FeatureActions {
  replaceFeatures: (features: readonly MovingFeature[]) => void
  /** Puts a previously loaded dataset back, keeping its selection. */
  restoreFeatures: (
    features: readonly MovingFeature[],
    selectedFeatureId: string | undefined,
    hiddenFeatureIds?: readonly string[],
  ) => void
  appendFeatures: (features: readonly MovingFeature[]) => void
  appendTemporalData: (
    featureId: string,
    geometry: readonly TemporalGeometry[],
    properties: readonly TemporalProperty[],
  ) => void
  /**
   * Session-only: replaces any previously derived Measure segments for
   * `metric` on this feature with `segments` (recompute), leaving every
   * other TemporalProperty — including a source property that happens to
   * share the same name — completely untouched. Never mutates the original
   * MF-JSON, never touches the server or any other feature.
   */
  setDerivedMeasureSegments: (
    featureId: string,
    metric: string,
    segments: readonly DerivedMeasureSegment[],
  ) => void
  selectFeature: (featureId: string | undefined) => void
  /** Selects the feature and asks the map to move to it. */
  focusFeature: (featureId: string) => void
  /** Asks the map to move to the current selection, showing it if hidden. */
  requestFeatureFocus: () => void
  /** Shows or hides these Features; unknown IDs are ignored. */
  setFeaturesVisible: (featureIds: readonly string[], visible: boolean) => void
}

export type FeatureStore = FeatureState & FeatureActions

export const initialFeatureState: FeatureState = {
  features: [],
  selectedFeatureId: undefined,
  focusRevision: 0,
  datasetGeneration: 0,
  hiddenFeatureIds: [],
}

/** Hidden IDs that belong to `features`, in dataset order. */
const hiddenInOrder = (
  features: readonly MovingFeature[],
  hidden: ReadonlySet<string>,
): readonly string[] =>
  hidden.size === 0
    ? []
    : features.filter(({ id }) => hidden.has(id)).map(({ id }) => id)

const withoutHidden = (
  state: FeatureState,
  featureId: string | undefined,
): readonly string[] =>
  featureId !== undefined && state.hiddenFeatureIds.includes(featureId)
    ? state.hiddenFeatureIds.filter((id) => id !== featureId)
    : state.hiddenFeatureIds

// Segments and properties are never mutated, so each one is serialized at
// most once. Without this, every page appended by pagination re-serialized
// all the samples already loaded.
const memoizedFingerprint = <Value extends object>(
  compute: (value: Value) => string,
): ((value: Value) => string) => {
  const cache = new WeakMap<Value, string>()
  return (value) => {
    let key = cache.get(value)
    if (key === undefined) {
      key = compute(value)
      cache.set(value, key)
    }
    return key
  }
}

const geometryFingerprint = memoizedFingerprint(
  (segment: TemporalGeometry): string =>
    JSON.stringify([
      segment.id,
      segment.type,
      segment.interpolation,
      segment.samples,
    ]),
)

const propertyFingerprint = memoizedFingerprint(
  (property: TemporalProperty): string =>
    JSON.stringify([
      property.type,
      property.name,
      property.interpolation,
      property.form,
      property.type === 'Measure' ? property.unit : undefined,
      property.samples,
    ]),
)

const uniqueAdditions = <Value>(
  existingKeys: Set<string>,
  values: readonly Value[],
  fingerprint: (value: Value) => string,
): Value[] => {
  const additions: Value[] = []
  for (const value of values) {
    const key = fingerprint(value)
    if (existingKeys.has(key)) continue
    existingKeys.add(key)
    additions.push(value)
  }
  return additions
}

export const useFeatureStore = create<FeatureStore>((set) => ({
  ...initialFeatureState,
  replaceFeatures: (features) =>
    set((state) => ({
      features: [...features],
      selectedFeatureId: features[0]?.id,
      datasetGeneration: state.datasetGeneration + 1,
      hiddenFeatureIds: [],
    })),
  restoreFeatures: (features, selectedFeatureId, hiddenFeatureIds = []) =>
    set((state) => ({
      features: [...features],
      selectedFeatureId:
        selectedFeatureId !== undefined &&
        features.some(({ id }) => id === selectedFeatureId)
          ? selectedFeatureId
          : features[0]?.id,
      datasetGeneration: state.datasetGeneration + 1,
      hiddenFeatureIds: hiddenInOrder(features, new Set(hiddenFeatureIds)),
    })),
  appendFeatures: (features) =>
    set((state) => {
      const existingIds = new Set(state.features.map(({ id }) => id))
      const additions = features.filter(({ id }) => !existingIds.has(id))
      return additions.length === 0
        ? state
        : { ...state, features: [...state.features, ...additions] }
    }),
  appendTemporalData: (featureId, geometry, properties) =>
    set((state) => {
      let changed = false
      const features = state.features.map((feature) => {
        if (feature.id !== featureId) return feature
        const geometryKeys = new Set(
          feature.temporalGeometry.segments.map(geometryFingerprint),
        )
        const propertyKeys = new Set(
          feature.temporalProperties.map(propertyFingerprint),
        )
        const newGeometry = uniqueAdditions(
          geometryKeys,
          geometry,
          geometryFingerprint,
        )
        const newProperties = uniqueAdditions(
          propertyKeys,
          properties,
          propertyFingerprint,
        )
        if (newGeometry.length === 0 && newProperties.length === 0)
          return feature
        changed = true
        return {
          ...feature,
          temporalGeometry: {
            segments: [...feature.temporalGeometry.segments, ...newGeometry],
          },
          temporalProperties: [...feature.temporalProperties, ...newProperties],
        }
      })
      // Nothing new: keep the same state so subscribers do not re-render.
      return changed ? { ...state, features } : state
    }),
  setDerivedMeasureSegments: (featureId, metric, segments) =>
    set((state) => ({
      ...state,
      features: state.features.map((feature) => {
        if (feature.id !== featureId) return feature
        const retained = feature.temporalProperties.filter(
          (property) =>
            !(isDerivedMeasureSegment(property) && property.metric === metric),
        )
        return {
          ...feature,
          temporalProperties: [...retained, ...segments],
        }
      }),
    })),
  selectFeature: (selectedFeatureId) => set({ selectedFeatureId }),
  focusFeature: (selectedFeatureId) =>
    set((state) => ({
      selectedFeatureId,
      focusRevision: state.focusRevision + 1,
      hiddenFeatureIds: withoutHidden(state, selectedFeatureId),
    })),
  requestFeatureFocus: () =>
    set((state) => ({
      focusRevision: state.focusRevision + 1,
      hiddenFeatureIds: withoutHidden(state, state.selectedFeatureId),
    })),
  setFeaturesVisible: (featureIds, visible) =>
    set((state) => {
      const hidden = new Set(state.hiddenFeatureIds)
      for (const featureId of featureIds) {
        if (visible) hidden.delete(featureId)
        else hidden.add(featureId)
      }
      return { hiddenFeatureIds: hiddenInOrder(state.features, hidden) }
    }),
}))
