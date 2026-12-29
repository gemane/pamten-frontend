import { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { ComposableMap, Geographies, Geography, Marker, ZoomableGroup } from 'react-simple-maps'
import coarseWorld from 'world-atlas/countries-110m.json'
import { ALPHA2_TO_NUMERIC, NUMERIC_TO_ALPHA2, countryName, toAlpha2 } from '../utils/isoCountries'
import { subdivisionForFips, subdivisionName, DRILLABLE_COUNTRIES } from '../utils/isoSubdivisions'
import { loadDetailedWorld, loadedWorld, loadUsStates, loadedUsStates, type Topology } from '../utils/mapGeography'
import { pinFill, type MapBasis } from '../utils/mapBasis'
import { token } from '../styles/tokens'
import { countryCentroid, WORLD_CENTER } from '../utils/mapFit'
import { FiRotateCcw, FiArrowLeft } from 'react-icons/fi'
import { primaryPin, pinDetail } from '../utils/mapPins'
import type { MapDetailData } from './MapDetail'   // type only — no Leaflet at import
import type { CountryEntityGroup, ContextCountry } from '../types'

// Lazy so Leaflet (which needs `window` at import) is only loaded when a pin is clicked.
const MapDetail = lazy(() => import('./MapDetail'))

interface TooltipState {
  x: number
  y: number
  text: string
}

interface FlyTo {
  center: [number, number]
  zoom: number
}

interface MapViewProps {
  countryData?: CountryEntityGroup[]
  /** False while the numbers are on their way, or could not be fetched: an empty
   *  map then does not mean that there are no companies. */
  counted?: boolean
  /** Counts per ISO 3166-2 code, for the state-level view. Empty means no country
   *  can be drilled into — which is also the case under the headquarters basis. */
  subdivisionData?: CountryEntityGroup[]
  onCountryClick: (country: string) => void
  contextCountries?: ContextCountry[]
  theme?: 'dark' | 'light'
  flyTo?: FlyTo | null
  /** Whether countries are counted by where companies are registered or run.
   *  The control lives here, on the map, but the state lives in App because the
   *  panel and the fetches depend on it too. */
  basis?: MapBasis
  onBasisChange?: (basis: MapBasis) => void
  /** A counter: each new value opens the street map of the selected company's
   *  own pin, as a click on the pin does (the address in the map panel asks). */
  openPrimaryPin?: number
  /** The company whose row is in focus in the map panel — under the mouse on a
   *  desktop, on the panel's centre line on a phone: its marker is drawn larger
   *  and a shade darker, as the graph draws the box of a focused row. */
  focusedId?: string | null
  /** Called with the companies a subsidiary marker under the mouse stands for,
   *  null when the mouse leaves it — the map panel lights their rows. */
  onPinHover?: (ids: string[] | null) => void
}

function buildNumericMap(countryData: CountryEntityGroup[]): Map<number, CountryEntityGroup> {
  const map = new Map<number, CountryEntityGroup>()
  for (const d of countryData) {
    // The "not recorded" group has no country to colour. It is counted in the
    // panel so the totals add up, but there is nowhere on a map to put it.
    if (!d.country) continue
    const a2 = toAlpha2(d.country) ?? d.country
    const num = ALPHA2_TO_NUMERIC[a2]
    if (num) map.set(num, d)
  }
  return map
}

function buildContextNumericMap(contextCountries: ContextCountry[]): Map<number, 'primary' | 'subsidiary'> {
  const map = new Map<number, 'primary' | 'subsidiary'>()
  for (const c of contextCountries) {
    const a2 = toAlpha2(c.country)
    if (!a2) continue
    const num = ALPHA2_TO_NUMERIC[a2]
    if (!num) continue
    if (!map.has(num) || c.role === 'primary') map.set(num, c.role)
  }
  return map
}

/** Subdivision counts for one country, keyed by ISO 3166-2 code. */
export function buildSubdivisionMap(
  subdivisionData: CountryEntityGroup[],
  country: string,
): Map<string, CountryEntityGroup> {
  const map = new Map<string, CountryEntityGroup>()
  for (const d of subdivisionData) {
    if (d.country?.startsWith(`${country}-`)) map.set(d.country, d)
  }
  return map
}

/** Whether a country has a state map to drill into, and rows to fill it. */
export function canDrillInto(
  country: string | undefined | null,
  subdivisionData: CountryEntityGroup[],
): boolean {
  if (!country || !DRILLABLE_COUNTRIES.includes(country)) return false
  return subdivisionData.some(d => d.country?.startsWith(`${country}-`))
}

/**
 * Pin colour: amber for a headquarters, violet for a registered office.
 *
 * Only one basis is on screen at a time, so the colour is not there to compare
 * them side by side — it is there so you can tell at a glance *which place* you
 * are looking at. A pin moving from London to Grand Cayman without changing its
 * appearance is indistinguishable from the map being wrong.
 *
 * Violet rather than blue: the choropleth underneath is blue, and a blue pin on
 * a blue country is a pin you cannot see. Lightness still separates the primary
 * company from its subsidiaries, as before.
 */
const MAX_COUNT = 20

/** One country's companies concentrate far harder than the world's do — 35 of the
 *  47 American ones are in Delaware — so the country scale would paint every other
 *  state the same flat minimum. The state view scales to its own busiest state. */
const MAX_STATE_COUNT = 10

/** How much larger the marker of the focused row is drawn. The graph grows a
 *  box by a fifth (FOCUS_SCALE); a pin is seven pixels across, where a fifth
 *  is one pixel and nobody sees it — half as much again is what shows among
 *  thirty other pins. The size and the darker shade are in map.css. */
export const PIN_FOCUS_SCALE = 1.5

/** A marker's dot or ring: drawn in focus when the focused row's company is
 *  one of those it stands for. The selected company's own marker never is —
 *  it is the panel's header, as the graph's hub never grows. */
export function markClass(c: ContextCountry, focusedId: string | null | undefined): string {
  const focused = !!focusedId && c.role === 'subsidiary' && !!c.ids?.includes(focusedId)
  return focused ? 'map-pin__mark map-pin__mark--focus' : 'map-pin__mark'
}

interface PlacedMarker {
  c: ContextCountry
  ox: number   // screen-pixel offset applied to the pin (before ÷ zoom)
  oy: number
  clustered: boolean
}

// Two entities at (nearly) the same coordinate — e.g. a parent and a same-campus
// subsidiary like Microsoft Corp + Round Island One (~90 m apart) — stack into a single
// un-clickable pin. Group markers by their coordinate (rounded to ~1 km); for each
// cluster keep one pin ANCHORED at the true location (the HQ/primary if present) and fan
// the others out around it, so the HQ stays put and the rest become individually
// clickable. Offsets are returned in screen pixels; the caller divides by zoom so the
// on-screen spacing is constant at every zoom level.
export function spreadOverlapping(markers: ContextCountry[], radius = 14): PlacedMarker[] {
  const groups = new Map<string, ContextCountry[]>()
  for (const c of markers) {
    const key = `${c.lat!.toFixed(2)},${c.lng!.toFixed(2)}`
    const g = groups.get(key)
    if (g) g.push(c)
    else groups.set(key, [c])
  }
  const out: PlacedMarker[] = []
  for (const g of groups.values()) {
    if (g.length === 1) {
      out.push({ c: g[0], ox: 0, oy: 0, clustered: false })
      continue
    }
    // Anchor the primary (HQ) at the true point; everything else fans around it.
    const ordered = [...g].sort((a, b) => (a.role === 'primary' ? -1 : b.role === 'primary' ? 1 : 0))
    const [anchor, ...rest] = ordered
    out.push({ c: anchor, ox: 0, oy: 0, clustered: true })
    rest.forEach((c, i) => {
      const angle = (2 * Math.PI * i) / rest.length - Math.PI / 2
      out.push({ c, ox: radius * Math.cos(angle), oy: radius * Math.sin(angle), clustered: true })
    })
  }
  return out
}

/** The red, green and blue of a `#rrggbb` token. */
const channels = (hex: string): number[] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))

/** The shaded country under a context pin — the pin's colour, darkened. Same
 *  amber/violet split, so a country and the pin standing on it agree. */
const CONTEXT_FILL: Record<MapBasis, Record<'primary' | 'subsidiary', string>> = {
  hq:           { primary: token('map-hq-land'), subsidiary: token('map-hq-land-sub') },
  jurisdiction: { primary: token('map-jurisdiction-land'), subsidiary: token('map-jurisdiction-land-sub') },
}

export function countryFill(
  data: CountryEntityGroup | undefined,
  context: 'primary' | 'subsidiary' | undefined,
  isHovered: boolean,
  theme: 'dark' | 'light',
  hasContext: boolean,
  max: number = MAX_COUNT,
  basis: MapBasis = 'hq',
): string {
  const noData    = token('map-land', theme)
  const noDataHov = token('map-land-hover', theme)

  if (context) return isHovered ? pinFill(context, basis) : CONTEXT_FILL[basis][context]
  if (!data || hasContext) return isHovered ? noDataHov : noData

  const t = Math.min(data.count / max, 1)
  if (isHovered) return token('map-count-hover')
  // from few companies to many: --map-count-low up to the accent
  const [lo, hi] = [channels(token('map-count-low')), channels(token('accent'))]
  const [r, g, b] = lo.map((c, i) => Math.round(c + t * (hi[i] - c)))
  return `rgb(${r},${g},${b})`
}

export default function MapView({
  countryData = [],
  counted = true,
  subdivisionData = [],
  onCountryClick,
  contextCountries = [],
  theme = 'dark',
  flyTo,
  basis = 'jurisdiction',
  onBasisChange,
  openPrimaryPin = 0,
  focusedId = null,
  onPinHover,
}: MapViewProps) {
  const { t, i18n } = useTranslation()
  const [hoveredNum, setHoveredNum] = useState<number | null>(null)
  const [hoveredCode, setHoveredCode] = useState<string | null>(null)
  // Which country's state map is open, if any. Local: it changes what this map
  // draws, and nothing outside needs to know.
  const [drillCountry, setDrillCountry] = useState<string | null>(null)
  // Bumped when lazily-loaded geometry arrives, to re-render with it.
  const [, setGeoVersion] = useState(0)
  const [tooltip,    setTooltip]    = useState<TooltipState | null>(null)
  const [detail,     setDetail]     = useState<MapDetailData | null>(null)
  // The address under the company's name in the map panel opens its street
  // map (the user, 2026-11-22), and a second click on it closes the map again
  // (2026-11-29) — while another company's map is open, it opens this one's.
  // Only a NEW request acts: the pins change with every selection, and an old
  // request must not reopen the popup — nor when the reader comes back to the
  // map, which is drawn anew each time its tab is opened while the app's
  // counter stands where it stood (backend findings item 414).
  const pinsRef = useRef(contextCountries)
  pinsRef.current = contextCountries
  const answered = useRef(openPrimaryPin)
  useEffect(() => {
    if (openPrimaryPin === answered.current) return
    answered.current = openPrimaryPin
    const pin = primaryPin(pinsRef.current)
    if (!pin) return
    const next = pinDetail(pin)
    setDetail(open => open && open.label === next.label && open.lat === next.lat && open.lng === next.lng ? null : next)
  }, [openPrimaryPin])
  const [resetKey,   setResetKey]   = useState<number>(0)
  // Pin markers are sized as radius / zoom, so this has to track the real zoom.
  // Seeded from flyTo for the first paint after an auto-zoom.
  const [zoom,       setZoom]       = useState<number>(() => flyTo?.zoom ?? 1)

  // Keep the pin scale in step with a fly that arrives AFTER mount.
  // react-simple-maps does not fire onMoveEnd for a prop-driven flyTo, so nothing
  // else corrects `zoom` — and seeding it at mount only worked while the caller
  // happened to set flyTo before the first render. When that ordering changed,
  // pins were drawn at zoom 1 on a map showing zoom 4: four times too large.
  useEffect(() => {
    if (flyTo) setZoom(flyTo.zoom)
  }, [flyTo])

  const numericMap        = useMemo(() => buildNumericMap(countryData), [countryData])
  const contextNumericMap = useMemo(() => buildContextNumericMap(contextCountries), [contextCountries])
  const hasContext        = contextCountries.length > 0

  // Sharper coastlines, fetched once the map is actually on screen. 110m is
  // already drawn, so a failure here costs nothing but detail.
  useEffect(() => {
    if (loadedWorld()) return
    let live = true
    loadDetailedWorld().then(() => { if (live) setGeoVersion(v => v + 1) }).catch(() => {})
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (!drillCountry || loadedUsStates()) return
    let live = true
    loadUsStates().then(() => { if (live) setGeoVersion(v => v + 1) }).catch(() => setDrillCountry(null))
    return () => { live = false }
  }, [drillCountry])

  const worldGeography: Topology = loadedWorld() ?? coarseWorld
  const stateGeography = drillCountry ? loadedUsStates() : null
  const subdivisionMap = useMemo(
    () => drillCountry ? buildSubdivisionMap(subdivisionData, drillCountry) : new Map(),
    [subdivisionData, drillCountry],
  )

  // Only markers with actual GPS coordinates
  const gpsMarkers = useMemo(() =>
    spreadOverlapping(contextCountries.filter(c => c.lat != null && c.lng != null)),
  [contextCountries])
  // A ring at the centre of every highlighted country WITHOUT a pin: painting
  // the country alone left Switzerland a ten-pixel speck on the world and
  // Bermuda nothing at all (it is not even in the coarse geometry).
  const countryRings = useMemo(() =>
    spreadOverlapping(contextCountries.filter(c => c.lat == null || c.lng == null).flatMap(c => {
      const at = countryCentroid(c.country)
      return at ? [{ ...c, lat: at.lat, lng: at.lng }] : []
    })),
  [contextCountries])

  // Guard against NaN coordinates that would corrupt the d3-zoom transform
  const safeCenter = flyTo && isFinite(flyTo.center[0]) && isFinite(flyTo.center[1]) ? flyTo : null

  // The marker under the mouse, for the map panel to light its rows. Only a
  // subsidiary's: the selected company is the panel's header, not a row.
  const hoverPin = (c: ContextCountry | null) =>
    onPinHover?.(c && c.role === 'subsidiary' && c.ids?.length ? c.ids : null)

  const handleMouseMove = (evt: React.MouseEvent<HTMLDivElement>) => {
    const rect = evt.currentTarget.getBoundingClientRect()
    setTooltip(t => t ? { ...t, x: evt.clientX - rect.left, y: evt.clientY - rect.top } : t)
  }

  return (
    <div className="map-wrapper" onMouseMove={handleMouseMove}>
      {tooltip && (
        <div className="map-tooltip" style={{ left: tooltip.x + 14, top: tooltip.y - 10 }}>
          {tooltip.text}
        </div>
      )}

      {drillCountry ? (
        <button className="map-reset-btn map-back-btn" onClick={() => setDrillCountry(null)}
                title={t('map.backToWorld')}>
          <FiArrowLeft /> <span>{t('map.backToWorld')}</span>
        </button>
      ) : (
        <button className="map-reset-btn" onClick={() => { setResetKey(k => k + 1); setZoom(flyTo?.zoom ?? 1) }} title={t('map.resetView')}>
          <FiRotateCcw />
        </button>
      )}

      {onBasisChange && (
        <div className="map-basis" role="group" aria-label={t('map.basisLabel')}>
          <button
            className={`map-basis-btn ${basis === 'jurisdiction' ? 'map-basis-btn--active' : ''}`} aria-pressed={basis === 'jurisdiction'}
            onClick={() => onBasisChange('jurisdiction')}
            title={t('map.basisJurisdictionHint')}
          >
            {t('map.basisJurisdiction')}
          </button>
          <button
            className={`map-basis-btn ${basis === 'hq' ? 'map-basis-btn--active' : ''}`} aria-pressed={basis === 'hq'}
            onClick={() => onBasisChange('hq')}
            title={t('map.basisHqHint')}
          >
            {t('map.basisHq')}
          </button>
        </div>
      )}

      <div className="map-hint">{drillCountry ? t('map.hintStates') : t('map.hint')}</div>

      {stateGeography ? (
        /* geoAlbersUsa, not the world's equal-earth: it is the projection that
           puts Alaska and Hawaii somewhere usable instead of half a screen away. */
        <ComposableMap
          projection="geoAlbersUsa"
          projectionConfig={{ scale: 800 }}
          className="map-svg"
        >
          <ZoomableGroup center={[0, 0]} zoom={1} minZoom={1} maxZoom={8}>
            <Geographies geography={stateGeography}>
              {({ geographies }: { geographies: Array<{ id: string; rsmKey: string }> }) =>
                geographies.map((geo) => {
                  const code      = subdivisionForFips(geo.id)
                  const data      = code ? subdivisionMap.get(code) : undefined
                  const isHovered = !!code && code === hoveredCode
                  const fill      = countryFill(data, undefined, isHovered, theme, false, MAX_STATE_COUNT)
                  const stroke    = token('map-border', theme)

                  return (
                    <Geography
                      key={geo.rsmKey}
                      geography={geo}
                      onClick={() => code && data && onCountryClick(code)}
                      onMouseEnter={() => {
                        setHoveredCode(code)
                        if (code) {
                          setTooltip({ x: 0, y: 0, text: data
                            ? `${subdivisionName(code)} — ${t('map.entityCount', { count: data.count })}`
                            : subdivisionName(code) })
                        }
                      }}
                      onMouseLeave={() => { setHoveredCode(null); setTooltip(null) }}
                      style={{
                        default: { fill, stroke, strokeWidth: 0.5, outline: 'none' },
                        hover:   { fill, stroke, strokeWidth: 0.5, outline: 'none',
                                   cursor: data ? 'pointer' : 'default' },
                        pressed: { fill: token('map-pressed'), outline: 'none' },
                      }}
                    />
                  )
                })
              }
            </Geographies>
          </ZoomableGroup>
        </ComposableMap>
      ) : (
      <ComposableMap
        projectionConfig={{ scale: 140 }}
        className="map-svg"
      >
        <ZoomableGroup
          key={`${resetKey}-${safeCenter ? `${safeCenter.center[0]},${safeCenter.center[1]}` : 'default'}`}
          center={safeCenter?.center ?? WORLD_CENTER}
          zoom={safeCenter?.zoom ?? 1}
          minZoom={1}
          maxZoom={12}
          onMoveEnd={({ zoom: z }: { coordinates: [number, number]; zoom: number }) => setZoom(z)}
        >
          <Geographies geography={worldGeography}>
            {({ geographies }: { geographies: Array<{ id: string; rsmKey: string }> }) =>
              geographies.map((geo) => {
                const numId      = parseInt(geo.id)
                const data       = numericMap.get(numId)
                const context    = contextNumericMap.get(numId)
                const isHovered  = numId === hoveredNum
                const fill       = countryFill(data, context, isHovered, theme, hasContext, MAX_COUNT, basis)
                const stroke     = token('map-border', theme)
                const strokeW    = context ? 0.8 : 0.5

                return (
                  <Geography
                    key={geo.rsmKey}
                    geography={geo}
                    onClick={() => {
                      if (hasContext || !data?.country) return
                      // Select it either way. Drilling in as well, where there is
                      // a state map to drill into, keeps "all American companies"
                      // reachable — the panel fills with them while the map goes
                      // finer.
                      onCountryClick(data.country)
                      if (canDrillInto(data.country, subdivisionData)) setDrillCountry(data.country)
                    }}
                    onMouseEnter={() => {
                      setHoveredNum(numId)
                      if (context) {
                        const label = contextCountries
                          .filter(c => (toAlpha2(c.country) ? ALPHA2_TO_NUMERIC[toAlpha2(c.country)!] : null) === numId)
                          .map(c => c.label)
                          .join(', ')
                        // The fallback used to pass the numeric TopoJSON id straight
                        // to countryName, which renders it raw: "840", not a name.
                        setTooltip({ x: 0, y: 0,
                          text: label || countryName(NUMERIC_TO_ALPHA2[numId] ?? String(numId), i18n.language) })
                      } else if (data?.country) {
                        setTooltip({ x: 0, y: 0,
                          text: `${countryName(data.country, i18n.language)} — ${t('map.entityCount', { count: data.count })}`,
                        })
                      }
                    }}
                    onMouseLeave={() => { setHoveredNum(null); setTooltip(null) }}
                    style={{
                      default: { fill, stroke, strokeWidth: strokeW, outline: 'none' },
                      hover:   { fill, stroke, strokeWidth: strokeW, outline: 'none',
                                 cursor: context || (!hasContext && data) ? 'pointer' : 'default' },
                      pressed: { fill: token('map-pressed'), outline: 'none' },
                    }}
                  />
                )
              })
            }
          </Geographies>

          {countryRings.map(({ c, ox, oy, clustered }, i) => {
            const text = `${c.label} — ${countryName(c.country, i18n.language)}`
            return (
              <Marker key={`ring-${i}`} coordinates={[c.lng!, c.lat!]} className="map-country-ring"
                onClick={() => setTooltip(t => t?.text === text ? null : { x: 0, y: 0, text })}
                onMouseEnter={() => { setTooltip({ x: 0, y: 0, text }); hoverPin(c) }}
                onMouseLeave={() => { setTooltip(null); hoverPin(null) }}
              >
                <g transform={`translate(${ox / zoom} ${oy / zoom})`}>
                  {clustered && (ox !== 0 || oy !== 0) && (
                    <line x1={-ox / zoom} y1={-oy / zoom} x2={0} y2={0}
                      stroke={token('map-line', theme)} strokeWidth={1 / zoom}
                      className="map-pin__mark" />
                  )}
                  <circle r={(clustered ? 15 : 24) / zoom} fill="transparent" className="map-pin__hit" />
                  {/* hollow, unlike a pin: the country, not an address in it */}
                  <circle
                    r={(c.role === 'primary' ? 9 : 8) / zoom}
                    fill={pinFill(c.role, c.basis ?? basis)} fillOpacity={0.25}
                    stroke={pinFill(c.role, c.basis ?? basis)}
                    strokeWidth={2.5 / zoom}
                    className={markClass(c, focusedId)}
                  />
                </g>
              </Marker>
            )
          })}

          {gpsMarkers.map(({ c, ox, oy, clustered }, i) => (
            <Marker key={i} coordinates={[c.lng!, c.lat!]}
              onClick={() => setDetail(pinDetail(c))}
              onMouseEnter={() => { setTooltip({ x: 0, y: 0, text: c.label }); hoverPin(c) }}
              onMouseLeave={() => { setTooltip(null); hoverPin(null) }}
            >
              {/* Fan clustered (near-coincident) pins out so each is clickable; a thin
                  leader line ties them back to their shared location. */}
              <g transform={`translate(${ox / zoom} ${oy / zoom})`}>
                {clustered && (ox !== 0 || oy !== 0) && (
                  <line x1={-ox / zoom} y1={-oy / zoom} x2={0} y2={0}
                    stroke={token('map-line', theme)} strokeWidth={1 / zoom}
                    className="map-pin__mark" />
                )}
                {/* Invisible larger hit area so the pin is easy to tap on mobile;
                    shrunk when clustered so neighbouring hit areas don't overlap. */}
                <circle r={(clustered ? 15 : 24) / zoom} fill="transparent" className="map-pin__hit" />
                <circle
                  r={(c.role === 'primary' ? 8 : 7) / zoom}
                  fill={pinFill(c.role, c.basis ?? basis)}
                  stroke={theme === 'dark' ? token('map-sea', 'dark') : token('white')}
                  strokeWidth={1.5 / zoom}
                  className={markClass(c, focusedId)}
                />
              </g>
            </Marker>
          ))}
        </ZoomableGroup>
      </ComposableMap>
      )}

      {detail && (
        <Suspense fallback={null}>
          <MapDetail data={detail} onClose={() => setDetail(null)} />
        </Suspense>
      )}

      {counted && countryData.length === 0 && contextCountries.length === 0 && (
        <div className="map-empty">
          <p>{t('map.empty1')}<br />{t('map.empty2')}</p>
        </div>
      )}
    </div>
  )
}
