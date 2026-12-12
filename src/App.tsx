import { Component, Suspense, useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { DEFAULT_STAKE, type StakeFilter } from './components/GraphStakeFilter'
import type { ReactNode, ErrorInfo } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from './i18n'
import { countryName } from './utils/isoCountries'
import { FiSearch, FiDatabase, FiGlobe, FiSettings, FiBookOpen } from 'react-icons/fi'
import SearchBar, { type SearchBarHandle } from './components/SearchBar'
import Breadcrumb    from './components/Breadcrumb'
import Graph         from './components/Graph'
import type { GraphHandle } from './components/Graph'
import { downloadBlob, exportParams, filenameFromDisposition } from './utils/exportOds'
import GraphLegend   from './components/GraphLegend'
import NodePanel     from './components/NodePanel'
import ScrapeOverlay from './components/ScrapeOverlay'
import type { ToastState } from './components/Toast'
import type { EnsureResult } from './types'
import { requestNotifyPermission, notifyIfHidden } from './utils/notify'
import { summarizeRefresh, secRunWrote, type RefreshOutcome } from './utils/refreshSummary'
import { recoverFromRunLog, RUN_LOG_WINDOW } from './utils/refreshRecovery'
import ScraperPanel  from './components/ScraperPanel'
import CoveragePage from './components/CoveragePage'
import SettingsPanel from './components/SettingsPanel'
import MapView       from './components/MapView'
import { primaryPin } from './utils/mapPins'
import MapPanel      from './components/MapPanel'
import AuthModal     from './components/AuthModal'
import Toast         from './components/Toast'
import { useTheme } from './hooks/useTheme'
import { useAndroidBackButton } from './hooks/useAndroidBackButton'
import { useAppVersionCheck } from './hooks/useAppVersionCheck'
import { DevBanner } from './devSite'
import UpdateGate from './components/UpdateGate'
import { useMobile } from './hooks/useMobile'
import { useEmailActionLinks } from './hooks/useEmailActionLinks'
import { AuthProvider, useAuth } from './context/AuthContext'
import {
  getFullProfile,
  getSubsidiaryTree,
  getPersonProfile,
  search,
  getEntitiesByCountry,
  getCountryEntities,
  getEntitiesWithoutCountry,
  getEntitiesBySubdivision,
  getSubdivisionEntities,
  getCountries,
  setUnauthorizedHandler,
  authVerifyEmail,
  ensureScrape,
  runSec13f,
  runSecEx21,
  runSecAcquisitions,
  getScraperRuns,
  reportEvent,
  exportSpreadsheet,
} from './services/api'
import { readMapBasis, MAP_BASIS_KEY, NO_COUNTRY, type MapBasis } from './utils/mapBasis'
import { currentStakeView, readStakeView, setStakeView, type StakeView } from './utils/stakeView'
import { isSubdivision } from './utils/isoSubdivisions'
import { buildContextCountries } from './utils/contextCountries'
import { anchorOf, fitView } from './utils/mapFit'
import { canScrape, canManageScrapes } from './utils/scrapeAccess'
import { scheduleIdle } from './utils/idle'
import { isPersonResult } from './types'
import type {
  GraphElement,
  NodeData,
  FullProfile,
  SearchResult,
  CountryEntityGroup,
  Person,
} from './types'
import {
  buildElements,
  buildElementsUpward,
  buildElementsDownward,
  buildPersonProfileElements, buildTreeElements } from './utils/buildElements'
import { buildHash, parseHash, type ViewState } from './utils/viewHash'
import { pageTitle } from './utils/pageTitle'
import { shareLink } from './utils/shareLink'
import type { StartExample } from './utils/startExamples'


class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(_err: Error, info: ErrorInfo) { console.error('React render error:', info.componentStack) }
  render() {
    if (this.state.error) {
      return (
        <div className="app-crash">
          <strong>Render error — please reload the page.</strong>{'\n\n'}
          {String(this.state.error)}
        </div>
      )
    }
    return this.props.children
  }
}


function AppInner() {
  const { user, logout } = useAuth()
  const { t } = useTranslation()
  const [theme, themeMode, setThemeMode] = useTheme()
  const [showAuth, setShowAuth] = useState<boolean>(false)
  const [authMode, setAuthMode] = useState<'login' | 'reset'>('login')
  const [resetToken, setResetToken] = useState<string | null>(null)
  const userCanScrape = canScrape(user)
  const isMobile = useMobile()
  // The owner/subsidiary row in focus in the node panel; the graph grows its node.
  const [graphFocusId, setGraphFocusId] = useState<string | null>(null)
  // The box last tapped in the graph: the open panel scrolls to its row, and
  // the graph's own action (Expand graph) acts on it.
  const [graphPick, setGraphPick] = useState<NodeData | null>(null)
  // …and the other way round: the graph node under the mouse lights up its row
  // in the panel. Desktop only — a phone has no hover.
  const [graphHoverId, setGraphHoverId] = useState<string | null>(null)
  // The same two for the map: the subsidiary row in focus in the map panel
  // (its marker is drawn larger), and the companies of the marker under the
  // mouse (their rows are lit).
  const [mapFocusId, setMapFocusId] = useState<string | null>(null)
  const [mapPinHover, setMapPinHover] = useState<string[] | null>(null)
  // Android's back gesture would otherwise close the app outright — Capacitor's
  // native bridge does not handle it, so the web layer must.
  useAndroidBackButton()
  // Is this installed app still allowed to run? (native only; see useAppVersionCheck)
  const updateState = useAppVersionCheck()
  const searchBarRef = useRef<SearchBarHandle>(null)
  const [activeTab,       setActiveTab]       = useState<string>('graph')

  const [elements,        setElements]        = useState<GraphElement[]>([])
  const [stakeFilter,     setStakeFilter]     = useState<StakeFilter>(DEFAULT_STAKE)
  const stakeFilterRef = useRef<StakeFilter>(DEFAULT_STAKE)   // read by the export outside React's deps
  stakeFilterRef.current = stakeFilter
  // "All levels": load the whole subsidiary tree below the centre, not only the
  // direct holdings. A ref too — loadEntity reads it outside React's deps.
  const [allLevels,       setAllLevels]       = useState<boolean>(false)
  const allLevelsRef = useRef<boolean>(false)
  allLevelsRef.current = allLevels
  // Time travel: the day the graph shows (YYYY-MM-DD), null = the present. Kept
  // in a ref too, because the load/expand callbacks read it outside React's
  // dependency tracking (handleExpand's deps are deliberately narrow).
  const [asOf,            setAsOf]            = useState<string | null>(null)
  // Which reading of a holding the app shows — what the holder owns of the
  // company, or what it controls of the vote (utils/stakeView)
  const [stakeView,       setStakeViewState]  = useState<StakeView>(readStakeView)
  const asOfRef = useRef<string | null>(null)
  asOfRef.current = asOf
  const reloadCentreRef = useRef<null | (() => Promise<void>)>(null)
  const [centerId,        setCenterId]        = useState<string | null>(null)
  const [selectedNode,    setSelectedNode]    = useState<NodeData | null>(null)
  const [searchLabel,     setSearchLabel]     = useState<string | undefined>(undefined)
  const [navHistory,      setNavHistory]      = useState<NodeData[]>([])
  const [loading,         setLoading]         = useState<boolean>(false)
  const [expandingId,     setExpandingId]     = useState<string | null>(null)
  const [scraping,        setScraping]        = useState<boolean>(false)   // on-demand scrape in flight
  const [scrapingCompany, setScrapingCompany] = useState<string | null>(null)  // scrape in flight (prominent overlay)
  const [enrichNonce,     setEnrichNonce]     = useState<number>(0)   // bumps when a scrape appends data → NodePanel refetches
  const [toast,           setToast]           = useState<ToastState | null>(null)
  // A "Refresh from sources" in flight for this node; `slow` once the minutes-long
  // 13F / Exhibit 21 phase has started (drives the top bar — deliberately NOT via
  // startScrapeBar, whose stop is shared with the idle deepen pass).
  const [refreshing,      setRefreshing]      = useState<{ id: string; slow: boolean } | null>(null)
  const [countryData,     setCountryData]     = useState<CountryEntityGroup[]>([])
  // Registered-in versus run-from. Persisted, because it is a way of reading the
  // map rather than a transient filter.
  const [mapBasis,        setMapBasis]        = useState<MapBasis>(readMapBasis)
  const [countryLoading,  setCountryLoading]  = useState<boolean>(false)
  // Counts per ISO 3166-2 subdivision (US-DE, CA-ON), for the countries that state
  // one. A separate list because it is a different key space: 'US-DE' is not a
  // country and must never be mixed into countryData, where MapView would try to
  // colour it.
  const [subdivisionData, setSubdivisionData] = useState<CountryEntityGroup[]>([])
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null)
  // Country list for the search filter — fetched once here (not in SearchBar) so it's
  // available whichever tab the app opens on, not only after the graph SearchBar mounts.
  const [searchCountries, setSearchCountries] = useState<{ country: string; count: number }[]>([])
  // The country the search is scoped to ('' = all): chosen in the graph's Filters
  // panel, used by the search bar — so it lives above both.
  const [searchCountry, setSearchCountry] = useState<string>('')
  const [mapFlyTo,        setMapFlyTo]        = useState<{ center: [number, number]; zoom: number } | null>(null)
  // The address in the map panel opens the street map of the company's pin:
  // a counter the map view watches (it owns the popup).
  const [pinRequest, setPinRequest] = useState(0)
  const loadedIds          = useRef<Set<string>>(new Set())
  // On-demand enrichment: a monotonically-increasing token invalidates a stale phase-2
  // (idle) append when the user navigates away; idleCancelRef cancels the pending idle.
  const enrichSeqRef       = useRef<number>(0)
  const idleCancelRef      = useRef<null | (() => void)>(null)
  const scrapeBarTimer     = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrapeOverlayTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const elementsRef        = useRef<GraphElement[]>([])
  elementsRef.current = elements
  // Cache entity→country resolved during contextCountries so subsidiaries can use it when selected
  const entityCountryCache = useRef<Map<string, { country: string; lat?: number; lng?: number }>>(new Map())
  const graphRef = useRef<GraphHandle | null>(null)

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout()
      setShowAuth(true)
    })
  }, [logout])

  // Country list for the search filter — fetched once on load, independent of tab.
  useEffect(() => {
    getCountries().then(r => setSearchCountries(r.data)).catch(() => {})
  }, [])

  const showToast = useCallback((message: string, type = 'info', opts?: { sticky?: boolean }) => {
    setToast({ message, type, sticky: opts?.sticky })
  }, [])

  // ── One graph at a time ──────────────────────────────────────────────────
  // Every load that REPLACES the graph starts a new generation with its own
  // loaded-id set, and commits both only if it is still the newest when its
  // answers arrive. Two loads in flight used to share loadedIds.current: the
  // later one skipped the nodes the earlier one had marked but still emitted
  // their edges, then replaced the graph — "Can not create edge … with
  // nonexistent source", a blank page (a phone, scrolling over the boxes,
  // 2026-11-12: lei:25490005ZWM1IF9UXU57 Domino's → a subsidiary). An expand
  // that came back after a navigate appended the old graph's edges the same way.
  const graphGenRef = useRef(0)
  const beginGraph = useCallback(() => {
    graphGenRef.current += 1
    return { gen: graphGenRef.current, ids: new Set<string>() }
  }, [])
  const isCurrentGraph = useCallback((gen: number) => gen === graphGenRef.current, [])

  const loadEntity = useCallback(async (entityId: string, ids: Set<string>): Promise<GraphElement[]> => {
    const { data: profile } = await getFullProfile(entityId, asOfRef.current)
    const els = buildElements(profile, ids)
    if (allLevelsRef.current) {
      // The tree's own failure must not cost the user the company: the direct
      // holdings are already built. As of the same day as the profile.
      try {
        const { data: tree } = await getSubsidiaryTree(entityId, asOfRef.current)
        els.push(...buildTreeElements(tree, ids))
        if (tree.truncated) showToast(t('toast.treeTruncated', { count: tree.nodes.length }), 'info')
      } catch { /* direct holdings only */ }
    }
    return els
  }, [showToast, t])

  // Build the graph around a person: their ownerships (owns edges) and the
  // companies they currently lead (one dashed role edge per company).
  const loadPerson = useCallback(async (personId: string, ids: Set<string>): Promise<{ els: GraphElement[]; person: Person }> => {
    const { data: profile } = await getPersonProfile(personId)
    return { els: buildPersonProfileElements(profile, ids, asOfRef.current), person: profile.person }
  }, [])

  // ── On-demand enrichment ──────────────────────────────────────────────────
  // Append any newly-scraped nodes/edges to the graph without a full reset (mirrors
  // handleExpand's draft-loadedIds append), so the selected node "fills" in place.
  const appendProfile = useCallback((profile: FullProfile) => {
    // A scrape's profile is present-tense; in a past view its ended edges
    // would leak in. Reloading the centre as of the day keeps the view honest.
    if (asOfRef.current) {
      void reloadCentreRef.current?.()
      return
    }
    // It fills a company on screen. Some loads (the map, a chip, back/forward)
    // replace the graph without cancelling an enrichment in flight; its profile
    // belongs to a graph that is gone.
    if (!loadedIds.current.has(profile.entity.id)) return
    const draftIds = new Set(loadedIds.current)
    const newEls = buildElements(profile, draftIds)
    if (newEls.length > 0) {
      loadedIds.current = draftIds
      setElements(prev => [...prev, ...newEls])
    }
    // A scrape just wrote new data — nudge the open NodePanel to refetch its profile so
    // the panel reflects the enrichment (it's keyed on node.id, which didn't change).
    setEnrichNonce(n => n + 1)
  }, [])

  const cancelPendingIdle = useCallback(() => {
    idleCancelRef.current?.()
    idleCancelRef.current = null
  }, [])

  // Show the top progress bar for an in-flight scrape — but only after a short delay, so
  // a fresh company (the backend answers instantly, no scrape) doesn't flash the bar.
  const startScrapeBar = useCallback(() => {
    if (scrapeBarTimer.current) return
    scrapeBarTimer.current = setTimeout(() => setScraping(true), 250)
  }, [])
  const stopScrapeBar = useCallback(() => {
    if (scrapeBarTimer.current) { clearTimeout(scrapeBarTimer.current); scrapeBarTimer.current = null }
    setScraping(false)
  }, [])

  // The prominent full-screen "Searching sources for X…" overlay for a user-initiated
  // scrape. Shown after a short delay so a fresh company (backend answers instantly, no
  // scrape) doesn't flash it — same anti-flash guard as the top bar.
  const startScrapeOverlay = useCallback((company: string) => {
    if (scrapeOverlayTimer.current) return
    scrapeOverlayTimer.current = setTimeout(() => setScrapingCompany(company), 250)
  }, [])
  const stopScrapeOverlay = useCallback(() => {
    if (scrapeOverlayTimer.current) { clearTimeout(scrapeOverlayTimer.current); scrapeOverlayTimer.current = null }
    setScrapingCompany(null)
  }, [])

  // Invalidate any in-flight enrichment (its phase-2 append) — call before a new
  // search / navigation / clear so a stale idle scrape can't append into a fresh graph.
  const resetEnrichment = useCallback(() => {
    enrichSeqRef.current += 1
    cancelPendingIdle()
    stopScrapeBar()
    stopScrapeOverlay()
  }, [cancelPendingIdle, stopScrapeBar, stopScrapeOverlay])

  useEffect(() => () => { cancelPendingIdle(); stopScrapeBar(); stopScrapeOverlay() },
    [cancelPendingIdle, stopScrapeBar, stopScrapeOverlay])  // unmount

  // Phase 2: when the UI goes idle, deepen to depth 2 and append what's new.
  const scheduleDepth2Enrich = useCallback((query: string, country?: string) => {
    const token = enrichSeqRef.current
    cancelPendingIdle()
    idleCancelRef.current = scheduleIdle(async () => {
      idleCancelRef.current = null
      startScrapeBar()
      try {
        const { data } = await ensureScrape(query, 2, false, country)
        if (token !== enrichSeqRef.current) return       // navigated away — drop it
        // The deepen pass only enriches companies; a person result has no
        // deeper level to fetch, and appendProfile expects an entity profile.
        if (data.scraped && data.profile && !isPersonResult(data)) {
          appendProfile(data.profile as FullProfile)
        }
      } catch { /* best-effort — enrichment never blocks the UI */ }
      finally { stopScrapeBar() }
    })
  }, [appendProfile, cancelPendingIdle, startScrapeBar, stopScrapeBar])

  // Phase 1: enrich an already-rendered entity (depth 1), then schedule the idle deepen.
  const enrichExisting = useCallback(async (query: string, entityId: string, force = false,
                                            country?: string): Promise<EnsureResult | undefined> => {
    if (!canScrape(user)) return undefined
    const token = enrichSeqRef.current
    let result: EnsureResult | undefined
    setExpandingId(entityId)
    // Only an explicit refresh (force) shows the prominent "Searching sources for X…"
    // overlay — that's a deliberate re-scrape. A passive enrich-on-select mostly hits
    // already-fresh companies where the backend does NO scrape (just a DB read), so it uses
    // the subtle top bar and never flashes a misleading full-screen "fetching from Wikidata
    // / SEC" overlay for data that's already in the DB.
    if (force) startScrapeOverlay(query); else startScrapeBar()
    try {
      const { data } = await ensureScrape(query, 1, force, country)
      if (token !== enrichSeqRef.current) return undefined
      result = data
      // Only what the scrape found about the company ON SCREEN joins its
      // graph. The scrape is asked by name, and a name the backend resolves to
      // another company — a voting group's "Voting group · 8 parties" resolved
      // to Alibaba (2026-10-26) — appended that company's whole graph.
      if (data.scraped && data.profile && !isPersonResult(data) && isAbout(data, entityId)) {
        appendProfile(data.profile as FullProfile)
      }
      // A forced refresh denied within the 24h cooldown is reported by the
      // refresh summary (handleReScrape), not here.
    } catch { /* best-effort */ }
    finally {
      setExpandingId(cur => (cur === entityId ? null : cur))
      if (force) stopScrapeOverlay(); else stopScrapeBar()
    }
    if (token === enrichSeqRef.current) scheduleDepth2Enrich(query)
    return result
  }, [user, appendProfile, scheduleDepth2Enrich, startScrapeOverlay, stopScrapeOverlay,
      startScrapeBar, stopScrapeBar])

  // A search that found nothing in the DB → scrape the typed query (force, since it's
  // absent), build the fresh graph, then deepen on idle.
  // Force a fresh re-scrape of a company already in the graph (the node-panel button).
  const handleReScrape = useCallback((node: NodeData) => {
    // The button is always there; a reader who is not signed in with a
    // verified account is shown the sign-in instead of a refresh.
    if (!canScrape(user)) { setShowAuth(true); return }
    if (node.entitySubtype === 'voting_group') return     // see handleSearchSelect: nothing to ask by name
    // The company's own country, so a refresh cannot walk off to a same-named
    // company somewhere else — the sources would happily hand one over.
    const country = (node.raw as { country?: string | null } | undefined)?.country || undefined
    // The slow phase — 13F holders and Exhibit 21 — runs for minutes, so the
    // reader may well switch tabs; ask for notification permission now, while
    // this is still a user gesture (after the first await it no longer is).
    const willRunSlow = node.nodeType !== 'person' && canManageScrapes(user)
    if (willRunSlow) requestNotifyPermission()
    setRefreshing({ id: node.id, slow: false })
    const token = enrichSeqRef.current
    // When the click happened: a phone that goes to another app suspends the
    // tab and drops every request in flight, while the server finishes the
    // work and logs it. A lost answer is then read back from the run log —
    // the company's runs since this moment — so the summary tells what the
    // sources really did instead of "nothing new".
    const clickedAt = Date.now()
    let lost = false
    void (async () => {
      const outcome: RefreshOutcome = { instant: 'skipped', sec13f: null, secEx21: null, secAcq: null }
      try {
        const first = await enrichExisting(node.label, node.id, true, country)
        if (!first) lost = true
        if (first) {
          outcome.instant = first.scraped ? 'scraped'
                          : first.reason === 'cooldown' ? 'cooldown'
                          : first.reason === 'in_progress' ? 'in_progress' : 'nothing'
          outcome.sourceTotals = first.source_totals
        }
        // The explicit company refresh brings the SEC enrichments along for
        // anyone the endpoints allow (contributor+): 13F holders (who holds this
        // company), Exhibit 21 subsidiaries (what it owns) and the acquisitions
        // its own financial statements tag (what it bought, when, for how
        // much). Fired AFTER the instant sources so a first-ever refresh stamps
        // the CIK they need, and safe to repeat — the server's gates answer
        // "fresh" and fetch nothing. Acquisitions go last so a subsidiary the
        // list just drew is dated rather than drawn twice. Each is best-effort
        // and independently gated; the results feed one summary at the end
        // rather than a toast each that nobody sees.
        if (willRunSlow) {
          setRefreshing({ id: node.id, slow: true })
          // A refusal (403, 409) and a dropped connection both land here; the
          // run log tells them apart — a refused call has no run since the click.
          try { outcome.sec13f = (await runSec13f(node.label)).data } catch { lost = true }
          try { outcome.secEx21 = (await runSecEx21(node.label)).data } catch { lost = true }
          try { outcome.secAcq = (await runSecAcquisitions(node.label)).data } catch { lost = true }
        }
        if (lost) {
          await recoverFromRunLog(outcome, node.label, clickedAt,
            async () => (await getScraperRuns(RUN_LOG_WINDOW)).data.runs)
        }
        if (willRunSlow) {
          const wrote = [outcome.sec13f, outcome.secEx21, outcome.secAcq].some(secRunWrote)
          // Only into the graph this refresh started from: minutes have
          // passed, and the reader may have built a different one since.
          if (wrote && token === enrichSeqRef.current) {
            try {
              // Read back BY ID, as a page reload would. The name went through
              // the resolver: it could land on a namesake twin, and while a
              // slow read for the company was still running (Quaker Chemical's
              // 13F, 7.5 minutes, 2026-11-12) the server answered "in progress"
              // with no profile — the 140 subsidiaries Exhibit 21 had written
              // stayed off the graph until the user reloaded the page.
              if (node.id === centerIdRef.current) {
                await reloadCentreRef.current?.()
              } else {
                const { data: fresh } = await getFullProfile(node.id, asOfRef.current)
                appendProfile(fresh)
              }
            } catch { /* the holders are in the database; the next open shows them */ }
          }
        }
      } finally {
        setRefreshing(cur => (cur?.id === node.id ? null : cur))
        // Always announce the end — also when nothing changed, also for a
        // person — and make an open panel refetch so what it shows is current.
        setEnrichNonce(n => n + 1)
        const summary = summarizeRefresh(t, node.label, outcome)
        showToast(summary, 'success', { sticky: true })
        notifyIfHidden(t('toast.refreshNotifyTitle'), summary)
      }
    })()
  }, [enrichExisting, user, showToast, t, appendProfile])

  const handleScrapeQuery = useCallback(async (query: string, country?: string) => {
    if (!canScrape(user)) { setShowAuth(true); return }
    resetEnrichment()
    setToast(null)
    setSelectedNode(null)
    setSearchLabel(query)
    setScrapingCompany(query)   // prominent centered overlay while the new company is fetched
    setLoading(true)
    const { gen, ids } = beginGraph()
    try {
      reportEvent({ kind: 'usage', event: 'scrape.requested' })
      const { data } = await ensureScrape(query, 1, true, country)
      if (!isCurrentGraph(gen)) return
      if (isPersonResult(data)) {
        // A person, not a company. The graph is built around them — their roles
        // and holdings as connected companies — the same shape as clicking a
        // person already produces.
        const profile = data.profile
        const els = buildPersonProfileElements(profile, ids)
        loadedIds.current = ids
        const node: NodeData = {
          id: profile.person.id, label: profile.person.full_name,
          nodeType: 'person', raw: profile.person,
        }
        setCenterId(profile.person.id)
        setElements(els)
        setSelectedNode(node)
        setNavHistory([node])
      } else if (data.scraped && data.entity_id && data.profile) {
        const entity = (data.profile as FullProfile).entity
        const newNode: NodeData = {
          id: entity.id, label: entity.name, nodeType: 'entity',
          entitySubtype: entity.type ?? null, raw: entity,
        }
        const els = buildElements(data.profile as FullProfile, ids)
        loadedIds.current = ids
        setCenterId(entity.id)
        setElements(els)
        setSelectedNode(newNode)
        setNavHistory([newNode])
        scheduleDepth2Enrich(query, country)
      } else if (data.reason === 'recently_missed') {
        // The server refused to ask the sources again, because this exact search
        // came back empty a moment ago. Saying "nothing found" a second time would
        // suggest it looked — it did not, deliberately.
        showToast(country
          ? t('toast.scrapeAlreadyMissedIn', { query, country: countryName(country, i18n.language) })
          : t('toast.scrapeAlreadyMissed', { query }), 'info')
      } else {
        // Named, because the search was restricted: "nothing in Germany" is a
        // different fact from "nothing anywhere", and only one of them is true.
        showToast(country
          ? t('toast.scrapeNoResultsIn', { query, country: countryName(country, i18n.language) })
          : t('toast.scrapeNoResults', { query }), 'info')
      }
    } catch {
      if (isCurrentGraph(gen)) showToast(t('toast.scrapeError'), 'error')
    } finally {
      if (isCurrentGraph(gen)) {
        setLoading(false)
        setScrapingCompany(null)
      }
    }
  }, [user, resetEnrichment, scheduleDepth2Enrich, showToast, t, beginGraph, isCurrentGraph])

  const handleSearchSelect = useCallback(async (result: SearchResult) => {
    resetEnrichment()
    setToast(null)
    setSelectedNode(null)
    setSearchLabel(('name' in result.node ? result.node.name : result.node.full_name) || '')

    if (result.type === 'Person') {
      setLoading(true)
      const { gen, ids } = beginGraph()
      try {
        const { els, person } = await loadPerson(result.node.id, ids)
        if (!isCurrentGraph(gen)) return
        loadedIds.current = ids
        const newNode: NodeData = { id: person.id, nodeType: 'person', label: person.full_name, raw: person }
        setCenterId(person.id)
        setElements(els)
        setSelectedNode(newNode)
        setNavHistory([newNode])
      } catch {
        if (!isCurrentGraph(gen)) return
        showToast(t('toast.personGraphError'), 'error')
        setSelectedNode({ id: result.node.id, nodeType: 'person', label: ('full_name' in result.node ? result.node.full_name : result.node.name) || '', raw: result.node })
      } finally {
        if (isCurrentGraph(gen)) setLoading(false)
      }
      return
    }

    setLoading(true)
    const { gen, ids } = beginGraph()
    try {
      const els = await loadEntity(result.node.id, ids)
      if (!isCurrentGraph(gen)) return
      loadedIds.current = ids
      const newNode: NodeData = {
        id:            result.node.id,
        label:         ('name' in result.node ? result.node.name : result.node.full_name) || '',
        nodeType:      'entity',
        entitySubtype: ('type' in result.node ? result.node.type : null),
        raw:           result.node,
      }
      setCenterId(result.node.id)
      setElements(els)
      setSelectedNode(newNode)
      setNavHistory([newNode])
      // Enrich in the background if the company is stale / never on-demand-scraped —
      // the node is already on screen; this fills it, then deepens on idle.
      // Not a voting group: it is derived from the filings about the company it
      // holds, and asking the sources by its name finds some other company.
      if (newNode.entitySubtype !== 'voting_group') void enrichExisting(newNode.label, result.node.id)
    } catch {
      if (isCurrentGraph(gen)) showToast(t('toast.entityLoadError'), 'error')
    } finally {
      if (isCurrentGraph(gen)) setLoading(false)
    }
  }, [loadEntity, loadPerson, showToast, t, resetEnrichment, enrichExisting, beginGraph, isCurrentGraph])

  const handleNavigateTo = useCallback(async (nodeData: NodeData) => {
    resetEnrichment()
    setToast(null)
    setSelectedNode(null)
    setSearchLabel(nodeData.label)
    setLoading(true)
    const { gen, ids } = beginGraph()
    try {
      if (nodeData.nodeType === 'person') {
        const { els } = await loadPerson(nodeData.id, ids)
        if (!isCurrentGraph(gen)) return
        loadedIds.current = ids
        setCenterId(nodeData.id)
        setElements(els)
        setSelectedNode(nodeData)
        setNavHistory(prev => [...prev, nodeData])
      } else {
        const els = await loadEntity(nodeData.id, ids)
        if (!isCurrentGraph(gen)) return
        loadedIds.current = ids
        setCenterId(nodeData.id)
        setElements(els)
        setSelectedNode(nodeData)
        setNavHistory(prev => [...prev, nodeData])
      }
    } catch {
      if (isCurrentGraph(gen)) showToast(t('toast.nodeLoadError'), 'error')
    } finally {
      if (isCurrentGraph(gen)) setLoading(false)
    }
  }, [loadEntity, loadPerson, showToast, resetEnrichment, beginGraph, isCurrentGraph])

  const handleExpand = useCallback(async (nodeId: string) => {
    reportEvent({ kind: 'usage', event: 'graph.expand' })
    setExpandingId(nodeId)
    // The graph this expand belongs to: a navigate while it is in flight
    // replaces it, and the answer must not be appended to the next one.
    const gen = graphGenRef.current
    try {
      const node = elementsRef.current.find(el => !('source' in el.data) && el.data.id === nodeId)
      const isPerson = !!node && (node.data as NodeData).nodeType === 'person'
      const personProfile = isPerson ? (await getPersonProfile(nodeId)).data : null
      const entityProfile = isPerson ? null : (await getFullProfile(nodeId, asOfRef.current)).data
      if (!isCurrentGraph(gen)) return
      // Built only now, against the loaded set as it stands when the answer
      // lands: two expands in flight each copied the set before their await,
      // and the second commit dropped the first one's ids, so its nodes were
      // emitted a second time. A draft copy still, because the build functions
      // mark every ID they emit and an empty result is discarded.
      const draftIds = new Set(loadedIds.current)
      let newEls: GraphElement[]
      if (personProfile) {
        // Person: pull in their positions/ownerships around the existing graph.
        newEls = buildPersonProfileElements(personProfile, draftIds, asOfRef.current)
      } else {
        const cur = elementsRef.current
        const isAbove = cur.some(el =>
          'source' in el.data && el.data.source === nodeId && el.data.edgeDir === 'in')
        const isBelow = cur.some(el =>
          'source' in el.data && el.data.target === nodeId && el.data.edgeDir === 'out')
        newEls = isAbove && !isBelow
          ? buildElementsUpward(entityProfile as FullProfile, draftIds)
          : isBelow && !isAbove
            ? buildElementsDownward(entityProfile as FullProfile, draftIds)
            : buildElements(entityProfile as FullProfile, draftIds)
      }
      if (newEls.length > 0) {
        loadedIds.current = draftIds
        setElements(prev => [...prev, ...newEls])
      } else {
        showToast(t('toast.noNewConnections'), 'info')
      }
    } catch {
      if (isCurrentGraph(gen)) showToast(t('toast.expandError'), 'error')
    } finally {
      setExpandingId(null)
    }
  }, [showToast, isCurrentGraph])

  const handleClearGraph = useCallback(() => {
    resetEnrichment()
    setElements([])
    setAsOf(null)                 // home is the present
    setCenterId(null)
    setSelectedNode(null)
    setSearchLabel(undefined)
    setNavHistory([])
    setToast(null)
    beginGraph()                  // a load still in flight must not bring it back
    loadedIds.current = new Set()
  }, [resetEnrichment, beginGraph])

  const handleExportPng = useCallback(() => {
    reportEvent({ kind: 'usage', event: 'export.png' })
    graphRef.current?.exportPng()
  }, [])

  // The spreadsheet is the server's: the company whose panel is open, as of
  // the day and with the levels and the stake band the graph shows — every
  // row, where the graph is capped. (It replaced a CSV built from the graph's
  // elements: two tables in one file, every number a string.)
  const handleExportSpreadsheet = useCallback(async (entityId: string) => {
    reportEvent({ kind: 'usage', event: 'export.ods' })
    try {
      const res = await exportSpreadsheet(entityId, exportParams({
        asOf: asOfRef.current, allLevels: allLevelsRef.current, stake: stakeFilterRef.current,
        link: window.location.href,
      }))
      downloadBlob(res.data, filenameFromDisposition(res.headers['content-disposition'], 'owlgraph.ods'))
    } catch {
      showToast(t('graph.exportOdsError'), 'error')
    }
  }, [t, showToast])

  const handleShare = useCallback(async () => {
    reportEvent({ kind: 'usage', event: 'share.link' })
    const outcome = await shareLink(window.location.href, isMobile)
    if (outcome === 'copied')      showToast(t('share.copied'), 'success')
    else if (outcome === 'failed') showToast(t('share.error'), 'error')
    // 'shared' / 'dismissed': the native share sheet provides its own feedback
  }, [isMobile, showToast, t])

  const handleNodeClick = useCallback((nodeData: NodeData) => {
    // A tap on a box: the open panel stays and brings the box's row into
    // view, lit as when the mouse rests on the box — the edge is read where
    // it is listed, and the reader does not lose their place. The panel
    // decides whether it lists the box (it owns the rows, and a Timeline
    // view has to give way to the Overview first); a box it does not list —
    // the hub itself, a company loaded from elsewhere, a person's panel —
    // comes back through handlePickMiss and opens its own panel, as a tap
    // always did.
    setGraphPick(nodeData)
    setGraphFocusId(nodeData.id)
  }, [])
  const graphPickRef = useRef<NodeData | null>(null)
  graphPickRef.current = graphPick
  const handlePickMiss = useCallback((id: string) => {
    const pick = graphPickRef.current
    if (!pick || pick.id !== id) return
    setGraphPick(null)
    setSelectedNode(pick)
  }, [])
  // Another panel, another list: a pick from the last one means nothing here.
  useEffect(() => { setGraphPick(null) }, [selectedNode?.id])

  const handleBreadcrumbNav = useCallback((nodeData: NodeData, index: number) => {
    // Truncate trail before the target; handleNavigateTo will append it back
    setNavHistory(prev => prev.slice(0, index))
    handleNavigateTo(nodeData)
  }, [handleNavigateTo])

  // A start-page chip opens the group's parent by its id (utils/startExamples);
  // the name search is only the fallback for an id that no longer resolves.
  const handleExampleClick = useCallback(async (example: StartExample) => {
    setToast(null)
    setLoading(true)
    const { gen, ids } = beginGraph()
    try {
      const els = await loadEntity(example.id, ids)
      if (!isCurrentGraph(gen)) return
      const center = els.find(el => !('source' in el.data) && el.data.id === example.id)
      if (center) {
        loadedIds.current = ids
        setCenterId(example.id)
        setElements(els)
        setSelectedNode(center.data as NodeData)
        setSearchLabel((center.data as NodeData).label)
        setNavHistory([center.data as NodeData])
        return
      }
    } catch { /* fall back to the name */ }
    if (!isCurrentGraph(gen)) return
    const fallback = beginGraph()
    const query = example.label
    try {
      const { data: results } = await search(query)
      const entity = results.find((r: SearchResult) => r.type === 'Entity')
      if (!entity) throw new Error('not found')
      const els = await loadEntity(entity.node.id, fallback.ids)
      if (!isCurrentGraph(fallback.gen)) return
      loadedIds.current = fallback.ids
      const newNode: NodeData = {
        id:            entity.node.id,
        label:         ('name' in entity.node ? entity.node.name : entity.node.full_name) || '',
        nodeType:      'entity',
        entitySubtype: ('type' in entity.node ? entity.node.type : null),
        raw:           entity.node,
      }
      setCenterId(entity.node.id)
      setElements(els)
      setSelectedNode(newNode)
      setSearchLabel(newNode.label)
      setNavHistory([newNode])
    } catch {
      if (isCurrentGraph(fallback.gen)) showToast(t('toast.noResults', { query }), 'info')
    } finally {
      if (isCurrentGraph(fallback.gen)) setLoading(false)
    }
  }, [loadEntity, showToast, beginGraph, isCurrentGraph])

  const handleTabChange = useCallback((tab: string) => {
    setActiveTab(tab)
    if (tab === 'map') {
      if (countryData.length === 0) {
        setCountryLoading(true)
        getEntitiesByCountry(mapBasis)
          .then(({ data }) => setCountryData(data))
          .catch(() => {})
          .finally(() => setCountryLoading(false))
      }
      // Only under the registration basis: a subdivision is where a company is
      // registered, so it says nothing about where it is run. Failure is silent —
      // the breakdown is an extra, and the map is fine without it.
      if (mapBasis === 'jurisdiction' && subdivisionData.length === 0) {
        getEntitiesBySubdivision()
          .then(({ data }) => setSubdivisionData(data.filter(d => d.country)))
          .catch(() => {})
      }
    }
  }, [countryData.length, subdivisionData.length, mapBasis])

  /** The search icon. Two taps, doing different things on purpose.
   *
   * From another tab it only navigates. Raising the keyboard there would cover
   * the graph the tap just asked to see — you would have to dismiss it before
   * looking at anything, which is worse than the extra tap it saves.
   *
   * Once the graph is showing, a tap empties the field and opens the keyboard.
   * That call has to happen synchronously inside the click: a mobile browser
   * raises the keyboard only for a focus() during the user's gesture, and the
   * same call a tick later from an effect moves the cursor in silence.
   */
  const handleSearchTab = useCallback(() => {
    if (activeTab === 'graph') searchBarRef.current?.clearAndFocus()
    handleTabChange('graph')
  }, [activeTab, handleTabChange])

  // Subsidiary NodeData for the MapPanel list when a company is selected
  const contextSubsidiaries = useMemo((): NodeData[] => {
    if (!selectedNode || selectedNode.nodeType !== 'entity') return []
    const subsidiaryIds = new Set<string>()
    for (const el of elements) {
      const d = el.data
      if ('source' in d && d.source === selectedNode.id && d.edgeDir === 'out') {
        subsidiaryIds.add(d.target)
      }
    }
    return elements
      .filter(el => {
        const d = el.data as NodeData & Record<string, unknown>
        return !d.source && subsidiaryIds.has(d.id) && d.nodeType === 'entity'
      })
      .map(el => el.data as NodeData)
  }, [selectedNode, elements])

  // Countries to highlight on the map based on the selected graph node
  const contextCountries = useMemo(
    () => buildContextCountries(selectedNode, elements, mapBasis, entityCountryCache.current),
    [selectedNode, elements, mapBasis],
  )
  const canOpenPin = useMemo(() => primaryPin(contextCountries) != null, [contextCountries])
  const openPin = useCallback(() => setPinRequest(n => n + 1), [])
  // Fly to what the map is currently about: on opening the tab, when a
  // subsidiary is clicked in the panel, and when Back restores the one before
  // it. The view is fitted to EVERY highlighted country — the company and its
  // subsidiaries, each at its coordinates or its country's centre — not to the
  // company alone at a fixed zoom, which showed Redmond and left the Irish and
  // Indian subsidiaries painted off screen.
  //
  // This used to be computed once, in the tab handler, from a snapshot — so
  // selecting a subsidiary left the viewport on the parent's country while the
  // panel talked about somewhere else entirely.
  const mapFit = useMemo(
    () => fitView(contextCountries.map(anchorOf).flatMap(a => a ? [a.point] : [])),
    [contextCountries])
  const fitKey = mapFit ? `${mapFit.center[0]},${mapFit.center[1]}@${mapFit.zoom}` : null
  const hasContext = !!selectedNode
  useEffect(() => {
    if (activeTab !== 'map') return
    if (mapFit) {
      setMapFlyTo(mapFit)
    } else if (!hasContext) {
      setMapFlyTo(null)           // nothing selected → back to the world view
    }
    // A company selected but not placeable — not even its country known —
    // keeps the current viewport: there is nowhere to fly to, and snapping
    // out to the world would be worse than leaving the map where the reader
    // put it. (`fitKey` stands in for `mapFit`: the same view, recomputed
    // because the graph grew, must not fly again.)
  }, [activeTab, fitKey, hasContext])  // eslint-disable-line react-hooks/exhaustive-deps

  /** Switching basis invalidates every count and list derived from the old one.
   *  Refetching without clearing would leave one basis's counts beside the
   *  other's entity lists — a map that looks right and is not. */
  const handleBasisChange = useCallback((basis: MapBasis) => {
    if (basis === mapBasis) return
    // Which of the two the map is actually read in — the switch was a guess about
    // what people want, and this is the only thing that can settle it.
    reportEvent({ kind: 'usage', event: basis === 'hq' ? 'map.basis.hq' : 'map.basis.jurisdiction' })
    setMapBasis(basis)
    localStorage.setItem(MAP_BASIS_KEY, basis)
    setSelectedCountry(null)
    entityCountryCache.current.clear()
    setCountryLoading(true)
    getEntitiesByCountry(basis)
      .then(({ data }) => setCountryData(data))
      .catch(() => setCountryData([]))
      .finally(() => setCountryLoading(false))
    // Subdivisions belong to the registration basis alone. Under headquarters they
    // are dropped rather than left stale: a company registered in Delaware and run
    // from London must not appear under Delaware in a view of where things are run.
    if (basis === 'jurisdiction') {
      getEntitiesBySubdivision()
        .then(({ data }) => setSubdivisionData(data.filter(d => d.country)))
        .catch(() => setSubdivisionData([]))
    } else {
      setSubdivisionData([])
    }
  }, [mapBasis])

  // Lazy-load entities for a country the first time it is selected
  useEffect(() => {
    if (!selectedCountry) return
    // The API keys the unplaced group as country: null; the selection uses a
    // sentinel, because null already means "nothing selected" here.
    // A subdivision ('US-DE') is a row in the other list, loaded from the other
    // endpoint. Country codes are two characters and the unplaced group uses a
    // sentinel, so the hyphen tells them apart with nothing to keep in sync.
    if (isSubdivision(selectedCountry)) {
      const code = selectedCountry
      if (subdivisionData.find(d => d.country === code)?.entities) return
      getSubdivisionEntities(code)
        .then(({ data: entities }) => {
          setSubdivisionData(prev => prev.map(d =>
            d.country === code ? { ...d, entities } : d
          ))
        })
        .catch(() => {})
      return
    }
    const key = selectedCountry === NO_COUNTRY ? null : selectedCountry
    const already = countryData.find(d => d.country === key)
    if (already?.entities) return
    const load = key === null
      ? getEntitiesWithoutCountry(mapBasis)
      : getCountryEntities(key, mapBasis)
    load
      .then(({ data: entities }) => {
        setCountryData(prev => prev.map(d =>
          d.country === key ? { ...d, entities } : d
        ))
      })
      .catch(() => {})
  }, [selectedCountry, mapBasis]) // intentionally excludes countryData to avoid re-runs

  const handleEntityFromMap = useCallback(async (entityId: string) => {
    setActiveTab('graph')
    setSelectedCountry(null)
    setToast(null)
    setLoading(true)
    const { gen, ids } = beginGraph()
    try {
      const els = await loadEntity(entityId, ids)
      if (!isCurrentGraph(gen)) return
      loadedIds.current = ids
      setCenterId(entityId)
      setElements(els)
      const center = els.find(el => !('source' in el.data) && el.data.id === entityId)
      if (center) {
        setSelectedNode(center.data as NodeData)
        setSearchLabel((center.data as NodeData).label)   // keep the search field in sync on back/forward + map load
        setNavHistory([center.data as NodeData])
      }
    } catch {
      if (isCurrentGraph(gen)) showToast(t('toast.entityIntoGraphError'), 'error')
    } finally {
      if (isCurrentGraph(gen)) setLoading(false)
    }
  }, [loadEntity, showToast, beginGraph, isCurrentGraph])

  const handleLoadIntoGraph = useCallback(async (queryStr: string) => {
    setActiveTab('graph')
    setToast(null)
    setLoading(true)
    const { gen, ids } = beginGraph()
    try {
      const { data: results } = await search(queryStr)
      const entity = results.find((r: SearchResult) => r.type === 'Entity')
      if (!entity) throw new Error('Entity not found')
      const els = await loadEntity(entity.node.id, ids)
      if (!isCurrentGraph(gen)) return
      loadedIds.current = ids
      setCenterId(entity.node.id)
      setElements(els)
      showToast(t('toast.loadedIntoGraph', { query: queryStr }), 'success')
    } catch {
      if (isCurrentGraph(gen)) showToast(t('toast.scrapedIntoGraphError'), 'error')
    } finally {
      if (isCurrentGraph(gen)) setLoading(false)
    }
  }, [loadEntity, showToast, beginGraph, isCurrentGraph])

  // ── Browser history integration ──────────────────────────────────────────
  // Navigation state (tab, centered node, selected country) is mirrored into
  // location.hash so back/forward walk through views and hashes deep-link.

  const centerType = useMemo((): 'entity' | 'person' | undefined => {
    if (!centerId) return undefined
    const center = elements.find(el => !('source' in el.data) && el.data.id === centerId)
    return center ? (center.data as NodeData).nodeType : undefined
  }, [elements, centerId])

  const centerIdRef = useRef<string | null>(null)
  centerIdRef.current = centerId
  // While a popstate/deep-link restore is in flight, URL pushes are suppressed
  // until app state has caught up with this target hash.
  const restoreTargetRef = useRef<string | null>(null)

  const restoreEntity = useCallback(async (entityId: string, entityType: 'entity' | 'person') => {
    setToast(null)
    setSelectedNode(null)
    setLoading(true)
    const { gen, ids } = beginGraph()
    try {
      let els: GraphElement[]
      if (entityType === 'person') {
        els = (await loadPerson(entityId, ids)).els
      } else {
        els = await loadEntity(entityId, ids)
      }
      if (!isCurrentGraph(gen)) return
      loadedIds.current = ids
      setCenterId(entityId)
      setElements(els)
      const center = els.find(el => !('source' in el.data) && el.data.id === entityId)
      if (center) {
        setSelectedNode(center.data as NodeData)
        setSearchLabel((center.data as NodeData).label)   // keep the search field in sync on back/forward + map load
        setNavHistory([center.data as NodeData])
      }
    } catch {
      if (!isCurrentGraph(gen)) return
      restoreTargetRef.current = null  // give up so normal URL syncing resumes
      showToast(t('toast.entityLoadError'), 'error')
    } finally {
      if (isCurrentGraph(gen)) setLoading(false)
    }
  }, [loadEntity, loadPerson, showToast, beginGraph, isCurrentGraph])

  // Rebuild the graph around the current centre for the day in asOfRef and the
  // mode in allLevelsRef — the loaded set belongs to one day and one mode, so
  // it is dropped and refetched.
  const reloadCentre = useCallback(async () => {
    const id = centerIdRef.current
    if (!id) return
    setLoading(true)
    const { gen, ids } = beginGraph()
    try {
      const els = centerType === 'person' ? (await loadPerson(id, ids)).els : await loadEntity(id, ids)
      if (!isCurrentGraph(gen)) return
      loadedIds.current = ids
      setElements(els)
    } catch {
      if (isCurrentGraph(gen)) showToast(t('toast.entityLoadError'), 'error')
    } finally {
      if (isCurrentGraph(gen)) setLoading(false)
    }
  }, [centerType, loadEntity, loadPerson, showToast, t, beginGraph, isCurrentGraph])
  reloadCentreRef.current = reloadCentre

  // Time travel: a year clicked in the timeline (null = back to the present).
  // The day persists across navigation and expansion until cleared.
  const handleAsOfChange = useCallback((next: string | null) => {
    if (next === asOfRef.current) return
    asOfRef.current = next
    setAsOf(next)
    void reloadCentre()
  }, [reloadCentre])

  // Ownership or voting power. Every profile is read through the reading in
  // force (services/api), so what is on screen is loaded again — and the
  // choice is kept for the next visit.
  const handleStakeViewChange = useCallback((view: StakeView) => {
    if (view === currentStakeView()) return
    // which of the two people actually read the graph in (as for the map's basis)
    reportEvent({ kind: 'usage', event: view === 'voting' ? 'graph.view.voting' : 'graph.view.ownership' })
    setStakeView(view)
    setStakeViewState(view)
    void reloadCentre()
  }, [reloadCentre])

  // "All levels" on or off. The switch persists across navigation until turned off.
  const handleAllLevelsChange = useCallback((on: boolean) => {
    if (on === allLevelsRef.current) return
    allLevelsRef.current = on
    setAllLevels(on)
    void reloadCentre()
  }, [reloadCentre])

  const applyView = useCallback((view: ViewState) => {
    handleTabChange(view.tab)
    setSelectedCountry(view.tab === 'map' ? (view.country ?? null) : null)
    if (view.tab === 'map') {
      // Back out of a subsidiary to the company whose list it came from. The node
      // is normally already in the graph — it is how it got on screen — so this is
      // a lookup, not a fetch. A deep link into a company that was never loaded
      // falls through to restoreEntity, which loads it and selects it.
      if (view.nodeId) {
        const found = elementsRef.current.find(
          el => !('source' in el.data) && el.data.id === view.nodeId)
        if (found) setSelectedNode(found.data as NodeData)
        else if (view.nodeId !== centerIdRef.current) restoreEntity(view.nodeId, 'entity')
      } else {
        setSelectedNode(null)
      }
    }
    if (view.tab === 'graph') {
      // The mode and the day come before the entity: restoreEntity loads in
      // allLevelsRef's mode, as of asOfRef.
      const levels = !!view.allLevels
      const day = view.asOf ?? null
      const changed = levels !== allLevelsRef.current || day !== asOfRef.current
      allLevelsRef.current = levels
      setAllLevels(levels)
      asOfRef.current = day
      setAsOf(day)
      if (view.entityId && (view.entityId !== centerIdRef.current || changed)) {
        restoreEntity(view.entityId, view.entityType ?? 'entity')
      } else if (!view.entityId && centerIdRef.current) {
        handleClearGraph()
      }
    }
  }, [handleTabChange, restoreEntity, handleClearGraph])

  // Handle the emailed verification / password-reset links, once on load.
  useEmailActionLinks({
    onVerifyEmail: (token) => {
      authVerifyEmail(token)
        .then(() => showToast(t('auth.verifyOk'), 'success'))
        .catch(() => showToast(t('auth.verifyFail'), 'error'))
        .finally(() => { setAuthMode('login'); setShowAuth(true) })
    },
    onResetPassword: (token) => { setResetToken(token); setAuthMode('reset'); setShowAuth(true) },
  })

  // Restore a deep link once on load (runs before the URL-sync effect below).
  const didInitViewRef = useRef(false)
  useEffect(() => {
    if (didInitViewRef.current) return
    didInitViewRef.current = true
    const view = parseHash(window.location.hash)
    const target = buildHash(view)
    if (target !== '#graph') {
      restoreTargetRef.current = target
      applyView(view)
    }
  }, [applyView])

  useEffect(() => {
    const onPop = () => {
      const view = parseHash(window.location.hash)
      restoreTargetRef.current = buildHash(view)
      applyView(view)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [applyView])

  // Push a history entry whenever the view changes (except during restores).
  useEffect(() => {
    const hash = buildHash({
      tab:        activeTab,
      entityId:   centerId ?? undefined,
      entityType: centerType,
      allLevels:  activeTab === 'graph' && !!centerId && allLevels,
      asOf:       activeTab === 'graph' && centerId ? asOf ?? undefined : undefined,
      country:    selectedCountry ?? undefined,
      // On the map, which company's subsidiaries the panel is listing. Selecting
      // one used to change nothing in the URL, so Back walked past the map.
      nodeId:     activeTab === 'map' ? selectedNode?.id : undefined,
    })
    if (restoreTargetRef.current) {
      if (hash === restoreTargetRef.current) restoreTargetRef.current = null
      return
    }
    if (window.location.hash === hash) return
    if (window.location.hash === '') {
      window.history.replaceState(null, '', hash)  // normalize the landing entry
    } else {
      window.history.pushState(null, '', hash)
    }
  }, [activeTab, centerId, centerType, selectedCountry, selectedNode, allLevels, asOf])

  // The tab's title names what is on screen, so the browser's Back menu and history
  // show which company each entry leads to. Declared after the effect above: the
  // title belongs to the history entry that is current when it is set.
  const centerLabel = useMemo(() => {
    if (!centerId) return null
    const el = elements.find(e => !('source' in e.data) && e.data.id === centerId)
    return el ? (el.data as NodeData).label : null
  }, [elements, centerId])
  useEffect(() => {
    document.title = pageTitle({
      name: activeTab === 'graph' ? centerLabel : activeTab === 'map' ? selectedNode?.label : null,
      country: activeTab === 'map' && selectedCountry ? countryName(selectedCountry, i18n.language) : null,
      tab: activeTab === 'graph' ? null
        : activeTab === 'settings' ? t('settings.title') : t(`nav.${activeTab}`, { defaultValue: '' }),
    })
  }, [activeTab, centerLabel, selectedNode, selectedCountry, t])

  return (
    <div className="app">
      <UpdateGate state={updateState} />
      {(loading || scraping || refreshing?.slow) && <div className="loading-bar" />}
      {/* On mobile the canvas is only a half-screen split, so show the scrape overlay
          full-screen at the root instead of inside the small canvas. */}
      {isMobile && scrapingCompany && <ScrapeOverlay company={scrapingCompany} fullscreen />}
      {showAuth && (
        <AuthModal
          onClose={() => { setShowAuth(false); setResetToken(null); setAuthMode('login') }}
          initialMode={authMode}
          resetToken={resetToken ?? undefined}
        />
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Desktop sidebar — hidden on mobile */}
      {!isMobile && (
        <div className="left-panel">
          <div className="left-panel__header">
            <div className="left-panel__header-row">
              <div
                className="logo-group logo-group--clickable"
                onClick={handleClearGraph}
                title={t('nav.home')}
              >
                <img className="logo-mark" src="/icons/logo.svg" alt="" aria-hidden="true"
                     width={48} height={48} />
                <div className="logo-text">
                  <span className="logo">Owlgraph</span>
                  <span className="logo-sub">Ownership Graph</span>
                </div>
              </div>
              <div className="tab-toggle">
                <button className={`tab-btn ${activeTab === 'graph' ? 'tab-btn--active' : ''}`} onClick={handleSearchTab} title={t('nav.graph')}><FiSearch /><span>{t('nav.graph')}</span></button>
                <button className={`tab-btn ${activeTab === 'map' ? 'tab-btn--active' : ''}`} onClick={() => handleTabChange('map')} title={t('nav.map')}><FiGlobe /><span>{t('nav.map')}</span></button>
                <button className={`tab-btn ${activeTab === 'coverage' ? 'tab-btn--active' : ''}`} onClick={() => handleTabChange('coverage')} title={t('nav.coverage')}><FiBookOpen /><span>{t('nav.coverage')}</span></button>
                <button className={`tab-btn ${activeTab === 'scraper' ? 'tab-btn--active' : ''}`} onClick={() => handleTabChange('scraper')} title={t('nav.scraper')}><FiDatabase /><span>{t('nav.scraper')}</span></button>
                <button className={`tab-btn ${activeTab === 'settings' ? 'tab-btn--active' : ''}`} onClick={() => handleTabChange('settings')} title={t('settings.title')}><FiSettings /><span>{t('settings.title')}</span></button>
              </div>
            </div>
          </div>

          {activeTab === 'graph' && (
            <>
              <Breadcrumb history={navHistory} onNavigate={handleBreadcrumbNav} />
              <div className="left-panel__detail left-panel__detail--panel">
                <NodePanel
                  node={selectedNode}
                  refreshKey={enrichNonce}
                  refreshingId={refreshing?.id ?? null}
                  onExportPng={elements.length > 0 ? handleExportPng : undefined}
                  onExportSpreadsheet={handleExportSpreadsheet}
                  onViewOnMap={() => handleTabChange('map')}
                  onShare={handleShare}
                  onNavigate={handleNavigateTo}
                  onReScrape={handleReScrape} canReScrape={userCanScrape}
                  stakeFilter={stakeFilter}
                  allLevels={allLevels}
                  stakeView={stakeView}
                  asOf={asOf}
                  onYearSelect={handleAsOfChange}
                  onGraphFocus={setGraphFocusId}
                  graphFocusMode={isMobile ? 'center' : 'hover'}
                  graphHoverId={isMobile ? null : graphHoverId}
                    graphFocusId={graphFocusId}
                    graphPickId={graphPick?.id ?? null}
                    onPickMiss={handlePickMiss}
                />
              </div>
            </>
          )}
          {activeTab === 'map' && (
            <div className="left-panel__detail">
              <MapPanel
                countryData={countryData}
                onOpenPin={canOpenPin ? openPin : undefined}
                subdivisionData={subdivisionData}
                selectedCountry={selectedCountry}
                onSelectCountry={setSelectedCountry}
                onLoadEntity={handleEntityFromMap}
                onShare={handleShare}
                basis={mapBasis}
                loading={countryLoading}
                contextNode={selectedNode}
                contextSubsidiaries={contextSubsidiaries}
                onSelectSubsidiary={setSelectedNode}
                focusMode="hover"
                onFocus={setMapFocusId}
                focusedId={mapFocusId}
                pinHoverIds={mapPinHover}
              />
            </div>
          )}
          {activeTab === 'scraper' && (
            <div className="left-panel__detail">
              <ScraperPanel onLoadIntoGraph={handleLoadIntoGraph} user={user} />
            </div>
          )}
          {activeTab === 'coverage' && (
            <div className="left-panel__detail">
              <CoveragePage />
            </div>
          )}
          {activeTab === 'settings' && (
            <div className="left-panel__detail">
              <SettingsPanel
                themeMode={themeMode}
                onSetThemeMode={setThemeMode}
                user={user}
                onLogin={() => setShowAuth(true)}
                onLogout={logout}
              />
            </div>
          )}
        </div>
      )}

      <div className="right-panel">
        {isMobile ? (
          /* ── Mobile layout ── */
          <>
            {activeTab === 'graph' && (
              <>
                <div className="graph-topbar">
                  <SearchBar ref={searchBarRef} onSelect={handleSearchSelect} selectedLabel={searchLabel} country={searchCountry} onCountryChange={setSearchCountry} onScrapeQuery={handleScrapeQuery} canScrape={userCanScrape} onRequestLogin={() => setShowAuth(true)} />
                </div>
                <div className="mobile-canvas">
                  {elements.length > 0 && <GraphLegend />}
                  <Graph
                    ref={graphRef}
                    elements={elements}
                    centerId={centerId}
                    selectedNode={graphPick ?? selectedNode}   /* the tapped box, else the panel's node: what Expand graph acts on */
                    onNodeClick={handleNodeClick}
                    onExampleClick={handleExampleClick}
                    onClear={elements.length > 0 ? handleClearGraph : null}
                    onNavigateTo={handleNavigateTo}
                    onExpand={handleExpand}
                    expandingId={expandingId}
                    onToast={showToast}
                    theme={theme}
                    stakeFilter={stakeFilter}
                    onStakeFilterChange={setStakeFilter}
                    allLevels={allLevels}
                    onAllLevelsChange={handleAllLevelsChange}
                    stakeView={stakeView}
                    onStakeViewChange={handleStakeViewChange}
                    asOf={asOf}
                    onAsOfChange={handleAsOfChange}
                    country={searchCountry}
                    onCountryChange={setSearchCountry}
                    countries={searchCountries}
                    focusedId={graphFocusId}
                    onNodeHover={isMobile ? undefined : setGraphHoverId}
                  />
                </div>
                <div className="mobile-panel mobile-panel--panel">
                  <Breadcrumb history={navHistory} onNavigate={handleBreadcrumbNav} />
                  <NodePanel
                    node={selectedNode}
                    refreshKey={enrichNonce}
                  refreshingId={refreshing?.id ?? null}
                    onExportPng={elements.length > 0 ? handleExportPng : undefined}
                    onExportSpreadsheet={handleExportSpreadsheet}
                    onViewOnMap={() => handleTabChange('map')}
                    onShare={handleShare}
                    onNavigate={handleNavigateTo}
                    onReScrape={handleReScrape} canReScrape={userCanScrape}
                    stakeFilter={stakeFilter}
                    allLevels={allLevels}
                    stakeView={stakeView}
                    asOf={asOf}
                    onYearSelect={handleAsOfChange}
                    onGraphFocus={setGraphFocusId}
                    graphFocusMode={isMobile ? 'center' : 'hover'}
                    graphHoverId={isMobile ? null : graphHoverId}
                    graphFocusId={graphFocusId}
                    graphPickId={graphPick?.id ?? null}
                    onPickMiss={handlePickMiss}
                  />
                </div>
              </>
            )}
            {activeTab === 'map' && (
              <>
                <div className="mobile-canvas">
                  <MapView
                    countryData={countryData}
                    subdivisionData={subdivisionData}
                    selectedCountry={selectedCountry}
                    onCountryClick={setSelectedCountry}
                    basis={mapBasis}
                    onBasisChange={handleBasisChange}
                    contextCountries={contextCountries}
                    theme={theme}
                    flyTo={mapFlyTo}
                    openPrimaryPin={pinRequest}
                    focusedId={mapFocusId}
                  />
                </div>
                <div className="mobile-panel">
                  <MapPanel
                    countryData={countryData}
                    onOpenPin={canOpenPin ? openPin : undefined}
                    subdivisionData={subdivisionData}
                    selectedCountry={selectedCountry}
                    onSelectCountry={setSelectedCountry}
                    onLoadEntity={handleEntityFromMap}
                    onShare={handleShare}
                    basis={mapBasis}
                    loading={countryLoading}
                    contextNode={selectedNode}
                    contextSubsidiaries={contextSubsidiaries}
                    onSelectSubsidiary={setSelectedNode}
                    focusMode="overscroll"
                    onFocus={setMapFocusId}
                    focusedId={mapFocusId}
                  />
                </div>
              </>
            )}
            {activeTab === 'scraper' && (
              <div className="mobile-full-panel">
                <ScraperPanel onLoadIntoGraph={handleLoadIntoGraph} user={user} />
              </div>
            )}
            {activeTab === 'coverage' && (
              <div className="mobile-full-panel">
                <CoveragePage />
              </div>
            )}
            {activeTab === 'settings' && (
              <div className="mobile-full-panel">
                <SettingsPanel
                  themeMode={themeMode}
                  onSetThemeMode={setThemeMode}
                  user={user}
                  onLogin={() => setShowAuth(true)}
                  onLogout={logout}
                />
              </div>
            )}
          </>
        ) : (
          /* ── Desktop layout ── */
          <>
            {activeTab === 'graph' && (
              <div className="graph-topbar">
                <SearchBar ref={searchBarRef} onSelect={handleSearchSelect} selectedLabel={searchLabel} country={searchCountry} onCountryChange={setSearchCountry} onScrapeQuery={handleScrapeQuery} canScrape={userCanScrape} onRequestLogin={() => setShowAuth(true)} />
              </div>
            )}
            <div className="graph-area">
              {activeTab === 'graph' && elements.length > 0 && <GraphLegend />}
              {activeTab === 'map'
                ? <MapView
                    countryData={countryData}
                    subdivisionData={subdivisionData}
                    selectedCountry={selectedCountry}
                    onCountryClick={setSelectedCountry}
                    basis={mapBasis}
                    onBasisChange={handleBasisChange}
                    contextCountries={contextCountries}
                    theme={theme}
                    flyTo={mapFlyTo}
                    openPrimaryPin={pinRequest}
                    focusedId={mapFocusId}
                    onPinHover={setMapPinHover}
                  />
                : <Graph
                    ref={graphRef}
                    elements={elements}
                    centerId={centerId}
                    selectedNode={graphPick ?? selectedNode}   /* the tapped box, else the panel's node: what Expand graph acts on */
                    onNodeClick={handleNodeClick}
                    onExampleClick={handleExampleClick}
                    onClear={elements.length > 0 ? handleClearGraph : null}
                    onNavigateTo={handleNavigateTo}
                    onExpand={handleExpand}
                    expandingId={expandingId}
                    onToast={showToast}
                    theme={theme}
                    stakeFilter={stakeFilter}
                    onStakeFilterChange={setStakeFilter}
                    allLevels={allLevels}
                    onAllLevelsChange={handleAllLevelsChange}
                    stakeView={stakeView}
                    onStakeViewChange={handleStakeViewChange}
                    asOf={asOf}
                    onAsOfChange={handleAsOfChange}
                    country={searchCountry}
                    onCountryChange={setSearchCountry}
                    countries={searchCountries}
                    focusedId={graphFocusId}
                    onNodeHover={isMobile ? undefined : setGraphHoverId}
                  />
              }
              {activeTab === 'graph' && scrapingCompany && <ScrapeOverlay company={scrapingCompany} />}
            </div>
          </>
        )}
      </div>

      {isMobile && (
        <nav className="app-bottom-nav">
          <button className={`bottom-nav-btn ${activeTab === 'graph' ? 'bottom-nav-btn--active' : ''}`} onClick={handleSearchTab}>
            <FiSearch /><span>{t('nav.graph')}</span>
          </button>
          <button className={`bottom-nav-btn ${activeTab === 'map' ? 'bottom-nav-btn--active' : ''}`} onClick={() => handleTabChange('map')}>
            <FiGlobe /><span>{t('nav.map')}</span>
          </button>
          <button className={`bottom-nav-btn ${activeTab === 'coverage' ? 'bottom-nav-btn--active' : ''}`} onClick={() => handleTabChange('coverage')}>
            <FiBookOpen /><span>{t('nav.coverage')}</span>
          </button>
          <button className={`bottom-nav-btn ${activeTab === 'scraper' ? 'bottom-nav-btn--active' : ''}`} onClick={() => handleTabChange('scraper')}>
            <FiDatabase /><span>{t('nav.scraper')}</span>
          </button>
          <button className={`bottom-nav-btn ${activeTab === 'settings' ? 'bottom-nav-btn--active' : ''}`} onClick={() => handleTabChange('settings')}>
            <FiSettings /><span>{t('settings.title')}</span>
          </button>
        </nav>
      )}
    </div>
  )
}

/** Is an ensure answer about the company with this id? By the id it reports,
 *  or its profile's — a merge may hand back the survivor, which then reports
 *  the id it forwards from in neither, and is left out rather than guessed. */
function isAbout(data: EnsureResult, entityId: string): boolean {
  const profileId = (data.profile as FullProfile | null)?.entity?.id
  return data.entity_id === entityId || profileId === entityId
}

export default function App() {
  return (
    <ErrorBoundary>
      {DevBanner && <Suspense fallback={null}><DevBanner /></Suspense>}
      <AuthProvider>
        <AppInner />
      </AuthProvider>
    </ErrorBoundary>
  )
}
