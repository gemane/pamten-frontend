/**
 * The whole app as a screen reader meets it: every view and dialog, with its real
 * parts, checked by axe-core. Made up are the network (its answers are below) and the
 * two pictures, the graph's canvas and the world map, which jsdom cannot draw and a
 * screen reader cannot read. docs/development.md, "Headings and landmarks" and "Names,
 * states and dialogs", says what the page should be.
 */
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import ts from 'typescript'
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { accessibilityGaps } from './test/axe'

// The dev site's strip is part of the page there, so it is part of it here.
vi.hoisted(() => vi.stubEnv('VITE_DEPLOY_ENV', 'development'))
// Whatever the graph asks of its canvas, the answer is one more canvas, or nought.
vi.mock('cytoscape', () => {
  const canvas: unknown = new Proxy(() => canvas, {
    get: (_, key) => key === Symbol.toPrimitive ? () => 0 : key === Symbol.iterator ? () => [][Symbol.iterator]()
      : key === 'length' ? 0 : key === 'then' ? undefined : canvas,
  })
  return { default: canvas }
})
vi.mock('react-simple-maps', () => ({   // needs a layout engine
  ComposableMap: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ZoomableGroup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Geographies: () => null, Geography: () => null, Marker: () => null,
}))

import App from './App'
import { client, refreshClient } from './services/api'
import type { Entity, Flag, ScraperHealth, ScraperSource, SearchResult, WeeklyReport } from './types'

// ── what the made-up server knows ──────────────────────────────────────────────────

const at = '2026-12-20T10:00:00Z'
const co = (id: string, name: string, more = {}) => ({ id, name, type: 'company', country: 'US', ...more })
const person = (id: string, full_name: string) => ({ id, full_name, first_name: full_name.split(' ')[0], last_name: full_name.split(' ')[1] })
const owns = (more = {}) => ({ stake_percent: 60, ownership_type: 'majority', since: '2019-05-01', ...more })
const group = co('g1', 'Joint filing · Alex Example and 1 affiliate', { type: 'voting_group', kind: 'joint_filing', country: undefined })
const industry = {
  nace_code: 'C', tree: [{ level: 1, code: 'C', label: { en: 'Manufacturing' } }],
  statements: [{ scheme: 'us-sic', scheme_name: 'US SIC (SEC EDGAR)', code: '3711', label: 'Motor vehicles', source_name: 'SEC EDGAR' }],
}
const PROFILES = {
  // every section the panel has, the two that stand inside another one included
  e1: {
    entity: co('e1', 'Example Corp', { address: '1 Example Street, Wilmington, 19801, US', website: 'https://example.com',
                                       incorporated_on: '2005-04-04', no_direct_parent_reason: 'NON_CONSOLIDATING' }),
    industry,
    owners: [{ owner: person('p1', 'Alex Example'), relationship: owns() }, { owner: group, relationship: owns({ stake_percent: 12 }) }],
    subsidiaries: Array.from({ length: 14 }, (_, i) => ({ entity: co(`s${i}`, `Sample ${i} Ltd`),
                                                         relationship: owns(i ? {} : { direct_or_indirect: 'indirect' }) })),
    executives: [{ person: person('p1', 'Alex Example'), role: { role: 'Founder' } }, { person: person('p2', 'Kim Sample'), role: { role: 'CEO', since: '2021-01-01' } }],
    voting_groups: [{ group, holds: [] }],
    registered_address: { key: 'k', address: '1 Example Street, Wilmington, 19801, US', count: 2, entities: [co('n1', 'Neighbour One Inc'), co('n2', 'Neighbour Two Inc')] },
  },
  g1: { entity: group, owners: [], subsidiaries: [{ entity: co('e1', 'Example Corp'), relationship: owns({ stake_percent: 12 }) }], executives: [],
        group_members: [{ party: person('p1', 'Alex Example'), kind: 'person' }], former_members: [{ party: person('p2', 'Kim Sample'), kind: 'person', membership: { until: '2025-01-01' } }] },
}
const PERSON = {
  person: { ...person('p1', 'Alex Example'), birth_date: '1967-01-01' },
  positions: [{ entity: co('e1', 'Example Corp'), role: { role: 'CEO', since: '2005-04-04' } }],
  holdings: [{ entity: co('e1', 'Example Corp'), relationship: owns() }],
  voting_groups: [{ group, holds: [] }],
  identity: { merged: { count: 0, tier: null, entries: [] }, namesakes: { count: 1, entries: [{ id: 'p9', full_name: 'Alex Example', birth_date: null, companies: ['Other Ltd'] }] } },
}
const status = { enabled: true, wikidata_enabled: true, sec_edgar_enabled: true, open_corporates_enabled: false, geocoding_enabled: true, autodedup_enabled: true }
const flag: Flag = { id: 'f1', target_kind: 'owns', from_id: 'x', to_id: 'y', role: '', node_id: '', category: 'wrong-percent', status: 'open',
                     reporter_kind: 'anon', note: 'the filing says 12 %', created_at: at, updated_at: at }
const ANSWERS: Record<string, unknown> = {
  '/stats': { companies: 3, people: 2, relationships: 4, sources: 1 },
  '/entities/by-country': [{ country: 'MX', count: 1 }, { country: 'US', count: 2 }, { country: null, count: 1 }],
  '/entities/countries': [{ country: 'US', count: 2 }],
  '/entities/by-country/MX': [co('e1', 'Example Corp')],
  '/search/entity/e1/full-profile': PROFILES.e1, '/search/entity/g1/full-profile': PROFILES.g1, '/search/person/p1/full-profile': PERSON,
  '/search/address': { ...PROFILES.e1.registered_address, count: 3 },     // the company itself is one of them
  '/relationships/history/e1': [{ kind: 'owned_by', direction: 'in', party: person('p1', 'Alex Example'), since: '2019-05-01', active: true, stake_percent: 60 },
                                { kind: 'owned_by', direction: 'in', party: group, active: true, stake_percent: 12 }],
  '/search/': [{ node: co('e1', 'Example Corp') as Entity, score: 1, type: 'Entity' }] satisfies SearchResult[],
  '/flags/summary': { open: 1 },
  '/flags': [flag], '/flags/suppressions': [], '/flags/pins': [],
  '/scraper/status': status, '/scraper/runs': { count: 1, runs: [{ id: 'r1', source: 'sec', target: 'Example Corp', status: 'ok', started_at: at, finished_at: at }] },
  '/scraper/health': { sources: [{ name: 'wikidata', label: 'Wikidata', failure_streak: 0, runs_24h: 1 }], datasets: [], import_lock: { held: false } } satisfies ScraperHealth,
  '/scraper/sources': [{ name: 'bods_gleif', enabled: true, description: 'GLEIF', kind: 'bulk', label: 'GLEIF', url: 'https://example.com' }] satisfies ScraperSource[],
  '/analytics/weekly': {
    week: '2026-W52', label: '21-27 Dec', from: at, to: at, generated_at: at,
    searches: { total: 1, distinct_queries: 1, zero_results: 0, selected: 1, top: [{ query: 'example', country: 'US', searches: 1, zero_results: 0 }], usage: {} },
    scrapes: { runs: 1, by_source: {}, records_written: 1, first_scrapes: [], refreshed: [], failures: [], sec_enrichments: {} },
    imports: {}, graph: { totals: { companies: 3 }, new_relationships: {}, since: '2026-W51', delta: { companies: 1 } },
  } satisfies WeeklyReport,
  '/auth/users': [{ id: 'u2', email: 'reader@example.com', role: 'viewer', email_verified: true, created_at: at }],
  '/auth/mfa/status': { mfa_enabled: false },
  '/federation/status': { enabled: true, entities: 1, persons: 1, ownerships: 1 }, '/federation/peers': { count: 0, peers: [] },
  '/federation/public-key': { signing_enabled: true, algorithm: 'Ed25519', public_key: 'AAAA', key_id: 'k1' },
  '/persons/duplicates': { count: 1, groups: [{ confidence: 'medium', reason: 'same name', suggested_keep_id: 'a', members: [{ id: 'a', full_name: 'Kim Sample', connected: 3 }, { id: 'b', full_name: 'Kim B. Sample', connected: 1 }] }] },
  '/persons/kept-separate': { count: 0, pairs: [] }, '/persons/merge-log': { count: 0, entries: [] },
}
const REMOVAL_ASKS_BACK = { detail: { code: 'merged_person', message: '', fields: ['stake_percent'],
  merges: [{ snapshot_id: 'm1', keep_id: 'a', keep_name: 'Kim Sample', dup_id: 'b', dup_name: 'K. Sample', at, reason: 'same name', fields: {}, link: null }] } }

let role: string | null = null
const unanswered: string[] = []
async function answer(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const path = config.url ?? '', verb = config.method ?? 'get'
  const reply = (code: number, data: unknown): AxiosResponse => {
    const response = { data, status: code, statusText: '', headers: {}, config } as AxiosResponse
    if (code >= 400) throw new AxiosError(`status ${code}`, undefined, config, null, response)
    return response
  }
  if (path === '/auth/refresh') return role ? reply(200, { access_token: 't', id: 'u1', email: 'admin@example.com', role, email_verified: true }) : reply(401, {})
  if (path.endsWith('/suppress')) return reply(409, REMOVAL_ASKS_BACK)
  if (path === '/auth/login') return reply(200, { mfa_required: true, mfa_token: 'm' })
  if (path === '/auth/mfa/setup') return reply(200, { secret: 'ABCDEF', otpauth_uri: 'otpauth://totp/example' })
  if (path === '/scraper/run') return reply(200, { total: 1, scraped: [{ name: 'Example Corp', type: 'company' }] })
  if (path.startsWith('/media/')) return reply(404, {})          // nobody here has a picture
  if (path.startsWith('/sources/')) return reply(200, [{ id: 'sec', name: 'SEC EDGAR', type: 'register', credibility_score: 98, url: 'https://example.com' }])
  if (verb === 'post') return reply(200, {})
  if (!(path in ANSWERS)) unanswered.push(`${verb} ${path}`)
  return reply(path in ANSWERS ? 200 : 404, await ANSWERS[path] ?? {})
}

// ── looking at a view ──────────────────────────────────────────────────────────────

const PHONE = 390, DESKTOP = 1024
async function open(hash: string, title: string, { width = DESKTOP, as = null as string | null } = {}) {
  role = as
  window.innerWidth = width
  window.history.replaceState(null, '', '/' + hash)
  render(<App />, { container: root() })
  await titleIs(title)
  await screen.findByRole('complementary')          // the dev site's strip, a chunk of its own
  await waitFor(() => expect(document.querySelector('.panel-spinner, .spin')).toBeNull())
}
/** Where main.tsx draws the app. A dialog stands beside it, not in it. */
const root = () => document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
/** One main area, in it one title, and it is this one. */
async function titleIs(title: string) {
  await waitFor(() => expect(screen.getAllByRole('heading', { level: 1 }).map(h => h.textContent)).toEqual([title]))
  within(screen.getByRole('main')).getByRole('heading', { level: 1 })
}
const press = async (name: string | RegExp) => userEvent.click((await screen.findAllByRole('button', { name }))[0])
async function openEverySection() {
  for (let next; (next = document.querySelector('.panel-section__toggle[aria-expanded="false"]'));) await userEvent.click(next)
}

beforeEach(() => {
  role = null
  document.documentElement.lang = 'en'              // as index.html has it
  localStorage.clear()
  unanswered.length = 0
  for (const { defaults } of [client, refreshClient, axios]) defaults.adapter = answer   // nothing leaves the test
})
afterEach(() => { expect(unanswered).toEqual([]) })

describe.each([['a desktop', DESKTOP], ['a phone', PHONE]])('on %s every view has its areas and its headings', (_, width) => {
  it.each([
    ['the start', '#graph', 'Owlgraph', 'Graph'], ['a company', '#graph/e/e1', 'Example Corp', 'Graph'], ['a person', '#graph/p/p1', 'Alex Example', 'Graph'],
    ['a joint filing', '#graph/e/g1', 'Joint filing · Alex Example and 1 affiliate', 'Graph'],
    ['the map', '#map', 'Map', 'Map'], ['a country', '#map/c/MX', 'Mexico', 'Map'], ['a company on the map', '#map/n/e1', 'Example Corp', 'Map'],
    ['the data page', '#coverage', 'Data coverage', 'Data'], ['the scraper', '#scraper', 'Scraper Status', 'Scraper'], ['the settings', '#settings', 'Settings', 'Settings'],
  ])('%s', async (_, hash, title, tab) => {
    await open(hash, title, { width })
    await openEverySection()
    const tabs = within(screen.getByRole('navigation', { name: 'Main' }))
    expect(tabs.getAllByRole('button').map(b => b.textContent)).toEqual(['Graph', 'Map', 'Data', 'Scraper', 'Settings'])
    expect(tabs.getAllByRole('button', { current: 'page' }).map(b => b.textContent)).toEqual([tab])
    const picture = hash.startsWith('#map') ? 'Map' : hash.startsWith('#graph') || width === DESKTOP ? 'Graph' : null
    expect(screen.queryAllByRole('region').map(r => r.getAttribute('aria-label'))).toEqual(picture ? [picture] : [])
    expect(screen.queryAllByRole('search')).toHaveLength(hash.startsWith('#graph') ? 1 : 0)
    expect(await accessibilityGaps()).toEqual([])
  })
})

describe('what is one press away', () => {
  it('the timelines: the title is the name, the years are its sections', async () => {
    await open('#graph/e/e1', 'Example Corp')
    expect(document.querySelector('.node-panel__scroll')).not.toHaveAttribute('tabindex')   // there is plenty to press in it
    await press('Timeline')
    await screen.findByRole('heading', { level: 2, name: '2019' })
    await screen.findByRole('heading', { level: 2, name: 'No date recorded' })
    await titleIs('Example Corp')
    expect(screen.getByRole('group', { name: 'Timeline' })).toHaveAttribute('tabindex', '0')
    expect(await accessibilityGaps()).toEqual([])
  })

  it('a person\'s timeline', async () => {
    await open('#graph/p/p1', 'Alex Example')
    await press('Timeline')
    await screen.findByRole('heading', { level: 2, name: '2005' })
    await titleIs('Alex Example')
    expect(await accessibilityGaps()).toEqual([])
  })

  it('the way back', async () => {
    await open('#graph/e/e1', 'Example Corp')
    await userEvent.click((await screen.findAllByText('Alex Example'))[0])
    await titleIs('Alex Example')
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Example Corp')
    expect(await accessibilityGaps()).toEqual([])
  })

  it('the start, by the logo, which a key reaches too', async () => {
    await open('#graph/e/e1', 'Example Corp')
    screen.getByRole('button', { name: /^Owlgraph/ }).focus()
    await userEvent.keyboard('{Enter}')
    await titleIs('Owlgraph')
    expect(await accessibilityGaps()).toEqual([])
  })

  it('an admin\'s scraper page, and what a run brought', async () => {
    await open('#scraper', 'Scraper Status', { as: 'admin' })
    await screen.findByRole('heading', { level: 3, name: 'Add a trusted peer' })
    await screen.findByRole('heading', { level: 3, name: 'Searches' })
    expect(screen.getByRole('list', { name: 'Recent activity' })).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('switch', { name: 'GLEIF' })).toBeChecked()
    expect(within(screen.getByRole('group', { name: 'Depth' })).getAllByRole('button', { pressed: true })).toHaveLength(1)
    expect(await accessibilityGaps()).toEqual([])
    await userEvent.type(screen.getByPlaceholderText(/^Company name/), 'Example{Enter}')
    expect(await screen.findByRole('list', { name: 'Scraped 1 nodes' })).toHaveTextContent('Example Corp')
    expect(await accessibilityGaps()).toEqual([])
  })

  it('the map by headquarters, its countries by name', async () => {
    await open('#map', 'Map')
    await press('Headquarters')
    await press('A–Z')
    expect(screen.getAllByRole('button', { pressed: true }).map(b => b.textContent).sort()).toEqual(['A–Z', 'Headquarters'])
    expect(await accessibilityGaps()).toEqual([])
  })

  it('setting up the second factor', async () => {
    await open('#settings', 'Settings', { as: 'viewer' })
    await press('Enable two-factor')
    expect(await screen.findByLabelText('Confirm with your password')).toHaveFocus()
    expect(await accessibilityGaps()).toEqual([])
    await userEvent.keyboard('longenoughpw')
    await press('Continue')
    expect(await screen.findByLabelText('Code from the app')).toHaveFocus()
    expect(await accessibilityGaps()).toEqual([])
  })

  it('confirming an address with the link of the mail', async () => {
    window.history.replaceState(null, '', '/?action=verify-email&token=x#settings')
    render(<App />)
    expect(await screen.findByLabelText('Password')).toHaveFocus()
    expect(screen.getByRole('dialog', { name: 'Confirm your email address' })).toBeInTheDocument()
    expect(await accessibilityGaps()).toEqual([])
  })
})

describe('when an answer does not come, or is none', () => {
  function instead(path: string, data: unknown) {
    const before = ANSWERS[path]
    onTestFinished(() => { ANSWERS[path] = before })
    ANSWERS[path] = data
  }

  it('a map that is still loading has its title', async () => {
    instead('/entities/by-country', new Promise(() => {}))
    window.history.replaceState(null, '', '/#map')
    render(<App />)
    await screen.findByText(/Loading map data/)
    await titleIs('Map')
    expect(await accessibilityGaps()).toEqual(['scrolls: main.left-panel__detail'])      // a single line so far
  })

  it('a page that crashed says so in its title', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const quiet = (e: Event) => e.preventDefault()    // or jsdom prints the crash that is wanted here
    window.addEventListener('error', quiet)
    onTestFinished(() => { errors.mockRestore(); window.removeEventListener('error', quiet) })
    instead('/scraper/health', { nothing: 'the page can draw' })
    window.history.replaceState(null, '', '/#scraper')
    render(<App />)
    await titleIs('Render error — please reload the page.')
    expect(await accessibilityGaps()).toEqual([])
  })
})

// What a reader who jumps from heading to heading hears: the level and the words (a
// section's count stands in its title). A section inside another one is a level deeper.
describe('the fields', () => {
  // axe takes a placeholder for a name. It goes with the first letter typed, and not every
  // screen reader says it (backend findings item 435). Read from the code, so that a new
  // field is seen wherever it stands.
  it('each has a name besides its placeholder', () => {
    const dir = join(__dirname, 'components')
    let fields = 0
    const nameless = readdirSync(dir).filter(f => f.endsWith('.tsx') && !f.includes('.test.')).flatMap(file => {
      const source = ts.createSourceFile(file, readFileSync(join(dir, file), 'utf-8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const tag = (n: ts.JsxOpeningLikeElement) => n.tagName.getText(source)
      const found: string[] = []
      const walk = (node: ts.Node) => {
        if (ts.isJsxOpeningLikeElement(node) && /^(input|select|textarea)$/.test(tag(node))) {
          fields++
          const has = new Map(node.attributes.properties.filter(ts.isJsxAttribute).map(a => [a.name.getText(source), a.initializer?.getText(source)]))
          const inLabel = ts.findAncestor(node, n => ts.isJsxElement(n) && tag(n.openingElement) === 'label')
          const labelled = has.has('id') && source.text.includes(`htmlFor=${has.get('id')}`)
          if (!inLabel && !labelled && !has.has('aria-label') && !has.has('aria-labelledby')) {
            found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`)
          }
        }
        ts.forEachChild(node, walk)
      }
      walk(source)
      return found
    })
    expect(fields).toBeGreaterThan(20)                // the reading of the code still finds them
    expect(nameless).toEqual([])
  })
})

describe('the headings of a page', () => {
  it.each([
    ['a company', '#graph/e/e1', '1 Example Corp', [
      '2 Details', '3 Parent company', '2 Registered at the same address 2', '2 Industry', '2 Founded by 1', '2 Owned by',
      '2 Files jointly in', '2 Subsidiaries', '3 Held indirectly 1', '2 Executives', '2 Sources 1']],
    ['a person', '#graph/p/p1', '1 Alex Example', [
      '2 Files jointly in', '2 Positions', '2 Ownerships', '2 How this record was put together', '2 Sources 1']],
    ['a company on the map', '#map/n/e1', '1 Example Corp', ['2 Registered at the same address 2']],
    ['the data page', '#coverage', '1 Data coverage', [
      '2 Help — what the marks mean', '3 The graph', '3 Holdings and positions', '3 The timeline', '3 The map', '2 Where the data comes from']],
    ['the scraper', '#scraper', '1 Scraper Status', [
      '2 Recent activity', '2 Source health', '2 Weekly report · 21-27 Dec', '3 Searches', '3 Scrapes', '3 Imports',
      '3 Graph · change since 2026-W51', '2 Run source', '2 Source toggles', '2 Bulk ownership datasets',
      '2 Trusted-peer federation', '3 Add a trusted peer']],
    ['the settings', '#settings', '1 Settings', [
      '2 Moderation', '3 Flag queue', '2 Appearance', '3 Language', '3 Theme', '2 Account', '3 Account', '3 Password',
      '3 Two-factor authentication', '2 Feedback & legal', '3 Feedback', '3 Legal', '2 Administration', '3 Users', '2 Delete account']],
  ])('%s', async (_, hash, title, sections) => {
    await open(hash, title.slice(2), { as: 'admin' })
    await openEverySection()
    await waitFor(() => expect(screen.getAllByRole('heading').map(h => `${h.tagName[1]} ${h.textContent!.trim()}`)).toEqual([title, ...sections]))
  })
})

// A dialog says that it is one and what it is called, has the focus, and nothing beside it
// can be used (components/Modal.tsx; how it takes and gives back the focus: its own test).
describe('the dialogs', () => {
  async function dialogIs(name: string, beneath: string[] = []) {
    const dialog = await screen.findByRole('dialog', { name })
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    expect(within(dialog).getAllByRole('button')[0]).toHaveAccessibleName('Close')
    const off = [...document.querySelectorAll('[inert]')].map(e => e.id || e.getAttribute('aria-label'))
    expect(off).toEqual(['root', ...beneath])
    expect(await accessibilityGaps()).toEqual([])
  }

  it('signing in, and a forgotten password', async () => {
    await open('#settings', 'Settings')
    await press('Login')
    await dialogIs('Sign in')
    expect(screen.getByLabelText('Email')).toHaveFocus()
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
    await press('Forgot password?')
    await dialogIs('Reset your password')
    expect(screen.getByLabelText('Email')).toHaveFocus()               // the button that was pressed is gone
    await press('Back to sign in')
    await userEvent.keyboard('me@example.com{Tab}')                    // the focus is back in the first field
    await userEvent.type(screen.getByLabelText('Password'), 'secret{Enter}')
    expect(await screen.findByLabelText('Authentication code')).toHaveFocus()
    await dialogIs('Two-factor authentication')
    await press('Back to sign in')
    await press('Register')
    await dialogIs('Create account')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('[inert]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Login' })).toHaveFocus()
  })

  it('reporting a company', async () => {
    await open('#graph/e/e1', 'Example Corp')
    await press('Actions')
    expect(await accessibilityGaps()).toEqual([])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Report' }))
    await dialogIs('Report a problem')
    expect(screen.getByLabelText("What's wrong?")).toBeInstanceOf(HTMLSelectElement)
    expect(screen.getByLabelText('Details (optional)')).toBeInstanceOf(HTMLTextAreaElement)
    await press('Close')
    expect(screen.getByRole('button', { name: 'Actions' })).toHaveFocus()       // not the menu, which is gone
  })

  it('the filters', async () => {
    await open('#graph/e/e1', 'Example Corp')
    await press(/^Filters/)
    expect(screen.getByRole('group', { name: 'Subsidiaries' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Minimum stake' })).toBeInTheDocument()
    const countries = () => screen.getAllByRole('button', { pressed: true }).map(b => b.textContent)
    await press('All countries')                                       // the list opens
    expect(countries()).toContain('All countries')
    expect(await accessibilityGaps()).toEqual([])
    await press(/^United States/)
    await press(/^Filters/)
    await press('United States')
    expect(countries()).toContain('United States2')
    expect(countries()).not.toContain('All countries')
    expect(await accessibilityGaps()).toEqual([])
  })

  it('what the colours mean', async () => {
    await open('#graph/e/e1', 'Example Corp')
    expect(screen.getByRole('button', { name: 'Legend' })).toHaveAttribute('aria-expanded', 'false')
    await press('Legend')
    expect(screen.getByRole('button', { name: 'Legend' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('group', { name: 'Legend' })).toHaveAttribute('tabindex', '0')
    expect(await accessibilityGaps()).toEqual([])
  })

  it('the duplicates', async () => {
    await open('#scraper', 'Scraper Status', { as: 'admin' })
    await press(/^Review duplicate persons/)
    await screen.findByText('Kim B. Sample')
    expect(screen.getByRole('button', { name: /^Kim Sample/ })).toHaveAttribute('aria-pressed', 'true')     // the one to keep
    expect(screen.getByRole('button', { name: /^Kim B/ })).toHaveAttribute('aria-pressed', 'false')
    await dialogIs('Duplicate persons')
    await press(/^Merged/)
    await dialogIs('Duplicate persons')
  })

  it('the queue of reports, a merge that is asked about, and a correction', async () => {
    await open('#settings', 'Settings', { as: 'admin' })
    expect(await screen.findByRole('combobox', { name: 'Role of reader@example.com' })).toBeInTheDocument()
    expect(await accessibilityGaps()).toEqual([])
    await press('Open the queue')
    await screen.findByText('the filing says 12 %')
    await dialogIs('Flag queue')
    await press('Rejected')                                            // nothing to press in this list
    await waitFor(() => expect(screen.getByRole('group', { name: 'Rejected' })).toHaveTextContent('the filing says 12 %'))
    await dialogIs('Flag queue')
    await press('Open')
    await press('Suppress')
    await dialogIs('This person was made by a merge', ['Flag queue'])
    await userEvent.keyboard('{Escape}')
    await dialogIs('Flag queue')                                       // the topmost closes, and no other
    await press('Pin fix')
    await dialogIs('Pin a correction', ['Flag queue'])
    expect(screen.getByLabelText('Ownership %')).toBeInstanceOf(HTMLInputElement)
    expect(screen.getByLabelText('Ownership type')).toBeInstanceOf(HTMLSelectElement)
  })
})

// The static pages beside the app (public/legal) are read with the same screen reader.
describe('the legal pages', () => {
  const folder = join(__dirname, '../public/legal')
  it.each(readdirSync(folder).filter(f => f.endsWith('.html')))('%s', async file => {
    const page = new DOMParser().parseFromString(readFileSync(join(folder, file), 'utf-8'), 'text/html')
    document.documentElement.lang = page.documentElement.lang
    document.title = page.title
    document.body.replaceChildren(...page.body.children)
    onTestFinished(() => document.body.replaceChildren())
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    // legal.css lets a table that does not fit scroll sideways, so the Tab key has to get there
    expect([...document.querySelectorAll('table')].filter(table => table.tabIndex !== 0)).toEqual([])
    // … and puts the first of three columns above the other two on a phone. It knows such a
    // table by its third heading, and has no place for a fourth column.
    for (const table of document.querySelectorAll('table')) {
      const columns = Math.max(...[...table.rows].map(row => row.cells.length))
      expect(columns).toBeLessThanOrEqual(3)
      expect(table.matches(':has(th:nth-child(3))'), table.rows[0].textContent!).toBe(columns === 3)
    }
    expect(await accessibilityGaps()).toEqual([])
  })
})
