import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { FiExternalLink } from 'react-icons/fi'
import { getScraperSources, getScraperHealth, getStats } from '../services/api'
import { ago } from '../utils/relativeTime'
import { formatDate } from '../utils/dates'
import { untilAnswered } from '../utils/untilAnswered'
import GraphHelp, { HelpItem } from './GraphHelp'
import type { ScraperSource, ScraperHealth } from '../types'

/** The public coverage page — the OpenCorporates lesson, second half: state
 *  plainly what data is in here, from which sources, what each is
 *  authoritative for, and how fresh it is. Everything rendered is public
 *  data assembled from three public endpoints; no role gating anywhere. */

interface Stats { companies: number; people: number; relationships: number; sources: number }

/** The parts of the page, for the links at its top: the heading's id and its words. */
const PARTS = [
  ['help-graph', 'coverage.help.inGraph'], ['help-rows', 'coverage.help.inRows'],
  ['help-timeline', 'coverage.help.inTimeline'], ['help-map', 'coverage.help.onMap'],
  ['data-sources', 'scraper.sourcesTitle'],
] as const

/** To a heading further down, with the focus, so that a screen reader goes along. Not an
 *  `<a href="#…">`: what stands after the # is the app's own route. */
function jumpTo(id: string) {
  const heading = document.getElementById(id)
  heading?.scrollIntoView?.()
  heading?.focus({ preventScroll: true })
}

function Freshness({ source, health }: { source: ScraperSource; health: ScraperHealth | null }) {
  const { t, i18n } = useTranslation()
  if (!health) return null
  if (source.kind === 'bulk') {
    const ds = health.datasets.find(d => d.name === source.name)
    const asOf = formatDate(ds?.snapshot_date || ds?.last_publish_date, i18n.language)
    if (!asOf) return <span className="coverage__fresh coverage__fresh--muted">{t('health.notLoaded')}</span>
    return (
      <span className="coverage__fresh">
        {t('health.dataAsOf', { date: asOf })}
        {ds?.behind_days != null && ds.behind_days > 0 && <>{' · '}{t('health.behindDays', { count: ds.behind_days })}</>}
        {ds?.scope && <>{' · '}{t(`health.scope.${ds.scope}`, { defaultValue: ds.scope })}</>}
      </span>
    )
  }
  const h = health.sources.find(s => s.name === source.name)
  if (!h?.last_ok_at) return <span className="coverage__fresh coverage__fresh--muted">{t('health.neverRan')}</span>
  return <span className="coverage__fresh">{t('coverage.lastSuccess', { when: ago(h.last_ok_at, t) })}</span>
}

export default function CoveragePage() {
  const { t } = useTranslation()
  const [sources, setSources] = useState<ScraperSource[]>([])
  const [health, setHealth] = useState<ScraperHealth | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)

  useEffect(() => {
    const stops = [untilAnswered(getScraperSources, setSources), untilAnswered(getScraperHealth, setHealth),
                   untilAnswered(getStats, setStats)]
    return () => stops.forEach(stop => stop())
  }, [])

  const ordered = [...sources].sort((a, b) => (b.credibility ?? 0) - (a.credibility ?? 0))

  return (
    <div className="coverage">
      <h1 className="coverage__title">{t('coverage.title')}</h1>
      <p className="coverage__intro">{t('coverage.intro')}</p>

      {stats && (
        <div className="coverage__stats">
          <div><strong>{stats.companies.toLocaleString()}</strong> {t('graph.statCompanies')}</div>
          <div><strong>{stats.people.toLocaleString()}</strong> {t('graph.statPeople')}</div>
          <div><strong>{stats.relationships.toLocaleString()}</strong> {t('graph.statRelationships')}</div>
          <div><strong>{stats.sources.toLocaleString()}</strong> {t('graph.statSources')}</div>
        </div>
      )}

      <nav className="coverage__jump" aria-label={t('coverage.onThisPage')}>
        {PARTS.map(([id, words]) => (
          <button key={id} type="button" className="coverage__jump-btn" onClick={() => jumpTo(id)}>{t(words)}</button>
        ))}
      </nav>

      {/* Above the cards on purpose: the source list below grows with every
          new scraper, and the note under it is a caveat, not a place a
          reader looks for help. */}
      <div className="coverage__help">
        <GraphHelp />
      </div>

      <h2 id="data-sources" tabIndex={-1} className="coverage__heading">{t('scraper.sourcesTitle')}</h2>
      <p className="coverage__intro">{t('scraper.sourcesIntro')}</p>
      <dl className="help-glossary coverage__about">
        <HelpItem wide sample={<span className="coverage__kind">{t('scraper.sourceKind.instant')}</span>}>{t('coverage.about.instant')}</HelpItem>
        <HelpItem wide sample={<span className="coverage__kind">{t('scraper.sourceKind.bulk')}</span>}>{t('coverage.about.bulk')}</HelpItem>
        <HelpItem wide sample={<span className="coverage__paused">{t('coverage.claimsOnly')}</span>}>{t('coverage.about.claimsOnly')}</HelpItem>
      </dl>
      <div className="coverage__cards">
        {ordered.map(s => (
          <div key={s.name} className="coverage__card">
            <div className="coverage__card-head">
              <span className="coverage__name">{s.label || s.name}</span>
              {s.region && <span className="coverage__region">{t(`coverage.where.${s.name}`, { defaultValue: s.region })}</span>}
              {s.url && (
                <a className="coverage__link" href={s.url} target="_blank" rel="noreferrer"
                   aria-label={s.label || s.name}>
                  <FiExternalLink size={12} />
                </a>
              )}
            </div>
            {/* In the reader's language; a source this version has no words for yet
                comes with the server's own sentence, in English. */}
            {s.coverage && <p className="coverage__what">{t(`coverage.what.${s.name}`, { defaultValue: s.coverage })}</p>}
            <div className="coverage__meta">
              {s.quality && (
                <span className="coverage__quality">
                  {t(`scraper.quality.${s.quality}`, { defaultValue: s.quality })}
                  {s.credibility != null && <span className="coverage__score"> · {s.credibility}/100</span>}
                </span>
              )}
              {s.kind && <span className="coverage__kind">{t(`scraper.sourceKind.${s.kind}`, { defaultValue: s.kind })}</span>}
              {/* Absorbed from the old catalogue: only an instant source's
                  off-toggle means "not used" — a bulk source's data is loaded
                  and in use while its importer is switched off. */}
              {s.kind === 'instant' && !s.enabled && (
                <span className="coverage__paused">{t('scraper.sourcePaused')}</span>
              )}
              {/* This source asserts but does not draw ownership structure. */}
              {s.data_mode === 'claims_only' && (
                <span className="coverage__paused">{t('coverage.claimsOnly')}</span>
              )}
              <Freshness source={s} health={health} />
            </div>
          </div>
        ))}
      </div>

      <p className="coverage__note">{t('coverage.note')}</p>
    </div>
  )
}
