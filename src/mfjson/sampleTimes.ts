import type { Timestamp } from './types'

const timeCache = new WeakMap<readonly { time: Timestamp }[], Timestamp[]>()

/**
 * The `time` of every sample, cached per samples array. Samples are never
 * mutated, and per-frame lookups would otherwise rebuild this array on
 * every call.
 */
export const sampleTimes = (
  samples: readonly { readonly time: Timestamp }[],
): readonly Timestamp[] => {
  let times = timeCache.get(samples)
  if (!times) {
    times = samples.map((sample) => sample.time)
    timeCache.set(samples, times)
  }
  return times
}

/** The largest index with `times[index] <= time`, or -1. `times` must be sorted. */
export const floorTimeIndex = (
  times: readonly Timestamp[],
  time: Timestamp,
): number => {
  let low = 0
  let high = times.length - 1
  let floor = -1
  while (low <= high) {
    const middle = (low + high) >>> 1
    if (times[middle]! <= time) {
      floor = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return floor
}
