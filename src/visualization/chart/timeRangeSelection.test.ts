import { describe, expect, it } from 'vitest'

import {
  insidePlot,
  plotBounds,
  timeAtPixel,
  timeRangeBetweenPixels,
} from './timeRangeSelection'

const insets = { top: 10, right: 20, bottom: 30, left: 100 }

describe('time range selection', () => {
  it('finds the plot area inside the insets', () => {
    expect(plotBounds(500, insets)).toEqual({ left: 100, right: 480 })
    expect(plotBounds(50, insets)).toEqual({ left: 100, right: 100 })
    expect(insidePlot(100, 10, 500, 200, insets)).toBe(true)
    expect(insidePlot(99, 50, 500, 200, insets)).toBe(false)
    expect(insidePlot(300, 171, 500, 200, insets)).toBe(false)
  })

  it('maps pixels linearly onto the window and clamps them to it', () => {
    expect(timeAtPixel(100, 100, 500, 1_000, 2_000)).toBe(1_000)
    expect(timeAtPixel(300, 100, 500, 1_000, 2_000)).toBe(1_500)
    expect(timeAtPixel(900, 100, 500, 1_000, 2_000)).toBe(2_000)
    expect(timeAtPixel(0, 100, 500, 1_000, 2_000)).toBe(1_000)
    expect(timeAtPixel(300, 100, 100, 1_000, 2_000)).toBe(1_000)
  })

  it('returns the dragged range earlier first, ignoring a mere click', () => {
    expect(timeRangeBetweenPixels(400, 200, 100, 500, 0, 4_000)).toEqual({
      start: 1_000,
      end: 3_000,
    })
    expect(timeRangeBetweenPixels(200, 203, 100, 500, 0, 4_000)).toBeUndefined()
    // Both ends past the same edge clamp to one instant: nothing to query.
    expect(timeRangeBetweenPixels(10, 60, 100, 500, 0, 4_000)).toBeUndefined()
  })
})
