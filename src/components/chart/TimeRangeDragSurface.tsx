import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'

import { useTimeStore } from '../../store/timeStore'
import {
  insidePlot,
  plotBounds,
  timeAtPixel,
  timeRangeBetweenPixels,
  TIME_RANGE_DRAG_THRESHOLD_PX,
  type PlotInsets,
} from '../../visualization/chart/timeRangeSelection'

const NO_INSETS: PlotInsets = { top: 0, right: 0, bottom: 0, left: 0 }

const formatTime = (time: number): string =>
  new Date(time).toISOString().slice(11, 19)

interface Drag {
  readonly pointerId: number
  readonly originX: number
  readonly left: number
  readonly right: number
  readonly startTime: number
  readonly endTime: number
}

interface Selection {
  readonly left: number
  readonly width: number
  readonly label: string
}

/**
 * Wraps a property graph so a horizontal drag across its plot area applies a
 * Time Query for the dragged range, and a double-click clears it. The graph
 * must draw the active window [startTime, endTime] linearly between the
 * insets. A press that barely moves stays a click, so clicks on the graph
 * (such as jumping to an Image sample) keep working.
 */
export function TimeRangeDragSurface({
  children,
  className,
  insets = NO_INSETS,
}: {
  readonly children: ReactNode
  readonly className?: string
  readonly insets?: PlotInsets
}) {
  const dragRef = useRef<Drag | undefined>(undefined)
  const suppressClickRef = useRef(false)
  const [selection, setSelection] = useState<Selection>()

  const cancel = () => {
    dragRef.current = undefined
    setSelection(undefined)
  }

  // Escape abandons a drag in progress.
  const dragging = selection !== undefined
  useEffect(() => {
    if (!dragging) return undefined
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      dragRef.current = undefined
      setSelection(undefined)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dragging])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    if (!insidePlot(x, y, rect.width, rect.height, insets)) return
    const { startTime, endTime } = useTimeStore.getState()
    if (!(endTime > startTime)) return
    const { left, right } = plotBounds(rect.width, insets)
    dragRef.current = {
      pointerId: event.pointerId,
      originX: x,
      left,
      right,
      startTime,
      endTime,
    }
    suppressClickRef.current = false
    // Keep receiving moves when the pointer leaves the graph mid-drag.
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.min(
      Math.max(event.clientX - rect.left, drag.left),
      drag.right,
    )
    if (
      selection === undefined &&
      Math.abs(x - drag.originX) < TIME_RANGE_DRAG_THRESHOLD_PX
    )
      return
    const left = Math.min(drag.originX, x)
    const right = Math.max(drag.originX, x)
    const at = (pixel: number) =>
      formatTime(
        timeAtPixel(pixel, drag.left, drag.right, drag.startTime, drag.endTime),
      )
    setSelection({
      left,
      width: right - left,
      label: `${at(left)} – ${at(right)}`,
    })
  }

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.min(
      Math.max(event.clientX - rect.left, drag.left),
      drag.right,
    )
    const range = timeRangeBetweenPixels(
      drag.originX,
      x,
      drag.left,
      drag.right,
      drag.startTime,
      drag.endTime,
    )
    cancel()
    if (!range) return
    // The click that ends a drag must not also act as a click.
    suppressClickRef.current = true
    useTimeStore.getState().applyTimeQuery(range.start, range.end)
  }

  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return
    suppressClickRef.current = false
    event.stopPropagation()
    event.preventDefault()
  }

  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (
      !insidePlot(
        event.clientX - rect.left,
        event.clientY - rect.top,
        rect.width,
        rect.height,
        insets,
      )
    )
      return
    const time = useTimeStore.getState()
    if (time.queryActive) time.resetTimeQuery()
  }

  return (
    <div
      className={`time-range-drag-surface ${className ?? ''}`}
      onClickCapture={onClickCapture}
      onDoubleClick={onDoubleClick}
      onLostPointerCapture={cancel}
      onPointerCancel={cancel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      {children}
      {selection ? (
        <div
          aria-hidden="true"
          className="time-range-selection"
          style={{
            left: selection.left,
            width: selection.width,
            top: insets.top,
            bottom: insets.bottom,
          }}
        >
          <span>{selection.label}</span>
        </div>
      ) : null}
    </div>
  )
}
