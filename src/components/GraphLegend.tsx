import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { FiInfo } from 'react-icons/fi'
import { BOX_KINDS, ENTITY_COLORS, boxLabel } from '../utils/entityColors'

export default function GraphLegend() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent | TouchEvent) => {
      const target = e instanceof TouchEvent ? e.touches[0]?.target : (e as MouseEvent).target
      if (ref.current && !ref.current.contains(target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('touchstart', handler)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('touchstart', handler)
    }
  }, [open])

  return (
    <div className="graph-legend" ref={ref}>
      <button id="graph-legend" className="graph-legend__toggle" onClick={() => setOpen(v => !v)}
              title={t('legend.title')} aria-label={t('legend.title')} aria-expanded={open}>
        <FiInfo />
      </button>
      {open && (
        <div className="graph-legend__panel" tabIndex={0} role="group" aria-labelledby="graph-legend">
          <div className="graph-legend__section">{t('legend.nodes')}</div>
          {/* Driven from the shared palette so the key cannot describe colours
              the graph no longer draws, each in its box's shape: a person round,
              a group a diamond. */}
          {BOX_KINDS.map(kind => (
            <div className="graph-legend__row" key={kind}>
              <span
                className={`graph-legend__node graph-legend__node--${kind}`}
                style={{ background: ENTITY_COLORS[kind].fillVar, borderColor: ENTITY_COLORS[kind].borderVar }}
              />
              {boxLabel(t, kind)}
            </div>
          ))}

          <div className="graph-legend__section graph-legend__section--next">{t('legend.ownership')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--majority" />{t('legend.fullMajority')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--minority" />{t('legend.minority')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--controlling" />{t('legend.controlling')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--votes" />{t('legend.votingPower')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--indirect" />{t('legend.indirect')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--role" />{t('legend.role')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--member" />{t('legend.member')}</div>
        </div>
      )}
    </div>
  )
}
