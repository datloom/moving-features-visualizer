/**
 * Pixel math for choosing a Time Query by dragging across a property graph.
 * Every graph in the Temporal Properties panel draws the active window
 * [startTime, endTime] linearly across its plot area, so a horizontal pixel
 * maps straight to a time. Kept DOM-free so it is cheap to test.
 */

/** Space between a graph's edges and its plot area, in pixels. */
export interface PlotInsets {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

/** Pixels a pointer must travel before a press becomes a drag. */
export const TIME_RANGE_DRAG_THRESHOLD_PX = 4

/** The plot area's horizontal bounds for a graph of the given width. */
export const plotBounds = (
  width: number,
  insets: PlotInsets,
): { readonly left: number; readonly right: number } => ({
  left: insets.left,
  right: Math.max(insets.left, width - insets.right),
})

/** Whether an element-relative point lies inside the plot area. */
export const insidePlot = (
  x: number,
  y: number,
  width: number,
  height: number,
  insets: PlotInsets,
): boolean =>
  x >= insets.left &&
  x <= width - insets.right &&
  y >= insets.top &&
  y <= height - insets.bottom

/** The time drawn at x, clamped to the window. */
export const timeAtPixel = (
  x: number,
  left: number,
  right: number,
  startTime: number,
  endTime: number,
): number => {
  if (!(right > left)) return startTime
  const ratio = Math.min(Math.max((x - left) / (right - left), 0), 1)
  return Math.round(startTime + ratio * (endTime - startTime))
}

/**
 * The time range between two x positions, earlier first, or undefined when
 * the pointer moved too little to mean a drag or the range would be empty.
 */
export const timeRangeBetweenPixels = (
  fromX: number,
  toX: number,
  left: number,
  right: number,
  startTime: number,
  endTime: number,
  threshold = TIME_RANGE_DRAG_THRESHOLD_PX,
): { readonly start: number; readonly end: number } | undefined => {
  if (Math.abs(toX - fromX) < threshold) return undefined
  const a = timeAtPixel(fromX, left, right, startTime, endTime)
  const b = timeAtPixel(toX, left, right, startTime, endTime)
  const start = Math.min(a, b)
  const end = Math.max(a, b)
  return end > start ? { start, end } : undefined
}
