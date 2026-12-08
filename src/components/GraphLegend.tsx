import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { FiInfo } from 'react-icons/fi'
import { ENTITY_COLORS, ENTITY_SUBTYPES } from '../utils/entityColors'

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
      <button className="graph-legend__toggle" onClick={() => setOpen(v => !v)} title="Legend">
        <FiInfo />
      </button>
      {open && (
        <div className="graph-legend__panel">
          <div className="graph-legend__section">{t('legend.nodes')}</div>
          {/* Driven from the shared palette so the key cannot describe colours
              the graph no longer draws. Person last, matching the graph's rule
              order, and round like its node. */}
          {[...['company'], ...ENTITY_SUBTYPES, 'person'].map(type => (
            <div className="graph-legend__row" key={type}>
              <span
                className={`graph-legend__node graph-legend__node--${type}`}
                style={{ background: ENTITY_COLORS[type].fillVar, borderColor: ENTITY_COLORS[type].borderVar }}
              />
              {t(`legend.${type}`)}
            </div>
          ))}

          <div className="graph-legend__section graph-legend__section--next">{t('legend.ownership')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--majority" />{t('legend.fullMajority')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--minority" />{t('legend.minority')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--controlling" />{t('legend.controlling')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--votes" />{t('legend.votingPower')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--indirect" />{t('legend.indirect')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--role" />{t('legend.role')}</div>

          <div className="graph-legend__section graph-legend__section--next">{t('legend.edgeWidth')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--thin" />{t('legend.lowPct')}</div>
          <div className="graph-legend__row"><span className="graph-legend__edge graph-legend__edge--thick" />{t('legend.highPct')}</div>
        </div>
      )}
    </div>
  )
}
