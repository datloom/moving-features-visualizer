import { Icon } from '../ui/Icon'
import { DatasetSwitcher } from './DatasetSwitcher'

export interface AppHeaderProps {
  readonly explorerOpen: boolean
  readonly onOpenData: () => void
  readonly onToggleExplorer: () => void
}

export function AppHeader({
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

      <DatasetSwitcher onOpenData={onOpenData} />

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
