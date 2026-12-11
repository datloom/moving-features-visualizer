import { Icon } from '../ui/Icon'

export interface AppHeaderProps {
  readonly datasetName: string
  readonly explorerOpen: boolean
  readonly onOpenData: () => void
  readonly onToggleExplorer: () => void
}

export function AppHeader({
  datasetName,
  explorerOpen,
  onOpenData,
  onToggleExplorer,
}: AppHeaderProps) {
  return (
    <header className="app-header">
      <div className="brand-group">
        <button
          aria-label={
            explorerOpen ? 'Close feature explorer' : 'Open feature explorer'
          }
          className="icon-button explorer-toggle"
          onClick={onToggleExplorer}
          type="button"
        >
          <Icon name={explorerOpen ? 'x' : 'menu'} />
        </button>
        <div aria-hidden="true" className="brand-mark">
          <Icon name="activity" size={18} />
        </div>
        <div className="brand-copy">
          <h1>Moving Features</h1>
          <span>Spatiotemporal workspace</span>
        </div>
      </div>

      <div className="dataset-control">
        <Icon name="database" />
        <span id="current-dataset-label">Dataset</span>
        <output
          aria-labelledby="current-dataset-label"
          className="dataset-name"
          title={datasetName}
        >
          {datasetName}
        </output>
      </div>

      <div className="header-actions">
        <div className="header-status">
          <span className="status-dot status-dot-ready" />
          Dataset ready
        </div>
        <button className="open-data-button" onClick={onOpenData} type="button">
          <Icon name="upload" />
          Open Data
        </button>
      </div>
    </header>
  )
}
