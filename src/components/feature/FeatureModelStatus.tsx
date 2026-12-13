import type { MovingFeature, MovingPoint } from '../../mfjson/types'
import { useModelDisplayStore } from '../../store/modelDisplayStore'

const modelFileName = (href: string): string => {
  if (href.startsWith('data:')) return 'Embedded model'
  const path = href.split(/[?#]/)[0] ?? href
  const name = path.split('/').filter(Boolean).at(-1) ?? href
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

/**
 * The 3D model (MF-JSON `base`) of the selected feature: which file, whether
 * it loaded, and why the data's model or orientations were not used.
 */
export function FeatureModelStatus({
  feature,
}: {
  readonly feature: MovingFeature
}) {
  const segment = feature.temporalGeometry.segments.find(
    (candidate): candidate is MovingPoint =>
      candidate.type === 'MovingPoint' &&
      (candidate.model !== undefined || candidate.modelIssue !== undefined),
  )
  const status = useModelDisplayStore((store) =>
    segment?.model ? store.statuses[segment.model.href] : undefined,
  )
  if (!segment) return null
  const { model, modelIssue } = segment

  const state = !model
    ? 'Shown as a point.'
    : status?.state === 'ready'
      ? 'Loaded. Shown on the 3D map when 3D models are on.'
      : status?.state === 'failed'
        ? `Could not load: ${status.reason} Shown as a point.`
        : 'Loading…'

  return (
    <div aria-label="3D model" className="feature-model-status" role="group">
      <strong>3D model</strong>
      {model ? (
        <p className="feature-model-name" title={model.sourceHref}>
          {modelFileName(model.sourceHref)}
        </p>
      ) : null}
      <p
        className={`feature-model-state${status?.state === 'failed' ? ' is-error' : ''}`}
      >
        {state}
      </p>
      {modelIssue ? <p className="feature-model-issue">{modelIssue}</p> : null}
    </div>
  )
}
