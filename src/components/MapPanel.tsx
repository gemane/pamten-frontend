import { useState, useMemo, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { FiAlertCircle, FiArrowLeft, FiMapPin, FiLoader, FiChevronRight, FiChevronDown, FiMoreVertical, FiShare2, FiFlag } from 'react-icons/fi'
import { countryName } from '../utils/isoCountries'
import { sortCountries, type CountrySort } from '../utils/sortCountries'
import { subdivisionName, subdivisionCountry, isSubdivision } from '../utils/isoSubdivisions'
import { NO_COUNTRY, basisCountry, basisAddress, sortSubsidiaries, pinFill, type MapBasis } from '../utils/mapBasis'
import type { CountryEntityGroup, Entity, NodeData } from '../types'
import { colorFor } from '../utils/entityColors'
import ActionMenu from './ActionMenu'
import ReportModal from './ReportModal'
import ViewTitle from './ViewTitle'
import { useAddressPages } from '../hooks/useAddressPages'
import { useGraphFocus, type GraphFocusMode } from '../hooks/useGraphFocus'
import { FOCUS_ATTR } from '../utils/graphFocus'

// Was a three-entry copy of the palette — see ScraperPanel for the same fix.
const typeColor = (type?: string | null) => colorFor('entity', type).fillVar

interface EntityItemProps {
  entity: Entity
  onLoad: (id: string) => void
}

function EntityItem({ entity, onLoad }: EntityItemProps) {
  return (
    <button className="map-entity-item" onClick={() => onLoad(entity.id)}>
      <span
        className="map-entity-dot"
        style={{ background: typeColor(entity.type) }}
      />
      <span className="map-entity-name">{entity.name}</span>
      <span className="map-entity-type">{entity.type}</span>
    </button>
  )
}

/** A subsidiary row of the map panel: in focus (its marker is the one drawn
 *  larger on the map) and/or lit (the marker under the mouse stands for it). */
export function rowClass(focused: boolean, pinHovered: boolean): string {
  return ['map-entity-item', focused && 'map-entity-item--focus', pinHovered && 'map-entity-item--pin-hover']
    .filter(Boolean).join(' ')
}

/** How many neighbours the map panel names before "show more". */
export const PANEL_DOOR_ROWS = 8

/**
 * The other companies registered at the selected company's registered office —
 * the letterbox view, and since 2026-11-22 the ONE place that lists them (the
 * user: not in the pin's small map, not in the profile panel, and more visible
 * here): a framed block right under the company, above its subsidiaries. Keyed by the address as the
 * company states it, like the popup. Nothing while loading, on an error, or
 * when the company is alone there. Needs a React `key` of company and address
 * (useAddressPages).
 */
function SameAddressList({ address, selfId, onLoad }: {
  address: string; selfId: string; onLoad: (id: string) => void
}) {
  const { t } = useTranslation()
  const { rows, count, busy, more } = useAddressPages(address, selfId, PANEL_DOOR_ROWS + 1)
  const total = count ?? 0
  // "Show more" had no way back (the user, 2026-11-22): the list can be folded
  // to the rows it opened with. What was fetched stays, so opening it again
  // asks the server for nothing it already gave.
  const [first, setFirst] = useState<number | null>(null)
  const [folded, setFolded] = useState(false)
  useEffect(() => { if (first == null && rows.length > 0) setFirst(rows.length) }, [first, rows.length])
  if (total <= 0 || rows.length === 0) return null
  const visible = folded && first != null ? rows.slice(0, first) : rows
  const showMore = () => {
    if (folded) { setFolded(false); return }
    void more()
  }
  return (
    <div className="map-panel__door">
      <h2 className="map-panel__door-title">
        <FiMapPin size={14} className="map-panel__door-icon" aria-hidden="true" />
        <span className="map-panel__door-label">{t('panel.sameAddress')}</span>{' '}
        <span className="map-panel__door-count">{total}</span>
      </h2>
      <p className="map-panel__door-hint">{t('panel.sameAddressHint')}</p>
      <div className="map-panel__entity-list">
        {visible.map(e => <EntityItem key={e.id} entity={e} onLoad={onLoad} />)}
      </div>
      {visible.length < total && (
        <button type="button" className="map-panel__door-more" disabled={busy} onClick={showMore}>
          {t('panel.sameAddressMore', { shown: visible.length, count: total })}
        </button>
      )}
      {!folded && first != null && rows.length > first && (
        <button type="button" className="map-panel__door-more" onClick={() => setFolded(true)}>
          {t('panel.sameAddressLess')}
        </button>
      )}
    </div>
  )
}

/**
 * The subdivision rows for one country, biggest first, with the companies that
 * state no subdivision as an explicit tail row.
 *
 * That tail row is the honest part: GLEIF states a subdivision for about 1% of
 * records, so a country's subdivisions rarely add up to its total. Leaving the
 * remainder out would imply every American company is accounted for by the states
 * listed, when in this data 47 of 47 happen to be — and on other data they will
 * not be.
 */
export function subdivisionRows(
  country: string,
  countryCount: number,
  subdivisions: CountryEntityGroup[],
): { code: string | null; count: number }[] {
  const mine = subdivisions
    .filter(d => d.country && subdivisionCountry(d.country) === country)
    .map(d => ({ code: d.country as string, count: d.count }))
    .sort((a, b) => b.count - a.count || subdivisionName(a.code).localeCompare(subdivisionName(b.code)))

  // A country that states no subdivision at all has no breakdown — returning
  // "United Kingdom: 119 not stated" would be a row that says nothing the row
  // above it did not already say.
  if (mine.length === 0) return []

  const stated = mine.reduce((n, d) => n + d.count, 0)
  const rest = countryCount - stated
  return rest > 0 ? [...mine, { code: null, count: rest }] : mine
}

interface MapPanelProps {
  countryData: CountryEntityGroup[]
  /** Counts per ISO 3166-2 code, across all countries; rows are matched by prefix.
   *  Empty under the headquarters basis, where a registration subdivision would be
   *  answering a different question than the one on screen. */
  subdivisionData?: CountryEntityGroup[]
  basis?: MapBasis
  selectedCountry: string | null
  onSelectCountry: (country: string | null) => void
  onLoadEntity: (id: string) => void
  loading: boolean
  /** The numbers, or the companies of the selected country, could not be fetched. */
  failed?: boolean
  onRetry?: () => void
  contextNode?: NodeData | null
  contextSubsidiaries?: NodeData[]
  onSelectSubsidiary?: (node: NodeData) => void
  onShare?: () => void
  /** Open the street map of the selected company's pin; absent when the pin
   *  has no coordinate — the address is then plain text. */
  onOpenPin?: () => void
  /** The subsidiary rows point at the map, as the node panel's rows point at
   *  the graph: the row under the mouse (`hover`, desktop) or on the panel's
   *  centre line while scrolling (`center`, phone) is reported, and the map
   *  draws its marker larger. `focusedId` comes back so the row in focus is
   *  shown a shade darker — on a phone that is what says which row the
   *  growing marker answers to. */
  focusMode?: GraphFocusMode
  onFocus?: (id: string | null) => void
  focusedId?: string | null
  /** The companies of the marker under the mouse on the map (desktop): their
   *  rows are lit — one marker per country, so it may be several rows. */
  pinHoverIds?: string[] | null
}

export default function MapPanel({
  countryData, subdivisionData = [], selectedCountry, onSelectCountry, onLoadEntity, loading, failed = false, onRetry,
  basis = 'jurisdiction', contextNode, contextSubsidiaries = [], onSelectSubsidiary, onShare, onOpenPin,
  focusMode = 'hover', onFocus, focusedId = null, pinHoverIds = null,
}: MapPanelProps) {
  const { t, i18n } = useTranslation()
  // The unplaced group arrives as country: null but is selected by sentinel. A
  // selected subdivision lives in the other list — same row shape, different key
  // space, so the lookup falls through to it.
  const selected = countryData.find(d => (d.country ?? NO_COUNTRY) === selectedCountry)
    ?? subdivisionData.find(d => d.country === selectedCountry)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [reporting, setReporting] = useState(false)

  const [sortBy, setSortBy] = useState<CountrySort>(
    () => (localStorage.getItem('map-sort') === 'name' ? 'name' : 'count'),
  )
  const changeSort = (s: CountrySort) => {
    setSortBy(s)
    localStorage.setItem('map-sort', s)
  }
  const sortedCountries = useMemo(
    () => sortCountries(countryData, sortBy, i18n.language),
    [countryData, sortBy, i18n.language],
  )

  // The subsidiary list of a selected company; absent in every other state of
  // the panel, and the hook then reports nothing.
  const focusScopeRef = useRef<HTMLDivElement>(null)
  useGraphFocus(focusScopeRef, focusMode, onFocus, [loading, contextNode?.id, contextSubsidiaries, basis])
  const pinHover = useMemo(() => new Set(pinHoverIds ?? []), [pinHoverIds])

  if (loading) {
    return (
      <div className="map-panel">
        <ViewTitle>{t('nav.map')}</ViewTitle>
        <div className="map-panel__loading"><FiLoader className="spin" /> {t('map.loadingData')}</div>
      </div>
    )
  }

  const notLoaded = (
    <div className="map-panel__not-loaded" role="alert">
      <FiAlertCircle aria-hidden="true" /> {t('map.notLoaded')}
      <button type="button" className="modal__linkbtn" onClick={onRetry}>{t('common.retry')}</button>
    </div>
  )

  // Context mode: a graph node is selected — show that company + its subsidiaries
  if (contextNode) {
    const primary = contextNode.raw as Entity
    const primaryCountry = basisCountry(primary, basis)
    // The address the pin is standing on, so the reader can see where that is
    // without opening the pin. Follows the basis: a Cayman pin must not be
    // captioned with a London street.
    const primaryAddress = basisAddress(primary, basis)
    return (
      <div className="map-panel">
        <div className="map-panel__country-header">
          {/* The company's own pin colour, not a fixed amber: under Registered the
              pins are violet, and a list that stays amber beside them makes the
              reader match names by hand to find a company on the map. */}
          <span className="map-entity-dot map-entity-dot--context"
                style={{ background: pinFill('primary', basis) }} />
          <div className="map-panel__context-text">
            <h1 className="map-panel__country-name">{contextNode.label}</h1>
            {primaryCountry && (
              <div className="map-panel__country-count">{countryName(primaryCountry, i18n.language)}</div>
            )}
            {primaryAddress && (
              onOpenPin
                ? <button type="button" className="map-panel__address map-panel__address--link"
                          title={t('map.openStreetMap')} onClick={onOpenPin}>{primaryAddress}</button>
                : <div className="map-panel__address" title={primaryAddress}>{primaryAddress}</div>
            )}
          </div>
          {/* Same ⋮ as the node panel: the map is another place a company is
              named, so it is another place to share or report one. */}
          <ActionMenu
            triggerLabel={t('menu.actions')}
            trigger={<FiMoreVertical />}
            items={[
              ...(onShare ? [{ key: 'share', label: t('menu.share'),
                               icon: <FiShare2 size={13} />, onSelect: onShare }] : []),
              { key: 'report', label: t('menu.report'), icon: <FiFlag size={13} />,
                onSelect: () => setReporting(true) },
            ]}
          />
        </div>
        {reporting && (
          <ReportModal targetKind="entity" targetLabel={contextNode.label}
                       nodeId={contextNode.id} onClose={() => setReporting(false)} />
        )}
        {primary.address && (
          <SameAddressList key={`${contextNode.id}|${primary.address}`}
                           address={primary.address} selfId={contextNode.id} onLoad={onLoadEntity} />
        )}
        {contextSubsidiaries.length > 0 ? (
          <div className="map-panel__entity-list" ref={focusScopeRef}>
            {sortSubsidiaries(contextSubsidiaries, basis, i18n.language).map(sub => {
              const e = sub.raw as Entity
              const subCountry = basisCountry(e, basis)
              return (
                <button
                  key={sub.id}
                  className={rowClass(sub.id === focusedId, pinHover.has(sub.id))}
                  {...{ [FOCUS_ATTR]: sub.id }}
                  onClick={() => onSelectSubsidiary ? onSelectSubsidiary(sub) : onLoadEntity(sub.id)}
                >
                  <span className="map-entity-dot" style={{ background: pinFill('subsidiary', basis) }} />
                  <span className="map-entity-name">{sub.label}</span>
                  {subCountry
                    ? <span className="map-entity-type">{countryName(subCountry, i18n.language)}</span>
                    : <span className="map-entity-type map-entity-type--unknown">{t('map.noCountry')}</span>
                  }
                </button>
              )
            })}
          </div>
        ) : (
          <p className="map-panel__hint">{t('map.noSubsidiaries')}</p>
        )}
      </div>
    )
  }

  // Normal mode: country selected from map click
  if (selected) {
    return (
      <div className="map-panel">
        <button className="map-panel__back" onClick={() => onSelectCountry(null)}>
          <FiArrowLeft /> {t('map.allCountries')}
        </button>
        <div className="map-panel__country-header">
          <FiMapPin />
          <div>
            <h1 className="map-panel__country-name">
              {selected.country
                ? (isSubdivision(selected.country)
                    ? `${subdivisionName(selected.country)}, ${countryName(subdivisionCountry(selected.country), i18n.language)}`
                    : countryName(selected.country, i18n.language))
                : t('map.noCountry')}
            </h1>
            <div className="map-panel__country-count">{t('map.entityCount', { count: selected.count })}</div>
          </div>
        </div>
        {!selected.entities ? failed ? notLoaded : (
          <div className="map-panel__loading"><FiLoader className="spin" /> {t('map.loadingEntities')}</div>
        ) : (
          <>
            <div className="map-panel__entity-list">
              {selected.entities.map(e => (
                <EntityItem key={e.id} entity={e} onLoad={(id) => { onLoadEntity(id) }} />
              ))}
            </div>
            {selected.count > selected.entities.length && (
              <p className="map-panel__limit-note">
                {t('map.showingFirst', { shown: selected.entities.length, total: selected.count })}
              </p>
            )}
          </>
        )}
      </div>
    )
  }

  if (failed) return <div className="map-panel"><ViewTitle>{t('nav.map')}</ViewTitle>{notLoaded}</div>

  return (
    <div className="map-panel">
      <ViewTitle>{t('nav.map')}</ViewTitle>
      <p className="map-panel__hint">
        {t('map.panelHint')}
      </p>
      <div className="map-sort-toggle">
        <button
          className={`map-sort-btn ${sortBy === 'count' ? 'map-sort-btn--active' : ''}`} aria-pressed={sortBy === 'count'}
          onClick={() => changeSort('count')}
        >
          {t('map.sortByCount')}
        </button>
        <button
          className={`map-sort-btn ${sortBy === 'name' ? 'map-sort-btn--active' : ''}`} aria-pressed={sortBy === 'name'}
          onClick={() => changeSort('name')}
        >
          {t('map.sortByName')}
        </button>
      </div>
      <div className="map-panel__country-list">
        {sortedCountries.map(d => {
          const rows = d.country ? subdivisionRows(d.country, d.count, subdivisionData) : []
          // One row plus the remainder tells the reader nothing they cannot see
          // already, so an expander only appears where there is a breakdown.
          const canExpand = rows.filter(r => r.code).length > 0
          const isOpen = canExpand && expanded === d.country
          return (
            <div key={d.country} className="map-country-group">
              <div className={`map-country-row ${isOpen ? 'map-country-row--open' : ''}`}>
                {canExpand ? (
                  <button
                    className="map-country-row__toggle"
                    aria-expanded={isOpen}
                    aria-label={t('map.subdivisionsOf', {
                      country: countryName(d.country as string, i18n.language),
                    })}
                    onClick={() => setExpanded(isOpen ? null : d.country)}
                  >
                    {isOpen ? <FiChevronDown /> : <FiChevronRight />}
                  </button>
                ) : (
                  <FiMapPin className="map-country-row__pin" />
                )}
                <button
                  className="map-country-row__main"
                  onClick={() => onSelectCountry(d.country ?? NO_COUNTRY)}
                >
                  <span className="map-country-row__name">
                    {d.country ? countryName(d.country, i18n.language) : t('map.noCountry')}
                  </span>
                  <span className="map-country-row__count">{d.count}</span>
                </button>
              </div>
              {isOpen && (
                <div className="map-subdivision-list">
                  {rows.map(r => (
                    <button
                      key={r.code ?? '__rest__'}
                      className="map-subdivision-row"
                      disabled={!r.code}
                      onClick={() => r.code && onSelectCountry(r.code)}
                    >
                      <span className="map-subdivision-row__name">
                        {r.code ? subdivisionName(r.code) : t('map.subdivisionNotStated')}
                      </span>
                      <span className="map-country-row__count">{r.count}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
