import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { initialTimeState, useTimeStore } from '../../store/timeStore'
import { TimeRangeDragSurface } from './TimeRangeDragSurface'

// A 500 x 200 graph whose plot area runs from x 100 to 480, y 10 to 170,
// drawing 00:00:00–00:06:20 (380 s), so one pixel is one second.
const insets = { top: 10, right: 20, bottom: 30, left: 100 }

const renderSurface = () => {
  const onClick = vi.fn()
  render(
    <TimeRangeDragSurface insets={insets}>
      <button onClick={onClick} type="button">
        graph
      </button>
    </TimeRangeDragSurface>,
  )
  const graph = screen.getByRole('button', { name: 'graph' })
  const surface = graph.parentElement!
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 500,
    bottom: 200,
    width: 500,
    height: 200,
    toJSON: () => ({}),
  })
  return { graph, surface, onClick }
}

const pointer = { pointerId: 1, isPrimary: true, button: 0 }

const drag = (target: Element, fromX: number, toX: number, y = 80) => {
  fireEvent.pointerDown(target, { ...pointer, clientX: fromX, clientY: y })
  fireEvent.pointerMove(target, { ...pointer, clientX: toX, clientY: y })
  fireEvent.pointerUp(target, { ...pointer, clientX: toX, clientY: y })
}

describe('TimeRangeDragSurface', () => {
  beforeEach(() => {
    useTimeStore.setState(initialTimeState)
    useTimeStore.getState().setRange(0, 380_000)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('applies a Time Query for the dragged range, either direction', () => {
    const { graph } = renderSurface()

    drag(graph, 400, 160)

    expect(useTimeStore.getState()).toMatchObject({
      queryActive: true,
      startTime: 60_000,
      endTime: 300_000,
      fullStartTime: 0,
      fullEndTime: 380_000,
    })
  })

  it('shows the range while dragging and clamps it to the plot area', () => {
    const { graph } = renderSurface()

    fireEvent.pointerDown(graph, { ...pointer, clientX: 200, clientY: 80 })
    fireEvent.pointerMove(graph, { ...pointer, clientX: 700, clientY: 80 })

    const selection = document.querySelector<HTMLElement>(
      '.time-range-selection',
    )!
    expect(selection.style.left).toBe('200px')
    expect(selection.style.width).toBe('280px')
    expect(selection).toHaveTextContent('00:01:40 – 00:06:20')

    fireEvent.pointerUp(graph, { ...pointer, clientX: 700, clientY: 80 })
    expect(document.querySelector('.time-range-selection')).toBeNull()
    expect(useTimeStore.getState()).toMatchObject({
      startTime: 100_000,
      endTime: 380_000,
    })
  })

  it('leaves a click alone, and swallows the click that ends a drag', () => {
    const { graph, onClick } = renderSurface()

    fireEvent.pointerDown(graph, { ...pointer, clientX: 200, clientY: 80 })
    fireEvent.pointerUp(graph, { ...pointer, clientX: 202, clientY: 80 })
    fireEvent.click(graph)
    expect(onClick).toHaveBeenCalledOnce()
    expect(useTimeStore.getState().queryActive).toBe(false)

    drag(graph, 200, 300)
    fireEvent.click(graph)
    expect(onClick).toHaveBeenCalledOnce()
    fireEvent.click(graph)
    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('ignores presses outside the plot area and drags cancelled by Escape', () => {
    const { graph } = renderSurface()

    drag(graph, 50, 300)
    drag(graph, 200, 300, 190)
    expect(useTimeStore.getState().queryActive).toBe(false)

    fireEvent.pointerDown(graph, { ...pointer, clientX: 200, clientY: 80 })
    fireEvent.pointerMove(graph, { ...pointer, clientX: 300, clientY: 80 })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('.time-range-selection')).toBeNull()
    fireEvent.pointerUp(graph, { ...pointer, clientX: 300, clientY: 80 })
    expect(useTimeStore.getState().queryActive).toBe(false)
  })

  it('clears the Time Query on a double-click in the plot area', () => {
    const { graph } = renderSurface()
    drag(graph, 200, 300)
    expect(useTimeStore.getState().queryActive).toBe(true)

    fireEvent.doubleClick(graph, { clientX: 50, clientY: 80 })
    expect(useTimeStore.getState().queryActive).toBe(true)

    fireEvent.doubleClick(graph, { clientX: 200, clientY: 80 })
    expect(useTimeStore.getState()).toMatchObject({
      queryActive: false,
      startTime: 0,
      endTime: 380_000,
    })
  })
})
