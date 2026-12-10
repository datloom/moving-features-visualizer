import { useSceneLayerStore } from '../../store/sceneLayerStore'
import { Icon } from '../ui/Icon'

/** Attribute card for the 3D Tiles feature / CityGML object clicked on the map. */
export function ScenePickInfo() {
  const picked = useSceneLayerStore((state) => state.pickedObject)
  if (!picked) return null

  return (
    <section aria-label="Selected 3D object" className="scene-pick-info">
      <header>
        <div>
          <span className="selection-kicker">
            <span />
            {picked.layerName}
          </span>
          <h2 title={picked.title}>{picked.title}</h2>
          {picked.subtitle ? <p>{picked.subtitle}</p> : null}
        </div>
        <button
          aria-label="Close 3D object details"
          className="scene-layer-icon-button"
          onClick={() =>
            useSceneLayerStore.getState().setPickedObject(undefined)
          }
          type="button"
        >
          <Icon name="x" size={15} />
        </button>
      </header>
      {picked.attributes.length > 0 ? (
        <dl>
          {picked.attributes.map(([key, value]) => (
            <div key={key}>
              <dt title={key}>{key}</dt>
              <dd title={value}>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="scene-pick-empty">This object has no attributes.</p>
      )}
    </section>
  )
}
