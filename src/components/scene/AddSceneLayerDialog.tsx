import { useEffect, useRef, useState, type DragEvent } from 'react'
import { createPortal } from 'react-dom'

import type { AxisOrderOption } from '../../services/scene-layers/citygml/crs'
import {
  fileSetFromDroppedEntries,
  fileSetFromFileList,
} from '../../services/scene-layers/fileSet'
import {
  addCityGml,
  addTilesetFromFiles,
  addTilesetFromUrl,
  formatBytes,
  isHttpUrl,
} from '../../services/scene-layers/sceneLayerLoader'
import { Icon } from '../ui/Icon'

type Source = '3d-tiles' | 'citygml'

/** CityGML above this size triggers a "consider 3D Tiles" note. */
const LARGE_CITYGML_BYTES = 150 * 1024 * 1024

const isZip = (file: File) => /\.zip$/i.test(file.name)
const isCityGmlFile = (file: File) =>
  /\.(gml|xml|citygml|zip)$/i.test(file.name)

export function AddSceneLayerDialog({
  onClose,
}: {
  readonly onClose: () => void
}) {
  const [source, setSource] = useState<Source>('3d-tiles')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState<string>()
  const [crsOverride, setCrsOverride] = useState('')
  const [axisOrder, setAxisOrder] = useState<AxisOrderOption>('auto')
  const [pendingCityGml, setPendingCityGml] = useState<readonly File[]>()
  const folderInputRef = useRef<HTMLInputElement>(null)
  const zipInputRef = useRef<HTMLInputElement>(null)
  const gmlInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const switchSource = (next: Source) => {
    setSource(next)
    setError(undefined)
    setPendingCityGml(undefined)
  }

  const startTilesetZip = (file: File) => {
    addTilesetFromFiles({ type: 'zip', file }, name)
    onClose()
  }

  const startTilesetFiles = (files: FileList | readonly File[]) => {
    const fileSet = fileSetFromFileList([...files])
    if (fileSet.size === 0) {
      setError('The selected folder is empty.')
      return
    }
    addTilesetFromFiles(
      { type: 'files', files: fileSet, label: '3D Tiles' },
      name,
    )
    onClose()
  }

  const submitUrl = () => {
    const trimmed = url.trim()
    if (!isHttpUrl(trimmed)) {
      setError('Enter an http(s) URL that points to a tileset JSON file.')
      return
    }
    addTilesetFromUrl(trimmed, name)
    onClose()
  }

  const startCityGml = (files: readonly File[]) => {
    addCityGml(
      files,
      { override: crsOverride.trim() || undefined, axisOrder },
      name,
    )
    onClose()
  }

  const chooseCityGml = (files: readonly File[]) => {
    const accepted = files.filter(isCityGmlFile)
    if (accepted.length === 0) {
      setError('Choose .gml, .xml or .zip files containing CityGML.')
      return
    }
    setError(undefined)
    const total = accepted.reduce((sum, file) => sum + file.size, 0)
    if (total > LARGE_CITYGML_BYTES) {
      setPendingCityGml(accepted)
      return
    }
    startCityGml(accepted)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragOver(false)
    setError(undefined)
    const files = [...event.dataTransfer.files]
    if (source === 'citygml') {
      chooseCityGml(files)
      return
    }
    // 3D Tiles: a single ZIP, or folders / loose files.
    if (files.length === 1 && files[0] && isZip(files[0])) {
      startTilesetZip(files[0])
      return
    }
    // Entries must be read synchronously during the drop event.
    const entries = [...event.dataTransfer.items]
      .map((item) => item.webkitGetAsEntry?.())
      .filter((entry): entry is FileSystemEntry => Boolean(entry))
    if (entries.length === 0) {
      setError('Drop a 3D Tiles folder or a ZIP archive.')
      return
    }
    void fileSetFromDroppedEntries(entries)
      .then((fileSet) => {
        if (fileSet.size === 0) {
          setError('The dropped folder is empty.')
          return
        }
        const folder = entries.find((entry) => entry.isDirectory)?.name
        addTilesetFromFiles(
          { type: 'files', files: fileSet, label: folder ?? '3D Tiles' },
          name,
        )
        onClose()
      })
      .catch(() => setError('The dropped items could not be read.'))
  }

  const dropZoneProps = {
    className: `file-drop-zone ${dragOver ? 'is-drag-over' : ''}`,
    onDragEnter: (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault()
      setDragOver(true)
    },
    onDragLeave: () => setDragOver(false),
    onDragOver: (event: DragEvent<HTMLDivElement>) => event.preventDefault(),
    onDrop: handleDrop,
  }

  return createPortal(
    <div className="upload-backdrop" role="presentation">
      <section
        aria-labelledby="scene-layer-dialog-title"
        aria-modal="true"
        className="upload-dialog scene-layer-dialog"
        role="dialog"
      >
        <header className="upload-dialog-header">
          <div>
            <span>Scene Layers</span>
            <h2 id="scene-layer-dialog-title">Add a 3D layer</h2>
          </div>
          <button
            aria-label="Close add 3D layer dialog"
            className="icon-button"
            onClick={onClose}
            type="button"
          >
            <Icon name="x" />
          </button>
        </header>

        <div
          aria-label="3D layer format"
          className="data-source-tabs"
          role="tablist"
        >
          <button
            aria-selected={source === '3d-tiles'}
            onClick={() => switchSource('3d-tiles')}
            role="tab"
            type="button"
          >
            3D Tiles
          </button>
          <button
            aria-selected={source === 'citygml'}
            onClick={() => switchSource('citygml')}
            role="tab"
            type="button"
          >
            CityGML
          </button>
        </div>

        <div className="scene-layer-dialog-body">
          <label className="server-field">
            Layer name (optional)
            <input
              onChange={(event) => setName(event.currentTarget.value)}
              placeholder="Uses the folder or file name"
              value={name}
            />
          </label>

          {source === '3d-tiles' ? (
            <>
              <div {...dropZoneProps}>
                <Icon name="folder" size={24} />
                <strong>
                  {dragOver
                    ? 'Drop to add the tileset'
                    : 'Drop a 3D Tiles folder or ZIP here'}
                </strong>
                <span>The folder must contain a tileset.json</span>
                <div className="scene-layer-dialog-buttons">
                  <button
                    onClick={() => folderInputRef.current?.click()}
                    type="button"
                  >
                    <Icon name="folder" size={14} />
                    Choose folder
                  </button>
                  <button
                    onClick={() => zipInputRef.current?.click()}
                    type="button"
                  >
                    <Icon name="upload" size={14} />
                    Choose ZIP
                  </button>
                </div>
                <input
                  aria-label="Choose 3D Tiles folder"
                  className="visually-hidden"
                  key="tiles-folder"
                  multiple
                  onChange={(event) => {
                    const files = event.currentTarget.files
                    if (files && files.length > 0) startTilesetFiles(files)
                    event.currentTarget.value = ''
                  }}
                  ref={(element) => {
                    folderInputRef.current = element
                    // `webkitdirectory` is not part of React's input attributes.
                    element?.setAttribute('webkitdirectory', '')
                  }}
                  type="file"
                />
                <input
                  accept=".zip,application/zip"
                  aria-label="Choose 3D Tiles ZIP archive"
                  className="visually-hidden"
                  key="tiles-zip"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0]
                    if (file) startTilesetZip(file)
                    event.currentTarget.value = ''
                  }}
                  ref={zipInputRef}
                  type="file"
                />
                <small>
                  Supports 3D Tiles 1.0 and 1.1 (b3dm, i3dm, pnts, cmpt, glb)
                </small>
              </div>

              <form
                className="scene-layer-url-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  submitUrl()
                }}
              >
                <label className="server-field">
                  Or load from a URL
                  <input
                    inputMode="url"
                    onChange={(event) => setUrl(event.currentTarget.value)}
                    placeholder="https://example.com/city/tileset.json"
                    type="url"
                    value={url}
                  />
                </label>
                <button
                  className="server-primary-button"
                  disabled={url.trim() === ''}
                  type="submit"
                >
                  Add tileset
                </button>
              </form>
            </>
          ) : (
            <>
              <div {...dropZoneProps}>
                <Icon name="cube" size={24} />
                <strong>
                  {dragOver
                    ? 'Drop to convert CityGML'
                    : 'Drop CityGML files here'}
                </strong>
                <span>Several files are combined into one layer</span>
                <div className="scene-layer-dialog-buttons">
                  <button
                    onClick={() => gmlInputRef.current?.click()}
                    type="button"
                  >
                    <Icon name="upload" size={14} />
                    Browse files
                  </button>
                </div>
                <input
                  accept=".gml,.xml,.citygml,.zip"
                  aria-label="Choose CityGML files"
                  className="visually-hidden"
                  key="citygml-files"
                  multiple
                  onChange={(event) => {
                    const files = event.currentTarget.files
                    if (files && files.length > 0) chooseCityGml([...files])
                    event.currentTarget.value = ''
                  }}
                  ref={gmlInputRef}
                  type="file"
                />
                <small>
                  Accepted formats: .gml, .xml, .zip (CityGML 1.0 / 2.0 / 3.0)
                </small>
              </div>

              <details className="scene-layer-advanced">
                <summary>Coordinate system</summary>
                <label className="server-field">
                  CRS override
                  <input
                    onChange={(event) =>
                      setCrsOverride(event.currentTarget.value)
                    }
                    placeholder="Auto from srsName — e.g. 6677 or +proj=…"
                    value={crsOverride}
                  />
                </label>
                <label className="server-field">
                  Axis order
                  <select
                    onChange={(event) =>
                      setAxisOrder(event.currentTarget.value as AxisOrderOption)
                    }
                    value={axisOrder}
                  >
                    <option value="auto">Auto (from CRS definition)</option>
                    <option value="lat-lon">Latitude / northing first</option>
                    <option value="lon-lat">Longitude / easting first</option>
                  </select>
                </label>
                <small>
                  Built in: WGS 84, JGD2000/2011 (geographic, plane rectangular
                  I–XIX, UTM), ETRS89 / WGS 84 / NAD83 UTM, Gauss-Krüger, Web
                  Mercator.
                </small>
              </details>

              {pendingCityGml ? (
                <div
                  className="upload-status scene-layer-large-note"
                  role="alert"
                >
                  <Icon name="alert" />
                  <div>
                    <strong>
                      Large CityGML (
                      {formatBytes(
                        pendingCityGml.reduce(
                          (sum, file) => sum + file.size,
                          0,
                        ),
                      )}
                      )
                    </strong>
                    <p>
                      Conversion in the browser may take a while and use a lot
                      of memory. City-wide data is better converted to 3D Tiles.
                    </p>
                    <div className="scene-layer-dialog-buttons">
                      <button
                        onClick={() => setPendingCityGml(undefined)}
                        type="button"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => startCityGml(pendingCityGml)}
                        type="button"
                      >
                        Convert anyway
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          )}

          {error ? (
            <div className="upload-status" role="alert">
              <Icon name="alert" />
              <div>
                <strong>Cannot add layer</strong>
                <p>{error}</p>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>,
    document.body,
  )
}
