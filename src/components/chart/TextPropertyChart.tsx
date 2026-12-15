import { useEffect, useId, useRef } from 'react'
import { LineChart, ScatterChart } from 'echarts/charts'
import {
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components'
import { init, use as registerEChartsModules, type ECharts } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'

import type { TextTemporalProperty } from '../../mfjson/types'
import { useTimeStore } from '../../store/timeStore'
import {
  buildTextChartOption,
  buildTextCurrentTimeMarkerOption,
  resolveTextValue,
} from '../../visualization/chart/textChartAdapter'
import { PROPERTY_COMPARISON_GRID } from '../../visualization/chart/propertyComparisonLayout'
import { PropertyChartHeader } from './PropertyChartHeader'
import { TimeRangeDragSurface } from './TimeRangeDragSurface'

registerEChartsModules([
  LineChart,
  ScatterChart,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
  CanvasRenderer,
])

export function TextPropertyChart({
  featureId,
  propertyName,
  properties,
}: {
  readonly featureId: string
  readonly propertyName: string
  readonly properties: readonly TextTemporalProperty[]
}) {
  const titleId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts | null>(null)
  const startTime = useTimeStore((state) => state.startTime)
  const endTime = useTimeStore((state) => state.endTime)
  // A string: re-renders when the shown value changes, not every tick.
  const currentValue = useTimeStore((state) =>
    resolveTextValue(properties, state.currentTime, state.playbackRate),
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const chart = init(container, undefined, { renderer: 'canvas' })
    chartRef.current = chart
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) chart.resize()
    })
    resizeObserver.observe(container)
    const unsubscribe = useTimeStore.subscribe((state, previous) => {
      if (state.currentTime === previous.currentTime) return
      chart.setOption(
        buildTextCurrentTimeMarkerOption(
          featureId,
          propertyName,
          state.currentTime,
        ),
        { lazyUpdate: true },
      )
    })
    return () => {
      unsubscribe()
      resizeObserver.disconnect()
      chartRef.current = null
      chart.dispose()
    }
  }, [featureId, propertyName])

  useEffect(() => {
    chartRef.current?.setOption(
      buildTextChartOption(
        featureId,
        propertyName,
        properties,
        useTimeStore.getState().currentTime,
        startTime,
        endTime,
      ),
      { notMerge: true },
    )
  }, [featureId, propertyName, properties, startTime, endTime])

  return (
    <section aria-labelledby={titleId} className="measure-chart-panel">
      <PropertyChartHeader
        titleId={titleId}
        properties={[
          {
            name: propertyName,
            type: 'Text',
            interpolation: properties[0]?.interpolation ?? 'Discrete',
          },
        ]}
        trailing={
          <output
            aria-label={`Current ${propertyName}`}
            className="measure-current-value"
          >
            {currentValue ?? 'No data'}
          </output>
        }
      />
      <TimeRangeDragSurface
        className="measure-chart-drag-surface"
        insets={PROPERTY_COMPARISON_GRID}
      >
        <div
          aria-label={`${propertyName} categorical timeline`}
          className="measure-chart-canvas"
          ref={containerRef}
          role="img"
        />
      </TimeRangeDragSurface>
    </section>
  )
}
