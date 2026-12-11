import { useRef, useState } from 'react'

import { FloatingImageViewer } from './components/chart/FloatingImageViewer'
import { TemporalPropertiesPanel } from './components/chart/TemporalPropertiesPanel'
import { LocalFileLoader } from './components/data/LocalFileLoader'
import { FeatureExplorer } from './components/feature/FeatureExplorer'
import { AppHeader } from './components/layout/AppHeader'
import { MapWorkspace } from './components/map/MapWorkspace'
import { PlaybackController } from './components/timeline/PlaybackController'
import { TimelineControls } from './components/timeline/TimelineControls'
import { useDatasetStore } from './store/datasetStore'
import { useFeatureStore } from './store/featureStore'
import {
  harborMovingFeature,
  sampleMovingFeature,
} from './services/sampleMovingFeature'

const FEATURES = [sampleMovingFeature, harborMovingFeature]

if (useFeatureStore.getState().features.length === 0) {
  useFeatureStore.getState().replaceFeatures(FEATURES)
}

export function App() {
  const [explorerOpen, setExplorerOpen] = useState(false)
  const [fileLoaderOpen, setFileLoaderOpen] = useState(false)
  const [showFeatureExplorer, setShowFeatureExplorer] = useState(true)
  const [showTemporalProperties, setShowTemporalProperties] = useState(true)
  const selectedFeatureRef = useRef<HTMLElement | null>(null)
  const features = useFeatureStore((state) => state.features)
  const selectedFeatureId = useFeatureStore((state) => state.selectedFeatureId)
  const activeDatasetId = useDatasetStore((state) => state.activeId)
  const selectedFeature =
    features.find((feature) => feature.id === selectedFeatureId) ??
    sampleMovingFeature

  return (
    <main className="app-shell">
      <AppHeader
        explorerOpen={explorerOpen}
        onOpenData={() => setFileLoaderOpen(true)}
        onToggleExplorer={() => setExplorerOpen((open) => !open)}
      />
      <div
        className={`workspace-shell ${!showFeatureExplorer ? 'explorer-collapsed' : ''}`}
      >
        <FeatureExplorer
          collapsed={!showFeatureExplorer}
          features={features}
          onClose={() => setExplorerOpen(false)}
          onSelect={(featureId) => {
            useFeatureStore.getState().focusFeature(featureId)
            setExplorerOpen(false)
          }}
          open={explorerOpen}
          selectedFeatureId={selectedFeatureId}
        />
        {explorerOpen ? (
          <button
            aria-label="Close feature explorer"
            className="explorer-scrim"
            onClick={() => setExplorerOpen(false)}
            type="button"
          />
        ) : null}
        <div
          className={`primary-workspace ${!showTemporalProperties ? 'temporal-collapsed' : ''}`}
        >
          <MapWorkspace
            feature={selectedFeature}
            features={features}
            onToggleFeatureExplorer={() =>
              setShowFeatureExplorer((visible) => !visible)
            }
            onToggleTemporalProperties={() =>
              setShowTemporalProperties((visible) => !visible)
            }
            selectedFeatureRef={selectedFeatureRef}
            showFeatureExplorer={showFeatureExplorer}
            showTemporalProperties={showTemporalProperties}
          />
          <TemporalPropertiesPanel
            // Start the comparison selection afresh for each dataset.
            key={activeDatasetId}
            collapsed={!showTemporalProperties}
            feature={selectedFeature}
          />
        </div>
      </div>
      <FloatingImageViewer selectedFeatureRef={selectedFeatureRef} />
      <TimelineControls />
      <PlaybackController />
      <LocalFileLoader
        onClose={() => setFileLoaderOpen(false)}
        onLoaded={() => {
          setFileLoaderOpen(false)
        }}
        open={fileLoaderOpen}
      />
    </main>
  )
}
