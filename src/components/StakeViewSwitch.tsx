import { useTranslation } from 'react-i18next'
import type { StakeView } from '../utils/stakeView'

/**
 * Ownership or voting power — which reading of a holding the graph and the
 * panel show (findings item 176, utils/stakeView). A way of READING the graph
 * rather than a filter of what it shows, so it sits on the canvas, in the
 * look of the map's Registered / Headquarters switch (the user, 2026-12-03):
 * at the top of the canvas's top-left corner: Expand beside it (below it on a
 * phone), Clear always on the line below.
 */
export default function StakeViewSwitch({ view, onChange }: { view: StakeView; onChange: (view: StakeView) => void }) {
  const { t } = useTranslation()
  return (
    <div className="map-basis graph-view-switch" role="group" aria-label={t('graph.viewLabel')}>
      {(['ownership', 'voting'] as const).map(v => (
        <button
          key={v} type="button" aria-pressed={view === v}
          className={`map-basis-btn ${view === v ? 'map-basis-btn--active' : ''}`}
          onClick={() => { if (view !== v) onChange(v) }}
          title={t(v === 'voting' ? 'graph.viewVotingHint' : 'graph.viewOwnershipHint')}
        >
          {t(v === 'voting' ? 'graph.viewVoting' : 'graph.viewOwnership')}
        </button>
      ))}
    </div>
  )
}
