import type { ReactNode } from 'react'

export function PropertyChartHeader({
  properties,
  titleId,
  trailing,
}: {
  readonly properties: readonly {
    readonly name: string
    readonly type: 'Measure' | 'Text' | 'Image'
    readonly interpolation: string
  }[]
  /** Put on the first title, for the panel's `aria-labelledby`. */
  readonly titleId?: string
  readonly trailing?: ReactNode
}) {
  return (
    <header className="measure-chart-header">
      <div>
        {properties.map((property, index) => (
          <div key={`${property.type}:${property.name}`}>
            <h2 id={index === 0 ? titleId : undefined}>{property.name}</h2>
            <p>
              {property.type} · {property.interpolation} interpolation
            </p>
          </div>
        ))}
      </div>
      {trailing}
    </header>
  )
}
