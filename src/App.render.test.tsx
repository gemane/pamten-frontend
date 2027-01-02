import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import i18n from './i18n'
import type { FullProfile, Entity, SearchResult } from './types'

// Canvas / heavy / fetching children — stub so App renders in jsdom and we can drive the
// search → select → enrich flow without cytoscape, leaflet, or real network.
vi.mock('./components/Graph', () => ({
  // Exposes the one prop the graph-focus wiring is about.
  default: ({ focusedId, onNodeHover, onNodeClick, onExampleClick, onExpand, selectedNode, elements,
              stakeView, onStakeViewChange, allLevels, onAllLevelsChange,
              earlierReports, onEarlierReportsChange }: { focusedId?: string | null
                                          earlierReports?: boolean
                                          onEarlierReportsChange?: (shown: boolean) => void
                                          stakeView?: string
                                          onStakeViewChange?: (view: string) => void
                                          allLevels?: boolean
                                          onAllLevelsChange?: (on: boolean) => void
                                          onExampleClick?: (e: { label: string; id: string }) => void
                                          onExpand?: (id: string) => void
                                          elements?: { data: { id: string; source?: string; target?: string } }[]
                                          onNodeHover?: (id: string | null) => void
                                          onNodeClick?: (n: unknown) => void
                                          selectedNode?: { id: string } | null }) =>
    <div data-testid="graph" data-focused={focusedId ?? ''} data-hover-wired={onNodeHover ? 'yes' : 'no'}
         data-ids={(elements ?? []).map(e => e.data.id).join(',')}
         // What Cytoscape would throw on: an edge whose end is not a node, an id twice.
         data-broken={(() => {
           const els = elements ?? []
           const nodes = new Set(els.filter(e => !e.data.source).map(e => e.data.id))
           const ids = els.map(e => e.data.id)
           return [...els.filter(e => e.data.source && (!nodes.has(e.data.source) || !nodes.has(e.data.target!))).map(e => e.data.id),
                   ...ids.filter((id, i) => ids.indexOf(id) !== i)].join(',')
         })()}
         data-action-node={selectedNode?.id ?? ''} data-reading={stakeView} data-levels={allLevels ? 'all' : 'direct'}
         data-earlier={earlierReports ? 'shown' : 'hidden'}>
      {onStakeViewChange && <button onClick={() => onStakeViewChange('voting')}>read-voting</button>}
      {onAllLevelsChange && <button onClick={() => onAllLevelsChange(true)}>all-levels</button>}
      {onEarlierReportsChange && <button onClick={() => onEarlierReportsChange(false)}>hide-earlier</button>}
      {onNodeHover && <button onClick={() => onNodeHover('own1')}>hover-own1</button>}
      {onNodeHover && <button onClick={() => onNodeHover(null)}>hover-none</button>}
      {/* A tap on a box the open panel lists (sub1), and on one it does not (far). */}
      {onNodeClick && <button onClick={() => onNodeClick({ id: 'sub1', label: 'Sub One', nodeType: 'entity', raw: {} })}>tap-sub1</button>}
      {onNodeClick && <button onClick={() => onNodeClick({ id: 'far', label: 'Far Co', nodeType: 'entity', raw: {} })}>tap-far</button>}
      {onExampleClick && <button onClick={() => onExampleClick({ label: 'SoftBank Group', id: 'lei:SBG' })}>chip-softbank</button>}
      {onExpand && <button onClick={() => onExpand('e1')}>expand-e1</button>}
    </div>,
}))
vi.mock('./components/MapView', () => ({ default: () => null }))
vi.mock('./components/MapPanel', () => ({ default: () => null }))
vi.mock('./components/GraphLegend', () => ({ default: () => null }))
vi.mock('./components/ScraperPanel', () => ({ default: () => null }))
vi.mock('./components/SettingsPanel', () => ({ default: () => null }))
// Rendered as a marker, so a test can see that the sign-in was asked for, and for what.
vi.mock('./components/AuthModal', () => ({
  default: ({ initialMode, linkToken, onClose }: { initialMode?: string; linkToken?: string; onClose: () => void }) =>
    <div data-testid="auth-modal" data-mode={initialMode} data-link={linkToken}><button onClick={onClose}>close-auth</button></div>,
}))
vi.mock('./components/ModeratorQueue', () => ({ default: () => null }))
vi.mock('./components/NodePanel', () => ({
  default: ({ node, onReScrape, refreshingId, onGraphFocus, graphFocusMode, graphHoverId, graphFocusId, graphPickId, onPickMiss, onExportSpreadsheet, onNavigate, asOf, onYearSelect }: {
                asOf?: string | null
                onYearSelect?: (asOf: string | null) => void
                node?: { id: string; label: string } | null
                onReScrape?: (n: unknown) => void
                onExportSpreadsheet?: (id: string) => void
                graphFocusId?: string | null
                graphPickId?: string | null
                onPickMiss?: (id: string) => void
                onNavigate?: (n: unknown) => void
                refreshingId?: string | null
                onGraphFocus?: (id: string | null) => void
                graphFocusMode?: string
                graphHoverId?: string | null }) => (
    <div data-testid="node-panel" data-node={node?.id ?? ''} data-focus-mode={graphFocusMode ?? ''} data-graph-hover={graphHoverId ?? ''} data-graph-focus={graphFocusId ?? ''} data-graph-pick={graphPickId ?? ''} data-as-of={asOf ?? ''}>
      {onYearSelect && ['2015-12-31', '2019-12-31'].map(d => <button key={d} onClick={() => onYearSelect(d)}>{`year-${d.slice(0, 4)}`}</button>)}
      {/* The real panel lists the hub's owners and subsidiaries and reports a
          pick it cannot find; this stand-in lists exactly one box, sub1. */}
      {graphPickId && graphPickId !== 'sub1' && onPickMiss && (() => { setTimeout(() => onPickMiss(graphPickId), 0); return null })()}
      {onNavigate && <button onClick={() => onNavigate({ id: 'far', label: 'Far Co', nodeType: 'entity', raw: {} })}>navigate-far</button>}
      {/* Stand-ins for a row coming into / going out of focus in the real panel. */}
      {onGraphFocus && <button onClick={() => onGraphFocus('sub1')}>focus-sub1</button>}
      {onGraphFocus && <button onClick={() => onGraphFocus(null)}>focus-none</button>}
      {/* The real Refresh button lives deep in the panel; this stands in for it so
          App's own handler — including which country it scopes the refresh to, and
          the in-flight state it reports back — is the code under test. */}
      {onReScrape && node && (
        <button onClick={() => onReScrape(node)} disabled={refreshingId === node.id}>
          {refreshingId === node.id ? 'refreshing' : 'refresh-from-sources'}
        </button>
      )}
      {onExportSpreadsheet && node && <button onClick={() => onExportSpreadsheet(node.id)}>export-ods</button>}
    </div>
  ),
}))
// The installed-app version check: native only, so a no-op here unless a test
// sets the verdict (the hook itself is tested on its own).
const updateVerdict = vi.hoisted(() => ({ state: { kind: 'none' } as Record<string, unknown> }))
vi.mock('./hooks/useAppVersionCheck', () => ({ useAppVersionCheck: () => updateVerdict.state }))
vi.mock('./utils/notify', () => ({
  requestNotifyPermission: vi.fn(),
  notifyIfHidden: vi.fn(() => false),
  canNotify: vi.fn(() => false),
}))

// Signed-in, email-verified user so on-demand scraping is allowed. The role is
// mutable so a test can be a contributor (the 13F follow-up is role-gated).
const auth = vi.hoisted(() => ({ role: 'viewer', signedOut: false }))
vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: auth.signedOut ? null : { id: 'u1', email: 'x@example.com', role: auth.role, email_verified: true },
    logout: vi.fn(),
  }),
}))

vi.mock('./services/api', () => ({
  // Measurement is fire-and-forget; the factory is exhaustive, so an
  // un-stubbed export throws inside the handler that calls it.
  reportEvent: vi.fn(),
  search: vi.fn(),
  ensureScrape: vi.fn(),
  runSec13f: vi.fn(),
  runSecEx21: vi.fn(),
  runSecAcquisitions: vi.fn(),
  getScraperRuns: vi.fn(),
  getFullProfile: vi.fn(),
  getPersonProfile: vi.fn(),
  getEntitiesByCountry: vi.fn(),
  getCountryEntities: vi.fn(),
  getCountries: vi.fn(),
  setUnauthorizedHandler: vi.fn(),
  exportSpreadsheet: vi.fn(),
}))

import App from './App'
import { currentStakeView, setStakeView } from './utils/stakeView'
import { search, ensureScrape, getFullProfile, getCountries, runSec13f, runSecEx21, runSecAcquisitions, getScraperRuns, exportSpreadsheet, reportEvent } from './services/api'

const mockSearch = vi.mocked(search)
const mockEnsure = vi.mocked(ensureScrape)
const mockProfile = vi.mocked(getFullProfile)
const mock13f = vi.mocked(runSec13f)
const mockEx21 = vi.mocked(runSecEx21)
const mockAcq = vi.mocked(runSecAcquisitions)
const mockRuns = vi.mocked(getScraperRuns)
import { requestNotifyPermission, notifyIfHidden } from './utils/notify'
const mockAsk = vi.mocked(requestNotifyPermission)
const mockNotify = vi.mocked(notifyIfHidden)

const entity = (id: string, name: string, country?: string): Entity =>
  ({ id, name, type: 'company', ...(country ? { country } : {}) } as Entity)
const fullProfile = (id: string, name: string): FullProfile => ({
  entity: entity(id, name), owners: [], subsidiaries: [], executives: [],
})
const result = (id: string, name: string, country?: string): SearchResult =>
  ({ type: 'Entity', score: 1, node: entity(id, name, country) })

beforeEach(() => {
  vi.mocked(getCountries).mockResolvedValue({ data: [] } as never)
  mockSearch.mockReset()
  mockEnsure.mockReset()
  mockProfile.mockReset()
  mock13f.mockReset()
  mock13f.mockResolvedValue({ data: { status: 'fresh', total: 0 } } as never)
  mockEx21.mockReset()
  mockEx21.mockResolvedValue({ data: { status: 'fresh', total: 0 } } as never)
  mockAcq.mockReset()
  mockAcq.mockResolvedValue({ data: { status: 'fresh', total: 0 } } as never)
  mockRuns.mockReset()
  mockRuns.mockResolvedValue({ data: { count: 0, runs: [] } } as never)
  mockAsk.mockClear()
  mockNotify.mockClear()
  auth.role = 'viewer'
  auth.signedOut = false
  mockProfile.mockResolvedValue({ data: fullProfile('e1', 'Microsoft Corporation') } as never)
  mockEnsure.mockResolvedValue({
    data: { scraped: false, reason: 'fresh', entity_id: 'e1', depth_reached: 1, sources_run: [], profile: null },
  } as never)
})

// The tab's title was the same line on every page, so the browser's Back menu could not
// say which company an entry led to.
describe('the browser tab names what is on screen', () => {
  it('carries the company in the centre, and the site alone before one is open', async () => {
    mockSearch.mockResolvedValue({ data: [result('e1', 'Microsoft Corporation')] } as never)
    render(<App />)
    expect(document.title).toBe('Owlgraph – Corporate Ownership Map')

    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'microsoft', { delay: null })
    await userEvent.click(await screen.findByText('Microsoft Corporation'))
    await waitFor(() => expect(document.title).toBe('Microsoft Corporation – Owlgraph'))
  })
})

describe('the link of a mail', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it.each([['verify-email', 'verify'], ['reset-password', 'reset']])('%s opens the dialog that asks for the password', async (action, mode) => {
    window.history.replaceState(null, '', `/?action=${action}&token=from-the-mail`)
    render(<App />)
    const dialog = await screen.findByTestId('auth-modal')
    expect(dialog).toHaveAttribute('data-mode', mode)
    expect(dialog).toHaveAttribute('data-link', 'from-the-mail')
    expect(window.location.search).toBe('')             // a reload does not start it again
    await userEvent.click(screen.getByText('close-auth'))
    expect(screen.queryByTestId('auth-modal')).toBeNull()
  })
})

describe('the language of a toast', () => {
  it('is the one chosen meanwhile, not the one the page was opened in (backend findings item 414)', async () => {
    render(<App />)
    try {
      await act(async () => { await i18n.changeLanguage('de') })
      mockProfile.mockRejectedValue(new Error('offline'))
      await userEvent.click(screen.getByRole('button', { name: 'expand-e1' }))
      expect(await screen.findByText('Knoten konnte nicht erweitert werden.')).toBeInTheDocument()
    } finally {
      await act(async () => { await i18n.changeLanguage('en') })
    }
  })
})

describe('App on-demand enrich flow', () => {
  it('clicking a search result enriches WITHOUT the prominent overlay (passive, force=false)', async () => {
    mockSearch.mockResolvedValue({ data: [result('e1', 'Microsoft Corporation')] } as never)
    render(<App />)

    const input = screen.getByPlaceholderText(/Search companies/i)
    await userEvent.type(input, 'microsoft', { delay: null })
    const row = await screen.findByText('Microsoft Corporation')
    await userEvent.click(row)

    // The passive enrich fires with force=false and no country: this one came from
    // clicking a DB result, which already IS a particular company — the country
    // filter only has a job when a name still has to be resolved to one.
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    expect(mockEnsure).toHaveBeenCalledWith('Microsoft Corporation', 1, false, undefined)

    // …and the prominent "Searching sources for X…" overlay must NOT appear (regression #103).
    await new Promise(r => setTimeout(r, 350))   // past the 250ms overlay delay
    expect(screen.queryByText(/Searching sources for/i)).not.toBeInTheDocument()
  })

  it('a voting group picked from search starts no enrichment (its name finds another company)', async () => {
    mockSearch.mockResolvedValue({ data: [{ type: 'Entity', score: 1,
      node: { id: 'g1', name: 'Voting group · 8 parties', type: 'voting_group' } }] } as never)
    mockProfile.mockResolvedValue({ data: { entity: { id: 'g1', name: 'Voting group · 8 parties', type: 'voting_group' },
                                            owners: [], subsidiaries: [], executives: [] } } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'voting', { delay: null })
    await userEvent.click(await screen.findByText('Voting group · 8 parties'))
    await waitFor(() => expect(mockProfile).toHaveBeenCalledWith('g1', null))
    await new Promise(r => setTimeout(r, 50))
    expect(mockEnsure).not.toHaveBeenCalled()
  })

  it('an enrichment that resolved to another company is not appended to the graph on screen', async () => {
    // Berkshire → search a group → the name "resolved" to Alibaba, whose whole
    // graph joined the group's (2026-10-26)
    mockSearch.mockResolvedValue({ data: [result('e1', 'Microsoft Corporation')] } as never)
    mockEnsure.mockResolvedValue({ data: { scraped: true, reason: 'stale', entity_id: 'ali', depth_reached: 1, sources_run: [],
      profile: { entity: entity('ali', 'Alibaba Group Holding Limited'), owners: [],
                 subsidiaries: [{ entity: entity('ding', 'DingTalk'), relationship: { stake_percent: 100 } }], executives: [] } } } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'microsoft', { delay: null })
    await userEvent.click(await screen.findByText('Microsoft Corporation'))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 50))
    const ids = screen.getByTestId('graph').getAttribute('data-ids') ?? ''
    expect(ids).not.toContain('ali')
    expect(ids).not.toContain('ding')
  })

  it('an enrichment about the company on screen is still appended', async () => {
    mockSearch.mockResolvedValue({ data: [result('e1', 'Microsoft Corporation')] } as never)
    mockEnsure.mockResolvedValue({ data: { scraped: true, reason: 'stale', entity_id: 'e1', depth_reached: 1, sources_run: [],
      profile: { entity: entity('e1', 'Microsoft Corporation'), owners: [],
                 subsidiaries: [{ entity: entity('gh', 'GitHub'), relationship: { stake_percent: 100 } }], executives: [] } } } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'microsoft', { delay: null })
    await userEvent.click(await screen.findByText('Microsoft Corporation'))
    await waitFor(() => expect(screen.getByTestId('graph').getAttribute('data-ids') ?? '').toContain('gh'))
  })

  it('the "search sources for X" action DOES show the prominent overlay', async () => {
    mockSearch.mockResolvedValue({ data: [] } as never)   // no DB match → the scrape prompt
    // Keep the scrape pending so the overlay is observable mid-flight.
    let finish!: (v: unknown) => void
    mockEnsure.mockImplementation(
      () => new Promise<never>(res => { finish = res as unknown as (v: unknown) => void }),
    )
    render(<App />)

    const input = screen.getByPlaceholderText(/Search companies/i)
    await userEvent.type(input, 'nonesuchco', { delay: null })
    const scrapeRow = await screen.findByText(/search sources for/i)
    await userEvent.click(scrapeRow)

    // handleScrapeQuery shows the overlay immediately (no delay) while the scrape runs.
    expect(await screen.findByText(/Searching sources for/i)).toBeInTheDocument()

    finish({ data: { scraped: false, reason: 'fresh', entity_id: null, depth_reached: 0, sources_run: [], profile: null } })
    await waitFor(() => expect(screen.queryByText(/Searching sources for/i)).not.toBeInTheDocument())
  })
})

/**
 * Refresh from sources, on a company already in the graph.
 *
 * It is the other way a scrape starts, and it takes its country from the company
 * itself rather than the search box — a refresh must not walk off to a same-named
 * company somewhere else, which is exactly what the sources would hand over if
 * asked bare. Nothing else covers this wiring, and losing it looks like a
 * perfectly ordinary refresh.
 */
describe('refreshing a company from its panel', () => {
  const openAndRefresh = async (res: SearchResult) => {
    mockSearch.mockResolvedValue({ data: [res] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'acme', { delay: null })
    await userEvent.click(await screen.findByText((res.node as Entity).name))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    mockEnsure.mockClear()                       // drop the passive enrich on select
    await userEvent.click(await screen.findByRole('button', { name: 'refresh-from-sources' }))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    await screen.findByText(/finished/)          // the refresh settles before cleanup
  }

  it('is offered to a reader who is not signed in, and opens the sign-in instead of refreshing', async () => {
    auth.signedOut = true
    const res = result('e1', 'Acme GmbH', 'DE')
    mockSearch.mockResolvedValue({ data: [res] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'acme', { delay: null })
    await userEvent.click(await screen.findByText((res.node as Entity).name))
    await screen.findByTestId('node-panel')
    mockEnsure.mockClear()
    expect(screen.queryByTestId('auth-modal')).toBeNull()
    await userEvent.click(await screen.findByRole('button', { name: 'refresh-from-sources' }))   // still there
    expect(await screen.findByTestId('auth-modal')).toBeInTheDocument()
    expect(mockEnsure).not.toHaveBeenCalled()
  })

  it('scopes the refresh to the company own country', async () => {
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    expect(mockEnsure).toHaveBeenCalledWith('Acme GmbH', 1, true, 'DE')
  })

  it('leaves it unrestricted when the company has no country recorded', async () => {
    // A tenth of the graph has none. Refusing to refresh those would be worse
    // than refreshing them unrestricted, which is what always happened.
    await openAndRefresh(result('e1', 'Acme Anywhere'))
    expect(mockEnsure).toHaveBeenCalledWith('Acme Anywhere', 1, true, undefined)
  })

  it('forces the scrape, unlike the passive enrich on select', async () => {
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    expect(mockEnsure.mock.calls[0][2]).toBe(true)
  })
})

/**
 * A search the server refused to repeat.
 *
 * "Alphabet" in France has no answer, and asking twice does not produce one. The
 * server remembers the miss and declines to ask the sources again — so the UI
 * must not report "nothing found" as though it had looked. Same words for two
 * different events is how a working guard gets mistaken for a broken search.
 */
describe('a search that was already tried', () => {
  const scrapeFor = async (query: string, reason: string, known: object = {}) => {
    mockSearch.mockResolvedValue({ data: [] } as never)          // nothing in the DB
    mockEnsure.mockResolvedValue({
      data: { scraped: false, reason, entity_id: null, depth_reached: 0,
              sources_run: [], profile: null, missed_at: '2026-08-16T10:00:00Z', ...known },
    } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), query, { delay: null })
    await userEvent.click(await screen.findByText(/search sources for/i))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
  }

  it('says the sources were already asked, not that nothing was found', async () => {
    await scrapeFor('alphabet', 'recently_missed')
    expect(await screen.findByText(/Already searched/i)).toBeInTheDocument()
    expect(screen.queryByText(/^Nothing found in the sources/i)).toBeNull()
  })

  it.each([
    ['busy', /The sources were not asked for "alphabet"/],
    ['in_progress', /The sources are already being asked for "alphabet"/],      // by somebody else
    ['disabled', /They were not asked for "alphabet"/],                         // a server that asks nobody
  ])('does not say "nothing found" of a search the server did not make: %s', async (reason, says) => {
    await scrapeFor('alphabet', reason)
    expect(await screen.findByText(says)).toBeInTheDocument()
    expect(screen.queryByText(/Nothing found/i)).toBeNull()
  })

  // "Barclays", sent to the sources a second time on one day: the server knows the company,
  // answers with it and asks nobody. The page emptied the graph and said the sources had
  // nothing (backend findings item 464).
  it.each([
    ['cooldown', /Barclays PLC was updated within the last 24 hours, so the sources weren't asked again/],
    ['busy', /The sources were not asked for "barclays"/],
    ['in_progress', /The sources are already being asked for "barclays"/],
    ['disabled', /They were not asked for "barclays"/],
    ['recently_missed', /Already searched the sources for "barclays"/],
  ])('opens a company it knows, and says why the sources were not asked: %s', async (reason, says) => {
    await scrapeFor('barclays', reason, { entity_id: 'b1', profile: fullProfile('b1', 'Barclays PLC') })
    await waitFor(() => expect(screen.getByTestId('node-panel')).toHaveAttribute('data-node', 'b1'))
    expect(screen.getByTestId('graph').dataset.ids).toContain('b1')
    expect(await screen.findByText(says)).toBeInTheDocument()
    expect(screen.queryByText(/Nothing found/i)).toBeNull()
  })

  it('leaves that sentence on the page until the reader goes on, and asks nobody afterwards', async () => {
    await scrapeFor('barclays', 'cooldown', { entity_id: 'b1', profile: fullProfile('b1', 'Barclays PLC') })
    await screen.findByText(/If you mean another company, type its full name/)
    await act(async () => { await new Promise(done => setTimeout(done, 4300)) })
    expect(screen.getByText(/If you mean another company, type its full name/)).toBeInTheDocument()
    expect(mockEnsure).toHaveBeenCalledTimes(1)                 // the deeper reading of a fresh scrape comes when the page is idle
  }, 10_000)

  it('has no word for a company that is shown to nobody', async () => {
    await scrapeFor('barclays', 'cooldown', { entity_id: 'b1', profile: null })
    expect(await screen.findByText(/Nothing found/i)).toBeInTheDocument()
    expect(screen.queryByText(/24 hours/)).toBeNull()
  })

  it('still says "nothing found" when the sources really were asked', async () => {
    await scrapeFor('alphabet', 'absent')
    expect(await screen.findByText(/Nothing found/i)).toBeInTheDocument()
    expect(screen.queryByText(/Already searched/i)).toBeNull()
  })
})

/**
 * Searching a person's name.
 *
 * It used to do something worse than nothing: the top Wikidata hit for "Larry
 * Page" is the man, and he was written into the graph as a company. The backend
 * scrapes people properly now and says which it found; the UI has to build the
 * graph around the person rather than reaching for `profile.entity`, which a
 * person profile does not have.
 */
describe('a search that turns out to be a person', () => {
  const personProfile = {
    person: { id: 'p1', full_name: 'Larry Page', nodeType: 'person' },
    positions: [{ entity: { id: 'e1', name: 'Alphabet Inc.', type: 'company' },
                  relationship: { role: 'Founder' } }],
    holdings: [{ entity: { id: 'e1', name: 'Alphabet Inc.', type: 'company' },
                 relationship: {} }],
  }

  it('renders the person rather than crashing on a missing entity', async () => {
    mockSearch.mockResolvedValue({ data: [] } as never)
    mockEnsure.mockResolvedValue({
      data: { scraped: true, reason: 'absent', kind: 'person', entity_id: null,
              person_id: 'p1', depth_reached: 1, sources_run: ['wikidata'],
              profile: personProfile },
    } as never)
    render(<App />)

    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'larry page',
                         { delay: null })
    await userEvent.click(await screen.findByText(/search sources for/i))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())

    // The node panel opens for the person, and no "nothing found" toast appears:
    // something WAS found, it simply was not a company.
    await waitFor(() => expect(screen.getByTestId('node-panel')).toBeInTheDocument())
    expect(screen.queryByText(/Nothing found/i)).toBeNull()
  })

  it('does not chase a deeper pass for a person', async () => {
    // The depth-2 enrich exists to walk a company's ownership; a person has no
    // deeper level, and appendProfile would be handed the wrong shape.
    mockSearch.mockResolvedValue({ data: [] } as never)
    mockEnsure.mockResolvedValue({
      data: { scraped: true, reason: 'absent', kind: 'person', entity_id: null,
              person_id: 'p1', depth_reached: 1, sources_run: ['wikidata'],
              profile: personProfile },
    } as never)
    render(<App />)

    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'larry page',
                         { delay: null })
    await userEvent.click(await screen.findByText(/search sources for/i))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalledTimes(1))

    // The idle pass lands on a 1.5s fallback timer in jsdom (utils/idle.ts), so a
    // shorter wait would pass whether or not it was scheduled.
    await new Promise(r => setTimeout(r, 1800))
    expect(mockEnsure.mock.calls.every(c => c[1] !== 2)).toBe(true)
  })
})


describe('the explicit refresh brings the 13F holders along', () => {
  const openAndRefresh = async (res: SearchResult) => {
    mockSearch.mockResolvedValue({ data: [res] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'acme', { delay: null })
    await userEvent.click(await screen.findByText((res.node as Entity).name))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    mockEnsure.mockClear()
    mockProfile.mockClear()
    await userEvent.click(await screen.findByRole('button', { name: 'refresh-from-sources' }))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
  }
  const settled = () => screen.findByText(/finished/)
  // The graph is re-read BY ID once the slow phase wrote something, as a page
  // reload would — never by name through the resolver (Quaker Chemical, 2026-11-12).
  const reReadById = async () => {
    await waitFor(() => expect(mockProfile).toHaveBeenCalledWith('e1', null))
    expect(mockEnsure.mock.calls.filter(c => c[2] === false)).toHaveLength(0)
  }

  it('a viewer refresh never touches the contributor endpoint', async () => {
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    expect(mock13f).not.toHaveBeenCalled()
    expect(mockEx21).not.toHaveBeenCalled()
    expect(mockAcq).not.toHaveBeenCalled()
    await settled()
  })

  it('a contributor refresh runs 13F and pulls the fresh profile in', async () => {
    auth.role = 'contributor'
    mock13f.mockResolvedValue({ data: { status: 'ok', total: 89 } } as never)
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    await waitFor(() => expect(mock13f).toHaveBeenCalledWith('Acme GmbH'))
    // The holders were written server-side; the graph is re-read by id, so
    // the new edges appear with no second scrape.
    await reReadById()
    await settled()
  })

  it('a contributor refresh also runs Exhibit 21 and pulls the profile in', async () => {
    auth.role = 'contributor'
    mockEx21.mockResolvedValue({ data: { status: 'ok', total: 12 } } as never)
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    await waitFor(() => expect(mockEx21).toHaveBeenCalledWith('Acme GmbH'))
    await reReadById()
    await settled()
  })

  it('a contributor refresh runs the acquisitions reader after Exhibit 21 and pulls the profile in', async () => {
    auth.role = 'contributor'
    // Nothing drawn, but two listed holdings gained a closing date and a price:
    // the graph changed, so the profile is re-read.
    mockAcq.mockResolvedValue({ data: { status: 'ok', total: 0, enriched: 2 } } as never)
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    await waitFor(() => expect(mockAcq).toHaveBeenCalledWith('Acme GmbH'))
    expect(mockEx21.mock.invocationCallOrder[0]).toBeLessThan(mockAcq.mock.invocationCallOrder[0])
    await reReadById()
    await settled()
  })

  it('a call lost while the tab was suspended is read back from the run log', async () => {
    auth.role = 'contributor'
    // The phone went to another app: the 13F request died on the way back
    // while the server finished and logged 89 holders for this company.
    mock13f.mockRejectedValue(new Error('Network Error'))
    mockRuns.mockResolvedValue({ data: { count: 2, runs: [
      { id: 'r1', source: 'sec-13f', target: 'Acme GmbH', status: 'ok', total: 89,
        started_at: new Date().toISOString() },
      { id: 'r0', source: 'sec-13f', target: 'Other AG', status: 'ok', total: 7,
        started_at: new Date().toISOString() },
    ] } } as never)
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    const toast = await screen.findByText(/Refresh of Acme GmbH finished/)
    expect(toast.textContent).toContain('13F: 89 holders')
    expect(toast.textContent).toContain('read back from the server')
    expect(mockRuns).toHaveBeenCalledWith(200)
    // The holders are in the database: the graph is re-read as after a heard answer.
    await reReadById()
  })

  it('a refused call has no run in the log and reads as before', async () => {
    auth.role = 'contributor'
    mock13f.mockRejectedValue(Object.assign(new Error('409'), { response: { status: 409 } }))
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    const toast = await screen.findByText(/Refresh of Acme GmbH finished/)
    expect(toast.textContent).toContain('nothing new from the sources')
    expect(mockRuns).toHaveBeenCalledTimes(1)
  })

  it('a refresh every call of which answered never asks the log', async () => {
    auth.role = 'contributor'
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    await settled()
    expect(mockRuns).not.toHaveBeenCalled()
  })

  it('a fresh quarter answer changes nothing and re-reads nothing', async () => {
    auth.role = 'contributor'
    mock13f.mockResolvedValue({ data: { status: 'fresh', total: 0 } } as never)
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    await waitFor(() => expect(mock13f).toHaveBeenCalled())
    await settled()
    expect(mockEnsure.mock.calls.filter(c => c[2] === false)).toHaveLength(0)
    expect(mockProfile).not.toHaveBeenCalled()
  })

  it('the new subsidiaries reach the graph even when the name would resolve elsewhere', async () => {
    // Quaker Chemical (2026-11-12): the read-back by name met a twin node or an
    // "in progress" answer, and the 140 subsidiaries stayed off the graph
    auth.role = 'contributor'
    mockEx21.mockResolvedValue({ data: { status: 'ok', total: 1 } } as never)
    // the open reads the company as it was; the read-back after the refresh, with the new row
    mockProfile.mockResolvedValueOnce({ data: fullProfile('e1', 'Acme GmbH') } as never)
    mockProfile.mockResolvedValue({ data: { ...fullProfile('e1', 'Acme GmbH'),
      subsidiaries: [{ entity: entity('s1', 'Acme Tochter GmbH'), relationship: { stake_percent: 100 } }] } } as never)
    await openAndRefresh(result('e1', 'Acme GmbH', 'DE'))
    await settled()
    await waitFor(() => expect(screen.getAllByTestId('graph')[0].dataset.ids).toContain('s1'))
  })

  it('a refreshed company that is not the centre is read by its own id and appended', async () => {
    auth.role = 'contributor'
    mockEx21.mockResolvedValue({ data: { status: 'ok', total: 3 } } as never)
    mockSearch.mockResolvedValue({ data: [result('e1', 'Acme GmbH', 'DE')] } as never)
    mockProfile.mockResolvedValue({ data: { ...fullProfile('e1', 'Acme GmbH'),
      subsidiaries: [{ entity: entity('far', 'Far Co'), relationship: { stake_percent: 100 } }] } } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'acme', { delay: null })
    await userEvent.click(await screen.findByText('Acme GmbH'))
    await waitFor(() => expect(screen.getAllByTestId('graph')[0].dataset.ids).toContain('far'))
    await userEvent.click(screen.getByRole('button', { name: 'tap-far' }))
    await waitFor(() => expect(screen.getByTestId('node-panel').getAttribute('data-node')).toBe('far'))
    mockProfile.mockClear()
    mockProfile.mockResolvedValue({ data: { ...fullProfile('far', 'Far Co'),
      subsidiaries: [{ entity: entity('farsub', 'Far Sub'), relationship: { stake_percent: 100 } }] } } as never)
    await userEvent.click(await screen.findByRole('button', { name: 'refresh-from-sources' }))
    await screen.findByText(/finished/)
    await waitFor(() => expect(mockProfile).toHaveBeenCalledWith('far', null))
    await waitFor(() => expect(screen.getAllByTestId('graph')[0].dataset.ids).toContain('farsub'))
    expect(screen.getAllByTestId('graph')[0].dataset.ids).toContain('e1')   // the centre's graph stays
  })
})


/**
 * The refresh announces itself.
 *
 * The SEC phase runs for minutes with nothing on screen and used to end with a
 * four-second toast, or none at all when nothing was new. Now: the button reports
 * the run, the top bar runs during the slow phase, and one summary that stays
 * until dismissed ends every refresh — also a viewer's, also a person's — with
 * an OS notification for a reader who switched tabs.
 */
describe('the refresh announces its progress and its end', () => {
  const open = async (res: SearchResult) => {
    mockSearch.mockResolvedValue({ data: [res] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'acme', { delay: null })
    await userEvent.click(await screen.findByText((res.node as Entity).name))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    mockEnsure.mockClear()
  }
  const click = async () =>
    userEvent.click(await screen.findByRole('button', { name: 'refresh-from-sources' }))

  it('shows the button busy and the top bar running while the SEC phase is in flight', async () => {
    auth.role = 'contributor'
    let release!: (v: unknown) => void
    mock13f.mockReturnValue(new Promise(r => { release = r }) as never)
    await open(result('e1', 'Acme GmbH', 'DE'))
    await click()
    // instant phase done → slow phase: button busy, bar visible
    await screen.findByRole('button', { name: 'refreshing' })
    await waitFor(() => expect(document.querySelector('.loading-bar')).toBeTruthy())
    release({ data: { status: 'fresh', total: 0 } })
    await screen.findByText(/finished/)
    expect(screen.queryByRole('button', { name: 'refreshing' })).toBeNull()
    expect(document.querySelector('.loading-bar')).toBeNull()
  })

  it('ends with one summary that names what each source brought', async () => {
    auth.role = 'contributor'
    mock13f.mockResolvedValue({ data: { status: 'ok', total: 89 } } as never)
    mockEx21.mockResolvedValue({ data: { status: 'ok', total: 12 } } as never)
    mockAcq.mockResolvedValue({ data: { status: 'ok', total: 3, enriched: 1 } } as never)
    await open(result('e1', 'Acme GmbH', 'DE'))
    await click()
    const toast = await screen.findByText(/Refresh of Acme GmbH finished/)
    expect(toast.textContent).toContain('13F: 89 holders · Exhibit 21: 12 subsidiaries · Acquisitions: 3 companies bought · 1 holding now dated and priced')
    expect(mockNotify).toHaveBeenCalledWith(expect.stringMatching(/refresh finished/), toast.textContent)
  })

  it('says when the sources were not asked, because too many look-ups ran', async () => {
    await open(result('e1', 'Acme GmbH', 'DE'))
    mockEnsure.mockResolvedValue({ data: { scraped: false, reason: 'busy', kind: 'entity',
      entity_id: 'e1', depth_reached: 1, sources_run: [], profile: null } } as never)
    await click()
    const toast = await screen.findByText(/Refresh of Acme GmbH finished/)
    expect(toast.textContent).toContain('too many look-ups at the moment')
  })

  it('reports what the instant sources wrote — the case that used to read "nothing new"', async () => {
    mockEnsure.mockResolvedValue({ data: { scraped: true, reason: 'forced', kind: 'entity',
      entity_id: 'e1', depth_reached: 1, sources_run: ['wikidata', 'sec_edgar'],
      source_totals: { wikidata: 0, sec_edgar: 22 }, profile: null } } as never)
    await open(result('e1', 'Acme GmbH', 'DE'))
    mockEnsure.mockResolvedValue({ data: { scraped: true, reason: 'forced', kind: 'entity',
      entity_id: 'e1', depth_reached: 1, sources_run: ['wikidata', 'sec_edgar'],
      source_totals: { wikidata: 0, sec_edgar: 22 }, profile: null } } as never)
    await click()
    expect((await screen.findByText(/finished/)).textContent).toContain('SEC EDGAR: 22')
    expect(screen.queryByText(/nothing new/)).toBeNull()
  })

  it('says when 13F was already current this quarter', async () => {
    auth.role = 'contributor'
    mock13f.mockResolvedValue({ data: { status: 'fresh', total: 0 } } as never)
    await open(result('e1', 'Acme GmbH', 'DE'))
    await click()
    expect((await screen.findByText(/finished/)).textContent).toContain('13F already current this quarter')
  })

  it('a viewer refresh still announces its end, without the SEC phase', async () => {
    await open(result('e1', 'Acme GmbH', 'DE'))
    await click()
    expect((await screen.findByText(/finished/)).textContent).toContain('nothing new from the sources')
    expect(mock13f).not.toHaveBeenCalled()
    expect(mockAsk).not.toHaveBeenCalled()
  })

  it('asks for notification permission in the click, only when the slow phase will run', async () => {
    auth.role = 'contributor'
    mock13f.mockResolvedValue({ data: { status: 'fresh', total: 0 } } as never)
    await open(result('e1', 'Acme GmbH', 'DE'))
    await click()
    expect(mockAsk).toHaveBeenCalledTimes(1)
    await screen.findByText(/finished/)
  })
})

describe('panel row focus reaches the graph', () => {
  it('hands the focused row id to the graph, and clears it again', async () => {
    const user = userEvent.setup()
    render(<App />)
    const panel = await screen.findByTestId('node-panel')
    expect(panel.getAttribute('data-focus-mode')).toBe('hover')     // desktop width
    expect(screen.getByTestId('graph').getAttribute('data-focused')).toBe('')
    await user.click(screen.getByText('focus-sub1'))
    expect(screen.getByTestId('graph').getAttribute('data-focused')).toBe('sub1')
    expect(panel.getAttribute('data-graph-focus')).toBe('sub1')      // …and back to the panel, for the darker row
    await user.click(screen.getByText('focus-none'))
    expect(screen.getByTestId('graph').getAttribute('data-focused')).toBe('')
    expect(panel.getAttribute('data-graph-focus')).toBe('')
  })

  it('desktop: the graph node under the mouse is handed to the panel', async () => {
    const user = userEvent.setup()
    render(<App />)
    const panel = await screen.findByTestId('node-panel')
    expect(screen.getByTestId('graph').getAttribute('data-hover-wired')).toBe('yes')
    await user.click(screen.getByText('hover-own1'))
    expect(panel.getAttribute('data-graph-hover')).toBe('own1')
    await user.click(screen.getByText('hover-none'))
    expect(panel.getAttribute('data-graph-hover')).toBe('')
  })

  it('on a phone the panel reports the centred row instead of the hovered one', async () => {
    const width = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 400 })
    try {
      const user = userEvent.setup()
      render(<App />)
      const panel = await screen.findByTestId('node-panel')
      expect(panel.getAttribute('data-focus-mode')).toBe('center')
      // no hover on a phone: the graph does not report one, the panel lights nothing
      expect(screen.getByTestId('graph').getAttribute('data-hover-wired')).toBe('no')
      expect(panel.getAttribute('data-graph-hover')).toBe('')
      await user.click(screen.getByText('focus-sub1'))
      expect(screen.getByTestId('graph').getAttribute('data-focused')).toBe('sub1')
      expect(panel.getAttribute('data-graph-focus')).toBe('sub1')    // the phone's only sign of which row it is
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
    }
  })
})

describe('installed app version check', () => {
  it('a required update covers the whole app', async () => {
    updateVerdict.state = { kind: 'required', storeUrl: 'https://play.google.com/x', message: null }
    try {
      render(<App />)
      const gate = await screen.findByRole('alertdialog')
      expect(gate).toHaveTextContent('Update required')
    } finally {
      updateVerdict.state = { kind: 'none' }
    }
  })

  it('no verdict, no screen', async () => {
    render(<App />)
    await screen.findByTestId('node-panel')
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('the spreadsheet export', () => {
  const mockExport = vi.mocked(exportSpreadsheet)

  async function openMicrosoft() {
    mockSearch.mockResolvedValue({ data: [result('e1', 'Microsoft Corporation')] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'microsoft', { delay: null })
    await userEvent.click(await screen.findByText('Microsoft Corporation'))
    await screen.findByText('export-ods')
  }

  it('asks the server for the open company with the view\'s parameters and downloads what it sends', async () => {
    mockExport.mockReset()
    mockExport.mockResolvedValue({ data: new Blob(['PK']), headers: { 'content-disposition': 'attachment; filename="Microsoft Corporation.ods"' } } as never)
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const names: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
    await openMicrosoft()

    await userEvent.click(screen.getByText('export-ods'))
    await waitFor(() => expect(mockExport).toHaveBeenCalledTimes(1))
    // the default view: present, direct, ≥1 % — only the band is off its default — and the page's link
    expect(mockExport).toHaveBeenCalledWith('e1', { min_stake: 1, link: window.location.href })
    await waitFor(() => expect(names).toEqual(['Microsoft Corporation.ods']))
    expect(create).toHaveBeenCalledTimes(1)
    expect(vi.mocked(reportEvent)).toHaveBeenCalledWith({ kind: 'usage', event: 'export.ods' })
    vi.restoreAllMocks()
  })

  it('says so when the server cannot build it', async () => {
    mockExport.mockReset()
    mockExport.mockRejectedValue(new Error('500'))
    await openMicrosoft()
    await userEvent.click(screen.getByText('export-ods'))
    expect(await screen.findByText(/spreadsheet could not be built/i)).toBeInTheDocument()
  })
})

/**
 * A tap on a box in the graph. The open panel lists the hub's owners and
 * subsidiaries; a tap on one of those must not throw the reader out of that
 * list — it finds the row instead. Only a box the panel does not list opens
 * its own panel.
 */
describe('tapping a box in the graph', () => {
  const open = async () => {
    const res = result('e1', 'Acme GmbH', 'DE')
    mockSearch.mockResolvedValue({ data: [res] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'acme', { delay: null })
    await userEvent.click(await screen.findByText((res.node as Entity).name))
    await waitFor(() => expect(screen.getByTestId('node-panel').getAttribute('data-node')).toBe('e1'))
  }

  it('a box the panel lists: the panel stays, its row is picked and the box is in focus', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'tap-sub1' }))
    const panel = screen.getByTestId('node-panel')
    expect(panel.getAttribute('data-node')).toBe('e1')             // not sub1
    expect(panel.getAttribute('data-graph-pick')).toBe('sub1')
    expect(screen.getByTestId('graph').getAttribute('data-focused')).toBe('sub1')
    // …and the graph's Expand graph acts on the tapped box
    expect(screen.getByTestId('graph').getAttribute('data-action-node')).toBe('sub1')
  })

  it('a box the panel does not list opens its own panel, as a tap always did', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'tap-far' }))
    const panel = screen.getByTestId('node-panel')
    await waitFor(() => expect(panel.getAttribute('data-node')).toBe('far'))
    expect(panel.getAttribute('data-graph-pick')).toBe('')
    expect(screen.getByTestId('graph').getAttribute('data-action-node')).toBe('far')
  })

  it('a pick does not outlive its panel', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'tap-sub1' }))
    expect(screen.getByTestId('node-panel').getAttribute('data-graph-pick')).toBe('sub1')
    // leaving by the panel's own row (navigation), not by another tap
    await userEvent.click(screen.getByRole('button', { name: 'navigate-far' }))
    await waitFor(() => expect(screen.getByTestId('node-panel').getAttribute('data-node')).toBe('far'))
    expect(screen.getByTestId('node-panel').getAttribute('data-graph-pick')).toBe('')
  })
})


describe('a choice whose answer does not come', () => {
  // The switch said "Voting power" over a graph that showed ownership, and pressing it once
  // more, as the message asks, did nothing (backend findings item 448).
  const open = async () => {
    mockSearch.mockResolvedValue({ data: [result('e1', 'Acme GmbH', 'DE')] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'acme', { delay: null })
    await userEvent.click(await screen.findByText('Acme GmbH'))
    await waitFor(() => expect(screen.getByTestId('node-panel').getAttribute('data-node')).toBe('e1'))
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    mockProfile.mockClear()
  }
  const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
  const graph = (what: 'reading' | 'levels') => screen.getByTestId('graph').getAttribute(`data-${what}`)
  const day = () => screen.getByTestId('node-panel').getAttribute('data-as-of')
  const said = () => screen.findByText('Could not load entity. Please try again.')
  // the day and the levels stay in the address, the reading in the browser: none may reach the next test
  const fresh = () => { window.history.replaceState(null, '', '/'); setStakeView('ownership') }
  beforeEach(fresh)
  afterEach(fresh)

  it('the reading goes back to the one on show, and can be chosen again', async () => {
    await open()
    mockProfile.mockRejectedValueOnce(new Error('down'))
    await press('read-voting')
    await said()
    expect(graph('reading')).toBe('ownership')

    await press('read-voting')
    expect(mockProfile).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(graph('reading')).toBe('voting'))
    expect(currentStakeView()).toBe('voting')       // what the next answer is read in
  })

  it('so does the day, past one that was never on show', async () => {
    await open()
    mockProfile.mockReturnValueOnce(new Promise(() => {}) as never).mockRejectedValueOnce(new Error('down'))
    await press('year-2015')
    await press('year-2019')
    await said()
    expect(day()).toBe('')

    await press('year-2019')
    expect(mockProfile).toHaveBeenLastCalledWith('e1', '2019-12-31')
    await waitFor(() => expect(day()).toBe('2019-12-31'))
    // from here on that day is the one on show
    mockProfile.mockRejectedValueOnce(new Error('down'))
    await press('year-2015')
    await waitFor(() => expect(mockProfile).toHaveBeenLastCalledWith('e1', '2015-12-31'))
    await waitFor(() => expect(day()).toBe('2019-12-31'))
  })

  it('an older one that fails late takes nothing back', async () => {
    await open()
    let fails!: () => void, comes!: () => void
    mockProfile.mockReturnValueOnce(new Promise((_, no) => { fails = () => no(new Error('down')) }) as never)
      .mockReturnValueOnce(new Promise(yes => { comes = () => yes({ data: fullProfile('e1', 'Acme GmbH') }) }) as never)
    await press('year-2015')
    await press('year-2019')
    await act(async () => fails())
    expect(day()).toBe('2019-12-31')
    await act(async () => comes())
    expect(day()).toBe('2019-12-31')
    expect(screen.queryByText('Could not load entity. Please try again.')).toBeNull()
  })

  it('and the levels', async () => {
    await open()
    mockProfile.mockRejectedValueOnce(new Error('down'))
    await press('all-levels')
    await said()
    expect(graph('levels')).toBe('direct')
    await press('all-levels')
    await waitFor(() => expect(graph('levels')).toBe('all'))
  })

  it('a way back that does not load leaves the day of the graph on show', async () => {
    await open()
    mockProfile.mockRejectedValueOnce(new Error('down'))
    window.history.replaceState(null, '', '#graph/e/e2/asof/2019-12-31')
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    await said()
    expect(mockProfile).toHaveBeenLastCalledWith('e2', '2019-12-31')
    expect(day()).toBe('')
  })
})

describe('the switch for earlier reports (backend findings item 283)', () => {
  it('starts with them shown, asks the server nothing, and stays as chosen on the next company', async () => {
    mockSearch.mockResolvedValue({ data: [result('e1', 'Acme GmbH', 'DE')] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'acme', { delay: null })
    await userEvent.click(await screen.findByText('Acme GmbH'))
    await waitFor(() => expect(screen.getByTestId('node-panel').getAttribute('data-node')).toBe('e1'))
    const earlier = () => screen.getByTestId('graph').getAttribute('data-earlier')
    expect(earlier()).toBe('shown')
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    mockProfile.mockClear()

    await userEvent.click(screen.getByRole('button', { name: 'hide-earlier' }))
    expect(earlier()).toBe('hidden')
    expect(mockProfile).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'navigate-far' }))
    await waitFor(() => expect(screen.getByTestId('node-panel').getAttribute('data-node')).toBe('far'))
    expect(earlier()).toBe('hidden')
  })
})

describe('a start-page suggestion', () => {
  it('opens the group parent by its id, not the first search hit', async () => {
    // "SoftBank" searched opened SoftBank Corp., a subsidiary (2026-11-07)
    mockProfile.mockResolvedValue({ data: fullProfile('lei:SBG', 'SOFTBANK GROUP CORP.') } as never)
    render(<App />)
    await userEvent.click(screen.getAllByText('chip-softbank')[0])
    await waitFor(() => expect(screen.getAllByTestId('graph')[0].dataset.ids).toContain('lei:SBG'))
    expect(mockProfile.mock.calls.map(c => c[0])).toContain('lei:SBG')
    expect(mockSearch).not.toHaveBeenCalled()
  })

  it('falls back to the name when the id no longer resolves', async () => {
    mockProfile.mockRejectedValueOnce(new Error('404'))
    mockProfile.mockResolvedValue({ data: fullProfile('e9', 'SOFTBANK GROUP CORP.') } as never)
    mockSearch.mockResolvedValue({ data: [result('e9', 'SOFTBANK GROUP CORP.')] } as never)
    render(<App />)
    await userEvent.click(screen.getAllByText('chip-softbank')[0])
    await waitFor(() => expect(mockSearch).toHaveBeenCalledWith('SoftBank Group'))
    await waitFor(() => expect(screen.getAllByTestId('graph')[0].dataset.ids).toContain('e9'))
  })
})


describe('one graph at a time — two loads in flight (2026-11-12, a blank page on a phone)', () => {
  // A promise per profile id, resolved by the test in the order it chooses.
  const deferProfiles = () => {
    const pending = new Map<string, ((v: unknown) => void)[]>()
    mockProfile.mockImplementation(((id: string) => new Promise(res => {
      pending.set(id, [...(pending.get(id) ?? []), res])
    })) as never)
    // every request for that id still open
    return (id: string, p: FullProfile) => act(async () => {
      const waiting = pending.get(id) ?? []
      pending.delete(id)
      for (const res of waiting) res({ data: p })
    })
  }
  const withSub = (id: string, name: string, subId: string): FullProfile => ({
    ...fullProfile(id, name),
    subsidiaries: [{ entity: entity(subId, 'Shared Sub'), relationship: { stake_percent: 100 } }],
  } as FullProfile)
  const graph = () => screen.getAllByTestId('graph')[0]

  async function openE1(resolve: (id: string, p: FullProfile) => Promise<void>) {
    mockSearch.mockResolvedValue({ data: [result('e1', 'Microsoft Corporation')] } as never)
    render(<App />)
    await userEvent.type(screen.getByPlaceholderText(/Search companies/i), 'microsoft', { delay: null })
    await userEvent.click(await screen.findByText('Microsoft Corporation'))
    await waitFor(() => expect(mockProfile).toHaveBeenCalledWith('e1', null))
    await resolve('e1', fullProfile('e1', 'Microsoft Corporation'))
    await waitFor(() => expect(graph().dataset.ids).toBe('e1'))
  }

  it('the older answer landing first does not leave the newer graph an edge without its node', async () => {
    const resolve = deferProfiles()
    await openE1(resolve)
    // far, then the SoftBank chip, before either answers; both hold the same subsidiary
    await userEvent.click(screen.getByRole('button', { name: 'navigate-far' }))
    await userEvent.click(screen.getAllByText('chip-softbank')[0])
    await resolve('far', withSub('far', 'Far Co', 'x'))
    await resolve('lei:SBG', withSub('lei:SBG', 'SOFTBANK GROUP CORP.', 'x'))
    await waitFor(() => expect(graph().dataset.ids).toContain('lei:SBG'))
    expect(graph().dataset.broken).toBe('')
    expect(graph().dataset.ids!.split(',').sort()).toEqual(['lei:SBG', 'lei:SBG__owns__x', 'x'])
  })

  it('the older answer landing last does not replace the newer graph', async () => {
    const resolve = deferProfiles()
    await openE1(resolve)
    await userEvent.click(screen.getByRole('button', { name: 'navigate-far' }))
    await userEvent.click(screen.getAllByText('chip-softbank')[0])
    await resolve('lei:SBG', fullProfile('lei:SBG', 'SOFTBANK GROUP CORP.'))
    await waitFor(() => expect(graph().dataset.ids).toBe('lei:SBG'))
    await resolve('far', fullProfile('far', 'Far Co'))
    await new Promise(r => setTimeout(r, 20))
    expect(graph().dataset.ids).toBe('lei:SBG')
  })

  it('an enrichment answered after a chip replaced the graph is not appended to it', async () => {
    const resolve = deferProfiles()
    let answer: (v: unknown) => void = () => {}
    mockEnsure.mockImplementation((() => new Promise(res => { answer = res })) as never)
    await openE1(resolve)
    await waitFor(() => expect(mockEnsure).toHaveBeenCalled())
    // the chip does not cancel the enrichment of e1 still in flight
    await userEvent.click(screen.getAllByText('chip-softbank')[0])
    await resolve('lei:SBG', fullProfile('lei:SBG', 'SOFTBANK GROUP CORP.'))
    await waitFor(() => expect(graph().dataset.ids).toBe('lei:SBG'))
    await act(async () => answer({ data: { scraped: true, reason: 'stale', entity_id: 'e1', depth_reached: 1, sources_run: [],
                                           profile: withSub('e1', 'Microsoft Corporation', 'x') } }))
    await new Promise(r => setTimeout(r, 20))
    expect(graph().dataset.ids).toBe('lei:SBG')
  })

  it('an expand answered after a navigate is not appended to the next graph', async () => {
    const resolve = deferProfiles()
    await openE1(resolve)
    await userEvent.click(screen.getByRole('button', { name: 'expand-e1' }))
    await userEvent.click(screen.getByRole('button', { name: 'navigate-far' }))
    await resolve('far', fullProfile('far', 'Far Co'))
    await waitFor(() => expect(graph().dataset.ids).toBe('far'))
    await resolve('e1', withSub('e1', 'Microsoft Corporation', 'x'))
    await new Promise(r => setTimeout(r, 20))
    expect(graph().dataset.ids).toBe('far')
    expect(graph().dataset.broken).toBe('')
  })

  it('two expands in flight do not add the same box twice', async () => {
    const resolve = deferProfiles()
    await openE1(resolve)
    await userEvent.click(screen.getByRole('button', { name: 'expand-e1' }))
    await userEvent.click(screen.getByRole('button', { name: 'expand-e1' }))
    await resolve('e1', withSub('e1', 'Microsoft Corporation', 'x'))
    await waitFor(() => expect(graph().dataset.ids).toContain('x'))
    expect(graph().dataset.broken).toBe('')
  })
})
