import { resolveDiscreteVisualIndex } from '../../mfjson/discreteVisualWindow'
import { floorTimeIndex, sampleTimes } from '../../mfjson/sampleTimes'
import type { TemporalWindow } from '../../mfjson/temporalWindow'
import type { ImageTemporalProperty, Timestamp } from '../../mfjson/types'

export interface ImageSample {
  readonly time: Timestamp
  readonly value: string
}

/**
 * Resolves the current Image sample across independent segments, mirroring
 * `resolveTextValue`: Discrete shows the most recently reached sample only
 * for its short visual-visibility window (see `discreteVisualWindow.ts` —
 * a presentation widening, never Step); Step holds the previous sample's
 * value but never crosses a segment gap. The returned sample carries its
 * own source `time`, which for a held Step (or widened Discrete) value may
 * differ from `currentTime` (e.g. an expanded preview should show when the
 * image actually originated, not the live playback time).
 *
 * Always evaluated against the full, unclipped segment data.
 * `TimeStore.currentTime` is already kept inside the active Time Query
 * window by the shared time store, so a Step value that became valid
 * *before* the window start (e.g. right at queryStart) still resolves
 * correctly without pre-filtering samples by the window first — doing that
 * would incorrectly lose a value like this.
 *
 * This does NOT affect thumbnails: `getVisibleImageSamples` below is
 * unrelated and always lists every real source sample regardless of
 * interpolation or this visual window.
 */
export const resolveImageSample = (
  properties: readonly ImageTemporalProperty[],
  currentTime: Timestamp,
  playbackRate = 1,
): ImageSample | undefined => {
  for (const property of properties) {
    if (property.interpolation === 'Discrete') {
      const index = resolveDiscreteVisualIndex(
        sampleTimes(property.samples),
        currentTime,
        playbackRate,
      )
      if (index !== undefined) return property.samples[index]
      continue
    }
    // The last sample at or before the current time, within the samples.
    const last = property.samples.at(-1)
    if (!last || currentTime > last.time) continue
    const index = floorTimeIndex(sampleTimes(property.samples), currentTime)
    if (index >= 0) return property.samples[index]
  }
  return undefined
}

/** Convenience wrapper over `resolveImageSample` for callers that only need the value. */
export const resolveImageValue = (
  properties: readonly ImageTemporalProperty[],
  currentTime: Timestamp,
  playbackRate = 1,
): string | undefined =>
  resolveImageSample(properties, currentTime, playbackRate)?.value

/**
 * Actual source samples across every segment, clipped to the active
 * temporal window (or the full dataset extent when no Time Query is
 * active). Never synthesizes a value at the window boundary — the
 * thumbnail timeline always represents real source samples only, so a Step
 * value valid before the window (see `resolveImageValue`) legitimately has
 * no corresponding thumbnail here.
 */
export const getVisibleImageSamples = (
  properties: readonly ImageTemporalProperty[],
  domain: TemporalWindow,
): readonly ImageSample[] =>
  properties
    .flatMap((property) => property.samples)
    .filter(
      (sample) => sample.time >= domain.start && sample.time <= domain.end,
    )
    .slice()
    .sort((first, second) => first.time - second.time)

/** Position of a timestamp across a domain as a ratio in [0, 1], clamped. */
export const timeToDomainRatio = (
  time: Timestamp,
  domain: TemporalWindow,
): number => {
  if (domain.end <= domain.start) return 0
  return Math.min(
    1,
    Math.max(0, (time - domain.start) / (domain.end - domain.start)),
  )
}
