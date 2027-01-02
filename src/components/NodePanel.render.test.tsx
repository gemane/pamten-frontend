import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { setViewerLanguages } from '../utils/displayName'
import { act, render, screen, waitFor, fireEvent, within, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import NodePanel, { entityToNode } from './NodePanel'
import type { NodeData, FullProfile, Entity } from '../types'

// Mock the api + the children that do their own fetching, so the test isolates NodePanel's
// own load/refresh behaviour.
vi.mock('../services/api', () => ({
  getCompaniesAtAddress: vi.fn(),
  getFullProfile: vi.fn(),
  getEntitySources: vi.fn(),
  getPersonProfile: vi.fn(),
  getPersonSources: vi.fn(),
  getSubsidiaryTree: vi.fn(),
  getStakeHistory: vi.fn(),
  getMediaImage: vi.fn(),
  mediaFileUrl: (path: string) => `https://api.example.test/v1${path}`,
}))
vi.mock('./NodeFlags', () => ({ default: () => null }))
vi.mock('./TimelinePanel', () => ({ default: () => null }))

import { getFullProfile, getEntitySources, getPersonProfile, getPersonSources, getSubsidiaryTree, getMediaImage, getStakeHistory } from '../services/api'
import { DEFAULT_STAKE, STAKE_FILTERS } from './GraphStakeFilter'

const mockProfile = vi.mocked(getFullProfile)
const mockSources = vi.mocked(getEntitySources)

const entityNode = (id: string, label: string): NodeData => ({ id, label, nodeType: 'entity', raw: {} as Entity })

const profile = (id: string, name: string): FullProfile => ({
  entity: { id, name, type: 'company' } as Entity,
  owners: [], subsidiaries: [], executives: [],
})

beforeEach(() => {
  mockProfile.mockReset()
  mockSources.mockReset()
  mockSources.mockResolvedValue({ data: [] } as never)
})

describe('the officers list reads the register where there is one', () => {
  const p = (id: string, name: string) => ({ id, first_name: '', last_name: '', full_name: name })
  it('leaves out Wikidata-only officers beside a register officer; founders stay; the count follows', async () => {
    mockProfile.mockResolvedValue({ data: {
      ...profile('co', 'Acme'), counts: { executives: 4 },
      executives: [
        { person: p('f', 'Fay Founder'), role: { role: 'Founder', source_id: 'wikidata' } },
        { person: p('a', 'Ann Filed'), role: { role: 'CEO', source_id: 'sec-edgar' } },
        { person: p('b', 'Bob Wiki'), role: { role: 'Chairman', source_id: 'wikidata' } },
        { person: p('c', 'Cy Both'), role: { role: 'Director', source_id: 'wikidata', asserted_by: ['SEC EDGAR', 'Wikidata'] } },
      ],
    } } as never)
    const { container } = render(<NodePanel node={entityNode('co', 'Acme')} refreshKey={0} />)
    await screen.findByText('Ann Filed')
    expect(screen.getByText('Fay Founder')).toBeTruthy()
    expect(screen.getByText('Cy Both')).toBeTruthy()
    expect(screen.queryByText('Bob Wiki')).toBeNull()
    expect(container.textContent).toMatch(/Executives\s*\(?2\)?/)
  })
  it('lists Wikidata\u2019s officers where no register names one', async () => {
    mockProfile.mockResolvedValue({ data: {
      ...profile('co', 'Acme'),
      executives: [
        { person: p('f', 'Fay Founder'), role: { role: 'Founder', source_id: 'sec-edgar' } },
        { person: p('b', 'Bob Wiki'), role: { role: 'Chairman', source_id: 'wikidata' } },
      ],
    } } as never)
    render(<NodePanel node={entityNode('co', 'Acme')} refreshKey={0} />)
    expect(await screen.findByText('Bob Wiki')).toBeTruthy()
  })
})

describe('an officer whose departure is announced', () => {
  it('is listed among the executives, with the year (backend findings item 415)', async () => {
    const p = (id: string, name: string) => ({ id, first_name: '', last_name: '', full_name: name })
    mockProfile.mockResolvedValue({ data: {
      ...profile('hubs', 'HubSpot'), counts: { executives: 3 },
      executives: [
        { person: p('b', 'Kathryn Bueker'), role: { role: 'CFO', since: '2018-06-18', until: '2099-02-11' } },
        { person: p('r', 'Yamini Rangan'), role: { role: 'CEO', since: '2021-09-07' } },
        // the page stayed open past their last day: nothing is announced any more
        { person: p('g', 'Gone Meanwhile'), role: { role: 'COO', since: '2019-01-01', until: '2020-01-01' } },
      ],
    } } as never)
    render(<NodePanel node={entityNode('hubs', 'HubSpot')} refreshKey={0} />)
    const row = (name: string) => screen.getByText(name).closest('.rel-item') as HTMLElement
    await screen.findByText('Kathryn Bueker')
    expect(within(row('Kathryn Bueker')).getByText('until 2099')).toBeInTheDocument()
    expect(row('Yamini Rangan').querySelector('.rel-item__year')).toBeNull()
    expect(row('Gone Meanwhile').querySelector('.rel-item__year')).toBeNull()
  })

  const FORM_4 = 'https://www.sec.gov/form-4', THE_8K = 'https://www.sec.gov/an-8-k'
  const menuOf = async (role: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      ...profile('tost', 'Toast'),
      executives: [{ person: { id: 'g', full_name: 'Jane Roe' },
                     role: { role: 'CFO', until: '2099-12-31', source_url: FORM_4, read_from: 'field', ...role } }],
    } } as never)
    render(<NodePanel node={entityNode('tost', 'Toast')} refreshKey={0} />)
    const row = (await screen.findByText('Jane Roe')).closest('.rel-item') as HTMLElement
    fireEvent.contextMenu(row)
    return row
  }

  it('its menu opens the record that states the end, and says that a model read it', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const row = await menuOf({ until_source_url: THE_8K, until_read_by_model: 'claude-opus-5-6' })
    expect(within(row).getByText('read by AI')).toHaveClass('reading-badge--model')
    const line = (label: string) => within(document.querySelector('.action-menu__details') as HTMLElement).getByText(label).parentElement!
    expect(line('End')).toHaveTextContent('read by AI')
    expect(line('Read from')).toHaveTextContent('structured field')       // the seat itself: a form's field
    fireEvent.click(screen.getByText('Source of the end date'))
    expect(open).toHaveBeenCalledExactlyOnceWith(THE_8K, '_blank', 'noopener,noreferrer')
    open.mockRestore()
  })

  it.each([
    ['nobody but us read it', { until_source_url: THE_8K }, true],
    ['the seat and its end stand in one record', { until_source_url: FORM_4 }, false],
    ['no record is named', {}, false],
    ['the address is none of the web', { until_source_url: 'javascript:alert(1)' }, false],
  ])('its menu when %s', async (_, role, link) => {
    await menuOf(role)
    expect(screen.queryAllByText('Source of the end date')).toHaveLength(link ? 1 : 0)
    expect(document.querySelector('.action-menu__details')).not.toHaveTextContent('read by AI')
  })
})

describe('a person who has died is marked on every list', () => {
  it('founder, officer and owner rows all carry "† year", the living none', async () => {
    const allen = { id: 'pa', first_name: 'Paul', last_name: 'Allen', full_name: 'Paul Allen', death_date: '2018-10-15' }
    const gates = { id: 'bg', first_name: 'Bill', last_name: 'Gates', full_name: 'Bill Gates', death_date: null }
    const ballmer = { id: 'sb', first_name: 'Steve', last_name: 'Late', full_name: 'Steve Late', death_date: '2020-01-02' }
    mockProfile.mockResolvedValue({ data: {
      ...profile('ms', 'Microsoft'),
      executives: [
        { person: allen, role: { role: 'Founder' } },
        { person: gates, role: { role: 'Founder' } },
        { person: ballmer, role: { role: 'CEO', since: '2000-01-13', until: '2014-02-04' } },
      ],
      owners: [{ owner: allen, relationship: { stake_percent: 4.2, ownership_type: 'minority' } }],
    } } as never)
    render(<NodePanel node={entityNode('ms', 'Microsoft')} refreshKey={0} />)
    await screen.findAllByText('Paul Allen')
    const marks = screen.getAllByTestId('died-mark')
    // Allen as founder and as owner, the former CEO as officer: the same mark on each list
    expect(marks.map(m => m.textContent!.trim())).toEqual(expect.arrayContaining(['\u2020 2018', '\u2020 2018', '\u2020 2020']))
    expect(marks).toHaveLength(3)
    expect(marks[0]).toHaveAttribute('title', expect.stringContaining('Died'))
    // Bill Gates' row has no mark
    const gatesRow = screen.getByText('Bill Gates').closest('.rel-item')!
    expect(gatesRow.querySelector('[data-testid="died-mark"]')).toBeNull()
  })
})

describe('NodePanel (render)', () => {
  it('loads and shows the selected entity profile', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'Acme Corp') } as Awaited<ReturnType<typeof getFullProfile>>)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)

    expect(await screen.findByText('Acme Corp')).toBeInTheDocument()
    expect(mockProfile).toHaveBeenCalledTimes(1)
    expect(mockProfile).toHaveBeenCalledWith('e1', null)
  })

  it('hides a tiny null-stake holder but keeps a truly undisclosed one', async () => {
    const gte1 = STAKE_FILTERS.find(f => f.id === 'gte1')!
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Big Co', type: 'company' } as Entity,
      owners: [
        { owner: { id: 'o1', name: 'Tiny 13F Holder', type: 'company' } as Entity,
          relationship: { stake_percent: null, shares: 5000, shares_outstanding: 12_000_000_000 } },
        { owner: { id: 'o2', name: 'Undisclosed Holder', type: 'company' } as Entity,
          relationship: { stake_percent: null } },
      ],
      subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Big Co')} refreshKey={0} stakeFilter={gte1} />)
    await screen.findByText('Big Co')
    expect(screen.queryByText('Tiny 13F Holder')).toBeNull()          // 0.00004% < 1%
    expect(screen.getByText('Undisclosed Holder')).toBeInTheDocument() // no shares → kept
  })

  it('hides an officer whose count is tiny against the total another holder\'s filing states', async () => {
    // findings item 172: an insider report states a count and no percentage
    const gte1 = STAKE_FILTERS.find(f => f.id === 'gte1')!
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Sports Co', type: 'company' } as Entity,
      owners: [
        { owner: { id: 'o1', name: 'Fund With A Total', type: 'company' } as Entity,
          relationship: { stake_percent: 10.16, shares: 6_640_299, shares_outstanding: 65_351_241, filing_type: '13G/A', share_class: 'Common Stock' } },
        { owner: { id: 'p1', full_name: 'Small Officer' },
          relationship: { stake_percent: null, shares: 321_763, filing_type: 'Form 4', share_class: 'Common Stock' } },
        { owner: { id: 'p2', full_name: 'Founding Officer' },
          relationship: { stake_percent: null, shares: 12_000_000, filing_type: 'Form 4', share_class: 'Common Stock' } },
        { owner: { id: 'p3', full_name: 'Receipt Holder' },
          relationship: { stake_percent: null, shares: 250, filing_type: 'Form 4', share_class: 'American Depositary Shares' } },
      ],
      subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Sports Co')} refreshKey={0} stakeFilter={gte1} />)
    await screen.findByText('Sports Co')
    expect(screen.getByText('Fund With A Total')).toBeInTheDocument()
    expect(screen.queryByText('Small Officer')).toBeNull()              // 0.49 % of 65.4m
    expect(screen.getByText('Founding Officer')).toBeInTheDocument()    // 18 %
    expect(screen.getByText('Receipt Holder')).toBeInTheDocument()      // a count of receipts: unknown, kept
  })

  it('applies the stake filter to the subsidiary list', async () => {
    const gte1 = STAKE_FILTERS.find(f => f.id === 'gte1')!
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Parent Co', type: 'company' } as Entity,
      owners: [], executives: [],
      subsidiaries: [
        { entity: { id: 's1', name: 'Big Sub', type: 'company' } as Entity,
          relationship: { stake_percent: 40 } },
        { entity: { id: 's2', name: 'Tiny Sub', type: 'company' } as Entity,
          relationship: { stake_percent: 0.4 } },
        { entity: { id: 's3', name: 'Undisclosed Sub', type: 'company' } as Entity,
          relationship: {} },
      ],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Parent Co')} refreshKey={0} stakeFilter={gte1} />)
    await screen.findByText('Parent Co')
    expect(screen.getByText('Big Sub')).toBeInTheDocument()
    expect(screen.getByText('Undisclosed Sub')).toBeInTheDocument()   // null stake kept
    expect(screen.queryByText('Tiny Sub')).toBeNull()                 // 0.4% < 1% hidden
  })

  it('shows the country only beside subsidiaries that share a name', async () => {
    // Lavoro lists "Agrointegral Andina S.A.S." in Colombia and in Ecuador
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Lavoro Ltd', type: 'company' } as Entity,
      owners: [], executives: [],
      subsidiaries: [
        { entity: { id: 's1', name: 'Agrointegral Andina S.A.S.', type: 'company', country: 'CO' } as Entity,
          relationship: {} },
        { entity: { id: 's2', name: 'Agrointegral Andina S.A.S.', type: 'company', country: 'EC' } as Entity,
          relationship: {} },
        { entity: { id: 's3', name: 'Union Agro S.A.', type: 'company', country: 'BR' } as Entity,
          relationship: {} },
      ],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Lavoro Ltd')} refreshKey={0} />)
    await screen.findByText('Lavoro Ltd')
    const names = [...document.querySelectorAll('.rel-item__name')].map(n => n.textContent)
    expect(names).toEqual(expect.arrayContaining(
      ['Agrointegral Andina S.A.S. (Colombia)', 'Agrointegral Andina S.A.S. (Ecuador)', 'Union Agro S.A.']))
  })

  it('shows the country beside owners that share a name', async () => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Target Co', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [
        { owner: { id: 'o1', name: 'Alpha Holdings Ltd.', type: 'company', country: 'BM' } as Entity,
          relationship: { stake_percent: 30 } },
        { owner: { id: 'o2', name: 'Alpha Holdings Ltd.', type: 'company', country: 'KY' } as Entity,
          relationship: { stake_percent: 20 } },
      ],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Target Co')} refreshKey={0} />)
    await screen.findByText('Target Co')
    expect([...document.querySelectorAll('.rel-item__place')].map(n => n.textContent))
      .toEqual([' (Bermuda)', ' (Cayman Islands)'])
  })

  it('refetches the SAME node when refreshKey bumps (enrichment landed)', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'Sparse Co') } as Awaited<ReturnType<typeof getFullProfile>>)
    const node = entityNode('e1', 'Sparse Co')
    const { rerender } = render(<NodePanel node={node} refreshKey={0} />)
    await screen.findByText('Sparse Co')

    // A scrape enriched the company → App bumps refreshKey; the panel must refetch in place.
    mockProfile.mockResolvedValue({ data: profile('e1', 'Enriched Co') } as Awaited<ReturnType<typeof getFullProfile>>)
    rerender(<NodePanel node={node} refreshKey={1} />)

    // Silent refresh: no spinner flash, the previous content stays until the new data lands.
    expect(document.querySelector('.panel-spinner')).toBeNull()
    expect(await screen.findByText('Enriched Co')).toBeInTheDocument()
    expect(mockProfile).toHaveBeenCalledTimes(2)
  })

  it('has its title for a screen reader while it loads, and when nothing came', async () => {
    let fail!: () => void
    mockProfile.mockReturnValue(new Promise((_, reject) => { fail = () => reject(new Error('down')) }) as never)
    render(<NodePanel node={entityNode('e1', 'Slow Co')} refreshKey={0} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Slow Co' })).toBeInTheDocument()
    await act(async () => fail())
    expect(document.querySelector('.panel-spinner')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Slow Co' })).toBeInTheDocument()
  })

  it('does not refetch when neither node nor refreshKey changes', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'Acme Corp') } as Awaited<ReturnType<typeof getFullProfile>>)
    const node = entityNode('e1', 'Acme Corp')
    const { rerender } = render(<NodePanel node={node} refreshKey={3} />)
    await screen.findByText('Acme Corp')

    rerender(<NodePanel node={node} refreshKey={3} />)   // unrelated re-render
    await waitFor(() => expect(mockProfile).toHaveBeenCalledTimes(1))
  })

  it('fetches the new profile when a different node is selected', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'First Co') } as Awaited<ReturnType<typeof getFullProfile>>)
    const { rerender } = render(<NodePanel node={entityNode('e1', 'First Co')} refreshKey={0} />)
    await screen.findByText('First Co')

    mockProfile.mockResolvedValue({ data: profile('e2', 'Second Co') } as Awaited<ReturnType<typeof getFullProfile>>)
    rerender(<NodePanel node={entityNode('e2', 'Second Co')} refreshKey={0} />)

    expect(await screen.findByText('Second Co')).toBeInTheDocument()
    expect(mockProfile).toHaveBeenCalledWith('e2', null)
  })
})

// The profile used to carry a `headquarters` Location node, preferred over these
// fields with them as a fallback. The node is gone and the entity's own values
// are the only path, so they had better actually render.

describe('NodePanel HQ from the entity itself', () => {
  const withHq = (over: Partial<Entity>): FullProfile => ({
    entity: { id: 'e1', name: 'Acme Corp', type: 'company', ...over } as Entity,
    owners: [], subsidiaries: [], executives: [],
  })

  const show = async (over: Partial<Entity>) => {
    mockProfile.mockResolvedValue({ data: withHq(over) } as Awaited<ReturnType<typeof getFullProfile>>)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')
  }

  it('shows the city and country from the entity', async () => {
    await show({ hq_city: 'Vienna', hq_country: 'AT' })
    expect(screen.getByText(/Vienna/)).toBeInTheDocument()
  })

  it('shows the full address from hq_address', async () => {
    await show({ hq_city: 'Vienna', hq_country: 'AT', hq_address: '1 Ringstrasse, 1010 Vienna, AT' })
    expect(screen.getByText('1 Ringstrasse, 1010 Vienna, AT')).toBeInTheDocument()
  })

  it('renders without an address at all', async () => {
    // Most entities have no HQ recorded; the panel must not break on it.
    await show({})
    expect(screen.getByText('Acme Corp')).toBeInTheDocument()
  })
})

// ── Type markers in the relationship lists ────────────────────────────────────
//
// The graph tells a fund from a holding from a person by colour; the panel's
// lists used to render every row as a bare name. These pin the marker's colour
// against the shared palette, and its shape — round for a person — which is what
// carries the distinction for anyone who cannot separate the person-green from
// the government-red.

describe('what a company takes in a year', () => {
  const shown = async (facts: Record<string, unknown>) => {
    const p = profile('co', 'Sample Works')
    mockProfile.mockResolvedValue({ data: { ...p, entity: { ...p.entity, founded: 1969, ...facts } } } as never)
    const { container } = render(<NodePanel node={entityNode('co', 'Sample Works')} refreshKey={0} />)
    await screen.findByText('1969')
    return [...container.querySelectorAll('.meta-row')].map(row => row.textContent).filter(line => /^(Rev|Emp)/.test(line!))
  }

  it('stands in its own currency, with its year (backend findings item 477)', async () => {
    expect(await shown({ revenue: 333605900000000, revenue_currency: 'KRW', revenue_as_of: 2025, employees: 262647, employees_as_of: 2024 }))
      .toEqual(['Revenue₩333.6T (2025)', 'Employees262,647 (2024)'])
  })

  it('is left out where the currency is not known', async () => {
    expect(await shown({ revenue: 333605900000000, employees: 12 })).toEqual(['Employees12'])
  })
})

describe('NodePanel type markers', () => {
  const withOwners = (owners: unknown[]): FullProfile => ({
    entity: { id: 'e1', name: 'Acme Corp', type: 'company' } as Entity,
    owners: owners as never, subsidiaries: [], executives: [],
  })

  const show = async (owners: unknown[]) => {
    mockProfile.mockResolvedValue({ data: withOwners(owners) } as Awaited<ReturnType<typeof getFullProfile>>)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')
  }

  const owner = (o: Record<string, unknown>) => ({ owner: o, relationship: {} })

  it('marks a person row with the person colour, round', async () => {
    await show([owner({ id: 'p1', full_name: 'Satya Nadella' })])
    const marker = screen.getByTestId('type-marker')
    // the token's name, not its value: the marker follows the stylesheet
    expect(marker.getAttribute('style')).toContain('background: var(--entity-person)')
    expect(marker.className).toContain('rel-item__marker--person')
  })

  it('marks a company row with the company colour, not round', async () => {
    await show([owner({ id: 'c1', name: 'BlackRock Inc', type: 'company' })])
    const marker = screen.getByTestId('type-marker')
    expect(marker.getAttribute('style')).toContain('background: var(--entity-company)')
    expect(marker.className).not.toContain('rel-item__marker--person')
  })

  it('colours a fund distinctly', async () => {
    // The type class ScraperPanel and MapPanel used to miss entirely — their
    // three-entry palettes rendered anything beyond company/brand/holding grey.
    await show([owner({ id: 'f1', name: 'Norges Bank', type: 'fund' })])
    expect(screen.getByTestId('type-marker').getAttribute('style')).toContain('background: var(--entity-fund)')
  })

  it('gives each marker a readable label, not colour alone', async () => {
    await show([owner({ id: 'f1', name: 'Norges Bank', type: 'fund' })])
    expect(screen.getByTestId('type-marker')).toHaveAttribute('title', 'Fund')
  })

  it('distinguishes a person from a company in the same list', async () => {
    await show([
      owner({ id: 'p1', full_name: 'Satya Nadella' }),
      owner({ id: 'c1', name: 'BlackRock Inc', type: 'company' }),
    ])
    const markers = screen.getAllByTestId('type-marker')
    expect(markers).toHaveLength(2)
    expect(markers[0].className).not.toBe(markers[1].className)
  })
})

// ── Long subsidiary lists ─────────────────────────────────────────────────────
//
// Barclays has 118 subsidiaries and Unilever 112 in the test subset alone, all
// rendered as one flat unlabelled list with no count. Grouping by the structural
// relationship the data records makes them readable; the count comes from the
// server because the section is capped and an array length is a lower bound.

describe('NodePanel subsidiary grouping', () => {
  const sub = (id: string, doi?: string) => ({
    entity: { id, name: `Sub ${id}`, type: 'company' },
    relationship: doi ? { direct_or_indirect: doi } : {},
  })

  const show = async (subsidiaries: unknown[], counts?: Record<string, number>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Acme Corp', type: 'company' } as Entity,
      owners: [], executives: [], subsidiaries, ...(counts ? { counts } : {}),
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')
  }

  const many = (n: number, doi: string) =>
    Array.from({ length: n }, (_, i) => sub(`${doi}${i}`, doi))

  it('shows the true count from the server, not the number of rows', async () => {
    // The list is capped; the count must survive that.
    await show(many(3, 'direct'), { subsidiaries: 118 })
    expect(screen.getByText('118')).toBeInTheDocument()
  })

  it('says so when the server cut the list', async () => {
    // News Corp showed 200 of 300 subsidiaries with nothing to tell a reader
    // the rest existed.
    await show(many(3, 'direct'), { subsidiaries: 118 })
    expect(screen.getByRole('note')).toHaveTextContent('Showing 3 of 118 — the list is capped')
  })

  it('says nothing when every row is there', async () => {
    await show(many(3, 'direct'), { subsidiaries: 3 })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('sets the indirect holdings apart and leaves the rest unlabelled', async () => {
    // A subsidiary listed under a company is a holding of that company; only
    // "held indirectly" says something the list does not already say.
    await show([...many(10, 'direct'), ...many(10, 'indirect')])
    expect(screen.getByText(/Held indirectly/i)).toBeInTheDocument()
    expect(screen.queryByText(/Direct holdings/i)).toBeNull()
  })

  it('shows the direct holdings immediately, without expanding anything', async () => {
    await show([...many(10, 'direct'), ...many(10, 'indirect')])
    expect(screen.getByText('Sub direct0')).toBeInTheDocument()   // in the main list
    expect(screen.queryByText('Sub indirect0')).toBeNull()        // behind the heading
  })

  it('expands the indirect group on request', async () => {
    await show([...many(10, 'direct'), ...many(10, 'indirect')])
    await userEvent.click(screen.getByText(/Held indirectly/i))
    expect(screen.getByText('Sub indirect0')).toBeInTheDocument()
  })

  it('leaves a short list flat', async () => {
    // Two subsidiaries do not need a heading.
    await show([sub('a', 'direct'), sub('b', 'indirect')])
    expect(screen.queryByText(/Held indirectly/i)).toBeNull()
    expect(screen.getByText('Sub a')).toBeInTheDocument()
    expect(screen.getByText('Sub b')).toBeInTheDocument()
  })

  it('leaves a long list with nothing indirect flat', async () => {
    await show(many(20, 'direct'))
    expect(screen.queryByText(/Held indirectly/i)).toBeNull()
    expect(screen.getByText('Sub direct0')).toBeInTheDocument()
  })

  it('leaves a wholly indirect list flat rather than retitling the section', async () => {
    // With nothing left outside it, the heading would just rename "Subsidiaries"
    // — and hide every row behind a collapsed group.
    await show(many(20, 'indirect'))
    expect(screen.queryByText(/Held indirectly/i)).toBeNull()
    expect(screen.getByText('Sub indirect0')).toBeInTheDocument()
  })

  it('keeps relationships the source never stated visible in the main list', async () => {
    // Wikidata and SEC never record the distinction. They belong in the list,
    // where nothing claims they are direct — a "Direct holdings" heading above
    // them would have.
    await show([...many(10, 'direct'), sub('u1'), sub('u2'), ...many(3, 'indirect')])
    expect(screen.getByText('Sub u1')).toBeInTheDocument()
    expect(screen.getByText('Sub u2')).toBeInTheDocument()
  })
})

describe('where a company is registered', () => {
  const withEntity = async (extra: Partial<Entity>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Acme Corp', type: 'company', ...extra } as Entity,
      owners: [], subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')
  }

  it('names the subdivision a company is registered in', async () => {
    // The country row says "United States", which is true of 47 companies here
    // and interesting about none of them. Delaware is the fact.
    await withEntity({ country: 'US', jurisdiction_code: 'US-DE' })
    expect(screen.getByText('Registered in')).toBeInTheDocument()
    expect(screen.getByText('Delaware')).toBeInTheDocument()
  })

  it('says nothing when the source stated no subdivision', async () => {
    // Sparse by nature — about 1% of GLEIF records carry one. An empty or
    // "unknown" row on every other company would be noise.
    await withEntity({ country: 'GB' })
    expect(screen.queryByText('Registered in')).toBeNull()
  })

  it('ignores a value that is not a subdivision code', async () => {
    await withEntity({ country: 'US', jurisdiction_code: 'US' })
    expect(screen.queryByText('Registered in')).toBeNull()
  })
})

describe('a person whose sources were refreshed', () => {
  // The app counts refreshKey up for a person too; their panel was not told, and showed the answer
  // from before until it was opened anew (backend findings item 420).
  const answer = (role: string, extra: Record<string, unknown> = {}) => ({ data: {
    person: { id: 'p1', full_name: 'A B', ...extra }, holdings: [],
    positions: [{ role: { role }, entity: { id: 'co', name: 'Acme Corp', type: 'company' } }] } }) as never
  const node = { id: 'p1', label: 'A B', nodeType: 'person' as const, raw: { id: 'p1', full_name: 'A B' } as never }

  it('is asked for again, and what is shown stays until the answer is there', async () => {
    vi.mocked(getPersonProfile).mockReset().mockResolvedValue(answer('Director'))
    vi.mocked(getPersonSources).mockReset().mockResolvedValue({ data: [] } as never)
    const { rerender } = render(<NodePanel node={node} refreshKey={0} />)
    expect(await screen.findByText('Director')).toBeInTheDocument()

    let arrive!: () => void
    vi.mocked(getPersonProfile).mockReturnValue(new Promise(r => { arrive = () => r(answer('Chairman', { description: 'Chairs Acme' })) }) as never)
    rerender(<NodePanel node={node} refreshKey={1} />)
    expect(screen.getByText('Director')).toBeInTheDocument()
    await act(async () => arrive())
    expect(screen.getByText('Chairman')).toBeInTheDocument()
    expect(screen.getByText('Chairs Acme')).toBeInTheDocument()        // the record itself, too
    expect(screen.queryByText('Director')).toBeNull()
    expect(getPersonSources).toHaveBeenCalledTimes(2)
  })

  it('keeps what it has when the second answer does not come', async () => {
    vi.mocked(getPersonProfile).mockReset().mockResolvedValueOnce(answer('Director')).mockRejectedValueOnce(new Error('down'))
    vi.mocked(getPersonSources).mockReset().mockResolvedValue({ data: [] } as never)
    const { rerender } = render(<NodePanel node={node} refreshKey={0} />)
    await screen.findByText('Director')
    rerender(<NodePanel node={node} refreshKey={1} />)
    await waitFor(() => expect(getPersonProfile).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(screen.getByText('Director')).toBeInTheDocument()
  })
})

it('the next company starts on its overview, whatever was open on the one before', async () => {
  mockProfile.mockImplementation((id: string) => Promise.resolve({ data: profile(id, id === 'a' ? 'Acme Corp' : 'Beta Ltd') }) as never)
  const { rerender } = render(<NodePanel node={entityNode('a', 'Acme Corp')} refreshKey={0} />)
  await screen.findByText('Acme Corp')
  await userEvent.click(screen.getByRole('button', { name: /timeline/i }))
  rerender(<NodePanel node={entityNode('b', 'Beta Ltd')} refreshKey={0} />)
  await screen.findByText('Beta Ltd')
  expect(screen.getByRole('button', { name: /overview/i }).className).toContain('panel-tab--active')
})

describe('an answer that does not come', () => {
  // A company's panel stayed blank, a person's showed the name alone, and nothing said why
  // (backend findings item 448).
  const SAID = 'This could not be loaded.'
  const down = () => Promise.reject(new Error('down')) as never
  const owned = (id: string, pct: number) => ({ data: { ...profile(id, 'Acme Corp'), subsidiaries: [
    { entity: { id: 'sub', name: 'Sub One', type: 'company' } as Entity, relationship: { stake_percent: pct } }] } }) as never
  const person = { id: 'p1', label: 'A B', nodeType: 'person' as const, raw: { id: 'p1', full_name: 'A B' } as never }
  const held = (pct: number) => ({ data: { person: { id: 'p1', full_name: 'A B' }, positions: [], holdings: [
    { entity: { id: 'co', name: 'Acme Corp', type: 'company' }, relationship: { stake_percent: pct } }] } }) as never
  const tryAgain = () => userEvent.click(screen.getByRole('button', { name: 'Try again' }))

  it('is said under the company\u2019s name, and asked for once more when told to', async () => {
    mockProfile.mockImplementationOnce(down).mockResolvedValue(owned('co', 60))
    render(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(SAID)
    expect(screen.getByRole('heading', { level: 1, name: 'Acme Corp' })).not.toHaveClass('visually-hidden')
    await tryAgain()
    expect(await screen.findByText('Sub One')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not leave the graph\u2019s boxes dead: a picked one opens its own panel', async () => {
    mockProfile.mockImplementation(down)
    const onPickMiss = vi.fn()
    const { rerender } = render(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} onPickMiss={onPickMiss} />)
    await screen.findByRole('alert')
    rerender(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} onPickMiss={onPickMiss} graphPickId="other" />)
    expect(onPickMiss).toHaveBeenCalledWith('other')
  })

  it('leaves no numbers of another day or reading under the one chosen', async () => {
    mockProfile.mockResolvedValueOnce(owned('co', 60)).mockImplementation(down)
    const { rerender } = render(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Sub One')
    rerender(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} stakeView="voting" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(SAID)
    expect(screen.queryByText('Sub One')).toBeNull()

    mockProfile.mockResolvedValueOnce(owned('co', 60))
    await tryAgain()
    await screen.findByText('Sub One')
    rerender(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} stakeView="voting" asOf="2019-12-31" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(SAID)
    expect(screen.queryByText('Sub One')).toBeNull()
  })

  it('leaves the timeline standing when the year chosen in it gets no answer', async () => {
    mockProfile.mockResolvedValueOnce(owned('co', 60)).mockImplementation(down)
    const { rerender } = render(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Sub One')
    await userEvent.click(screen.getByRole('button', { name: /timeline/i }))
    rerender(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} asOf="2019-12-31" />)
    await waitFor(() => expect(mockProfile).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(screen.getByRole('button', { name: /timeline/i }).className).toContain('panel-tab--active')
    expect(screen.getByRole('heading', { level: 1, name: 'Acme Corp' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /overview/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(SAID)
  })

  it('changes nothing when only a second look at the same numbers was meant', async () => {
    mockProfile.mockResolvedValueOnce(owned('co', 60)).mockImplementation(down)
    const { rerender } = render(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Sub One')
    rerender(<NodePanel node={entityNode('co', 'Acme Corp')} refreshKey={1} />)
    await waitFor(() => expect(mockProfile).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(screen.getByText('Sub One')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('is said for a person too, beside what the graph knows of them', async () => {
    vi.mocked(getPersonSources).mockReset().mockResolvedValue({ data: [] } as never)
    vi.mocked(getPersonProfile).mockReset().mockImplementationOnce(down).mockResolvedValue(held(12))
    render(<NodePanel node={person} refreshKey={0} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(SAID)
    expect(screen.getByRole('heading', { level: 1, name: 'A B' })).toBeInTheDocument()
    await tryAgain()
    expect(await screen.findByText('Acme Corp')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('leaves no ownership of a person under "voting power"', async () => {
    vi.mocked(getPersonSources).mockReset().mockResolvedValue({ data: [] } as never)
    vi.mocked(getPersonProfile).mockReset().mockResolvedValueOnce(held(12)).mockImplementation(down)
    const { rerender } = render(<NodePanel node={person} refreshKey={0} />)
    await screen.findByText('Acme Corp')
    rerender(<NodePanel node={person} refreshKey={0} stakeView="voting" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(SAID)
    expect(screen.queryByText('Acme Corp')).toBeNull()
  })
})

describe('a person: age while living, dates once dead', () => {
  const person = (extra: Record<string, unknown>) => ({
    id: 'p1', first_name: 'A', last_name: 'B', full_name: 'A B', ...extra,
  })

  const show = async (extra: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {} } as never)
    vi.mocked(getPersonProfile).mockResolvedValue({ data: { person: person(extra), positions: [], holdings: [] } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
    render(<NodePanel node={{ id: 'p1', label: 'A B', nodeType: 'person',
                              raw: person(extra) as never }} refreshKey={0} />)
    await screen.findByText('A B')
  }

  const text = () => document.querySelector('.panel-meta')?.textContent ?? ''

  it('shows a living person an age and no date at all', async () => {
    // The point of the change: the date is still stored and still returned by the
    // API, but it is not what the panel puts in front of a reader.
    await show({ birth_date: '1971-07-14' })
    expect(text()).toMatch(/Age/)
    expect(text()).toMatch(/\d+ years/)
    expect(text()).not.toMatch(/1971/)
  })

  it('shows a deceased person both dates and no age', async () => {
    // Their dates bound the period in which they could have held control, which
    // is what an ownership record is read for. An age cannot answer that.
    await show({ birth_date: '1917-08-04', death_date: '2015-05-31' })
    expect(text()).toMatch(/Born/)
    expect(text()).toMatch(/1917/)
    expect(text()).toMatch(/2015/)
    expect(text()).not.toMatch(/Age/)
  })

  it('works from a month and year, which is all Companies House publishes', async () => {
    await show({ birth_date: '1951-08' })
    expect(text()).toMatch(/\d+ years/)
    expect(text()).not.toMatch(/1951/)
  })

  it('shows neither row when there is no birth date', async () => {
    await show({ nationalities: ['AT'] })
    expect(text()).not.toMatch(/Age/)
    expect(text()).not.toMatch(/Born/)
  })
})

describe('the \u22ee beside the name', () => {
  const openEntity = async (over: Record<string, unknown> = {}) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Acme Corp', type: 'company' } as Entity,
      owners: [], subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} {...over} />)
    await screen.findByText('Acme Corp')
  }

  it('offers share and report', async () => {
    await openEntity({ onShare: vi.fn() })
    await userEvent.click(screen.getByRole('button', { name: /Actions/i }))
    expect(screen.getByText('Share')).toBeInTheDocument()
    expect(screen.getByText('Report')).toBeInTheDocument()
  })

  it('shares through the handler App gave it', async () => {
    const onShare = vi.fn()
    await openEntity({ onShare })
    await userEvent.click(screen.getByRole('button', { name: /Actions/i }))
    await userEvent.click(screen.getByText('Share'))
    expect(onShare).toHaveBeenCalledTimes(1)
  })

  it('omits share when there is no handler, rather than showing a dead item', async () => {
    await openEntity()
    await userEvent.click(screen.getByRole('button', { name: /Actions/i }))
    expect(screen.queryByText('Share')).toBeNull()
    expect(screen.getByText('Report')).toBeInTheDocument()
  })

  it('opens the report dialog', async () => {
    await openEntity({ onShare: vi.fn() })
    await userEvent.click(screen.getByRole('button', { name: /Actions/i }))
    await userEvent.click(screen.getByText('Report'))
    expect(await screen.findByText('Report a problem')).toBeInTheDocument()
    // …and it is about this company: the subtitle names it.
    expect(screen.getByText(/Tell us what looks wrong about Acme Corp/)).toBeInTheDocument()
  })
})

describe('a relationship row', () => {
  const withSubsidiary = async (sourceUrl?: string | null,
                                source?: { id: string; name: string } | null) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Acme Corp', type: 'company' } as Entity,
      owners: [], executives: [],
      subsidiaries: [{
        entity: { id: 'e2', name: 'Beta Ltd', type: 'company' } as Entity,
        relationship: { ownership_type: 'full', stake_percent: 100, source_url: sourceUrl,
                        source_id: source?.id } as never,
      }],
    } } as never)
    mockSources.mockResolvedValue({ data: source ? [{ ...source, credibility_score: 98,
                                                      type: 'official' }] : [] } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    return await screen.findByText('Beta Ltd')
  }

  const rowOf = (el: HTMLElement) => el.closest('.rel-row') as HTMLElement

  it('opens a menu on right-click', async () => {
    const row = rowOf(await withSubsidiary('https://search.gleif.org/#/record/X'))
    fireEvent.contextMenu(row)
    expect(screen.getByText(/Report relationship/i)).toBeInTheDocument()
    expect(screen.getByText('search.gleif.org')).toBeInTheDocument()
  })

  it('a report opened from the row stands beside it: a right click in the note is the browser\'s own', async () => {
    // the row turns a right click and a long press into its menu; the note needs them to paste
    const row = rowOf(await withSubsidiary(null))
    fireEvent.contextMenu(row)
    await userEvent.click(screen.getByRole('menuitem', { name: /Report relationship/i }))
    expect(fireEvent.contextMenu(screen.getByLabelText('Details (optional)'))).toBe(true)     // not prevented
    expect(screen.queryByRole('menuitem')).toBeNull()
    expect(fireEvent.contextMenu(row)).toBe(false)
  })

  it('offers no source when the relationship has none', async () => {
    // Omitted rather than disabled: a dead item invites a click that does nothing.
    const row = rowOf(await withSubsidiary(null))
    fireEvent.contextMenu(row)
    expect(screen.getByText(/Report relationship/i)).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /gleif|sec\.gov|View source/i })).toBeNull()
  })

  it('opens that relationship\'s record, not the company\'s', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const row = rowOf(await withSubsidiary('https://www.sec.gov/Archives/edgar/data/1/x-index.htm'))
    fireEvent.contextMenu(row)
    await userEvent.click(screen.getByText('sec.gov'))
    expect(open).toHaveBeenCalledWith(
      'https://www.sec.gov/Archives/edgar/data/1/x-index.htm', '_blank', 'noopener,noreferrer')
    open.mockRestore()
  })

  describe('what the menu says, and in what order', () => {
    it('names the source that asserted the relationship', async () => {
      const row = rowOf(await withSubsidiary('https://www.sec.gov/x.htm',
                                             { id: 'src-1', name: 'SEC EDGAR' }))
      fireEvent.contextMenu(row)
      expect(screen.getByText('SEC EDGAR')).toBeInTheDocument()
    })

    it('reads source, then link, then report', async () => {
      // The order you would read it in: where did this come from, let me see it,
      // this is wrong.
      const row = rowOf(await withSubsidiary('https://www.sec.gov/x.htm',
                                             { id: 'src-1', name: 'SEC EDGAR' }))
      fireEvent.contextMenu(row)
      const menu = document.querySelector('.action-menu__list') as HTMLElement
      const lines = (menu.textContent ?? '')
      expect(lines.indexOf('SEC EDGAR')).toBeLessThan(lines.indexOf('sec.gov'))
      expect(lines.indexOf('sec.gov')).toBeLessThan(lines.indexOf('Report'))
    })

    it('does not make the source name clickable', async () => {
      // It is context, not an action. A name that looks like a button and does
      // nothing is worse than a caption.
      const row = rowOf(await withSubsidiary('https://www.sec.gov/x.htm',
                                             { id: 'src-1', name: 'SEC EDGAR' }))
      fireEvent.contextMenu(row)
      expect(screen.queryByRole('menuitem', { name: 'SEC EDGAR' })).toBeNull()
      expect(document.querySelector('.action-menu__header')?.textContent).toBe('SEC EDGAR')
    })

    it('still shows the link when the source is not named', async () => {
      // An edge can cite a URL from a source the node list does not carry.
      const row = rowOf(await withSubsidiary('https://www.sec.gov/x.htm'))
      fireEvent.contextMenu(row)
      expect(document.querySelector('.action-menu__header')).toBeNull()
      expect(screen.getByText('sec.gov')).toBeInTheDocument()
    })

    it('names the source on an owner row as well as a subsidiary one', async () => {
      // Seven call sites pass this through by hand. Testing one of them proves
      // the menu works, not that the wiring is there — the owners row is the one
      // the bug was reported against.
      mockProfile.mockResolvedValue({ data: {
        entity: { id: 'e1', name: 'Alphabet Inc.', type: 'company' } as Entity,
        subsidiaries: [], executives: [],
        owners: [{
          owner: { id: 'p1', full_name: 'Larry Page' },
          relationship: { stake_percent: 6.12, ownership_type: 'minority',
                          source_url: 'https://www.wikidata.org/wiki/Q20800404',
                          source_id: 'src-w' },
        }],
      } } as never)
      mockSources.mockResolvedValue({ data: [{ id: 'src-w', name: 'Wikidata',
                                               credibility_score: 80, type: 'community' }] } as never)
      render(<NodePanel node={entityNode('e1', 'Alphabet Inc.')} refreshKey={0} />)
      const row = rowOf(await screen.findByText('Larry Page'))
      fireEvent.contextMenu(row)

      expect(document.querySelector('.action-menu__header')?.textContent).toBe('Wikidata')
      expect(screen.getByText('wikidata.org')).toBeInTheDocument()
    })

    it('names the source even when there is no record to open', async () => {
      const row = rowOf(await withSubsidiary(null, { id: 'src-1', name: 'Wikidata' }))
      fireEvent.contextMenu(row)
      expect(screen.getByText('Wikidata')).toBeInTheDocument()
      expect(screen.getByText(/Report relationship/i)).toBeInTheDocument()
    })
  })

  it('has no flag icon any more', async () => {
    const row = rowOf(await withSubsidiary('https://x.test/1'))
    expect(row.querySelector('.edge-report-btn')).toBeNull()
  })
})

/**
 * Refresh from sources, on a PERSON.
 *
 * People can be scraped now — their roles and holdings come from Wikidata's
 * reverse links — so the person panel needs the control the company panel always
 * had. It was missing because until recently there was nothing behind it.
 */
describe('refreshing a person', () => {
  const personNode: NodeData = {
    id: 'p1', label: 'Larry Page', nodeType: 'person',
    raw: { id: 'p1', full_name: 'Larry Page' } as never,
  }

  beforeEach(() => {
    vi.mocked(getPersonProfile).mockResolvedValue(
      { data: { person: { id: 'p1', full_name: 'Larry Page' }, positions: [], holdings: [] } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
  })

  it('offers the refresh button when the caller can scrape', async () => {
    const onReScrape = vi.fn()
    render(<NodePanel node={personNode} onReScrape={onReScrape} />)

    await userEvent.click(await screen.findByRole('button', { name: /refresh/i }))
    expect(onReScrape).toHaveBeenCalledWith(personNode)
  })

  it('reports a refresh in flight for THIS node and refuses a second click', async () => {
    const onReScrape = vi.fn()
    render(<NodePanel node={personNode} onReScrape={onReScrape} refreshingId="p1" />)
    const btn = await screen.findByRole('button', { name: 'Refreshing…' })
    expect(btn).toBeDisabled()
    expect(btn).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(btn)
    expect(onReScrape).not.toHaveBeenCalled()
  })

  it('stays available while some OTHER node is refreshing', async () => {
    render(<NodePanel node={personNode} onReScrape={vi.fn()} refreshingId="e-elsewhere" />)
    expect(await screen.findByRole('button', { name: /Refresh from sources/ })).toBeEnabled()
  })

  it('stays visible for a reader who may not refresh, muted, with the reason, and hands the click to the app', async () => {
    const onReScrape = vi.fn()
    render(<NodePanel node={personNode} onReScrape={onReScrape} canReScrape={false} />)
    const btn = await screen.findByRole('button', { name: /Refresh from sources/ })
    expect(btn).toBeEnabled()                                   // not disabled: the click opens the sign-in
    expect(btn.getAttribute('aria-disabled')).toBe('true')
    expect(btn.className).toContain('panel-rescrape__btn--locked')
    expect(screen.getByText(/Sign in with a verified account to refresh/)).toBeInTheDocument()
    await userEvent.click(btn)
    expect(onReScrape).toHaveBeenCalledWith(personNode)
  })

  it('says nothing about signing in when the reader may refresh', async () => {
    render(<NodePanel node={personNode} onReScrape={vi.fn()} canReScrape />)
    const btn = await screen.findByRole('button', { name: /Refresh from sources/ })
    expect(btn.getAttribute('aria-disabled')).toBeNull()
    expect(screen.queryByText(/Sign in with a verified account/)).toBeNull()
  })

  it('the person meta offers a QUOTED Google search', async () => {
    const { container } = render(<NodePanel node={personNode} />)
    await screen.findAllByText('Larry Page')
    const a = container.querySelector('.panel-meta .meta-value--link') as HTMLAnchorElement
    expect(a?.getAttribute('href')).toBe('https://www.google.com/search?q=%22Larry%20Page%22')
  })

  it('offers nothing when the caller cannot scrape', async () => {
    render(<NodePanel node={personNode} />)
    await screen.findByText('Larry Page')
    expect(screen.queryByRole('button', { name: /refresh/i })).toBeNull()
  })
})

/**
 * The timeline tab on a person.
 *
 * Gated deliberately: about half the people in the graph have no dated position
 * at all, and a tab that always opens onto "no date recorded" is worse than no
 * tab. What decides is the data, not the node type.
 */
describe('the person timeline tab', () => {
  const personNode: NodeData = {
    id: 'p1', label: 'Steve Jobs', nodeType: 'person',
    raw: { id: 'p1', full_name: 'Steve Jobs' } as never,
  }

  const withPositions = (positions: unknown[]) => {
    vi.mocked(getPersonProfile).mockResolvedValue(
      { data: { person: { id: 'p1', full_name: 'Steve Jobs' }, positions, holdings: [] } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
  }

  it('appears when the person has a dated position', async () => {
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    render(<NodePanel node={personNode} />)
    expect(await screen.findByRole('button', { name: /timeline/i })).toBeInTheDocument()
  })

  it('stays away when nothing is dated', async () => {
    withPositions([{ entity: { id: 'e1', name: 'Google' }, role: { role: 'Founder' } }])
    render(<NodePanel node={personNode} />)
    await screen.findByText('Google')                 // the overview rendered
    expect(screen.queryByRole('button', { name: /timeline/i })).toBeNull()
  })

  it('switches the body to the timeline', async () => {
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    render(<NodePanel node={personNode} />)
    await userEvent.click(await screen.findByRole('button', { name: /timeline/i }))
    expect(screen.getByText('1997')).toBeInTheDocument()
    expect(screen.getByText(/until 2011/i)).toBeInTheDocument()
  })

  it('starts the next person on the overview, as the next company does (backend findings item 414)', async () => {
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    const { rerender } = render(<NodePanel node={personNode} />)
    await userEvent.click(await screen.findByRole('button', { name: /timeline/i }))
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' }, role: { role: 'CEO', since: '2011-08-24' } }])
    rerender(<NodePanel node={{ id: 'p2', label: 'Tim Cook', nodeType: 'person',
                                raw: { id: 'p2', full_name: 'Tim Cook' } as never }} />)
    expect(await screen.findByRole('button', { name: /overview/i })).toHaveClass('panel-tab--active')
    expect(screen.getByRole('button', { name: /timeline/i })).not.toHaveClass('panel-tab--active')
  })

  it('swaps the whole body, the way a company panel does', async () => {
    // Tabs at the top and one view at a time. Leaving the bio above the timeline
    // made the person panel behave unlike every other panel in the app.
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    render(<NodePanel node={personNode} />)
    await userEvent.click(await screen.findByRole('button', { name: /timeline/i }))

    expect(screen.queryByText('Steve Jobs')).toBeNull()      // bio is not underneath
    expect(screen.getByText('1997')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /overview/i }))
    expect(screen.getByText('Steve Jobs')).toBeInTheDocument()
  })

  it('scrolls the panel back to the top when a tab is picked', async () => {
    // The bar is pinned, so a tab can be clicked deep in a long list; the
    // new view must then start at its top, not mid-way down.
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    const scrollTo = vi.fn()
    const { container } = render(<NodePanel node={personNode} />)
    await screen.findByRole('button', { name: /timeline/i })
    const body = container.querySelector('.node-panel__scroll') as HTMLElement
    body.scrollTo = scrollTo as unknown as typeof body.scrollTo
    await userEvent.click(screen.getByRole('button', { name: /timeline/i }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 })
  })

  it('the box of the timeline is a stop of the Tab key, named by its tab; that of the overview is none', async () => {
    // Nothing in a timeline can be pressed, so there would be no way down it without a mouse.
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    const { container } = render(<NodePanel node={personNode} />)
    const tab = await screen.findByRole('button', { name: /timeline/i })
    expect(tab).toHaveAttribute('aria-pressed', 'false')
    expect(container.querySelector('.node-panel__scroll')).not.toHaveAttribute('tabindex')
    await userEvent.click(tab)
    expect(tab).toHaveAttribute('aria-pressed', 'true')
    await userEvent.tab()
    expect(screen.getByRole('group', { name: 'Timeline' })).toHaveFocus()
    expect(screen.getByRole('group', { name: 'Timeline' })).toHaveClass('node-panel__scroll')
  })

  it('keeps the tab bar above the scrolling body, never inside it', async () => {
    // The bar used to be pinned inside the scrolling box, so the scrollbar ran
    // up behind it and rows slid into it. Now the body scrolls on its own.
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    const { container } = render(<NodePanel node={personNode} />)
    await screen.findByRole('button', { name: /timeline/i })
    expect(container.querySelector('.node-panel > .panel-tabs')).toBeTruthy()
    expect(container.querySelector('.node-panel__scroll .panel-tabs')).toBeNull()
    expect(container.querySelector('.node-panel__scroll .panel-body')).toBeTruthy()
  })

  it('puts the tab bar above the padded body, not inside it', async () => {
    // The company panel nests them this way, and the nesting is what produces
    // the spacing: inside `.panel-body` the bar is inset by that padding and
    // sits flush against the avatar beneath it.
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    const { container } = render(<NodePanel node={personNode} />)
    await screen.findByRole('button', { name: /timeline/i })

    const tabs = container.querySelector('.panel-tabs') as HTMLElement
    const body = container.querySelector('.panel-body') as HTMLElement
    expect(body.contains(tabs)).toBe(false)
    // the bar, then the scrolling box with the padded body first inside it
    expect(tabs.nextElementSibling!.classList.contains('node-panel__scroll')).toBe(true)
    expect(tabs.nextElementSibling!.firstElementChild).toBe(body)
  })

  it('nests them the same way on the timeline view', async () => {
    withPositions([{ entity: { id: 'e1', name: 'Apple Inc.' },
                     role: { role: 'CEO', since: '1997-09-01', until: '2011-08-23' } }])
    const { container } = render(<NodePanel node={personNode} />)
    await userEvent.click(await screen.findByRole('button', { name: /timeline/i }))

    const tabs = container.querySelector('.panel-tabs') as HTMLElement
    const body = container.querySelector('.panel-body') as HTMLElement
    expect(body.contains(tabs)).toBe(false)
    // the bar, then the scrolling box with the padded body first inside it
    expect(tabs.nextElementSibling!.classList.contains('node-panel__scroll')).toBe(true)
    expect(tabs.nextElementSibling!.firstElementChild).toBe(body)
  })
})

/**
 * A person's history reaches the panel now — the profile no longer drops roles
 * that have ended. The two views want different slices of it: the overview says
 * what somebody does, the timeline what they have done.
 */
describe('current positions versus the whole career', () => {
  const personNode: NodeData = {
    id: 'p1', label: 'Steve Jobs', nodeType: 'person',
    raw: { id: 'p1', full_name: 'Steve Jobs' } as never,
  }

  const jobs = () => {
    vi.mocked(getPersonProfile).mockResolvedValue({ data: {
      person: { id: 'p1', full_name: 'Steve Jobs' },
      positions: [
        { entity: { id: 'e1', name: 'Apple Inc.' },
          role: { role: 'Board Member', since: '1977-03-01', until: '1985-09-01' } },
        { entity: { id: 'e1', name: 'Apple Inc.' },
          role: { role: 'Board Member', since: '1997-01-01', until: '2011-10-05' } },
        { entity: { id: 'e2', name: 'NeXT' }, role: { role: 'Founder' } },
      ],
      holdings: [],
    } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
  }

  const section = (title: RegExp) =>
    screen.getByText(title).closest('.panel-section') as HTMLElement

  it('lists a current role under Positions', async () => {
    jobs()
    render(<NodePanel node={personNode} />)
    await screen.findByText('NeXT')
    expect(within(section(/^Positions$/)).getByText('NeXT')).toBeInTheDocument()
  })

  it('does not mix a finished role in with the current ones', async () => {
    // Undated and side by side, the two board spells looked like the duplicate
    // bug they are not.
    jobs()
    render(<NodePanel node={personNode} />)
    await screen.findByText('NeXT')
    expect(within(section(/^Positions$/)).queryByText('Apple Inc.')).toBeNull()
  })

  it('lists both finished spells under Former positions', async () => {
    jobs()
    render(<NodePanel node={personNode} />)
    await screen.findByText(/former positions/i)
    const former = section(/former positions/i)
    expect(within(former).getAllByText('Apple Inc.')).toHaveLength(2)
  })

  it('dates each finished spell, so the two are told apart', async () => {
    // Without the years they are two identical rows, which is exactly what the
    // duplicate-role bug looked like.
    jobs()
    render(<NodePanel node={personNode} />)
    const former = await screen.findByText(/former positions/i)
      .then(() => section(/former positions/i))
    expect(within(former).getByText(/1977\s*.\s*1985/)).toBeInTheDocument()
    expect(within(former).getByText(/1997\s*.\s*2011/)).toBeInTheDocument()
  })

  it('puts the most recent spell first', async () => {
    jobs()
    render(<NodePanel node={personNode} />)
    await screen.findByText(/former positions/i)
    const years = within(section(/former positions/i))
      .getAllByText(/\d{4}/).map(e => e.textContent)
    expect(years[0]).toMatch(/1997/)
  })

  it('shows no Former positions section when nothing has ended', async () => {
    vi.mocked(getPersonProfile).mockResolvedValue({ data: {
      person: { id: 'p1', full_name: 'Steve Jobs' },
      positions: [{ entity: { id: 'e2', name: 'NeXT' }, role: { role: 'Founder' } }],
      holdings: [],
    } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
    render(<NodePanel node={personNode} />)
    await screen.findByText('NeXT')
    expect(screen.queryByText(/former positions/i)).toBeNull()
  })

  it('states an end year alone when the start was never recorded', async () => {
    // Reverse lookups supply plenty of these. "– 2011" would read as a typo.
    vi.mocked(getPersonProfile).mockResolvedValue({ data: {
      person: { id: 'p1', full_name: 'Steve Jobs' },
      positions: [{ entity: { id: 'e1', name: 'Apple Inc.' },
                    role: { role: 'CEO', until: '2011-08-23' } }],
      holdings: [],
    } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
    render(<NodePanel node={personNode} />)
    expect(await screen.findByText(/until 2011/i)).toBeInTheDocument()
  })

  // Backend findings item 415: HubSpot's 8-K of December 2026 says that its CFO
  // leaves in February. Every list called the seat a former one from that day on.
  const bueker = () => {
    vi.mocked(getPersonProfile).mockResolvedValue({ data: {
      person: { id: 'p1', full_name: 'Kathryn Bueker' },
      positions: [
        { entity: { id: 'e1', name: 'HubSpot' }, role: { role: 'CFO', since: '2018-06-18', until: '2099-02-11' } },
        { entity: { id: 'e2', name: 'Wistia' }, role: { role: 'Board Member', since: '2019-01-01' } },
        { entity: { id: 'e3', name: 'Akamai' }, role: { role: 'CFO', since: '2010-01-01', until: '2012-05-01' } },
      ],
      holdings: [],
    } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
  }

  it('a seat whose end is announced stays a position, with the year it ends', async () => {
    bueker()
    render(<NodePanel node={personNode} />)
    await screen.findByText('HubSpot')
    const row = within(section(/^Positions$/)).getByText('HubSpot').closest('.rel-item') as HTMLElement
    const year = within(row).getByText('until 2099')
    expect(year).toHaveAttribute('title', 'Announced for a day ahead; it still applies until then.')
    // a seat without an end says nothing, and what is over stands with the former ones
    expect(within(section(/^Positions$/)).getByText('Wistia').closest('.rel-item')!.querySelector('.rel-item__year')).toBeNull()
    expect(within(section(/^Positions$/)).queryByText('Akamai')).toBeNull()
    const former = within(section(/former positions/i))
    expect(former.getByText('Akamai')).toBeInTheDocument()
    expect(former.queryByText('HubSpot')).toBeNull()
  })

  it('says of an end whether a language model read it, ahead or past, and of nothing else', async () => {
    const seat = (company: string, role: Record<string, unknown>) => ({ entity: { id: company, name: company }, role: { read_from: 'field', ...role } })
    vi.mocked(getPersonProfile).mockResolvedValue({ data: {
      person: { id: 'p1', full_name: 'Jane Roe' },
      positions: [
        seat('Ahead Co', { role: 'CFO', until: '2099-02-11', until_read_by_model: 'claude-opus-5-6' }),
        seat('Past Co', { role: 'CFO', since: '2010-01-01', until: '2012-05-01', until_read_by_model: 'claude-opus-5-6' }),
        seat('Rules Co', { role: 'CEO', since: '2013-01-01', until: '2015-05-01', until_read_by_model: null }),
      ],
      holdings: [],
    } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
    const { rerender } = render(<NodePanel node={personNode} />)
    const row = (name: string) => screen.getByText(name).closest('.rel-item') as HTMLElement
    await screen.findByText('Ahead Co')
    const last = (name: string) => row(name).lastElementChild as HTMLElement   // beside the end, not beside the name
    expect(last('Ahead Co')).toHaveClass('reading-badge--model')
    expect(last('Ahead Co').previousElementSibling).toHaveTextContent('until 2099')
    expect(last('Past Co')).toHaveTextContent('read by AI')
    expect(last('Past Co').title).toMatch(/the day on which somebody leaves a post/)
    expect(row('Rules Co').querySelector('.reading-badge')).toBeNull()
    rerender(<NodePanel node={personNode} asOf="2020-12-31" />)
    expect(row('Ahead Co').querySelector('.reading-badge')).toBeNull()
  })

  it('a past view says nothing of an end that came after its day', async () => {
    bueker()
    render(<NodePanel node={personNode} asOf="2020-12-31" />)
    const row = (await screen.findByText('HubSpot')).closest('.rel-item')!
    expect(row.querySelector('.rel-item__year')).toBeNull()
  })

  it('the timeline shows both spells on the same board', async () => {
    // The whole point: he joined in 1977, left in 1985, came back in 1997.
    jobs()
    render(<NodePanel node={personNode} />)
    await userEvent.click(await screen.findByRole('button', { name: /timeline/i }))

    expect(screen.getByText('1977')).toBeInTheDocument()
    expect(screen.getByText('1997')).toBeInTheDocument()
    expect(screen.getAllByText('Board Member')).toHaveLength(2)
  })
})

/**
 * Why a company reports no parent, on the panel.
 *
 * The one thing these guard above all: this is NOT a statement about owners.
 * GLEIF asks who consolidates the accounts; 53 of the 63 companies carrying a
 * reason on the dev graph also have shareholders listed, Apple with 37 of them.
 * A design that hid the section when owners existed, or that worded it as "no
 * owners", would be wrong for the large majority of the cases it exists for.
 *
 * It lives inside the collapsible "Details" section, beside the other GLEIF facts,
 * so every positive assertion here has to open that first — `CollapsibleSection`
 * unmounts its children rather than hiding them.
 */
describe('a voting group panel', () => {
  it('offers no refresh: the sources are asked by name, and a group name finds another company', async () => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'g1', name: 'Voting group · 8 parties', type: 'voting_group' } as Entity,
      owners: [], subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('g1', 'Voting group · 8 parties')} refreshKey={0} onReScrape={() => {}} />)
    await screen.findByText('Voting group · 8 parties', { selector: 'h1' })
    expect(screen.queryByText('Refresh from sources')).toBeNull()
  })

  it('a company still offers it', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'Acme Corp') } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} onReScrape={() => {}} />)
    await screen.findByText('Acme Corp')
    expect(screen.getByText('Refresh from sources')).toBeInTheDocument()
  })
})

describe('a company in a voting group', () => {
  it('lists the group under "Votes in" with what its bloc controls', async () => {
    // Berkshire is one of nine parties to DaVita's 13D group; the company
    // panel showed it nowhere until 2026-10-26.
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'brk', name: 'Berkshire Hathaway Inc.', type: 'company' } as Entity,
      owners: [], subsidiaries: [], executives: [],
      voting_groups: [{ group: { id: 'g1', name: 'Voting group · 9 parties', type: 'voting_group' } as Entity,
                        holds: [{ entity: { id: 'dva', name: 'DaVita Inc.', type: 'company' } as Entity,
                                  relationship: { voting_power_pct: 45 } as never }] }],
    } } as never)
    render(<NodePanel node={entityNode('brk', 'Berkshire Hathaway Inc.')} refreshKey={0} />)
    await screen.findByText('Berkshire Hathaway Inc.')
    const section = screen.getByText('Votes in').closest('.panel-section') as HTMLElement
    expect(within(section).getByText('Voting group · 9 parties')).toBeInTheDocument()
    expect(within(section).getByTestId('votes-in-controls')).toHaveTextContent('controls DaVita Inc., 45 % of the votes')
  })

  // Backend findings item 378: a group reports a percentage of ONE share class
  const tpg = (voting: { pct: number | null; basis: string | null }, kind?: string) => ({ data: {
    entity: { id: 'gpa', name: 'TPG GP A, LLC', type: 'company' } as Entity,
    owners: [], subsidiaries: [], executives: [],
    voting_groups: [{ group: { id: 'g1', name: 'Group · 3 parties', type: 'voting_group', kind } as Entity,
                      holds: [{ entity: { id: 'tpg', name: 'TPG Inc.', type: 'company' } as Entity,
                                relationship: { bloc_percent: 54, share_class: 'Class A Common Stock, $0.001 par value',
                                                voting_power_pct: voting.basis === 'stated' ? voting.pct : null,
                                                views: { ownership: { pct: null, basis: null, type: null },
                                                         voting: { ...voting, type: null } } } as never }] }],
  } } as never)

  it.each([
    ['the votes the company states for it', { pct: 93.7, basis: 'stated' }, undefined, 'controls TPG Inc., 93.7 % of the votes'],
    ['its part of the class where nobody states them', { pct: null, basis: null }, undefined, 'votes 54 % of Class A of TPG Inc. together'],
    ['its part of the only class, which is its votes', { pct: 54, basis: 'bloc' }, undefined, 'controls TPG Inc., 54 % of the votes'],
    ['a joint filing: what it reports, of the class it is of', { pct: 93.7, basis: 'stated' }, 'joint_filing', 'reports 54 % of Class A of TPG Inc. together'],
    ['a joint filing over the only class', { pct: 54, basis: 'bloc' }, 'joint_filing', 'reports 54 % of TPG Inc. together'],
  ])('says of its group %s', async (_, voting, kind, text) => {
    mockProfile.mockResolvedValue(tpg(voting, kind))
    render(<NodePanel node={entityNode('gpa', 'TPG GP A, LLC')} refreshKey={0} />)
    await screen.findByText('TPG GP A, LLC')
    expect(screen.getByTestId('votes-in-controls')).toHaveTextContent(text)
  })

  it('a company in no group has no such section', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'Acme Corp') } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')
    expect(screen.queryByText('Votes in')).toBeNull()
  })

  it('a joint filing is listed apart, not as a voting group (findings item 103)', async () => {
    // Berkshire, Buffett and its insurers file DaVita's 13D together: one
    // holder with its affiliates, no agreement over anyone else's votes
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'brk', name: 'Berkshire Hathaway Inc.', type: 'company' } as Entity,
      owners: [], subsidiaries: [], executives: [],
      voting_groups: [{ group: { id: 'g1', name: 'Joint filing · Berkshire Hathaway Inc. and 7 affiliates',
                                 type: 'voting_group', kind: 'joint_filing' } as Entity,
                        holds: [{ entity: { id: 'dva', name: 'DaVita Inc.', type: 'company' } as Entity,
                                  relationship: { voting_power_pct: 45 } as never }] }],
    } } as never)
    render(<NodePanel node={entityNode('brk', 'Berkshire Hathaway Inc.')} refreshKey={0} />)
    await screen.findByText('Berkshire Hathaway Inc.')
    expect(screen.queryByText('Votes in')).toBeNull()
    const section = screen.getByText('Files jointly in').closest('.panel-section') as HTMLElement
    expect(within(section).getByTestId('votes-in-controls')).toHaveTextContent('reports 45 % of DaVita Inc. together')
  })

  it("a joint filing's own panel says what it is", async () => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'g1', name: 'Joint filing · Berkshire Hathaway Inc. and 7 affiliates', type: 'voting_group',
                kind: 'joint_filing' } as Entity,
      owners: [], subsidiaries: [], executives: [],
      group_members: [{ party: { id: 'ni', name: 'National Indemnity Company', type: 'company' }, kind: 'entity' }],
    } } as never)
    render(<NodePanel node={entityNode('g1', 'Joint filing · Berkshire Hathaway Inc. and 7 affiliates')} refreshKey={0} />)
    await screen.findByText('Joint filing · Berkshire Hathaway Inc. and 7 affiliates', { selector: 'h1' })
    expect(screen.getByText('Joint filing')).toBeInTheDocument()
    expect(screen.getByText('Filed together by')).toBeInTheDocument()
    expect(screen.queryByText('Parties to the agreement')).toBeNull()
  })

  // findings item 339: a party a newer statement of the group no longer names
  const groupWith = async (kind: string | undefined, former_members: unknown[] | undefined) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'g1', name: 'Joint filing · Norman D. Schwartz and 1 affiliate', type: 'voting_group', kind } as Entity,
      owners: [], subsidiaries: [], executives: [],
      group_members: [{ party: { id: 'p2', full_name: 'Norman D. Schwartz' }, kind: 'person',
                        membership: { since: '2026-12-16', since_basis: 'newly_listed', until: null } }],
      former_members,
    } } as never)
    render(<NodePanel node={entityNode('g1', 'Joint filing · Norman D. Schwartz and 1 affiliate')} refreshKey={0} />)
    await screen.findByText('Joint filing · Norman D. Schwartz and 1 affiliate', { selector: 'h1' })
  }
  const ALICE = { party: { id: 'p1', full_name: 'Alice N. Schwartz' }, kind: 'person',
                  membership: { since: '2025-07-18', since_basis: 'oldest_statement', until: '2026-12-16' } }

  it('lists the former members with the year the filings stopped naming them', async () => {
    await groupWith('joint_filing', [ALICE])
    const section = screen.getByText('Formerly filed together by').closest('section, div')!.parentElement!
    expect(within(section).getByText('Alice N. Schwartz')).toBeInTheDocument()
    // the first day known is a lower bound: no start is stated
    expect(screen.getByTestId('former-member-years')).toHaveTextContent(/^until 2026$/)
    // … and she is not among the filers
    const filers = screen.getByText('Filed together by')
    expect(filers.compareDocumentPosition(screen.getByText('Alice N. Schwartz')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('states the start where an older statement proves the party joined', async () => {
    await groupWith('joint_filing', [{ ...ALICE, membership: { since: '2021-03-02', since_basis: 'newly_listed', until: '2026-12-16' } }])
    expect(screen.getByTestId('former-member-years')).toHaveTextContent('2021 \u2013 2026')
  })

  it('a voting pact names them as parties', async () => {
    await groupWith('voting_pact', [ALICE])
    expect(screen.getByText('Former parties to the agreement')).toBeInTheDocument()
    expect(screen.queryByText('Formerly filed together by')).toBeNull()
  })

  it('shows no such section for a group nobody left', async () => {
    await groupWith('joint_filing', [])
    expect(screen.queryByText('Formerly filed together by')).toBeNull()
    await groupWith('joint_filing', undefined)
    expect(screen.queryByText('Formerly filed together by')).toBeNull()
  })
})

describe('why a company reports no parent', () => {
  /** Render, then open Details — the statement lives inside it and
   *  `CollapsibleSection` unmounts its children rather than hiding them. */
  const withEntity = async (extra: Partial<Entity>, owners: unknown[] = []) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Acme Corp', type: 'company', ...extra } as Entity,
      owners, subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')
    const toggle = screen.queryByText(/^Details$/)
    if (toggle) await userEvent.click(toggle)
  }

  const owner = (name: string, pct: number) =>
    ({ owner: { id: name, name, type: 'company' }, relationship: { stake_percent: pct } })

  const detailsSection = () =>
    screen.getByText(/^Details$/).closest('.panel-section') as HTMLElement

  it('shows the reason even when the company has shareholders', async () => {
    // The Apple case, which is the majority case.
    await withEntity({ no_direct_parent_reason: 'NATURAL_PERSONS' },
                     [owner('Vanguard Group', 8.3), owner('BlackRock', 6.7)])
    expect(screen.getByText('Vanguard Group')).toBeInTheDocument()
    expect(screen.getByText('Parent company')).toBeInTheDocument()
    expect(screen.getByText(/controlled by natural persons/)).toBeInTheDocument()
  })

  it('a dissolved company shows its end: the Details rows and the mark after the name', async () => {
    await withEntity({ dissolved_on: '2023-03-15', company_status: 'Liquidation', incorporated_on: '1999-04-01' })
    expect(within(detailsSection()).getByText('Dissolved')).toBeInTheDocument()
    expect(within(detailsSection()).getByText('Status')).toBeInTheDocument()
    expect(within(detailsSection()).getByText('Liquidation')).toBeInTheDocument()
    const mark = screen.getByTestId('dissolved-mark')
    expect(mark).toHaveTextContent('\u2020 2023')
    expect(mark.closest('h1')).not.toBeNull()
  })

  it('a company in liquidation shows it as its Status, unless the register words the status itself (item 85d)', async () => {
    await withEntity({ incorporated_on: '1999-04-01', gleif_events: ['LIQUIDATION|IN_PROGRESS|2025-04-28|2025-04-28'] })
    expect(within(detailsSection()).getByText('Status')).toBeInTheDocument()
    expect(within(detailsSection()).getByText(/^In liquidation since /)).toBeInTheDocument()
    expect(screen.queryByTestId('dissolved-mark')).toBeNull()                 // a state, not an end
  })

  it('Companies House\'s own status wording wins over the GLEIF proceeding', async () => {
    await withEntity({ company_status: 'Liquidation', gleif_events: ['LIQUIDATION|IN_PROGRESS|2025-04-28|2025-04-28'] })
    expect(within(detailsSection()).getByText('Liquidation')).toBeInTheDocument()
    expect(within(detailsSection()).queryByText(/^In liquidation since /)).toBeNull()
  })

  it('a company that merged says "Merged", not "Dissolved", and keeps the mark (item 85c)', async () => {
    await withEntity({ dissolved_on: '2015-09-01', end_kind: 'merged', incorporated_on: '1999-04-01' })
    expect(within(detailsSection()).getByText('Merged')).toBeInTheDocument()
    expect(within(detailsSection()).queryByText('Dissolved')).toBeNull()
    const mark = screen.getByTestId('dissolved-mark')
    expect(mark).toHaveTextContent('\u2020 2015')
    expect(mark.getAttribute('title')).toMatch(/^Merged: /)
  })

  it('a company still in existence shows neither', async () => {
    await withEntity({ incorporated_on: '1999-04-01' })
    expect(within(detailsSection()).queryByText('Dissolved')).toBeNull()
    expect(screen.queryByTestId('dissolved-mark')).toBeNull()
  })

  it('never says the company has no owners', async () => {
    await withEntity({ no_direct_parent_reason: 'NATURAL_PERSONS' }, [owner('Vanguard Group', 8.3)])
    expect(screen.queryByText(/no owners/i)).toBeNull()
    expect(screen.queryByText(/no shareholders/i)).toBeNull()
  })

  it('lives inside Details, not in the Owned by section', async () => {
    await withEntity({ no_direct_parent_reason: 'NATURAL_PERSONS' }, [owner('Vanguard Group', 8.3)])
    expect(within(detailsSection()).getByText(/controlled by natural persons/)).toBeInTheDocument()
    const ownedBy = screen.getByText('Owned by').closest('.panel-section') as HTMLElement
    expect(within(ownedBy).queryByText(/controlled by natural persons/)).toBeNull()
  })

  it('spans the panel rather than sitting in the value column', async () => {
    // A reason runs to a line and a half. Inside `.panel-meta` it would be squeezed
    // into the value column beside a 70px label — the whole point of the move.
    await withEntity({ no_direct_parent_reason: 'NATURAL_PERSONS', legal_form: 'Corporation' })
    const meta = detailsSection().querySelector('.panel-meta') as HTMLElement
    expect(within(meta).getByText('Corporation')).toBeInTheDocument()   // the table is there
    expect(within(meta).queryByText(/controlled by natural persons/)).toBeNull()
  })

  it('stays behind the Details toggle until it is opened', async () => {
    // The cost of the move, asserted rather than assumed: CollapsibleSection
    // unmounts its children, so nothing about the parent is in the DOM until asked.
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Acme Corp', type: 'company', no_direct_parent_reason: 'NATURAL_PERSONS' } as Entity,
      owners: [], subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')

    expect(screen.queryByText(/controlled by natural persons/)).toBeNull()
    await userEvent.click(screen.getByText(/^Details$/))
    expect(screen.getByText(/controlled by natural persons/)).toBeInTheDocument()
  })

  it('opens a Details section for a company that has no other detail fields', async () => {
    // Every one of these fixtures is that shape: no legal form, no registration, no
    // address. Details used to render nothing at all for them, which would have
    // swallowed the statement entirely.
    await withEntity({ no_direct_parent_reason: 'NO_KNOWN_PERSON' })
    expect(screen.getByText('Parent company')).toBeInTheDocument()
  })

  it('says the shareholders are a separate question when there are some', async () => {
    await withEntity({ no_direct_parent_reason: 'NATURAL_PERSONS' }, [owner('Vanguard Group', 8.3)])
    expect(screen.getByText(/shareholders listed on this panel are a separate question/)).toBeInTheDocument()
  })

  it('drops that sentence when there are none', async () => {
    await withEntity({ no_direct_parent_reason: 'NO_KNOWN_PERSON' })
    expect(screen.getByText(/who consolidates this company's accounts/)).toBeInTheDocument()
    expect(screen.queryByText(/listed on this panel/)).toBeNull()
  })

  it('still shows the section when the company has no owners at all', async () => {
    // Fevertree: no owner edges, NO_KNOWN_PERSON. The "Owned by" heading is absent,
    // so a footnote there would have had nothing to attach to.
    await withEntity({ no_direct_parent_reason: 'NO_KNOWN_PERSON' })
    expect(screen.getByText('Parent company')).toBeInTheDocument()
    expect(screen.queryByText('Owned by')).toBeNull()
  })

  it('says nothing at all when the company filed no exception', async () => {
    // And does not conjure an empty Details section to say it in: the guard widened
    // to include the statement, not to always render.
    await withEntity({}, [owner('Vanguard Group', 8.3)])
    expect(screen.queryByText('Parent company')).toBeNull()
    expect(screen.queryByText(/^Details$/)).toBeNull()
  })

  it('states both answers when they differ', async () => {
    await withEntity({ no_direct_parent_reason: 'NO_LEI',
                       no_ultimate_parent_reason: 'NON_CONSOLIDATING' })
    expect(screen.getByText(/Reports no direct parent/)).toBeInTheDocument()
    expect(screen.getByText(/Reports no ultimate parent/)).toBeInTheDocument()
  })

  it('states one answer when both questions got the same one', async () => {
    await withEntity({ no_direct_parent_reason: 'NATURAL_PERSONS',
                       no_ultimate_parent_reason: 'NATURAL_PERSONS' })
    expect(screen.getByText(/Reports no direct or ultimate parent/)).toBeInTheDocument()
    expect(screen.queryByText(/Reports no direct parent/)).toBeNull()
  })

  it('reads a code it has no copy for, rather than leaking a key', async () => {
    await withEntity({ no_direct_parent_reason: 'WHOLLY_NEW_REASON' })
    expect(screen.getByText(/wholly new reason/)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('parentReason.')
  })

  it('links a reference that is a real URL', async () => {
    await withEntity({ no_direct_parent_reason: 'NO_LEI',
                       no_direct_parent_reason_reference: 'https://example.test/register/1' })
    const link = screen.getByRole('link', { name: /view reference/i })
    expect(link).toHaveAttribute('href', 'https://example.test/register/1')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noreferrer')
  })

  it('shows a reference that is not a URL as plain text', async () => {
    await withEntity({ no_direct_parent_reason: 'NO_LEI',
                       no_direct_parent_reason_reference: 'Companies House filing 12345' })
    expect(screen.getByText(/Companies House filing 12345/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /view reference/i })).toBeNull()
  })

  it('describes NO_LEI as a refusal, not an absence', async () => {
    // GLEIF's definition is "The parent does not consent to have an LEI" — the
    // code name invites the other reading and our own docs made that mistake.
    await withEntity({ no_direct_parent_reason: 'NO_LEI' })
    expect(screen.getByText(/does not consent to having an LEI/)).toBeInTheDocument()
  })
})


describe('the trust cue on an executive row', () => {
  // The badge shipped on owner rows first; executives render the same
  // relationship shape and were the gap the SpaceX board exposed — SEC and
  // Wikidata both asserting Musk's directorship showed nothing.
  const withExecutive = async (role: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'SpaceX', type: 'company' } as Entity,
      subsidiaries: [], owners: [],
      executives: [{ person: { id: 'p1', full_name: 'Elon Musk' },
                     role: { role: 'Director', ...role } }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'SpaceX')} refreshKey={0} />)
    await screen.findByText('Elon Musk')
  }

  it('marks a two-source seat with its count', async () => {
    await withExecutive({ corroborations: 2, asserted_by: ['SEC EDGAR', 'Wikidata'] })
    expect(screen.getByText(/✓\s*2/)).toBeInTheDocument()
  })

  it('marks a Wikidata-only role as community', async () => {
    await withExecutive({ corroborations: 1, asserted_by: ['Wikidata'] })
    expect(screen.getByText('community')).toBeInTheDocument()
  })

  it('stays silent on a register-backed role', async () => {
    await withExecutive({ corroborations: 1, asserted_by: ['SEC EDGAR'] })
    expect(screen.queryByText('community')).toBeNull()
    expect(screen.queryByText(/✓/)).toBeNull()
  })
})

describe('the trust cue on an owner row', () => {
  const withOwner = async (relationship: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Alphabet Inc.', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'p1', full_name: 'Sergey Brin' },
                 relationship: { stake_percent: 6.16, ownership_type: 'minority',
                                 ...relationship } }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Alphabet Inc.')} refreshKey={0} />)
    await screen.findByText('Sergey Brin')
  }

  it('marks a corroborated holding with its count', async () => {
    await withOwner({ corroborations: 2, asserted_by: ['SEC EDGAR', 'Wikidata'] })
    expect(screen.getByText(/✓\s*2/)).toBeInTheDocument()
  })

  it('marks a Wikidata-only holding as community', async () => {
    await withOwner({ corroborations: 1, asserted_by: ['Wikidata'] })
    expect(screen.getByText('community')).toBeInTheDocument()
  })

  it('stays silent on a register-backed holding', async () => {
    // The normal case must not grow a badge, or every row becomes noise.
    await withOwner({ corroborations: 1, asserted_by: ['SEC EDGAR'] })
    expect(screen.queryByText('community')).toBeNull()
    expect(screen.queryByText(/✓/)).toBeNull()
  })

  it('stays silent when the backend sent no claim data', async () => {
    await withOwner({})
    expect(screen.queryByText('community')).toBeNull()
  })

  it('lists every asserting source in the row menu header', async () => {
    // "SEC EDGAR + Wikidata" answers the trust question better than either name
    // alone — and better than the edge's single attributed source.
    await withOwner({ corroborations: 2, asserted_by: ['SEC EDGAR', 'Wikidata'],
                      source_id: 'src-sec', source_url: 'https://www.sec.gov/f/1' })
    const row = screen.getByText('Sergey Brin').closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    expect(document.querySelector('.action-menu__header')?.textContent)
      .toBe('SEC EDGAR + Wikidata')
  })
})


describe('how surely a row was read', () => {
  // A second cue beside the corroboration badge: not who said it, but how
  // much of the value is the parser's own doing. Same rule — the normal case
  // (a structured field, a table cell) stays silent; a layout or prose
  // reading gets a chip; the menu names every grade.
  const withOwner = async (relationship: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Alphabet Inc.', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'p1', full_name: 'Sergey Brin' },
                 relationship: { stake_percent: 6.16, ownership_type: 'minority',
                                 ...relationship } }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Alphabet Inc.')} refreshKey={0} />)
    await screen.findByText('Sergey Brin')
  }

  const withExecutive = async (role: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'SpaceX', type: 'company' } as Entity,
      subsidiaries: [], owners: [],
      executives: [{ person: { id: 'p1', full_name: 'Elon Musk' },
                     role: { role: 'Director', ...role } }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'SpaceX')} refreshKey={0} />)
    await screen.findByText('Elon Musk')
  }

  it('marks a holding read from a list written as text', async () => {
    await withOwner({ read_from: 'prose' })
    const badge = screen.getByText('from text')
    expect(badge.className).toContain('reading-badge--prose')
  })

  it('marks a holding picked out of a sentence, the weakest reading', async () => {
    await withOwner({ read_from: 'narrative' })
    const badge = screen.getByText('from narrative')
    expect(badge.className).toContain('reading-badge--narrative')
    expect(screen.queryByText('from text')).toBeNull()
  })

  it('stays silent on a stake read from a numbered row of an SEC form', async () => {
    // A pre-2024 13D/G cover page: the SEC's label, the filer's figure — a
    // normal reading, named in the menu but never badged.
    await withOwner({ read_from: 'form' })
    expect(document.querySelector('.reading-badge')).toBeNull()
    const row = screen.getByText('Sergey Brin').closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    const details = document.querySelector('.action-menu__details') as HTMLElement
    expect(within(details).getByText('form item')).toBeInTheDocument()
  })

  it('stays silent on a holding read from a structured field', async () => {
    // The normal case must not grow a chip, or every GLEIF row becomes noise.
    await withOwner({ read_from: 'field' })
    expect(document.querySelector('.reading-badge')).toBeNull()
    expect(screen.queryByText('from text')).toBeNull()
    expect(screen.queryByText('inferred')).toBeNull()
  })

  it('stays silent when the backend sent no grade', async () => {
    await withOwner({})
    expect(document.querySelector('.reading-badge')).toBeNull()
  })

  it('names even a silent grade in the row menu', async () => {
    // A reader should be able to tell a structured reading from an ungraded
    // one, and the row cannot say so without badging the normal case.
    await withOwner({ read_from: 'table' })
    expect(document.querySelector('.reading-badge')).toBeNull()
    const row = screen.getByText('Sergey Brin').closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    const details = document.querySelector('.action-menu__details') as HTMLElement
    expect(within(details).getByText('Read from')).toBeInTheDocument()
    expect(within(details).getByText('table cell')).toBeInTheDocument()
  })

  it('says in the row and in its menu that a language model found it', async () => {
    await withOwner({ read_from: 'table', read_by_model: 'claude-opus-5-6' })
    const row = screen.getByText('Sergey Brin').closest('.rel-row') as HTMLElement
    expect(within(row).getByText('read by AI')).toHaveClass('reading-badge--model')
    fireEvent.contextMenu(row)
    const details = document.querySelector('.action-menu__details') as HTMLElement
    expect(within(details).getByText('table cell · read by AI')).toBeInTheDocument()
  })

  it('leaves the menu alone when there is no grade', async () => {
    await withOwner({})
    const row = screen.getByText('Sergey Brin').closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    expect(document.querySelector('.action-menu__details')?.textContent ?? '')
      .not.toContain('Read from')
  })

  it('marks a seat inferred from the page layout', async () => {
    await withExecutive({ read_from: 'layout' })
    const badge = screen.getByText('inferred')
    expect(badge.className).toContain('reading-badge--layout')
    expect(screen.queryByText('from text')).toBeNull()
  })

  it('a source row carries the chip for a prose reading and a model\'s, and none for a field', async () => {
    const p = profile('e1', 'Filed Co')
    mockProfile.mockResolvedValue({ data: p } as never)
    mockSources.mockResolvedValue({ data: [
      { id: 's1', name: 'SEC EDGAR', type: 'register', credibility_score: 98,
        url: 'https://example.test/f', filing_type: 'EX-8.1', read_from: 'prose' },
      { id: 's1', name: 'SEC EDGAR', type: 'register', credibility_score: 98,
        url: 'https://example.test/p', filing_type: 'DEF 14A', read_from: 'table', read_by_model: 'claude-opus-5-6' },
      { id: 's2', name: 'GLEIF', type: 'register', credibility_score: 92, read_from: 'field' },
    ] } as never)
    const { container } = render(<NodePanel node={entityNode('e1', 'Filed Co')} refreshKey={0} />)
    await userEvent.click(await screen.findByRole('button', { name: /Sources/i }))

    const rows = [...container.querySelectorAll('.source-item')] as HTMLElement[]
    const sec = rows.find(r => r.textContent?.includes('EX-8.1'))!
    const proxy = rows.find(r => r.textContent?.includes('DEF 14A'))!
    const gleif = rows.find(r => r.textContent?.includes('GLEIF'))!
    const chip = sec.querySelector('.reading-badge') as HTMLElement
    expect(chip.textContent).toBe('from text')
    expect(chip.className).toContain('reading-badge--prose')
    expect(chip.getAttribute('title')).toMatch(/lines of text/i)
    expect(proxy.querySelector('.reading-badge')?.textContent).toBe('read by AI')
    expect(gleif.querySelector('.reading-badge')).toBeNull()
  })
})


describe('a stale community assertion', () => {
  const withOwnerRel = async (relationship: Record<string, unknown>, folded = false) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Held Co', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'o1', name: 'Community Holdings', type: 'company' },
                 relationship }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Held Co')} refreshKey={0} />)
    if (folded) await userEvent.click(await screen.findByRole('button', { name: /^Earlier reports/ }))
    return (await screen.findByText('Community Holdings')).closest('.rel-item') as HTMLElement
  }

  it('is dimmed, with the general hint on hover when no reason was recorded', async () => {
    const row = await withOwnerRel({ stale: true })
    expect(row.className).toContain('rel-item--stale')
    expect(row.getAttribute('title')).toMatch(/^No source confirms this any more/)
    // its badge hands the stylesheet the kind's colour and sets none itself, so the
    // dimmed row's rule can take the colour away (an inline colour would win over it)
    const badge = row.querySelector<HTMLElement>('.ownership-badge')
    if (badge) {
      expect(badge.style.color).toBe('')
      expect(badge.style.borderColor).toBe('')
      expect(badge.getAttribute('style') ?? '').toContain('--ownership')
    }
  })

  it('says the recorded reason on hover, not "six months" (Barclays on Mercer International)', async () => {
    // a 13G/A at 4.0 % filed three weeks ago: its last report, dimmed the day it is filed
    const row = await withOwnerRel({ stale: true, stale_reason: 'final_report', stale_since: '2026-09-30',
                                     stake_percent: 4.0 }, true)
    const title = row.getAttribute('title') ?? ''
    expect(title).toMatch(/puts it at 5 % or less and is its last/)
    expect(title).toMatch(/2026/)
    expect(title).not.toMatch(/six months|No source confirms/)
  })

  it.each([
    ['13f_not_confirmed', /13F report for the quarter ending/, true],
    ['not_restated', /older than the window/, true],
    ['table_outdated', /last ownership table that names the holder, filed .*2026, is more than a year and a half old/, true],
    ['lei_lapsed', /register record behind it lapsed/, false],
    ['a_reason_from_the_future', /No newer source confirms this/, false],
  ])('words the reason %s as the Timeline does', async (reason, text, folded) => {
    const row = await withOwnerRel({ stale: true, stale_reason: reason, stale_since: '2026-06-30' }, folded)
    expect(row.getAttribute('title')).toMatch(text)
  })

  it('gives the reason in the row\'s menu too, where there is no hover', async () => {
    const row = await withOwnerRel({ stale: true, stale_reason: 'final_report', stale_since: '2026-09-30' }, true)
    fireEvent.contextMenu(row.closest('.rel-row') as HTMLElement)
    const d = document.querySelector('.action-menu__details')?.textContent ?? ''
    expect(d).toContain('Dimmed')
    expect(d).toMatch(/puts it at 5 % or less and is its last/)
  })

  it('has no such menu line on a row that is not dimmed', async () => {
    const row = await withOwnerRel({ stale: false, stake_percent: 7 })
    fireEvent.contextMenu(row.closest('.rel-row') as HTMLElement)
    expect(document.querySelector('.action-menu__details')?.textContent).not.toContain('Dimmed')
  })

  it('is still there and still navigable', async () => {
    // Dimming is a statement about confidence, not a removal: nobody stated the
    // relationship ended, so nothing may act as though it did.
    const onNavigate = vi.fn()
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Held Co', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'o1', name: 'Community Holdings', type: 'company' },
                 relationship: { stale: true } }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Held Co')} onNavigate={onNavigate} refreshKey={0} />)
    await userEvent.click(await screen.findByText('Community Holdings'))
    expect(onNavigate).toHaveBeenCalled()
  })

  it('an ordinary row is not dimmed', async () => {
    const row = await withOwnerRel({ stale: false })
    expect(row.className).not.toContain('rel-item--stale')
    expect(row.getAttribute('title')).toBeNull()
  })

  it('an unmarked row is not dimmed either', async () => {
    // Absent means the pass has not judged it — not that it is stale.
    const row = await withOwnerRel({})
    expect(row.className).not.toContain('rel-item--stale')
  })
})


describe('a company whose filings measure different securities', () => {
  const withSummary = async (ownership: Record<string, unknown>, rel = {}) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Grupo Televisa', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'o1', name: 'Fintech Latam', type: 'company' },
                 relationship: { stake_percent: 9.7, ...rel } }],
      ownership,
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Grupo Televisa')} refreshKey={0} />)
    await screen.findByText('Fintech Latam')
  }

  it('says why there is no total, in place of the total', async () => {
    // Televisa's filers report 22.3% of its A/B/Preferred shares beside 9.7%
    // of its CPOs; added together that was 115.9% of the company.
    await withSummary({ disclosed_pct: null, multi_class: true, unknown_owners: 0,
                        exceeds_100: false })
    expect(screen.getByText(/different securities/i)).toBeInTheDocument()
  })

  it('does not list the classes', async () => {
    // Normalisation over-splits on purpose (Televisa names its CPOs four ways),
    // so a list reads as more classes than the company has. The class belongs
    // on the relationship's own menu instead.
    await withSummary({
      disclosed_pct: null, multi_class: true, unknown_owners: 0, exceeds_100: false,
      by_class: [{ share_class: 'CPOs', disclosed_pct: 9.7, owners: 1 },
                 { share_class: null, disclosed_pct: 44.2, owners: 1 }],
    })
    expect(document.querySelector('.share-classes')).toBeNull()
    expect(screen.queryByText('44.2%')).toBeNull()
  })

  it('warns with the one security whose stakes pass 100 % (findings item 110)', async () => {
    // Symbotic: no total across its classes, but Class A alone summed 133 %
    await withSummary({ disclosed_pct: null, multi_class: true, unknown_owners: 0, exceeds_100: true,
                        exceeds_pct: 133, exceeds_class: 'Class A Common Stock' })
    expect(screen.getByText(/Class A Common Stock sum to 133%/)).toBeInTheDocument()
    expect(screen.queryByText(/null%/)).toBeNull()
  })

  it('warns with the total when there is one', async () => {
    await withSummary({ disclosed_pct: 143, multi_class: false, unknown_owners: 0, exceeds_100: true,
                        exceeds_pct: 143, exceeds_class: null })
    expect(screen.getByText(/Disclosed ownership sums to 143%/)).toBeInTheDocument()
  })

  it('says that the filings cover one class, where that is all there is', async () => {
    // Grifols: 24.3 % of its Class B, and the 75.7 % left of that class read as the free float
    await withSummary({ disclosed_pct: null, free_float_pct: null, multi_class: false, one_class: true,
                        unknown_owners: 0, exceeds_100: false })
    expect(screen.getByTestId('one-class-note')).toHaveTextContent(/one share class only/)
    expect(screen.queryByText(/different securities/i)).toBeNull()
    expect(screen.queryByText(/Free float \/ undisclosed/)).toBeNull()
  })

  it('stays silent for an ordinary single-class company', async () => {
    await withSummary({ disclosed_pct: 12, free_float_pct: 88, multi_class: false,
                        unknown_owners: 0, exceeds_100: false })
    expect(document.querySelector('.ownership-note')).toBeNull()
  })
})

describe("shares counted in another owner's stake", () => {
  // América Móvil's shape: the CEO's count contains the family trust's.
  const MARK = { counted_in: 'ceo', counted_in_extent: 'full', counted_in_basis: 'stated',
                 counted_in_quote: 'includes the shares held by the Control Trust',
                 counted_in_read_from: 'statement',
                 counted_in_source_url: 'https://www.sec.gov/Archives/edgar/data/1/form3.txt' }
  const show = async (trustRel: Record<string, unknown>, ownership: Record<string, unknown>,
                      withCeo = true) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'América Móvil', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [
        ...(withCeo ? [{ owner: { id: 'ceo', full_name: 'Daniel Hajj' }, relationship: { stake_percent: 47.9 } }] : []),
        { owner: { id: 'trust', name: 'Control Trust', type: 'company' },
          relationship: { stake_percent: 23.2, source_url: 'https://www.sec.gov/own.htm', ...trustRel } },
      ],
      ownership,
    } } as never)
    render(<NodePanel node={entityNode('e1', 'América Móvil')} refreshKey={0} />)
    return (await screen.findByText('Control Trust')).closest('.rel-row') as HTMLElement
  }
  const LEFT_OUT = { disclosed_pct: 47.9, exceeds_100: false, unknown_owners: 0,
                     counted_in: [{ owner: 'trust', in: 'ceo' }] }
  const menuOf = (row: HTMLElement) => {
    fireEvent.contextMenu(row)
    return row.querySelector('.action-menu__list') as HTMLElement
  }

  // findings item 239: a 13D/G on another security than the company's shares
  it.each([
    ['preferred', 'of the preferred shares', 'MuniFund Preferred Shares'],
    ['fund_series', 'of one fund', 'Genter Capital Taxable Quality Intermediate ETF'],
    ['debt', 'of a debt issue', 'Global Medium Term Notes Series A'],
  ])('says on the row what a %s percentage is of', async (kind, word, title) => {
    const row = await show({ security_kind: kind, share_class: title },
                           { disclosed_pct: 47.9, exceeds_100: false, unknown_owners: 0, other_security_owners: 1 })
    expect(row.textContent).toContain('23.2%')
    const badge = row.querySelector('[data-testid="security-kind-badge"]') as HTMLElement
    expect(badge.textContent).toBe(word)
    expect(badge.getAttribute('title')).toContain('Not added to the total.')
    expect(badge.getAttribute('title')).toContain(title)
    expect(document.querySelectorAll('[data-testid="security-kind-badge"]')).toHaveLength(1)
    expect(screen.getByTestId('other-security-note').textContent)
      .toBe("1 holder's percentage is of another security — one fund, preferred shares or debt — and is not part of the total.")
  })

  // findings item 291: a 13G/A that says "Less than 5%"
  it('writes a ceiling as "< 5%" on the row and in its menu, and says it is in no total', async () => {
    const row = await show({ stake_percent: 5, stake_is_upper_bound: true },
                           { disclosed_pct: 47.9, exceeds_100: false, unknown_owners: 0, upper_bound_owners: 1 })
    const badge = row.querySelector('.ownership-badge') as HTMLElement
    expect(badge.textContent).toContain('< 5%')
    expect(badge.getAttribute('title')).toContain('less than 5%')
    expect(screen.getByTestId('upper-bound-note').textContent)
      .toBe('1 holder\'s filing states only a ceiling ("less than …") and is not part of the total.')
    const stake = [...menuOf(row).querySelectorAll('.action-menu__detail')].find(d => d.textContent?.includes('less than 5%'))
    expect(stake).toBeTruthy()
  })

  // findings item 289: 'Link Co' filed 1 share of Kraft Heinz as 10 %
  it('dims a holding whose share count contradicts its percentage, says why, and says it is in no total', async () => {
    const row = await show({ stake_percent: 10, shares: 1, count_contradicts_percent: true },
                           { disclosed_pct: 27.5, exceeds_100: false, unknown_owners: 0, contradicted_owners: 1 })
    const item = row.querySelector('.rel-item') as HTMLElement
    expect(item.className).toContain('rel-item--stale')
    expect((row.querySelector('.ownership-badge') as HTMLElement).textContent).toContain('· 10%')   // as filed
    const badge = row.querySelector('[data-testid="contradiction-badge"]') as HTMLElement
    expect(badge.textContent).toBe('numbers disagree')
    expect(badge.getAttribute('title')).toContain('1 shares as 10%')
    expect(item.getAttribute('title')).toContain("The company's own share count contradicts that")
    expect(screen.getByTestId('contradiction-note').textContent)
      .toBe("1 holder's filing states a share count and a percentage that cannot both be true; it is not part of the total.")
    const why = [...menuOf(row).querySelectorAll('.action-menu__detail')].find(d => d.textContent?.includes('Dimmed'))
    expect(why?.textContent).toContain('one of the two numbers is a slip')
  })

  it('a holding whose numbers agree has neither the word nor the note and is not dimmed', async () => {
    const row = await show({ stake_percent: 10, shares: 118_300_000 },
                           { disclosed_pct: 37.5, exceeds_100: false, unknown_owners: 0, contradicted_owners: 0 })
    expect((row.querySelector('.rel-item') as HTMLElement).className).not.toContain('rel-item--stale')
    expect(row.querySelector('[data-testid="contradiction-badge"]')).toBeNull()
    expect(screen.queryByTestId('contradiction-note')).toBeNull()
  })

  it('a figure of 5% has neither the sign nor the note', async () => {
    const row = await show({ stake_percent: 5 }, { disclosed_pct: 52.9, exceeds_100: false, unknown_owners: 0, upper_bound_owners: 0 })
    expect((row.querySelector('.ownership-badge') as HTMLElement).textContent).toContain('· 5%')
    expect(screen.queryByTestId('upper-bound-note')).toBeNull()
  })

  it('shows neither the word nor the note for the company\'s own shares, or a kind it does not know', async () => {
    const row = await show({ security_kind: 'warrants', share_class: 'Common Stock' },
                           { disclosed_pct: 71.1, exceeds_100: false, unknown_owners: 0, other_security_owners: 0 })
    expect(row.querySelector('[data-testid="security-kind-badge"]')).toBeNull()
    expect(screen.queryByTestId('other-security-note')).toBeNull()
  })

  it("says it on the holder's own panel too, beside what it holds", async () => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'bny', name: 'Bank of New York Mellon Corp', type: 'company' } as Entity,
      owners: [], executives: [],
      subsidiaries: [
        { entity: { id: 'trust', name: 'Spinnaker ETF Series', type: 'company' },
          relationship: { stake_percent: 47.4, security_kind: 'fund_series', share_class: 'Genter Capital Taxable Quality Intermediate ETF' } },
        { entity: { id: 'co', name: 'Plain Co', type: 'company' }, relationship: { stake_percent: 6.1 } },
      ],
    } } as never)
    render(<NodePanel node={entityNode('bny', 'Bank of New York Mellon Corp')} refreshKey={0} />)
    const row = (await screen.findByText('Spinnaker ETF Series')).closest('.rel-row') as HTMLElement
    expect((row.querySelector('[data-testid="security-kind-badge"]') as HTMLElement).textContent).toBe('of one fund')
    expect(document.querySelectorAll('[data-testid="security-kind-badge"]')).toHaveLength(1)
  })

  it('keeps the holder in the list with its own percent, marked as not added', async () => {
    const row = await show(MARK, LEFT_OUT)
    expect(row.textContent).toContain('23.2%')
    const badge = row.querySelector('.counted-badge') as HTMLElement
    expect(badge.textContent).toBe('not added')
    expect(badge.getAttribute('title')).toContain("the stake of Daniel Hajj")
  })

  it('marks only the holder left out, not the one whose stake holds it', async () => {
    await show(MARK, LEFT_OUT)
    expect(document.querySelectorAll('.counted-badge')).toHaveLength(1)
    const ceo = screen.getByText('Daniel Hajj').closest('.rel-row') as HTMLElement
    expect(ceo.querySelector('.counted-badge')).toBeNull()
  })

  it('says under the list why the total is lower than the rows', async () => {
    await show(MARK, LEFT_OUT)
    expect(screen.getByTestId('counted-in-note').textContent)
      .toBe("1 holder's shares are counted in another holder's stake; its own line is not added to the total.")
  })

  it("names whose stake, the filing's words and that a model read them, in the row's menu", async () => {
    const text = menuOf(await show(MARK, LEFT_OUT)).textContent ?? ''
    expect(text).toContain('Daniel Hajj — this stake is not added to the total')
    expect(text).toContain('“includes the shares held by the Control Trust”')
    expect(text).toContain("a language model, from the holders' own filings · stated in the filing")
    expect(text).toContain('Filing this was read from')
  })

  it('puts the sentences under their labels, across the menu, and keeps short facts beside theirs', async () => {
    const menu = menuOf(await show(MARK, LEFT_OUT))
    const wide = [...menu.querySelectorAll('.action-menu__detail--wide dd')].map(d => d.textContent)
    expect(wide).toEqual(['Daniel Hajj — this stake is not added to the total',
                          '“includes the shares held by the Control Trust”',
                          "a language model, from the holders' own filings · stated in the filing"])
    const pct = [...menu.querySelectorAll('.action-menu__detail')].find(d => d.textContent?.includes('23.2%'))
    expect(pct?.classList.contains('action-menu__detail--wide')).toBe(false)
  })

  it('keeps a bare name beside its label when the total added the holder', async () => {
    const menu = menuOf(await show(MARK, { disclosed_pct: 71.1, exceeds_100: false, unknown_owners: 0, counted_in: [] }))
    const name = [...menu.querySelectorAll('.action-menu__detail')].find(d => d.querySelector('dd')?.textContent === 'Daniel Hajj')
    expect(name?.classList.contains('action-menu__detail--wide')).toBe(false)
  })

  it("says when the mark was read from the company's table and only inferred", async () => {
    const text = menuOf(await show({ ...MARK, counted_in_read_from: 'table', counted_in_basis: 'inferred',
                                     counted_in_via: 'AI Entertainment Holdings' }, LEFT_OUT)).textContent ?? ''
    expect(text).toContain("from the footnotes of the company's ownership table · inferred from what the filing says")
    expect(text).toContain('AI Entertainment Holdings')
  })

  it('opens the filing the mark was read from', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const menu = menuOf(await show(MARK, LEFT_OUT))
    fireEvent.click(within(menu).getByText('Filing this was read from'))
    expect(open).toHaveBeenCalledWith(MARK.counted_in_source_url, '_blank', 'noopener,noreferrer')
    open.mockRestore()
  })

  it('offers that filing once when it is the row\'s own source', async () => {
    const menu = menuOf(await show({ ...MARK, source_url: MARK.counted_in_source_url }, LEFT_OUT))
    expect(within(menu).queryByText('Filing this was read from')).toBeNull()
  })

  it('does not call a marked holder "not added" when the total added it', async () => {
    // the backend decides (a larger stake, another security, a ring): the mark alone proves nothing
    const row = await show(MARK, { disclosed_pct: 71.1, exceeds_100: false, unknown_owners: 0, counted_in: [] })
    expect(row.querySelector('.counted-badge')).toBeNull()
    expect(screen.queryByTestId('counted-in-note')).toBeNull()
    const text = menuOf(row).textContent ?? ''
    expect(text).toContain('Daniel Hajj')
    expect(text).not.toContain('not added to the total')
  })

  it('says nothing when the owner the mark names is not in the list', async () => {
    const row = await show(MARK, { disclosed_pct: 23.2, exceeds_100: false, unknown_owners: 0, counted_in: [] }, false)
    expect(row.querySelector('.counted-badge')).toBeNull()
    expect(menuOf(row).textContent).not.toContain('Counted in')
  })

  it('leaves an unmarked row as it was', async () => {
    const row = await show({}, { disclosed_pct: 71.1, exceeds_100: false, unknown_owners: 0 })
    expect(row.querySelector('.counted-badge')).toBeNull()
    expect(menuOf(row).textContent).not.toContain('Counted in')
  })

  // Backend findings item 394: BRC beside AB InBev's voting group. No model read that, and no mark says it
  it('says it of a party of a listed group, which carries no mark', async () => {
    const row = await show({ stake_percent: null, shares: 769317631 }, LEFT_OUT)
    expect(row.querySelector('.counted-badge')?.textContent).toBe('not added')
    expect(row.querySelector('.counted-badge')?.getAttribute('title')).toBe('These shares are counted in the stake of Daniel Hajj, so they are not added to the total.')
    expect(screen.getByTestId('counted-in-note')).toBeInTheDocument()
    const text = menuOf(row).textContent ?? ''
    expect(text).toContain('Daniel Hajj — this stake is not added to the total')
    expect(text).not.toContain('language model')
    expect(text).not.toContain('Filing says')
  })

  it('names the one the total left it out for, where a mark names another', async () => {
    const row = await show({ ...MARK, counted_in: 'somebody' }, LEFT_OUT)
    expect(row.querySelector('.counted-badge')?.getAttribute('title')).toContain('Daniel Hajj')
    const text = menuOf(row).textContent ?? ''
    expect(text).toContain('Daniel Hajj — this stake is not added to the total')
    expect(text).not.toContain('Control Trust”')         // the filing's words are of the other
    expect(text).not.toContain('language model')
    expect(within(row).queryByText('Filing this was read from')).toBeNull()
  })

  it('counts several holders in the note', async () => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Warner Music', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [
        { owner: { id: 'b', full_name: 'Len Blavatnik' }, relationship: { stake_percent: 99.8 } },
        { owner: { id: 'a', name: 'AIEH', type: 'company' }, relationship: { stake_percent: 99.3, counted_in: 'b' } },
        { owner: { id: 'x', name: 'EH', type: 'company' }, relationship: { stake_percent: 33.3, counted_in: 'a' } },
      ],
      ownership: { disclosed_pct: 99.8, counted_in: [{ owner: 'x', in: 'a' }, { owner: 'a', in: 'b' }] },
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Warner Music')} refreshKey={0} />)
    await screen.findByText('AIEH')
    expect(screen.getByTestId('counted-in-note').textContent).toMatch(/^2 holders' shares/)
    expect(document.querySelectorAll('.counted-badge')).toHaveLength(2)
  })
})

describe('a holder of both companies of a share merger is shown with an estimate (findings item 309)', () => {
  // MasterBrand after American Woodmark: BlackRock's statement from before the merger reads 9.51 %
  const masterbrand = (view: 'ownership' | 'voting', mergerOwners?: number, estimated = true) => ({ data: {
    entity: { id: 'm', name: 'MasterBrand', type: 'company' } as Entity,
    subsidiaries: [], executives: [],
    owners: [
      { owner: { id: 'b', name: 'BlackRock, Inc.', type: 'company' },
        relationship: { stake_percent: 15.08, stake_view: view, stake_basis: view === 'ownership' ? 'merger' : 'ownership',
                        merger: estimated
                          ? { recalculated: 9.5105, target_pct: 15.0, target_name: 'AMERICAN WOODMARK CORP',
                              day: '2026-05-28', source_url: 'https://www.sec.gov/amwd-index.htm' }
                          : null } },
      { owner: { id: 'c', name: 'Coliseum Capital', type: 'company' },
        relationship: { stake_percent: 6.49, stake_view: view, stake_basis: 'filed' } },
    ],
    ownership: { disclosed_pct: 21.57, stake_view: view, merger_owners: mergerOwners },
  } } as never)

  it.each(['ownership', 'voting'] as const)('marks the row as an estimate and says under the list that the total holds one: %s', async (view) => {
    mockProfile.mockResolvedValue(masterbrand(view, 1))
    render(<NodePanel node={entityNode('m', 'MasterBrand')} refreshKey={0} />)
    await screen.findByText('BlackRock, Inc.')
    const badges = screen.getAllByTestId('estimate-badge')
    expect(badges.map(b => b.textContent)).toEqual(['estimate'])
    const hint = badges[0].getAttribute('title') ?? ''
    expect(hint).toMatch(/^About 15\.08% — an estimate\./)
    expect(hint).toContain('gives 9.51% of today')
    expect(hint).toContain('held 15% of AMERICAN WOODMARK CORP')
    expect(hint).toContain('2026')
    expect(screen.getByTestId('estimate-note').textContent).toMatch(/^1 holder is added with an estimate/)
  })

  it('names the parts in the row menu', async () => {
    mockProfile.mockResolvedValue(masterbrand('ownership', 1))
    render(<NodePanel node={entityNode('m', 'MasterBrand')} refreshKey={0} />)
    const name = await screen.findByText('BlackRock, Inc.')
    const row = name.closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    const menu = row.querySelector('.action-menu__list') as HTMLElement
    expect(menu.textContent).toContain('about 15.08% (estimate)')
    expect(menu.textContent).toContain('Across the merger')
    expect(menu.textContent).toMatch(/9\.51% from its own statement, plus the shares it received for its 15% of AMERICAN WOODMARK CORP/)
  })

  it.each(['ownership', 'voting'] as const)('says nothing without such a holder: %s', async (view) => {
    mockProfile.mockResolvedValue(masterbrand(view, 0, false))
    render(<NodePanel node={entityNode('m', 'MasterBrand')} refreshKey={0} />)
    await screen.findByText('BlackRock, Inc.')
    expect(screen.queryByTestId('estimate-badge')).toBeNull()
    expect(screen.queryByTestId('estimate-note')).toBeNull()
  })
})

describe('a holder shown as filed and added as held (findings item 253)', () => {
  // Wolfspeed: Renesas files 39.9 %, of which it holds 31.45 %; CSS files 5.91 %, nearly all of it notes
  const wolfspeed = (view: 'ownership' | 'voting', heldOwners?: number) => ({ data: {     // none given: nobody split a count
    entity: { id: 'w', name: 'Wolfspeed', type: 'company' } as Entity,
    subsidiaries: [], executives: [],
    owners: [
      { owner: { id: 'r', name: 'Renesas Electronics America', type: 'company' },
        relationship: { stake_percent: 39.9, stake_view: view, stake_basis: 'filed', shares: 18745855,
                        held: heldOwners ? { pct: 31.4516, shares: 16852372 } : null } },
      { owner: { id: 'c', name: 'CSS LLC', type: 'company' },
        relationship: { stake_percent: 5.91, stake_view: view, stake_basis: 'filed',
                        held: heldOwners ? { pct: 0.0001, shares: 50 } : null } },
      { owner: { id: 't', name: 'T. Rowe Price', type: 'company' },
        relationship: { stake_percent: 11.38, stake_view: view, stake_basis: 'filed' } },
    ],
    ownership: { disclosed_pct: 42.83, stake_view: view, held_owners: heldOwners },
  } } as never)

  it.each(['ownership', 'voting'] as const)('says on the row what is held, and under the list why the total is lower: %s', async (view) => {
    mockProfile.mockResolvedValue(wolfspeed(view, 2))
    render(<NodePanel node={entityNode('w', 'Wolfspeed')} refreshKey={0} />)
    await screen.findByText('Renesas Electronics America')
    const badges = screen.getAllByTestId('held-badge')
    expect(badges.map(b => b.textContent)).toEqual(['held 31.45%', 'held <0.01%'])
    expect(badges[0].getAttribute('title')).toMatch(/^Filed: 39\.9% .* It holds 31\.45% today, and only that is added to the total\.$/)
    expect(screen.getByTestId('held-note').textContent).toMatch(/^2 holders are added with the shares they hold/)
  })

  it.each(['ownership', 'voting'] as const)('puts the count behind it in the row menu: %s', async (view) => {
    mockProfile.mockResolvedValue(wolfspeed(view, 2))
    render(<NodePanel node={entityNode('w', 'Wolfspeed')} refreshKey={0} />)
    const name = await screen.findByText('Renesas Electronics America')
    const row = name.closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    const menu = row.querySelector('.action-menu__list') as HTMLElement
    expect(menu.textContent).toContain('Of which held')
    expect(menu.textContent).toMatch(/31\.45% — 16,852,372 shares\. The rest of the filed count are shares still to be issued/)
  })

  it.each(['ownership', 'voting'] as const)('says nothing without such a holder: %s', async (view) => {
    mockProfile.mockResolvedValue(wolfspeed(view))
    render(<NodePanel node={entityNode('w', 'Wolfspeed')} refreshKey={0} />)
    await screen.findByText('Renesas Electronics America')
    expect(screen.queryByTestId('held-badge')).toBeNull()
    expect(screen.queryByTestId('held-note')).toBeNull()
  })
})

describe('the reading a row is in — ownership or voting power (findings item 176)', () => {
  // as utils/stakeView hands a relationship on: Thomas Bradbury of Smith Douglas Homes,
  // 81.2 % of Class A as filed, 75.17 % of the company, 88 % of the vote
  const OWNERSHIP = { stake_percent: 75.17, ownership_type: 'majority', voting_power_pct: 88, stake_view: 'ownership',
                      stake_basis: 'company', filed_percent: 81.2, other_percent: 88, share_class: 'Class A Common Stock' }
  const VOTING = { ...OWNERSHIP, stake_percent: 88, stake_view: 'voting', stake_basis: 'stated', other_percent: 75.17 }
  const panel = async (relationship: Record<string, unknown>, ownership?: Record<string, unknown>, stakeView?: 'ownership' | 'voting') => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'sdh', name: 'Smith Douglas Homes', type: 'company' } as Entity,
      subsidiaries: [], executives: [], ownership,
      owners: [{ owner: { id: 'b', full_name: 'Thomas L. Bradbury' }, relationship }],
    } } as never)
    const view = render(<NodePanel node={entityNode('sdh', 'Smith Douglas Homes')} refreshKey={0} stakeView={stakeView} />)
    const row = (await screen.findByText('Thomas L. Bradbury')).closest('.rel-row') as HTMLElement
    return { row, view }
  }
  const menu = (row: HTMLElement) => { fireEvent.contextMenu(row); return document.querySelector('.action-menu__details')!.textContent ?? '' }

  it('ownership: the share of the whole company, what was filed, and the vote', async () => {
    const { row } = await panel(OWNERSHIP)
    expect(row.textContent).toContain('75.17%')
    const said = menu(row)
    expect(said).toContain('Ownership75.17% of the whole company')
    expect(said).toContain('As filed81.2%')
    expect(said).toMatch(/Voting88% — more than the 75\.17% held/)
  })

  it('voting power: the vote, what is owned, and what was filed', async () => {
    const { row } = await panel(VOTING)
    expect(row.textContent).toContain('88%')
    const said = menu(row)
    expect(said).toContain('Voting power88%')
    expect(said).toContain('Ownership75.17%')
    expect(said).toContain('As filed81.2%')
    expect(said).not.toMatch(/more than/)
  })

  it('voting power: what is owned may be the least there is', async () => {
    const { row } = await panel({ ...VOTING, other_partial: true })
    expect(menu(row)).toContain('Ownershipat least 75.17%')
  })

  it('voting power of a one-class company says it is the ownership, and repeats nothing', async () => {
    const { row } = await panel({ stake_percent: 7.3, voting_power_pct: 7.3, stake_view: 'voting', stake_basis: 'ownership',
                                  filed_percent: 7.3, other_percent: 7.3 })
    const said = menu(row)
    expect(said).toContain('Voting power7.3% — one share class, votes as owned')
    expect(said).not.toContain('As filed')
    expect(said).not.toContain('Ownership')
  })

  // Backend findings item 378: the TPG founders' group reports 54 % of the Class A stock; the company's table: 93.7 % of the votes
  const GROUP = { stake_percent: null, bloc_percent: 54, share_class: 'Class A Common Stock, $0.001 par value', stake_view: 'voting',
                  views: { ownership: { pct: 54, basis: 'filed', type: 'majority', of_class: { name: 'Class A' } },
                           voting: { pct: 93.7, basis: 'stated', type: 'majority' } } }

  it('a group says of which class its percentage is, beside the votes', async () => {
    const { row } = await panel({ ...GROUP, stake_percent: 93.7, stake_basis: 'stated', voting_power_pct: 93.7, other_percent: 54 })
    expect(within(row).getByTestId('class-part-badge')).toHaveTextContent('54% of Class A')
    expect(within(row).getByTestId('class-part-badge')).toHaveAttribute('title', expect.stringMatching(/not of the votes.*Class A Common Stock/))
    const said = menu(row)
    expect(said).toContain('Of the class54%')
    expect(said).toContain('Voting power93.7%')
  })

  // findings item 394: what the parties hold together is the group's own percentage
  it('what it owns is that percentage, said once', async () => {
    const { row } = await panel({ ...GROUP, stake_view: 'ownership', stake_percent: 54, stake_basis: 'filed', of_class: { name: 'Class A' }, voting_power_pct: 93.7 })
    expect(within(row).getByTestId('class-part-badge')).toHaveTextContent(/^of Class A$/)
    expect(row.textContent).toContain('54%')
    const said = menu(row)
    expect(said).toContain('Ownership54% of Class A')
    expect(said).not.toContain('Of the class')
  })

  it('… or the share of the whole company it makes, and the filed one in the menu', async () => {
    const { row } = await panel({ ...GROUP, stake_view: 'ownership', stake_percent: 14.2, stake_basis: 'company', company_percent: 14.2, voting_power_pct: 93.7,
                                  views: { ...GROUP.views, ownership: { pct: 14.2, basis: 'company', type: 'minority' } } })
    expect(within(row).queryByTestId('class-part-badge')).toBeNull()
    expect(row.textContent).toContain('14.2%')
    const said = menu(row)
    expect(said).toContain('Ownership14.2% of the whole company')
    expect(said).toContain('Of the class54%')
  })

  it('… and without them, where nobody states what it votes', async () => {
    const { row } = await panel({ ...GROUP, share_class: 'Common Stock', stake_view: 'voting', voting_power_pct: null,
                                  views: { ...GROUP.views, voting: { pct: null, basis: null, type: null } } })
    expect(within(row).getByTestId('class-part-badge')).toHaveTextContent('54% of one share class')
    expect(row.textContent).not.toContain('93.7')
  })

  it('… and not where the class is the only one: the percentage is its votes', async () => {
    const { row } = await panel({ ...GROUP, stake_percent: 54, voting_power_pct: 54, stake_view: 'voting', stake_basis: 'bloc',
                                  views: { ...GROUP.views, voting: { pct: 54, basis: 'bloc', type: 'majority' } } })
    expect(within(row).queryByTestId('class-part-badge')).toBeNull()
    expect(menu(row)).not.toContain('Of the class')
  })

  // Backend findings item 330: Brandes on Grifols, whose Class B share is a part of a Class A share
  const OF_CLASS_B = { stake_percent: 24.3, filed_percent: 24.3, stake_view: 'ownership', stake_basis: 'filed', of_class: { name: 'Class B' },
                       other_percent: null, share_class: 'Class B shares' }

  it('a percentage that is of one share class and of no known part of the company says so', async () => {
    const { row } = await panel(OF_CLASS_B)
    expect(within(row).getByTestId('class-part-badge')).toHaveTextContent(/^of Class B$/)
    expect(within(row).getByTestId('class-part-badge')).toHaveAttribute('title', expect.stringMatching(/cannot be worked out.*Class B shares/))
    expect(row.textContent).toContain('24.3%')
    const said = menu(row)
    expect(said).toContain('Ownership24.3% of Class B')
    expect(said).not.toContain('As filed')
  })

  it('… or that it is of one of them, where the filing names none', async () => {
    const { row } = await panel({ ...OF_CLASS_B, of_class: { name: null }, share_class: 'Common Stock' })
    expect(within(row).getByTestId('class-part-badge')).toHaveTextContent(/^of one share class$/)
    expect(menu(row)).toContain('Ownership24.3% of one share class')
  })

  it('… and nothing beside a share of the whole company', async () => {
    const { row } = await panel({ ...OWNERSHIP, of_class: null })
    expect(within(row).queryByTestId('class-part-badge')).toBeNull()
  })

  // Backend findings item 391: QXO's group filed 35.9 %; its 395,600,215 shares are 27.58 % of the shares there are now.
  // What its parties hold together is its own count and percentage (item 394)
  const RECALCULATED = { stake_percent: 27.5838, filed_percent: null, stake_basis: 'filed', bloc_percent: 27.5838, filed_stake_percent: 35.9,
                         shares: 395600215, voting_shares: 395600215,
                         shares_outstanding: 1434178000, denominator_date: '2026-11-04', share_class: 'Common Stock', stake_view: 'ownership',
                         voting_power_pct: 27.5838, views: { ownership: { pct: 27.5838, basis: 'filed', type: 'controlling' }, voting: { pct: 27.5838, basis: 'bloc', type: 'controlling' } } }

  it.each([['ownership', 'filed'], ['voting', 'bloc']] as const)('a group’s recalculated percentage says what was filed and what it is of (%s)', async (stake_view, stake_basis) => {
    const { row } = await panel({ ...RECALCULATED, stake_view, stake_basis })
    const said = menu(row)
    expect(said).toContain('As filed35.9%')
    expect(said).toContain('Shares395,600,215 of 1,434,178,000 (total as of Nov 4, 2026)')
  })

  it('… and as filed it says neither', async () => {
    const pct = 35.9
    const { row } = await panel({ ...RECALCULATED, stake_percent: pct, bloc_percent: pct, voting_power_pct: pct, filed_stake_percent: null, denominator_date: null,
                                  shares_outstanding: 1101950460, views: { ownership: { pct, basis: 'filed', type: 'controlling' }, voting: { pct, basis: 'bloc', type: 'controlling' } } })
    const said = menu(row)
    expect(said).not.toContain('As filed')
    expect(said).toContain('Shares395,600,215 of 1,101,950,460')
    expect(said).not.toContain('total as of')
  })

  it('who reports jointly votes what they hold: the count stands once', async () => {
    const { row } = await panel(RECALCULATED)
    expect(menu(row)).not.toMatch(/Voted shares/i)
  })

  it('… and the parties of a pact the shares of others too: both counts, both percentages', async () => {
    const pact = { ...RECALCULATED, filed_stake_percent: null, denominator_date: null, stake_percent: 39, bloc_percent: 52.3, voting_power_pct: 52.3,
                   shares: 39000000, voting_shares: 52300000, shares_outstanding: 100000000,
                   views: { ownership: { pct: 39, basis: 'filed', type: 'controlling' }, voting: { pct: 52.3, basis: 'bloc', type: 'majority' } } }
    const { row } = await panel(pact)
    const said = menu(row)
    expect(row.textContent).toContain('39%')
    expect(said).toContain('Shares39,000,000 of 100,000,000')
    expect(said).toContain('Voted shares52,300,000')
    expect(said).toContain('52.3%')
  })

  it('a count that is the bloc’s alone still says what it is of', async () => {
    const { row } = await panel({ ...RECALCULATED, shares: null })
    expect(menu(row)).toContain('Voted shares395,600,215 of 1,434,178,000 (total as of Nov 4, 2026)')
  })

  it('a holder’s says it too, unless it is the filed number to its decimals', async () => {
    const bevco = { stake_percent: 5.2157, filed_percent: 5.2157, filed_stake_percent: 5.9, stake_view: 'ownership', stake_basis: 'filed', other_percent: 5.2157 }
    const { row, view } = await panel(bevco)
    expect(menu(row)).toContain('As filed5.9%')
    view.unmount()
    const same = await panel({ ...bevco, stake_percent: 7.3012, filed_percent: 7.3012, filed_stake_percent: 7.3, other_percent: 7.3012 })
    expect(menu(same.row)).not.toContain('As filed')
  })

  it('beside the share of the whole company stands what was filed, not our recalculation of it', async () => {
    // Westwood at Infinity Natural Resources: the statement says 13.5 % of Class A
    const { row } = await panel({ stake_percent: 3.23, stake_view: 'ownership', stake_basis: 'company', filed_percent: 10.171, filed_stake_percent: 13.5 })
    const said = menu(row)
    expect(said).toContain('As filed13.5%')
    expect(said).not.toContain('10.171')
  })

  it('a party’s voted shares stay without the total that stands beside its own', async () => {
    const { row } = await panel({ stake_percent: 8.1, bloc_percent: 52.3, shares: 159121937, shares_outstanding: 1972133054, voting_shares: 1031561286 })
    const said = menu(row)
    expect(said).toContain('159,121,937 of 1,972,133,054')
    expect(said).not.toContain('1,031,561,286 of')
  })

  it('a filed percentage in the ownership reading is just the ownership', async () => {
    const { row } = await panel({ stake_percent: 7.3, stake_view: 'ownership', stake_basis: 'filed', filed_percent: 7.3, other_percent: 7.3 })
    const said = menu(row)
    expect(said).toContain('Ownership7.3%')
    expect(said).not.toContain('whole company')
    expect(said).not.toContain('As filed')
  })

  it('in the voting reading the filed number is not repeated when it is the ownership shown beside it', async () => {
    const { row } = await panel({ stake_percent: 51.9, voting_power_pct: 51.9, stake_view: 'voting', stake_basis: 'stated',
                                  filed_percent: 8.1, other_percent: 8.1 })
    const said = menu(row)
    expect(said).toContain('Ownership8.1%')
    expect(said).not.toContain('As filed')
  })

  it('a row without a reading keeps the menu it always had', async () => {
    const { row } = await panel({ stake_percent: 9.7 })
    expect(menu(row)).toContain('Stake9.7%')
  })

  it('says that voting power is shown, and for how many holders nobody states it', async () => {
    await panel(VOTING, { stake_view: 'voting', unknown_owners: 3 })
    expect(screen.getByTestId('voting-reading-note').textContent)
      .toBe('Shown: voting power. Nobody states it for 3 holders, so there is no total.')
  })

  it('says only that voting power is shown when every holder has one', async () => {
    await panel(VOTING, { stake_view: 'voting', unknown_owners: 0, free_float_pct: 2 })
    expect(screen.getByTestId('voting-reading-note').textContent).toBe('Shown: voting power.')
  })

  it('says nothing of the kind in the ownership reading', async () => {
    await panel(OWNERSHIP, { stake_view: 'ownership', unknown_owners: 3 })
    expect(screen.queryByTestId('voting-reading-note')).toBeNull()
  })

  it('fetches the profile again when the switch is turned', async () => {
    const { view } = await panel(OWNERSHIP, undefined, 'ownership')
    const before = mockProfile.mock.calls.length
    view.rerender(<NodePanel node={entityNode('sdh', 'Smith Douglas Homes')} refreshKey={0} stakeView="voting" />)
    await waitFor(() => expect(mockProfile.mock.calls.length).toBe(before + 1))
  })
})

describe("a relationship's own facts, in its menu", () => {
  const openMenuFor = async (relationship: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Grupo Televisa', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'o1', name: 'Fintech Latam', type: 'company' },
                 relationship }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Grupo Televisa')} refreshKey={0} />)
    const row = (await screen.findByText('Fintech Latam')).closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    return document.querySelector('.action-menu__details')
  }

  it('names the security the percentage measures', async () => {
    const d = await openMenuFor({ stake_percent: 9.7,
      share_class: 'Certificados de Participacion Ordinarios (CPOs) and Global D Shares' })
    expect(d?.textContent).toContain('Certificados de Participacion Ordinarios')
    expect(d?.textContent).toContain('9.7%')
  })

  it('lets a long class title wrap instead of truncating it', async () => {
    // The header above is nowrap with an ellipsis; half a class title is worse
    // than none, so these rows must not inherit that.
    const d = await openMenuFor({ stake_percent: 9.7, share_class: 'A very long class title' })
    const dd = d?.querySelector('dd') as HTMLElement
    expect(getComputedStyle(dd).whiteSpace).not.toBe('nowrap')
  })

  it('shows a voting bloc when it differs from the stake', async () => {
    // Altria's shape: 8.1% owned, 51.9% voted under a shareholders' agreement.
    const d = await openMenuFor({ stake_percent: 8.1, voting_power_pct: 51.9 })
    expect(d?.textContent).toContain('8.1%')
    expect(d?.textContent).toContain('51.9%')
  })

  it('says what the row\'s ⚡ marker stands for', async () => {
    // The row shows a bolt and no figures, so the comparison has to be here.
    const d = await openMenuFor({ stake_percent: 8.1, voting_power_pct: 51.9 })
    expect(d?.textContent).toMatch(/more than the 8\.1% held/i)
  })

  it('states a lower voting figure plainly, without the comparison', async () => {
    // Voting below the stake is not the ⚡ case and must not borrow its wording.
    const d = await openMenuFor({ stake_percent: 30, voting_power_pct: 10 })
    expect(d?.textContent).toContain('10%')
    expect(d?.textContent).not.toMatch(/more than/i)
  })

  it('does not repeat the same number as a voting bloc', async () => {
    // A lone filer votes exactly what it owns; printing it twice would imply a
    // distinction that isn't there. One render per test — two in the same test
    // leaves the first menu in the DOM for querySelector to find.
    const d = await openMenuFor({ stake_percent: 5.7, voting_power_pct: 5.7 })
    expect(d?.textContent?.match(/5\.7%/g) ?? []).toHaveLength(1)
  })

  it('shows the filing date without its timestamp', async () => {
    const d = await openMenuFor({ stake_percent: 9.7, source_date: '2025-02-14T00:00:00Z' })
    expect(d?.textContent).toContain('Feb 14, 2025')   // the day, in the viewer's language, never the timestamp
    expect(d?.textContent).not.toContain('T00:00')
  })

  it('adds nothing for a relationship with no such facts', async () => {
    // A Wikidata edge states none of this; its menu must look as it always did.
    expect(await openMenuFor({})).toBeNull()
  })
})


describe('a voting group', () => {
  const render_ = async (type: string, extra: Record<string, unknown> = {}) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'g1', name: 'Voting group · 9 parties', type } as Entity,
      owners: [], executives: [],
      subsidiaries: [{ entity: { id: 'abi', name: 'Anheuser-Busch InBev', type: 'company' },
                       relationship: { voting_power_pct: 52.3 } }],
      group_members: [
        { kind: 'entity', party: { id: 'm1', name: 'Stichting Anheuser-Busch InBev',
                                   type: 'nonprofit' } },
        { kind: 'person', party: { id: 'm2', full_name: 'Jorge Paulo Lemann' } },
      ],
      ...extra,
    } } as never)
    render(<NodePanel node={entityNode('g1', 'Voting group · 9 parties')} refreshKey={0} />)
    await screen.findByText('Anheuser-Busch InBev')
  }

  it('lists the parties to the agreement', async () => {
    // They join over RELATED_TO, so the owners query cannot see them — this
    // section shipped empty the first time for exactly that reason.
    await render_('voting_group')
    expect(screen.getByText(/Parties to the agreement/i)).toBeInTheDocument()
    expect(screen.getByText('Stichting Anheuser-Busch InBev')).toBeInTheDocument()
    expect(screen.getByText('Jorge Paulo Lemann')).toBeInTheDocument()
  })

  it('calls what it holds "Controls", not subsidiaries', async () => {
    await render_('voting_group')
    expect(screen.getByText(/^Controls$/i)).toBeInTheDocument()
  })

  it('leaves an ordinary company alone', async () => {
    await render_('company')
    expect(screen.queryByText(/Parties to the agreement/i)).toBeNull()
    expect(screen.queryByText(/^Controls$/i)).toBeNull()
  })

  it('does not flag a voting group for voting', async () => {
    // "This voting group votes more than it owns" is what a voting group is.
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Anheuser-Busch InBev', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'g1', name: 'Voting group · 9 parties', type: 'voting_group' },
                 relationship: { voting_power_pct: 52.3 } }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Anheuser-Busch InBev')} refreshKey={0} />)
    await screen.findByText('Voting group · 9 parties')
    expect(screen.queryByLabelText(/Special voting/i)).toBeNull()
  })

  it('still flags an ordinary holder whose votes outrun its shares', async () => {
    // Altria: 8.1% owned, 51.9% voted. The marker earns its place there.
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Anheuser-Busch InBev', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'a1', name: 'Altria', type: 'company' },
                 relationship: { stake_percent: 8.1, voting_power_pct: 51.9 } }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Anheuser-Busch InBev')} refreshKey={0} />)
    await screen.findByText('Altria')
    expect(screen.getByLabelText(/Special voting/i)).toBeInTheDocument()
  })
})

describe('the voting marker on what an owner holds', () => {
  const withSubsidiary = async (entityType: string, relationship: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Altria', type: entityType } as Entity,
      owners: [], executives: [],
      subsidiaries: [{ entity: { id: 'abi', name: 'Anheuser-Busch InBev', type: 'company' },
                       relationship }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Altria')} refreshKey={0} />)
    await screen.findByText('Anheuser-Busch InBev')
  }

  it('flags a holding whose votes outrun the shares', async () => {
    // Altria's own panel: 8.1% held, 51.9% voted. Without this the
    // disproportion was visible only from AB InBev's side.
    await withSubsidiary('company', { stake_percent: 8.1, voting_power_pct: 51.9 })
    expect(screen.getByLabelText(/Special voting/i)).toBeInTheDocument()
  })

  it('stays quiet when the holding votes what it owns', async () => {
    await withSubsidiary('company', { stake_percent: 5.7, voting_power_pct: 5.7 })
    expect(screen.queryByLabelText(/Special voting/i)).toBeNull()
  })

  it('stays quiet on a voting group, whose control is voting by definition', async () => {
    await withSubsidiary('voting_group', { stake_percent: null, voting_power_pct: 52.3 })
    expect(screen.queryByLabelText(/Special voting/i)).toBeNull()
  })
})

describe('the counts behind a percentage', () => {
  const openMenu = async (relationship: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Anheuser-Busch InBev', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'a1', name: 'Altria', type: 'company' }, relationship }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Anheuser-Busch InBev')} refreshKey={0} />)
    const row = (await screen.findByText('Altria')).closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    return document.querySelector('.action-menu__details')
  }

  it('shows the holding and the total it is a fraction of', async () => {
    // So the 8.05% above can be checked rather than taken on trust.
    const d = await openMenu({ stake_percent: 8.0534, shares: 159121937,
                               shares_outstanding: 1975847422 })
    expect(d?.textContent).toContain('159,121,937')
    expect(d?.textContent).toContain('1,975,847,422')
  })

  it('says when the total is newer than the filing — the stake was restated against it', async () => {
    // Bevco's 2020 count, AB InBev's 2026 total
    const d = await openMenu({ stake_percent: 5.2158, shares: 102862718, shares_outstanding: 1972133054,
                               denominator_date: '2026-05-15', source_date: '2020-03-10' })
    expect(d?.textContent).toContain('102,862,718 of 1,972,133,054 (total as of May 15, 2026)')
    expect(d?.textContent).toContain('Mar 10, 2020')
  })

  it('the day the numbers are as of, above the day they were filed', async () => {
    const d = await openMenu({ stake_percent: 7.48, event_date: '2026-03-31', source_date: '2026-04-20' })
    expect(d?.textContent).toContain('As ofMar 31, 2026')
    expect(d?.textContent).toContain('FiledApr 20, 2026')
  })

  it('no "as of" line when it is the filing day, or not stated', async () => {
    let d = await openMenu({ stake_percent: 7.48, event_date: '2026-04-20', source_date: '2026-04-20' })
    expect(d?.textContent).not.toContain('As of')
    cleanup()
    d = await openMenu({ stake_percent: 7.48, source_date: '2026-04-20' })
    expect(d?.textContent).not.toContain('As of')
  })

  it('no date when the total is the filing\'s own', async () => {
    const d = await openMenu({ stake_percent: 8.0534, shares: 159121937, shares_outstanding: 1975847422 })
    expect(d?.textContent).not.toContain('total as of')
  })

  it('shows the holding alone when no total was stated', async () => {
    const d = await openMenu({ stake_percent: null, shares: 771096582 })
    expect(d?.textContent).toContain('771,096,582')
    expect(d?.textContent).not.toMatch(/\bof\b/)
  })

  it('says nothing when the filing gave no count', async () => {
    const d = await openMenu({ stake_percent: 5.9 })
    expect(d?.textContent ?? '').not.toMatch(/Shares/i)
  })
})

describe('the count behind a voting bloc', () => {
  const openMenu = async (relationship: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Anheuser-Busch InBev', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'a1', name: 'Altria', type: 'company' }, relationship }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Anheuser-Busch InBev')} refreshKey={0} />)
    const row = (await screen.findByText('Altria')).closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    return document.querySelector('.action-menu__details')
  }

  it('shows the bloc count beside its percentage', async () => {
    const d = await openMenu({ stake_percent: 8.05, shares: 159121937,
                               voting_power_pct: 51.9, voting_shares: 1020598157 })
    expect(d?.textContent).toContain('1,020,598,157')
    expect(d?.textContent).toContain('51.9%')
  })

  it('distinguishes the holding from the bloc', async () => {
    // Both numbers on one filing, and they are not the same fact: 159 million
    // owned, a billion voted.
    const d = await openMenu({ stake_percent: 8.05, shares: 159121937,
                               voting_power_pct: 51.9, voting_shares: 1020598157 })
    expect(d?.textContent).toContain('159,121,937')
    expect(d?.textContent).toContain('1,020,598,157')
  })

  it('shows nothing for a lone filer with no bloc', async () => {
    const d = await openMenu({ stake_percent: 5.7, shares: 32416315 })
    expect(d?.textContent ?? '').not.toMatch(/Voted shares/i)
  })
})

describe("a person's own page shows the bloc they vote in", () => {
  // Three of AB InBev's nine parties are people. PersonView is a separate
  // component from EntityOverview and had no group section at all — the fifth
  // and sixth places this same field had to be added.
  const node: NodeData = {
    id: 'p1', label: 'Jorge Paulo Lemann', nodeType: 'person',
    raw: { id: 'p1', full_name: 'Jorge Paulo Lemann' } as never,
  }

  const renderPerson = async (voting_groups: unknown[]) => {
    vi.mocked(getPersonProfile).mockResolvedValue({ data: {
      person: { id: 'p1', full_name: 'Jorge Paulo Lemann' },
      positions: [], holdings: [], voting_groups,
    } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
    render(<NodePanel node={node} />)
    await screen.findByText('Jorge Paulo Lemann')
  }

  it('lists the group', async () => {
    await renderPerson([{ group: { id: 'g1', name: 'Voting group · 9 parties',
                                   type: 'voting_group' } }])
    expect(await screen.findByText('Voting group · 9 parties')).toBeInTheDocument()
  })

  it('shows no section for someone in no group', async () => {
    await renderPerson([])
    expect(screen.queryByText(/Votes in/i)).toBeNull()
  })
})

describe('one relationship reads the same from every section', () => {
  // The panel parity test. Seven hand-copied rel={} literals drifted — the
  // holdings copy lost `assertedBy`, so a person's rows never showed the
  // multi-source header. One mapper now feeds all of them, and this pins it:
  // the same relationship rendered through owners, subsidiaries and holdings
  // must produce byte-identical menu content.
  const REL = {
    stake_percent: 8.05, voting_power_pct: 51.9, ownership_type: 'minority',
    share_class: 'Ordinary Shares', shares: 159121937,
    shares_outstanding: 1975847422, voting_shares: 1020598157,
    source_url: 'https://sec.example.test/f1', source_id: 'src-1',
    source_date: '2025-02-07', asserted_by: ['SEC EDGAR', 'Wikidata'],
    corroborations: 2,
  }

  const menuText = async (kind: 'owners' | 'subsidiaries' | 'holdings') => {
    cleanup()
    if (kind === 'holdings') {
      vi.mocked(getPersonProfile).mockResolvedValue({ data: {
        person: { id: 'p1', full_name: 'Somebody' },
        positions: [],
        holdings: [{ entity: { id: 'x', name: 'Target Co', type: 'company' },
                     relationship: REL }],
      } } as never)
      vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
      render(<NodePanel node={{ id: 'p1', label: 'Somebody', nodeType: 'person',
                                raw: { id: 'p1', full_name: 'Somebody' } as never }} />)
    } else {
      mockProfile.mockResolvedValue({ data: {
        entity: { id: 'e1', name: 'Centre', type: 'company' } as Entity,
        owners: kind === 'owners'
          ? [{ owner: { id: 'x', name: 'Target Co', type: 'company' }, relationship: REL }] : [],
        subsidiaries: kind === 'subsidiaries'
          ? [{ entity: { id: 'x', name: 'Target Co', type: 'company' }, relationship: REL }] : [],
        executives: [],
      } } as never)
      render(<NodePanel node={entityNode('e1', 'Centre')} refreshKey={0} />)
    }
    const row = (await screen.findByText('Target Co')).closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    const details = document.querySelector('.action-menu__details')?.textContent ?? ''
    const header = document.querySelector('.action-menu__header')?.textContent ?? ''
    return { details, header }
  }

  it('menu details are identical across the three sections', async () => {
    const owners = await menuText('owners')
    const subs = await menuText('subsidiaries')
    const holdings = await menuText('holdings')
    expect(subs.details).toBe(owners.details)
    expect(holdings.details, 'holdings drifted from owners once already')
      .toBe(owners.details)
  })

  it('the multi-source header shows in all three', async () => {
    for (const kind of ['owners', 'subsidiaries', 'holdings'] as const) {
      const { header } = await menuText(kind)
      expect(header, `${kind}`).toBe('SEC EDGAR + Wikidata')
    }
  })
})

describe('a role row carries its sources too', () => {
  it('shows the multi-source header on an executive row', async () => {
    // The four role literals all omitted assertedBy and stale, although
    // RoleRelationship carries both — so a corroborated role could never show
    // its sources. The shared mapper fixed it; this keeps it fixed.
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Centre', type: 'company' } as Entity,
      owners: [], subsidiaries: [],
      executives: [{ person: { id: 'p1', full_name: 'A Boss' },
                     role: { role: 'CEO', source_id: 'src-1',
                             asserted_by: ['SEC EDGAR', 'Wikidata'],
                             corroborations: 2 } }],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Centre')} refreshKey={0} />)
    const row = (await screen.findByText('A Boss')).closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    expect(document.querySelector('.action-menu__header')?.textContent)
      .toBe('SEC EDGAR + Wikidata')
  })
})

describe('a percentage-less holder row still states its size', () => {
  it('owners rows show the share count when no percent exists', async () => {
    // The 13F case: counts known, denominator honestly unknown. "Minority"
    // alone read as missing data — which is how this was reported.
    const p = profile('e1', 'Grupo Televisa')
    p.owners = [{
      owner: { id: 'o1', name: 'Discovery Capital', type: 'fund' } as never,
      relationship: { ownership_type: 'minority', stake_percent: null,
                      shares: 3365400, source_id: 's1' } as never,
    }]
    mockProfile.mockResolvedValue({ data: p } as never)
    mockSources.mockResolvedValue({ data: [] } as never)
    render(<NodePanel node={entityNode('e1', 'Grupo Televisa')} refreshKey={0} />)
    expect(await screen.findByText(/3\.4\s?M shares/i)).toBeTruthy()
  })
})

describe('section counts and source filing types', () => {
  it('Owned by and Founded by carry count pills; executives excludes founders', async () => {
    const p = profile('e1', 'Counted Co')
    p.owners = [{ owner: { id: 'o1', name: 'Owner A', type: 'company' } as never,
                  relationship: { ownership_type: 'minority', stake_percent: 10 } as never }]
    p.executives = [
      { person: { id: 'p1', full_name: 'Fay Founder' } as never,
        role: { role: 'Founder' } as never },
      { person: { id: 'p2', full_name: 'Eve Exec' } as never,
        role: { role: 'CEO' } as never },
    ]
    p.counts = { owners: 42, subsidiaries: 0, executives: 2 } as never
    mockProfile.mockResolvedValue({ data: p } as never)
    render(<NodePanel node={entityNode('e1', 'Counted Co')} refreshKey={0} />)

    await screen.findByText('Owner A')
    expect(screen.getByText('42')).toBeTruthy()      // owners count, from the payload
    // founders pill = 1; executives pill = 2 total − 1 founder = 1
    const pills = screen.getAllByText('1')
    expect(pills.length).toBeGreaterThanOrEqual(2)
  })

  it('a source row shows its filing type after the name', async () => {
    const p = profile('e1', 'Filed Co')
    mockProfile.mockResolvedValue({ data: p } as never)
    mockSources.mockResolvedValue({ data: [
      { id: 's1', name: 'SEC EDGAR', type: 'register', credibility_score: 98,
        url: 'https://example.test/f', filing_type: '13F' },
      { id: 's2', name: 'GLEIF', type: 'register', credibility_score: 92 },
    ] } as never)
    const { container } = render(<NodePanel node={entityNode('e1', 'Filed Co')} refreshKey={0} />)

    // Sources is a collapsed section; open it first.
    const toggle = await screen.findByRole('button', { name: /Sources/i })
    await userEvent.click(toggle)
    // The name sits beside an icon element, so match on the row's textContent.
    const names = [...container.querySelectorAll('.source-item__name')]
      .map(el => el.textContent?.trim())
    expect(names).toContain('SEC EDGAR · 13F')
    expect(names).toContain('GLEIF')                 // no filing type → plain name
  })
})

describe('the company logo', () => {
  const LOGO = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bd/T.svg/250px-T.svg.png'

  it('a stored logo_url is never loaded by the browser — the logo comes through our API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    vi.mocked(getMediaImage).mockRejectedValue(new Error('404'))
    const p = profile('e1', 'Logo Co')
    ;(p.entity as { logo_url?: string }).logo_url = LOGO
    mockProfile.mockResolvedValue({ data: p } as never)
    const { container } = render(<NodePanel node={entityNode('e1', 'Logo Co')} refreshKey={0} />)
    await screen.findByText('Logo Co')
    await waitFor(() => expect(getMediaImage).toHaveBeenCalledWith('entity', 'e1'))
    expect(container.querySelector('.panel-logo')).toBeNull()
    expect(fetchSpy.mock.calls.map(c => String(c[0]))
      .filter(u => u.includes('wikimedia.org') || u.includes('wikipedia.org'))).toHaveLength(0)
    fetchSpy.mockRestore()
  })
})

describe('the web link renders at the panel top, not in the details', () => {
  it('a stated website is an anchor in the meta block, no toggle needed', async () => {
    const p = profile('e1', 'Linked Co')
    ;(p.entity as { website?: string }).website = 'https://www.linked.test/about'
    mockProfile.mockResolvedValue({ data: p } as never)
    const { container } = render(<NodePanel node={entityNode('e1', 'Linked Co')} refreshKey={0} />)
    await screen.findByText('Linked Co')
    const links = [...container.querySelectorAll('.panel-meta .meta-value--link')] as HTMLAnchorElement[]
    expect(links[0]?.getAttribute('href')).toBe('https://www.linked.test/about')
    expect(links[0]?.getAttribute('target')).toBe('_blank')
    expect(links[0]?.textContent).toContain('linked.test')
    // …and the web search stays beside it, not withdrawn because a site is known
    expect(links[1]?.getAttribute('href')).toBe('https://www.google.com/search?q=Linked%20Co')
  })

  it('without a website the same spot offers a Google search for the name', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'Linkless Co') } as never)
    const { container } = render(<NodePanel node={entityNode('e1', 'Linkless Co')} refreshKey={0} />)
    await screen.findByText('Linkless Co')
    const a = container.querySelector('.panel-meta .meta-value--link') as HTMLAnchorElement
    expect(a?.getAttribute('href')).toBe('https://www.google.com/search?q=Linkless%20Co')
    expect(a?.getAttribute('target')).toBe('_blank')
    expect(a?.textContent).toContain('Google')
  })
})

// ── Graph focus: which owner/subsidiary row the graph should grow ────────────
describe('NodePanel graph focus', () => {
  const focusProfile = (): FullProfile => ({
    entity: { id: 'e1', name: 'Hub Co', type: 'company' } as Entity,
    owners: [
      { owner: { id: 'own1', name: 'Owner One', type: 'company' } as Entity,
        relationship: { stake_percent: 60 } },
      { owner: { id: 'p1', full_name: 'Pat Person' } as never,
        relationship: { stake_percent: 10 } },
    ],
    subsidiaries: [
      { entity: { id: 'sub1', name: 'Sub One', type: 'company' } as Entity,
        relationship: { stake_percent: 100 } },
    ],
    executives: [
      { person: { id: 'x1', full_name: 'Exec Person' } as never, role: { role: 'CEO' } as never },
    ],
  })

  beforeEach(() => {
    mockProfile.mockResolvedValue({ data: focusProfile() } as never)
  })

  it('marks owner and subsidiary rows with their graph id, and nothing else', async () => {
    render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}} />)
    await screen.findByText('Sub One')
    const ids = [...document.querySelectorAll('[data-graph-focus]')].map(el => el.getAttribute('data-graph-focus'))
    expect(ids.sort()).toEqual(['own1', 'p1', 'sub1'])
    expect(screen.getByText('Exec Person').closest('[data-graph-focus]')).toBeNull()
  })

  it('a box tapped in the graph: its row is lit and brought into view, and stays lit', async () => {
    const revealed: string[] = []
    const orig = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) { revealed.push(this.getAttribute('data-graph-focus') ?? '') }
    try {
      render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}} graphPickId="sub1" />)
      await screen.findByText('Sub One')
      const row = document.querySelector('[data-graph-focus="sub1"]')!
      await waitFor(() => expect(row.classList.contains('rel-item--graph-pick')).toBe(true))
      expect(revealed).toContain('sub1')
      expect(document.querySelectorAll('.rel-item--graph-pick')).toHaveLength(1)
    } finally {
      HTMLElement.prototype.scrollIntoView = orig
    }
  })

  it('a pick while the Timeline is open brings the Overview back, year kept, and lights the row', async () => {
    const onPickMiss = vi.fn()
    const { rerender } = render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}} asOf="2019-12-31" onPickMiss={onPickMiss} />)
    await screen.findByText('Sub One')
    await userEvent.click(screen.getByRole('button', { name: /timeline/i }))
    expect(screen.queryByText('Sub One')).toBeNull()                      // the Timeline view
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}} asOf="2019-12-31" onPickMiss={onPickMiss} graphPickId="sub1" />)
    const row = await screen.findByText('Sub One')                         // the Overview again
    await waitFor(() => expect(row.closest('[data-graph-focus]')!.classList.contains('rel-item--graph-pick')).toBe(true))
    expect(screen.getByRole('button', { name: /overview/i }).className).toContain('panel-tab--active')
    expect(onPickMiss).not.toHaveBeenCalled()
  })

  it('a pick inside the collapsed "Held indirectly" group opens the group and lights the row', async () => {
    // Faraday Capital sits under Berkshire as an indirect holding: its row is in
    // a group that starts collapsed, so the DOM had no row and the pick missed.
    const sub = (id: string, name: string, relationship: Record<string, unknown>) =>
      ({ entity: { id, name, type: 'company' } as Entity, relationship })
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Hub Co', type: 'company' } as Entity,
      owners: [], executives: [],
      subsidiaries: [sub('d0', 'Direct 0', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d1', 'Direct 1', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d2', 'Direct 2', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d3', 'Direct 3', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d4', 'Direct 4', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d5', 'Direct 5', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d6', 'Direct 6', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d7', 'Direct 7', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d8', 'Direct 8', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d9', 'Direct 9', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d10', 'Direct 10', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d11', 'Direct 11', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('d12', 'Direct 12', { stake_percent: 100, direct_or_indirect: 'direct' }), sub('far', 'Faraday Capital', { direct_or_indirect: 'indirect' })],
    } } as never)
    const onPickMiss = vi.fn()
    const { rerender } = render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}} onPickMiss={onPickMiss} />)
    await screen.findByText('Direct 0')
    expect(screen.queryByText('Faraday Capital')).toBeNull()                 // inside the closed group
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}} onPickMiss={onPickMiss} graphPickId="far" />)
    const row = await screen.findByText('Faraday Capital')                   // the group opened
    await waitFor(() => expect(row.closest('[data-graph-focus]')!.classList.contains('rel-item--graph-pick')).toBe(true))
    expect(onPickMiss).not.toHaveBeenCalled()
  })

  it('a pick the panel does not list is reported back; one it lists is not', async () => {
    const onPickMiss = vi.fn()
    render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}} onPickMiss={onPickMiss} graphPickId="stranger" />)
    await screen.findByText('Sub One')
    await waitFor(() => expect(onPickMiss).toHaveBeenCalledWith('stranger'))
    expect(onPickMiss).not.toHaveBeenCalledWith('sub1')
  })

  it("a person's panel has no rows to pick: every pick is reported back", async () => {
    const onPickMiss = vi.fn()
    render(<NodePanel node={{ id: 'p1', label: 'A Person', nodeType: 'person', raw: {} as never }} refreshKey={0} onPickMiss={onPickMiss} graphPickId="sub1" />)
    await waitFor(() => expect(onPickMiss).toHaveBeenCalledWith('sub1'))
  })

  it('desktop: reports the hovered row, and null when the mouse leaves the rows', async () => {
    const onFocus = vi.fn()
    render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                      onGraphFocus={onFocus} graphFocusMode="hover" />)
    await screen.findByText('Sub One')

    fireEvent.mouseOver(screen.getByText('Owner One'))
    expect(onFocus).toHaveBeenLastCalledWith('own1')
    fireEvent.mouseOver(screen.getByText('Sub One'))
    expect(onFocus).toHaveBeenLastCalledWith('sub1')
    // a row that is not an owner/subsidiary clears it
    fireEvent.mouseOver(screen.getByText('Exec Person'))
    expect(onFocus).toHaveBeenLastCalledWith(null)
    fireEvent.mouseOver(screen.getByText('Sub One'))
    expect(onFocus).toHaveBeenLastCalledWith('sub1')
    // leaving the overview altogether clears it (mouseleave does not bubble, so
    // it is fired on the scope itself: the block inside the scrolling body)
    const scope = document.querySelector('.node-panel__scroll')!.firstElementChild as HTMLElement
    expect(scope.contains(screen.getByText('Sub One'))).toBe(true)
    fireEvent.mouseLeave(scope)
    expect(onFocus).toHaveBeenLastCalledWith(null)
  })

  it('desktop: repeated hovers of one row report it once', async () => {
    const onFocus = vi.fn()
    render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                      onGraphFocus={onFocus} graphFocusMode="hover" />)
    await screen.findByText('Sub One')
    fireEvent.mouseOver(screen.getByText('Sub One'))
    fireEvent.mouseOver(screen.getByText('Sub One'))
    expect(onFocus.mock.calls.filter(c => c[0] === 'sub1')).toHaveLength(1)
  })

  it('clears the focus when the panel goes away', async () => {
    const onFocus = vi.fn()
    const { unmount } = render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0}
                                  onNavigate={() => {}} onGraphFocus={onFocus} graphFocusMode="hover" />)
    await screen.findByText('Sub One')
    fireEvent.mouseOver(screen.getByText('Owner One'))
    unmount()
    expect(onFocus).toHaveBeenLastCalledWith(null)
  })

  it('the row of the node in focus is marked darker, in both modes, and moves with the focus', async () => {
    // the graph grows and darkens the box of the focused row; the row itself
    // says so too — on a phone, where nothing is hovered, this is the only sign
    const marked = () => [...document.querySelectorAll('.rel-item--graph-focus')]
      .map(el => el.getAttribute('data-graph-focus'))
    const { rerender } = render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0}
                                          onNavigate={() => {}} graphFocusMode="center" graphFocusId={null} />)
    await screen.findByText('Sub One')
    expect(marked()).toEqual([])
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                        graphFocusMode="center" graphFocusId="sub1" />)
    expect(marked()).toEqual(['sub1'])
    // independent of the desktop hover glow: both can be on, on different rows
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                        graphFocusMode="hover" graphFocusId="own1" graphHoverId="sub1" />)
    expect(marked()).toEqual(['own1'])
    expect([...document.querySelectorAll('.rel-item--graph-hover')].map(el => el.getAttribute('data-graph-focus'))).toEqual(['sub1'])
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                        graphFocusMode="hover" graphFocusId={null} />)
    expect(marked()).toEqual([])
  })

  it('desktop: the row of the graph node under the mouse lights up, and moves with it', async () => {
    const lit = () => [...document.querySelectorAll('.rel-item--graph-hover')]
      .map(el => el.getAttribute('data-graph-focus'))
    const { rerender } = render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0}
                                          onNavigate={() => {}} graphHoverId={null} />)
    await screen.findByText('Sub One')
    expect(lit()).toEqual([])
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                        graphHoverId="sub1" />)
    expect(lit()).toEqual(['sub1'])
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                        graphHoverId="own1" />)
    expect(lit()).toEqual(['own1'])
    // a node without a row (the hub, an executive) lights nothing
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                        graphHoverId="e1" />)
    expect(lit()).toEqual([])
    rerender(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                        graphHoverId={null} />)
    expect(lit()).toEqual([])
  })

  it('a hover that arrives before the lists have loaded still lights the row', async () => {
    render(<NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                      graphHoverId="sub1" />)
    await screen.findByText('Sub One')
    await waitFor(() => expect(document.querySelector('.rel-item--graph-hover')
      ?.getAttribute('data-graph-focus')).toBe('sub1'))
  })

  it('mobile: reports the row at the scrolling panel’s centre as it scrolls', async () => {
    const onFocus = vi.fn()
    const box = (top: number, height: number) =>
      ({ top, bottom: top + height, height, left: 0, right: 300, width: 300, x: 0, y: top,
         toJSON: () => ({}) }) as DOMRect
    // The panel's own scrolling body (under its tab bar), 0..400 on screen →
    // centre line at 200. The phone's .mobile-panel around it no longer scrolls.
    const { container } = render(
      <div className="mobile-panel">
        <NodePanel node={entityNode('e1', 'Hub Co')} refreshKey={0} onNavigate={() => {}}
                   onGraphFocus={onFocus} graphFocusMode="center" />
      </div>)
    await screen.findByText('Sub One')
    const panel = container.querySelector('.node-panel__scroll') as HTMLElement
    panel.getBoundingClientRect = () => box(0, 400)
    const row = (id: string) => document.querySelector(`[data-graph-focus="${id}"]`) as HTMLElement
    // "Scroll" so that the subsidiary row sits across the centre line.
    row('own1').getBoundingClientRect = () => box(100, 30)
    row('p1').getBoundingClientRect = () => box(140, 30)
    row('sub1').getBoundingClientRect = () => box(190, 30)
    fireEvent.scroll(panel)
    await waitFor(() => expect(onFocus).toHaveBeenLastCalledWith('sub1'))
    // Scroll on: the owner row now crosses the centre.
    row('own1').getBoundingClientRect = () => box(185, 30)
    row('p1').getBoundingClientRect = () => box(225, 30)
    row('sub1').getBoundingClientRect = () => box(275, 30)
    fireEvent.scroll(panel)
    await waitFor(() => expect(onFocus).toHaveBeenLastCalledWith('own1'))
    // And past the lists entirely: nothing near the centre any more.
    for (const id of ['own1', 'p1', 'sub1']) row(id).getBoundingClientRect = () => box(-200, 30)
    fireEvent.scroll(panel)
    await waitFor(() => expect(onFocus).toHaveBeenLastCalledWith(null))
  })
})

describe('the subsidiary list in "all levels" mode', () => {
  const ent = (id: string, name: string) => ({ id, name, type: 'company' })
  const tree = {
    root_id: 'e1',
    nodes: [
      { entity: ent('prosus', 'Prosus N.V.'), parent_id: 'e1', depth: 1 },
      { entity: ent('other', 'Aardvark Ltd'), parent_id: 'e1', depth: 1 },
      { entity: ent('mih', 'MIH Internet Holdings B.V.'), parent_id: 'prosus', depth: 2 },
      { entity: ent('dante', 'Dante International SA'), parent_id: 'mih', depth: 3 },
    ],
    edges: [
      { from_id: 'e1', to_id: 'prosus', depth: 1, relationship: { stake_percent: 60 } },
      { from_id: 'e1', to_id: 'other', depth: 1, relationship: {} },
      { from_id: 'prosus', to_id: 'mih', depth: 2, relationship: {} },
      { from_id: 'mih', to_id: 'dante', depth: 3, relationship: {} },
    ],
    truncated: false,
  }

  const show = async (allLevels: boolean, t: unknown = tree) => {
    vi.mocked(getSubsidiaryTree).mockResolvedValue({ data: t } as never)
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Naspers', type: 'company' } as Entity,
      owners: [], executives: [],
      subsidiaries: [{ entity: ent('prosus', 'Prosus N.V.'), relationship: { stake_percent: 60 } }],
      counts: { subsidiaries: 1 },
    } } as never)
    const { rerender } = render(<NodePanel node={entityNode('e1', 'Naspers')} refreshKey={0} allLevels={allLevels} />)
    await screen.findByText('Naspers')
    return rerender
  }

  it('comes and goes in the open panel with the switch', async () => {
    const rerender = await show(false)
    expect(screen.queryByText('Dante International SA')).toBeNull()
    rerender(<NodePanel node={entityNode('e1', 'Naspers')} refreshKey={0} allLevels />)
    expect(await screen.findByText('Dante International SA')).toBeInTheDocument()
    rerender(<NodePanel node={entityNode('e1', 'Naspers')} refreshKey={0} allLevels={false} />)
    await waitFor(() => expect(screen.queryByText('Dante International SA')).toBeNull())
    expect(screen.getByText('Prosus N.V.')).toBeInTheDocument()
  })

  it('lists the whole tree depth-first, each company indented under its parent', async () => {
    await show(true)
    expect(await screen.findByText('Subsidiaries — all levels')).toBeInTheDocument()
    const rows = [...document.querySelectorAll('.rel-tree__row')] as HTMLElement[]
    expect(rows.map(r => r.textContent?.replace(/Majority.*|Owned.*/, '').trim()))
      .toEqual(['Prosus N.V.', 'MIH Internet Holdings B.V.', 'Dante International SA', 'Aardvark Ltd'])
    expect(rows.map(r => r.dataset.depth)).toEqual(['1', '2', '3', '1'])
    expect(rows.map(r => r.style.paddingLeft)).toEqual(['0px', '14px', '28px', '0px'])
    expect(screen.getByText('4')).toBeInTheDocument()          // the tree's count, not the profile's 1
  })

  it('a capped tree says so at the top, before the rows, and the heading counts the whole tree', async () => {
    await show(true, { ...tree, truncated: true, total: 4423 })
    const section = screen.getByText('Subsidiaries — all levels').closest('.panel-section')!
    expect(section.textContent).toContain('4,423')                       // the whole tree, not the rows shown
    const note = section.querySelector('[role="note"]')!
    expect(note.textContent).toMatch(/showing the first 4 of 4,423 companies/)
    const firstRow = section.querySelector('.rel-tree__row')!
    expect(note.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()   // note above the rows
  })

  it('a capped tree whose count also gave up says the rows shown', async () => {
    await show(true, { ...tree, truncated: true, total: null })
    const note = document.querySelector('.panel-section [role="note"]')!
    expect(note.textContent).toMatch(/showing the first 4 companies/)
    expect(screen.getByText('Subsidiaries — all levels').closest('.panel-section')!.textContent).toContain('4')
  })

  it('off: the flat list of direct holdings, and no tree is fetched', async () => {
    vi.mocked(getSubsidiaryTree).mockClear()
    await show(false)
    expect(screen.getByText('Prosus N.V.')).toBeInTheDocument()
    expect(screen.queryByText('Subsidiaries — all levels')).toBeNull()
    expect(document.querySelector('.rel-tree__row')).toBeNull()
    expect(getSubsidiaryTree).not.toHaveBeenCalled()
  })

  it('a truncated tree says so', async () => {
    await show(true, { ...tree, truncated: true })
    expect(await screen.findByRole('note')).toHaveTextContent('The tree is large: showing the first 4 companies')
  })
})

describe('the as-of view in the panel', () => {
  const owner = (id: string, rel: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ({ owner: { id, name: id, type: 'company', ...extra }, relationship: rel })

  const showAsOf = async (asOf: string | null, owners: unknown[]) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Acme Corp', type: 'company' } as Entity,
      owners, subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} asOf={asOf} />)
    await screen.findByText('Acme Corp')
  }

  it('fetches the profile as of the day', async () => {
    await showAsOf('2019-12-31', [])
    expect(mockProfile).toHaveBeenCalledWith('e1', '2019-12-31')
  })

  it('dims a row the sources do not document for the year and drops a party founded later', async () => {
    await showAsOf('2019-12-31', [
      owner('Documented', { since: '2010-01-01' }),
      owner('Undocumented', { source_date: '2025-06-30' }),
      owner('TooYoung', { since: '2010-01-01' }, { founded: 2021 }),
    ])
    expect(screen.getByText('Documented').closest('.rel-item')).not.toHaveClass('rel-item--unknown')
    const dim = screen.getByText('Undocumented').closest('.rel-item')!
    expect(dim).toHaveClass('rel-item--unknown')
    expect(dim).toHaveAttribute('title', 'Not documented for 2019 — the sources only confirm it later')
    expect(screen.queryByText('TooYoung')).toBeNull()
  })

  it('in the present nothing is dimmed and nothing new is dropped', async () => {
    await showAsOf(null, [owner('Undocumented', { source_date: '2025-06-30' }), owner('Young', {}, { founded: 2021 })])
    expect(mockProfile).toHaveBeenCalledWith('e1', null)
    expect(screen.getByText('Undocumented').closest('.rel-item')).not.toHaveClass('rel-item--unknown')
    expect(screen.getByText('Young')).toBeInTheDocument()
  })
})

describe('"all levels" and the as-of day together', () => {
  it('fetches the tree as of the day and dims a row the sources do not document for it', async () => {
    const ent = (id: string, name: string) => ({ id, name, type: 'company' })
    vi.mocked(getSubsidiaryTree).mockResolvedValue({ data: {
      root_id: 'e1',
      nodes: [{ entity: ent('a', 'Documented Ltd'), parent_id: 'e1', depth: 1 },
              { entity: ent('b', 'Later Listed Ltd'), parent_id: 'a', depth: 2 }],
      edges: [{ from_id: 'e1', to_id: 'a', depth: 1, relationship: { since: '2010-01-01' } },
              { from_id: 'a', to_id: 'b', depth: 2, relationship: { since: '2023-06-30', since_basis: 'first_listed' } }],
      truncated: false,
    } } as never)
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Acme Corp', type: 'company' } as Entity,
      owners: [], subsidiaries: [], executives: [],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} allLevels asOf="2019-12-31" />)
    await screen.findByText('Subsidiaries — all levels')
    expect(getSubsidiaryTree).toHaveBeenLastCalledWith('e1', '2019-12-31')
    expect(screen.getByText('Documented Ltd').closest('.rel-item')).not.toHaveClass('rel-item--unknown')
    expect(screen.getByText('Later Listed Ltd').closest('.rel-item')).toHaveClass('rel-item--unknown')
  })
})

describe('the order of the company panel: its own facts first', () => {
  it('puts Details (collapsed) and Founded by right under the top facts, before who owns it', async () => {
    const p = profile('e1', 'Acme Corp')
    p.entity = { ...p.entity, legal_form: 'Limited company', founded: 1975 } as never
    p.owners = [{ owner: { id: 'o1', name: 'Big Holder', type: 'company' } as never,
                  relationship: { stake_percent: 60, source_id: 's1' } as never }]
    p.subsidiaries = [{ entity: { id: 'c1', name: 'Child Ltd', type: 'company' } as never,
                        relationship: { stake_percent: 100, source_id: 's1' } as never }]
    p.executives = [
      { person: { id: 'f1', full_name: 'Fay Founder' } as never, role: { role: 'Founder', source_id: 's1' } as never },
      { person: { id: 'x1', full_name: 'Ed Exec' } as never, role: { role: 'CEO', source_id: 's1' } as never },
    ]
    mockProfile.mockResolvedValue({ data: p } as never)
    mockSources.mockResolvedValue({ data: [] } as never)
    const { container } = render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Fay Founder')

    // a section's title, with or without its count pill ("Founded by 1")
    const at = (title: string) => {
      const hits = [...container.querySelectorAll('*')].filter(e => new RegExp(`^${title}( \\d+)?$`).test((e.textContent ?? '').trim()))
      expect(hits.length, title).toBeGreaterThan(0)
      return hits[hits.length - 1] as Element          // the innermost
    }
    const before = (a: Element, b: Element) =>
      expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const meta = container.querySelector('.panel-meta') as Element
    const details = at('Details'), founded = at('Founded by'), owned = at('Owned by')
    before(meta, details)
    before(details, founded)
    before(founded, owned)
    before(owned, at('Subsidiaries'))
    before(at('Subsidiaries'), at('Executives'))
    // still collapsed: its rows are not rendered until it is opened
    expect(details.closest('[aria-expanded]')?.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Limited company')).toBeNull()
  })
})

describe('the spreadsheet export button', () => {
  it('asks for the spreadsheet of the company whose panel is open', async () => {
    mockProfile.mockResolvedValue({ data: profile('lei:X', 'Acme Corp') } as Awaited<ReturnType<typeof getFullProfile>>)
    const onExportSpreadsheet = vi.fn()
    render(<NodePanel node={entityNode('lei:X', 'Acme Corp')} refreshKey={0} onExportSpreadsheet={onExportSpreadsheet} />)
    await screen.findByText('Acme Corp')
    await userEvent.click(screen.getByRole('button', { name: /Spreadsheet \(\.ods\)/ }))
    expect(onExportSpreadsheet).toHaveBeenCalledWith('lei:X')
    expect(screen.queryByText(/CSV/)).toBeNull()
  })

  it('is not offered when there is no handler', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'Acme Corp') } as Awaited<ReturnType<typeof getFullProfile>>)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')
    expect(screen.queryByRole('button', { name: /Spreadsheet/ })).toBeNull()
  })
})

describe('company names in the viewer\'s order', () => {
  const korea = { id: 'kr', name: '네슬레코리아 유한책임회사', other_names: ['Nestle Korea'], type: 'company' } as Entity
  afterEach(() => { setViewerLanguages(null); cleanup() })

  it('the header: the Latin name as title, the legal name under it, marked as such', async () => {
    setViewerLanguages(['de-AT'])
    mockProfile.mockResolvedValue({ data: { entity: korea, owners: [], subsidiaries: [], executives: [] } } as never)
    render(<NodePanel node={entityNode('kr', 'Nestle Korea')} refreshKey={0} />)
    expect(await screen.findByText('Nestle Korea', { selector: 'h1' })).toBeInTheDocument()
    const alt = document.querySelector('.panel-name-alt')!
    expect(alt).toHaveTextContent('네슬레코리아 유한책임회사')
    expect(alt).toHaveTextContent('legal name')
    // the browser takes the font by it, and a screen reader the voice
    expect(alt.querySelector('.panel-name-alt__name')).toHaveAttribute('lang', 'ko')
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveAttribute('lang')
  })

  it('for a reader of Hangul the other way round', async () => {
    setViewerLanguages(['ko-KR', 'en'])
    mockProfile.mockResolvedValue({ data: { entity: korea, owners: [], subsidiaries: [], executives: [] } } as never)
    render(<NodePanel node={entityNode('kr', 'x')} refreshKey={0} />)
    expect(await screen.findByText('네슬레코리아 유한책임회사', { selector: 'h1' })).toBeInTheDocument()
    expect(document.querySelector('.panel-name-alt')).toHaveTextContent('Nestle Korea')
    expect(document.querySelector('.panel-name-alt')).toHaveTextContent('in Latin script')
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'ko')
    expect(document.querySelector('.panel-name-alt__name')).not.toHaveAttribute('lang')
  })

  it('a row hands the graph the name the viewer reads (entityToNode)', () => {
    setViewerLanguages(['en'])
    expect(entityToNode(korea).label).toBe('Nestle Korea')
    setViewerLanguages(['ko'])
    expect(entityToNode(korea).label).toBe('네슬레코리아 유한책임회사')
  })

  it('no second line for a Latin name', async () => {
    mockProfile.mockResolvedValue({ data: profile('e1', 'Acme Corp') } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp', { selector: 'h1' })
    expect(document.querySelector('.panel-name-alt')).toBeNull()
  })

  it('rows: subsidiary and owner in the first name, the other on hover', async () => {
    setViewerLanguages(['en'])
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'n', name: 'Nestle S.A.', type: 'company' } as Entity,
      owners: [{ owner: { ...korea, id: 'o' }, relationship: { stake_percent: 1 } }],
      subsidiaries: [{ entity: korea, relationship: { stake_percent: 100 } }],
      executives: [],
    } } as never)
    render(<NodePanel node={entityNode('n', 'Nestle S.A.')} refreshKey={0} />)
    const rows = await screen.findAllByText('Nestle Korea')
    expect(rows).toHaveLength(2)
    for (const r of rows) expect(r).toHaveAttribute('title', '네슬레코리아 유한책임회사')
    expect(screen.queryByText('네슬레코리아 유한책임회사')).toBeNull()
  })
})

describe('companies below a subsidiary', () => {
  const sub = (id: string, name: string, relationship: Record<string, unknown>) =>
    ({ entity: { id, name, type: 'company' } as Entity, relationship })
  const show = async (subsidiaries: unknown[], descendants_truncated = false) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Parent Co', type: 'company' } as Entity,
      owners: [], executives: [], subsidiaries, descendants_truncated,
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Parent Co')} refreshKey={0} />)
    await screen.findByText('Parent Co')
  }

  it('says how many sit below a holding, and nothing below a leaf', async () => {
    await show([sub('s1', 'Holding Sub', { stake_percent: 100, descendants: 12 }),
                sub('s2', 'Leaf Sub', { stake_percent: 100, descendants: 0 }),
                sub('s3', 'Unknown Sub', { stake_percent: 100 })])
    const badge = screen.getByText('12 subsidiaries')
    expect(badge.className).toBe('rel-item__below')
    expect(badge.closest('.rel-item')!.textContent).toContain('Holding Sub')
    // beneath the ownership badge, the two as one column at the row's end
    const stack = badge.closest('.rel-item__stack')!
    expect(stack.querySelector('.ownership-badge')).toBeTruthy()
    expect(stack.querySelector('.ownership-badge')!.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelectorAll('.rel-item__below')).toHaveLength(1)
  })

  it('writes a lower bound as ≥ 12 when the walk behind it was capped', async () => {
    await show([sub('s1', 'Holding Sub', { stake_percent: 100, descendants: 12 }),
                sub('s2', 'Leaf Sub', { stake_percent: 100, descendants: 0 })], true)
    expect(screen.getByText('≥ 12 subsidiaries')).toBeInTheDocument()
    expect(document.querySelectorAll('.rel-item__below')).toHaveLength(1)   // a 0 floor is still nothing to say
  })

  it('does not reorder the list: stake, then name, as before', async () => {
    await show([sub('s1', 'Zed Sub', { stake_percent: 100, descendants: 0 }),
                sub('s2', 'Alpha Sub', { stake_percent: 100, descendants: 40 }),
                sub('s3', 'Minor Sub', { stake_percent: 10, descendants: 400 })])
    const names = [...document.querySelectorAll('.rel-item__name')].map(n => n.textContent)
    expect(names).toEqual(['Alpha Sub', 'Zed Sub', 'Minor Sub'])
  })

  it('shows it on each row of the whole tree, from the placing holding', async () => {
    const ent = (id: string, name: string) => ({ id, name, type: 'company' })
    vi.mocked(getSubsidiaryTree).mockResolvedValue({ data: {
      root_id: 'e1', truncated: true,
      nodes: [{ entity: ent('a', 'Alpha Holding'), parent_id: 'e1', depth: 1 },
              { entity: ent('b', 'Beta Leaf'), parent_id: 'a', depth: 2 }],
      edges: [{ from_id: 'e1', to_id: 'a', depth: 1, relationship: { descendants: 1, stake_percent: 100, ownership_type: 'full' } },
              { from_id: 'a', to_id: 'b', depth: 2, relationship: { descendants: 0 } }],
    } } as never)
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Parent Co', type: 'company' } as Entity,
      owners: [], executives: [], subsidiaries: [sub('a', 'Alpha Holding', { descendants: 1 })],
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Parent Co')} refreshKey={0} allLevels />)
    await screen.findByText('Beta Leaf')
    expect(screen.getByText('≥ 1 subsidiary').closest('.rel-tree__row')!.textContent).toContain('Alpha Holding')
    const row = screen.getByText('≥ 1 subsidiary').closest('.rel-tree__row')!
    const below = row.querySelector('.rel-item__below')!, stake = row.querySelector('.ownership-badge')!
    expect(below.closest('.rel-item__stack')).toBe(stake.closest('.rel-item__stack'))
    expect(stake.compareDocumentPosition(below) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelectorAll('.rel-item__below')).toHaveLength(1)
    vi.mocked(getSubsidiaryTree).mockClear()
  })
})

/**
 * The image and its credit.
 *
 * The browser no longer fetches a photo from Wikipedia or a logo from
 * Wikimedia: both come through our API with the licence credit, shown as a
 * visible caption under the image and as a row in the Sources list. A node
 * the API has no licensed image for shows none, and never a stored logo_url.
 */
describe('the image and its credit', () => {
  const credit = (over: Record<string, unknown> = {}) => ({
    url: '/media/entity/e1/file', author: 'Jane Doe', license: 'CC BY-SA 4.0',
    license_url: 'https://creativecommons.org/licenses/by-sa/4.0',
    file_page: 'https://commons.wikimedia.org/wiki/File:Acme.svg',
    attribution_required: true, source: 'Wikimedia Commons', ...over,
  })
  const mockMedia = vi.mocked(getMediaImage)

  it('a company logo comes from our API and carries its caption and a sources row', async () => {
    mockMedia.mockResolvedValue({ data: credit() } as never)
    mockProfile.mockResolvedValue({ data: { ...profile('e1', 'Acme Corp'),
      entity: { id: 'e1', name: 'Acme Corp', type: 'company', logo_url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Acme.svg' } } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    const img = await screen.findByAltText('Acme Corp') as HTMLImageElement
    expect(img.src).toBe('https://api.example.test/v1/media/entity/e1/file')
    expect(mockMedia).toHaveBeenCalledWith('entity', 'e1')
    const caption = screen.getByTestId('image-credit')
    expect(caption.textContent).toBe('Logo: Jane Doe · CC BY-SA 4.0 · Wikimedia Commons')
    const links = caption.querySelectorAll('a')
    expect(links[0].getAttribute('href')).toBe('https://commons.wikimedia.org/wiki/File:Acme.svg')
    expect(links[1].getAttribute('href')).toBe('https://creativecommons.org/licenses/by-sa/4.0')
    await userEvent.click(screen.getByRole('button', { name: /Sources/i }))
    const row = screen.getByTestId('image-source')
    expect(row.textContent).toContain('Wikimedia Commons · Logo')
    expect(row.textContent).toContain('CC BY-SA 4.0')
    expect(row.textContent).toContain('Jane Doe')
  })

  it('a public-domain file with no author named is credited by licence and source', async () => {
    mockMedia.mockResolvedValue({ data: credit({ author: null, license: 'Public domain', license_url: null,
                                                  attribution_required: false }) } as never)
    mockProfile.mockResolvedValue({ data: profile('e1', 'Acme Corp') } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    const caption = await screen.findByTestId('image-credit')
    expect(caption.textContent).toBe('Logo: Public domain · Wikimedia Commons')
    // No licence text to link to: the licence links to the file page instead.
    expect(caption.querySelectorAll('a')[0].getAttribute('href')).toBe('https://commons.wikimedia.org/wiki/File:Acme.svg')
  })

  it('a person\'s portrait is captioned as a photo', async () => {
    mockMedia.mockResolvedValue({ data: credit({ url: '/media/person/p1/file' }) } as never)
    mockProfile.mockResolvedValue({ data: {} } as never)
    const person = { id: 'p1', first_name: 'A', last_name: 'B', full_name: 'A B', wikipedia_url: 'https://en.wikipedia.org/wiki/A_B' }
    vi.mocked(getPersonProfile).mockResolvedValue({ data: { person, positions: [], holdings: [] } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
    render(<NodePanel node={{ id: 'p1', label: 'A B', nodeType: 'person', raw: person as never }} refreshKey={0} />)
    const img = await screen.findByAltText('A B') as HTMLImageElement
    expect(img.src).toBe('https://api.example.test/v1/media/person/p1/file')
    expect(mockMedia).toHaveBeenCalledWith('person', 'p1')
    expect(screen.getByTestId('image-credit').textContent).toMatch(/^Photo: Jane Doe/)
    await userEvent.click(screen.getByRole('button', { name: /Sources/i }))
    expect(screen.getByTestId('image-source').textContent).toContain('Wikimedia Commons · Photo')
  })

  it("a person's Wikipedia article is a details row up top, like a company's Website — not a link at the foot", async () => {
    mockMedia.mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }))
    mockProfile.mockResolvedValue({ data: {} } as never)
    const person = { id: 'p2', first_name: 'C', last_name: 'D', full_name: 'C D', wikipedia_url: 'https://en.wikipedia.org/wiki/C_D' }
    vi.mocked(getPersonProfile).mockResolvedValue({ data: { person, positions: [], holdings: [] } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
    render(<NodePanel node={{ id: 'p2', label: 'C D', nodeType: 'person', raw: person as never }} refreshKey={0} />)
    const row = (await screen.findByText('Wikipedia')).closest('.meta-row')!
    const link = row.querySelector('a.meta-value--link')!
    expect(link).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/C_D')
    expect(link.textContent).toContain('en.wikipedia.org')
    expect(document.querySelector('a.panel-link[href*="wikipedia"]')).toBeNull()
    // the row sits with the facts, above the web search
    const rows = Array.from(document.querySelectorAll('.meta-row .meta-label')).map(e => e.textContent)
    expect(rows.indexOf('Wikipedia')).toBeLessThan(rows.indexOf('Web search'))
  })

  it('an unusable stored Wikipedia value shows no row at all', async () => {
    mockMedia.mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }))
    mockProfile.mockResolvedValue({ data: {} } as never)
    const person = { id: 'p3', first_name: 'E', last_name: 'F', full_name: 'E F', wikipedia_url: 'javascript:alert(1)' }
    vi.mocked(getPersonProfile).mockResolvedValue({ data: { person, positions: [], holdings: [] } } as never)
    vi.mocked(getPersonSources).mockResolvedValue({ data: [] } as never)
    render(<NodePanel node={{ id: 'p3', label: 'E F', nodeType: 'person', raw: person as never }} refreshKey={0} />)
    await screen.findByText('Web search')
    expect(screen.queryByText('Wikipedia')).toBeNull()
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull()
  })

  it('no licensed image: no picture, no caption, and the stored logo_url is never loaded', async () => {
    mockMedia.mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }))
    mockProfile.mockResolvedValue({ data: { ...profile('e1', 'Acme Corp'),
      entity: { id: 'e1', name: 'Acme Corp', type: 'company', logo_url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Acme.svg' } } } as never)
    render(<NodePanel node={entityNode('e1', 'Acme Corp')} refreshKey={0} />)
    await screen.findByText('Acme Corp')
    await waitFor(() => expect(mockMedia).toHaveBeenCalled())
    expect(screen.queryByAltText('Acme Corp')).toBeNull()
    expect(screen.queryByTestId('image-credit')).toBeNull()
    expect(document.querySelector('img[src*="upload.wikimedia.org"]')).toBeNull()
  })
})

describe('the stake history behind a holding\'s row', () => {
  const mockStakeHistory = vi.mocked(getStakeHistory)
  const twoOwners = () => ({ data: {
    entity: { id: 'ms', name: 'Microsoft', type: 'company' } as Entity,
    owners: [
      { owner: { id: 'br', name: 'BlackRock', type: 'company' } as Entity,
        relationship: { stake_percent: 6.1, source_id: 'sec', stake_history: true } },
      { owner: { id: 'vg', name: 'Vanguard', type: 'company' } as Entity,
        relationship: { stake_percent: 8.0, source_id: 'sec' } },
    ],
    subsidiaries: [], executives: [],
  } })

  it('only a row the backend marked gets the toggle, and it opens the series newest first', async () => {
    mockProfile.mockResolvedValue(twoOwners() as never)
    mockStakeHistory.mockResolvedValue({ data: [
      { from_id: 'br', to_id: 'ms', source_id: 'sec', source_name: 'SEC EDGAR', stake_percent: 6.1, previous_percent: 7.3,
        as_of: '2025-08-14', filing_type: '13G/A', source_url: 'https://www.sec.gov/13ga' },
      { from_id: 'br', to_id: 'ms', source_id: 'sec', source_name: 'SEC EDGAR', stake_percent: 4.8, previous_percent: null,
        as_of: '2024-02-13', filing_type: '13G' },
    ] } as never)
    render(<NodePanel node={entityNode('ms', 'Microsoft')} refreshKey={0} />)
    await screen.findByText('BlackRock')
    const toggles = screen.getAllByRole('button', { name: 'Stake history' })
    expect(toggles).toHaveLength(1)                                   // Vanguard's row has none
    expect(screen.queryByTestId('stake-history')).toBeNull()         // nothing fetched until opened
    expect(mockStakeHistory).not.toHaveBeenCalled()
    await userEvent.click(toggles[0])
    const list = await screen.findByTestId('stake-history')
    expect(mockStakeHistory).toHaveBeenCalledWith('br', 'ms')
    const rows = await within(list).findAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('6.1 %')
    expect(rows[0]).toHaveTextContent('was 7.3 %')
    expect(rows[0]).toHaveTextContent('SEC EDGAR · 13G/A')
    expect(rows[0].querySelector('a')).toHaveAttribute('href', 'https://www.sec.gov/13ga')
    expect(rows[1]).toHaveTextContent('4.8 %')
    expect(rows[1]).not.toHaveTextContent('was')                     // the first kept statement
    await userEvent.click(toggles[0])
    expect(screen.queryByTestId('stake-history')).toBeNull()
  })

  it('a recalculated number says so, with the share total it is of — the filed one does not', async () => {
    // findings item 213: one statement, two dated numbers — what the holder
    // filed, and the same count over the company's newer share total
    mockProfile.mockResolvedValue(twoOwners() as never)
    mockStakeHistory.mockResolvedValue({ data: [
      { from_id: 'br', to_id: 'ms', source_id: 'sec', source_name: 'SEC EDGAR', stake_percent: 7.447, previous_percent: 7.3,
        as_of: '2026-11-16', filing_type: '13G', restated: true, shares_outstanding: 52000000, share_class: 'Common Stock' },
      { from_id: 'br', to_id: 'ms', source_id: 'sec', source_name: 'SEC EDGAR', stake_percent: 7.3, previous_percent: null,
        as_of: '2026-09-30', filing_type: '13G', restated: false },
    ] } as never)
    render(<NodePanel node={entityNode('ms', 'Microsoft')} refreshKey={0} />)
    await screen.findByText('BlackRock')
    await userEvent.click(screen.getByRole('button', { name: 'Stake history' }))
    const rows = await within(await screen.findByTestId('stake-history')).findAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('7.447 %')
    expect(within(rows[0]).getByTestId('stake-history-restated')).toHaveTextContent('recalculated · of 52,000,000 shares')
    expect(within(rows[1]).queryByTestId('stake-history-restated')).toBeNull()
  })

  it('numbers of two share classes each name their own (backend findings item 481)', async () => {
    mockProfile.mockResolvedValue(twoOwners() as never)
    mockStakeHistory.mockResolvedValue({ data: [
      { from_id: 'br', to_id: 'ms', source_id: 'sec', source_name: 'SEC EDGAR', stake_percent: 84.7, previous_percent: null,
        as_of: '2026-04-01', filing_type: 'DEF 14A', share_class: 'Class B', of_class: 'Class B' },
      { from_id: 'br', to_id: 'ms', source_id: 'sec', source_name: 'SEC EDGAR', stake_percent: 4.7, previous_percent: 5.2,
        as_of: '2023-12-31', filing_type: '13G/A', share_class: 'Class A common stock', of_class: 'Class A' },
      { from_id: 'br', to_id: 'ms', source_id: 'sec', source_name: 'SEC EDGAR', stake_percent: 5.2, previous_percent: null,
        as_of: '2022-12-31', filing_type: '13G', share_class: 'Class A common stock' },
    ] } as never)
    render(<NodePanel node={entityNode('ms', 'Microsoft')} refreshKey={0} />)
    await screen.findByText('BlackRock')
    await userEvent.click(screen.getByRole('button', { name: 'Stake history' }))
    const rows = await within(await screen.findByTestId('stake-history')).findAllByRole('listitem')
    expect(rows.map(r => r.querySelector('.stake-history__stake')?.textContent)).toEqual(['84.7 % of Class B', '4.7 % of Class A', '5.2 %'])
    expect(rows[0]).not.toHaveTextContent('was')
    expect(rows[1]).toHaveTextContent('was 5.2 %')
  })

  it('an empty series and a failed fetch each say so', async () => {
    mockProfile.mockResolvedValue(twoOwners() as never)
    mockStakeHistory.mockResolvedValueOnce({ data: [] } as never)
    render(<NodePanel node={entityNode('ms', 'Microsoft')} refreshKey={0} />)
    await screen.findByText('BlackRock')
    await userEvent.click(screen.getByRole('button', { name: 'Stake history' }))
    expect(await screen.findByText('No change of stake recorded.')).toBeInTheDocument()
    mockStakeHistory.mockRejectedValueOnce(new Error('down'))
    await userEvent.click(screen.getByRole('button', { name: 'Stake history' }))   // close
    await userEvent.click(screen.getByRole('button', { name: 'Stake history' }))   // reopen → refetch
    expect(await screen.findByText('Could not load the stake history.')).toBeInTheDocument()
  })
})

describe('the sector, folded to its first line', () => {
  const CH = 'https://find-and-update.company-information.service.gov.uk/company/05299520'
  const C = [
    { level: 1, code: 'C', label: { en: 'Manufacturing', de: 'Verarbeitendes Gewerbe' } },
    { level: 2, code: '23', label: { en: 'Manufacture of other non-metallic mineral products' } },
    { level: 3, code: '23.3', label: { en: 'Manufacture of clay building materials' } },
    { level: 4, code: '23.32', label: { en: 'Manufacture of bricks, tiles and construction products, in baked clay' } },
  ]
  const G = [
    { level: 1, code: 'G', label: { en: 'Wholesale and retail trade' } },
    { level: 2, code: '46', label: { en: 'Wholesale trade' } },
    { level: 3, code: '46.7', label: { en: 'Other specialised wholesale' } },
    { level: 4, code: '46.73', label: { en: 'Wholesale of wood, construction materials and sanitary equipment' } },
  ]
  const wienerberger = (): FullProfile => ({
    ...profile('wb', 'Wienerberger Ltd'),
    industry: { nace_code: '23.32', tree: C, statements: [
      { scheme: 'uk-sic', scheme_name: 'UK SIC 2007', code: '23320', label: 'Manufacture of bricks',
        nace_code: '23.32', tree: C, source_name: 'Companies House', source_url: CH },
      { scheme: 'uk-sic', scheme_name: 'UK SIC 2007', code: '46730', label: 'Wholesale of wood',
        nace_code: '46.73', tree: G, source_name: 'Companies House', source_url: CH },
    ] },
  } as FullProfile)

  it('shows both sections until opened, then both branches and the register link', async () => {
    mockProfile.mockResolvedValue({ data: wienerberger() } as never)
    render(<NodePanel node={entityNode('wb', 'Wienerberger Ltd')} refreshKey={0} />)
    expect(await screen.findByText('Manufacturing')).toBeInTheDocument()
    expect(screen.getByText('Wholesale and retail trade')).toBeInTheDocument()     // the second section, folded too
    expect(screen.getByText('Manufacturing').closest('li')).toHaveClass('sector-tree__row--root')   // bulleted, like a list
    expect(screen.queryByText('23')).not.toBeInTheDocument()                        // nothing below a section
    expect(screen.queryByText('23.32')).not.toBeInTheDocument()
    expect(screen.queryByText('Companies House')).not.toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Industry' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    expect(screen.getByText('23.32')).toBeInTheDocument()
    expect(screen.getByText('Manufacture of clay building materials')).toBeInTheDocument()
    expect(screen.getByText('Wholesale of wood, construction materials and sanitary equipment')).toBeInTheDocument()  // the second branch
    const codes = screen.getByText('23320, 46730')                                    // codes only: the names are in the tree
    expect(codes).toHaveAttribute('title', '23320 · Manufacture of bricks\n46730 · Wholesale of wood')
    expect(screen.getAllByRole('link', { name: 'Companies House · UK SIC 2007' })).toHaveLength(1)   // two codes, one page
    expect(screen.getByRole('link', { name: 'Companies House · UK SIC 2007' })).toHaveAttribute('href', CH)
    await userEvent.click(screen.getByRole('button', { name: 'Industry' }))     // fold again
    expect(screen.queryByText('23.32')).not.toBeInTheDocument()
    expect(screen.getByText('Manufacturing')).toBeInTheDocument()
    expect(screen.getByText('Wholesale and retail trade')).toBeInTheDocument()
  })

  it("the SEC's own title is the leaf of Alphabet's one-row tree, its code on hover", async () => {
    const J = [{ level: 1, code: 'J', label: { en: 'Information and communication' } }]
    mockProfile.mockResolvedValue({ data: {
      ...profile('a', 'Alphabet Inc.'),
      industry: { nace_code: 'J', tree: J, statements: [
        { scheme: 'us-sic', scheme_name: 'US SIC (SEC EDGAR)', code: '7370', nace_code: 'J', tree: J,
          label: 'Services-Computer Programming, Data Processing, Etc.', source_name: 'SEC EDGAR',
          source_url: 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001652044' },
      ] },
    } } as never)
    render(<NodePanel node={entityNode('a', 'Alphabet Inc.')} refreshKey={0} />)
    expect(await screen.findByText('Information and communication')).toBeInTheDocument()
    expect(screen.queryByText('Services-Computer Programming, Data Processing, Etc.')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Industry' }))
    const leaf = screen.getByText('Services-Computer Programming, Data Processing, Etc.').closest('li')!
    expect(leaf).toHaveAttribute('title', '7370')
    expect(within(leaf).getByText('US SIC')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'SEC EDGAR · US SIC' })).toBeInTheDocument()
    expect(screen.getByText('7370')).toBeInTheDocument()
  })

  it('without a tree the folded line is what the register filed, spelled out', async () => {
    mockProfile.mockResolvedValue({ data: {
      ...profile('d', 'Dormant Holdings Ltd'),
      industry: { nace_code: null, tree: [], statements: [
        { scheme: 'uk-sic', scheme_name: 'UK SIC 2007', code: '99999', label: 'Dormant Company', nace_code: null, tree: [],
          source_name: 'Companies House', source_url: null },
      ] },
    } } as never)
    render(<NodePanel node={entityNode('d', 'Dormant Holdings Ltd')} refreshKey={0} />)
    expect(await screen.findByText('99999 · Dormant Company')).toBeInTheDocument()
    expect(screen.getByText('Companies House · UK SIC 2007')).toBeInTheDocument()
    expect(screen.queryByText(/No NACE class/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Industry' }))
    expect(screen.getByText(/No NACE class/)).toBeInTheDocument()
  })
})

describe('the co-filers of a joint 13G in the holding\'s menu', () => {
  // First Trust on Dolby: three reporting persons, one holding from the filer of record
  const show = async (rel: Record<string, unknown>) => {
    mockProfile.mockResolvedValue({ data: {
      entity: { id: 'e1', name: 'Dolby Laboratories, Inc.', type: 'company' } as Entity,
      subsidiaries: [], executives: [],
      owners: [{ owner: { id: 'ft', name: 'First Trust Portfolios L.P.', type: 'company' },
                 relationship: { stake_percent: 5.09, shares: 3023033, filing_type: '13G', ...rel } }],
      ownership: { disclosed_pct: 5.09, exceeds_100: false, unknown_owners: 0 },
    } } as never)
    render(<NodePanel node={entityNode('e1', 'Dolby Laboratories, Inc.')} refreshKey={0} />)
    const row = (await screen.findByText('First Trust Portfolios L.P.')).closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    return row.querySelector('.action-menu__list') as HTMLElement
  }
  const line = (menu: HTMLElement) =>
    [...menu.querySelectorAll('.action-menu__detail')].find(d => d.querySelector('dt')?.textContent === 'Filed together with')

  it('names them under their label, across the menu', async () => {
    const menu = await show({ co_filers: [{ name: 'First Trust Advisors L.P.', type: 'IA' },
                                          { name: 'The Charger Corporation', type: 'HC' }] })
    expect(line(menu)?.querySelector('dd')?.textContent).toBe('First Trust Advisors L.P. · The Charger Corporation')
    expect(line(menu)?.classList.contains('action-menu__detail--wide')).toBe(true)
  })

  it('gives a co-filer its own figure where the filing states another', async () => {
    const menu = await show({ co_filers: [{ name: 'Warren E. Buffett', type: 'IN' },
                                          { name: 'National Indemnity Company', type: 'IC', shares: 107497736, percent: 31.9 }] })
    expect(line(menu)?.querySelector('dd')?.textContent).toBe('Warren E. Buffett · National Indemnity Company (31.9%)')
  })

  it('counts the rest of a long list', async () => {
    const menu = await show({ co_filers: Array.from({ length: 11 }, (_, i) => ({ name: `Fund ${i + 1}` })) })
    const text = line(menu)?.querySelector('dd')?.textContent ?? ''
    expect(text).toContain('Fund 8 · and 3 more')
    expect(text).not.toContain('Fund 9')
  })

  it('says "1 more" in the singular\'s words', async () => {
    const menu = await show({ co_filers: Array.from({ length: 9 }, (_, i) => ({ name: `Fund ${i + 1}` })) })
    expect(line(menu)?.querySelector('dd')?.textContent).toContain('and 1 more')
  })

  it.each([[{}], [{ co_filers: [] }], [{ co_filers: null }], [{ co_filers: '[{"name":"The Charger Corporation"}]' }]])(
    'has no such line for a statement filed alone (%j)', async rel => {
      expect(line(await show(rel))).toBeUndefined()
    })
})

describe('a joint report that states more than its filer\'s own line (backend findings item 385)', () => {
  // ICONIQ Strategic Partners III files 9.4 % of Procore for 24 parties and holds 0.7 % itself
  const JOINT = { stake_percent: 9.4, shares: 13_900_000, filing_type: '13G/A', own_line: { shares: 1007520, percent: 0.7 },
                  co_filers: [{ name: 'Example Partners III-B, L.P.', shares: 100, percent: 0.1 }, { name: 'Example GP III, L.L.C.' }] }
  const FUND = { id: 'f', name: 'Example Partners III, L.P.', type: 'company' }, ISSUER = { id: 'i', name: 'Sample Software, Inc.', type: 'company' }
  const show = async (of: 'owner' | 'subsidiary' | 'tree' | 'person', rel: Record<string, unknown> = JOINT) => {
    vi.mocked(getSubsidiaryTree).mockResolvedValue({ data: { root_id: 'f', nodes: [{ entity: ISSUER, parent_id: 'f', depth: 1 }],
      edges: [{ from_id: 'f', to_id: 'i', depth: 1, relationship: rel }], truncated: false } } as never)
    vi.mocked(getPersonProfile).mockReset().mockResolvedValue({ data: {
      person: { id: 'p', full_name: 'Jane Roe' }, roles: [], holdings: [{ entity: ISSUER, relationship: rel }], relatives: [] } } as never)
    mockProfile.mockResolvedValue({ data: {
      entity: of === 'owner' ? ISSUER : FUND, executives: [],
      owners: of === 'owner' ? [{ owner: FUND, relationship: rel }] : [],
      subsidiaries: of === 'owner' ? [] : [{ entity: ISSUER, relationship: rel }] } } as never)
    render(of === 'person'
      ? <NodePanel node={{ id: 'p', label: 'Jane Roe', nodeType: 'person', raw: { id: 'p', full_name: 'Jane Roe' } } as never} refreshKey={0} />
      : <NodePanel node={of === 'owner' ? entityNode('i', ISSUER.name) : entityNode('f', FUND.name)} refreshKey={0} allLevels={of === 'tree'} />)
    return (await screen.findByText(of === 'owner' ? FUND.name : ISSUER.name, { selector: '.rel-item__name' })).closest('.rel-item') as HTMLElement
  }

  it('names the filer with the others in the company\'s list, and says whose figure it is', async () => {
    const row = await show('owner')
    expect(row.querySelector('.rel-item__name')?.textContent).toBe('Example Partners III, L.P. and 2 others')
    expect(within(row).getByTestId('and-others')).toHaveAttribute('title',
      "One joint report: the percentage is the whole report's, not the filer's alone. The filer itself: 0.7%")
    expect(row.textContent).toContain('9.4%')
    expect(within(row).queryByTestId('others-badge')).toBeNull()
  })

  it.each(['subsidiary', 'tree', 'person'] as const)('says it in a badge where the row bears the company\'s name: %s', async of => {
    const row = await show(of)
    expect(row.querySelector('.rel-item__name')?.textContent).toBe('Sample Software, Inc.')
    expect(within(row).getByTestId('others-badge')).toHaveTextContent(/^with 2 others$/)
    expect(within(row).getByTestId('others-badge').title).toContain('The filer itself: 0.7%')
  })

  it('puts the filer\'s own line into the menu, under the others', async () => {
    const row = (await show('owner')).closest('.rel-row') as HTMLElement
    fireEvent.contextMenu(row)
    const said = [...row.querySelectorAll('.action-menu__detail')].map(d => [d.querySelector('dt')?.textContent, d.querySelector('dd')?.textContent])
    const at = said.findIndex(([label]) => label === 'Filed together with')
    expect(said[at + 1]).toEqual(['The filer itself', '0.7%'])
  })

  it('one other is one, and a line nobody could read is left out', async () => {
    const row = await show('owner', { ...JOINT, own_line: {}, co_filers: [{ name: 'Jane Roe' }] })
    expect(row.querySelector('.rel-item__name')?.textContent).toBe('Example Partners III, L.P. and 1 other')
    expect(within(row).getByTestId('and-others').title).toMatch(/not the filer's alone\.$/)
    fireEvent.contextMenu(row.closest('.rel-row')!)
    expect(row.closest('.rel-row')!.textContent).not.toContain('The filer itself')
  })

  it.each([['the filer states the figure itself', { ...JOINT, own_line: undefined }],
           ['a past day has another report\'s figure', { ...JOINT, stake_as_of: '2024-12-31' }]])('says nothing where %s', async (_, rel) => {
    const row = await show('owner', rel)
    expect(row.querySelector('.rel-item__name')?.textContent).toBe('Example Partners III, L.P.')
  })
})


/** A holder's row in the company's list, in the holder's own, in the tree of all levels and on a person's page,
 *  from one relationship; and what its menu says. */
const HOLDER = { id: 'h', name: 'Example Manager LP', type: 'company' }, COMPANY = { id: 'c', name: 'Sample Software, Inc.', type: 'company' }
type Side = 'owner' | 'subsidiary' | 'tree' | 'person'
const SIDES: Side[] = ['owner', 'subsidiary', 'tree', 'person']

const showHolding = async (of: Side, rel: Record<string, unknown>, more: { asOf?: string; ownership?: Record<string, unknown>; fold?: boolean } = {}) => {
  vi.mocked(getSubsidiaryTree).mockResolvedValue({ data: { root_id: 'h', nodes: [{ entity: COMPANY, parent_id: 'h', depth: 1 }],
    edges: [{ from_id: 'h', to_id: 'c', depth: 1, relationship: rel }], truncated: false } } as never)
  vi.mocked(getPersonProfile).mockReset().mockResolvedValue({ data: {
    person: { id: 'p', full_name: 'Jane Roe' }, positions: [], holdings: [{ entity: COMPANY, relationship: rel }] } } as never)
  mockProfile.mockResolvedValue({ data: {
    entity: of === 'owner' ? COMPANY : HOLDER, executives: [], ownership: more.ownership,
    owners: of === 'owner' ? [{ owner: HOLDER, relationship: rel }] : [],
    subsidiaries: of === 'owner' ? [] : [{ entity: COMPANY, relationship: rel }] } } as never)
  render(of === 'person'
    ? <NodePanel node={{ id: 'p', label: 'Jane Roe', nodeType: 'person', raw: { id: 'p', full_name: 'Jane Roe' } } as never} refreshKey={0}
                 asOf={more.asOf ?? null} />
    : <NodePanel node={of === 'owner' ? entityNode('c', COMPANY.name) : entityNode('h', HOLDER.name)} refreshKey={0} allLevels={of === 'tree'}
                 asOf={more.asOf ?? null} />)
  const name = of === 'owner' ? HOLDER.name : COMPANY.name
  if (more.fold) await userEvent.click(await screen.findByRole('button', { name: /^Earlier reports/ }))
  return (await screen.findByText(name, { selector: '.rel-item__name, .rel-item__name *' })).closest('.rel-item') as HTMLElement
}
const menuLines = (row: HTMLElement): Record<string, string> => {
  const rel = row.closest('.rel-row') as HTMLElement
  fireEvent.contextMenu(rel)
  return Object.fromEntries([...rel.querySelectorAll('.action-menu__detail')].map(d => [d.querySelector('dt')?.textContent, d.querySelector('dd')?.textContent]))
}
/** Each link of the open menu with the address it opens. */
const menuLinks = (): [string, string][] => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  const names = screen.getAllByRole('menuitem').map(i => i.textContent ?? '').filter(n => !/Report relationship|history/i.test(n))
  const row = document.querySelector('.action-menu__list')!.closest('.rel-row') as HTMLElement
  const links = names.map(name => {
    if (!document.querySelector('.action-menu__list')) fireEvent.contextMenu(row)
    open.mockClear()
    fireEvent.click(screen.getByRole('menuitem', { name }))
    return [name, String(open.mock.calls[0]?.[0])] as [string, string]
  })
  open.mockRestore()
  return links
}
const LIST = 'https://www.sec.gov/its-list', REPORT = 'https://www.sec.gov/its-report'

describe('the reports too old for today stand folded away (backend findings item 283)', () => {
  // dimmed as the backend dims it: a 13G of February 2024 that nobody has restated since
  const OLD = { stake_percent: 5.1, shares: 6_345_000, filing_type: '13G/A', event_date: '2023-12-31', source_date: '2024-02-14', source_url: REPORT,
                stale: true, stale_reason: 'not_restated', stale_since: '2025-05-15' }
  const fold = () => screen.queryByRole('button', { name: /^Earlier reports/ })
  const nameOf = (of: Side) => of === 'owner' ? HOLDER.name : COMPANY.name

  it.each(['owner', 'subsidiary', 'person'] as const)('one click shows them with their last percentage and its month: %s', async of => {
    const row = await showHolding(of, OLD, { fold: true })
    expect(row).toHaveClass('rel-item--stale')
    expect(row.textContent).toContain('5.1%')
    expect(within(row).getByTestId('as-of-badge')).toHaveTextContent(/^as of Dec 2023$/)
    expect(screen.getByText(/^The last percentages reported, each with its month\. Nothing newer confirms them/)).toBeInTheDocument()
    expect(fold()).toHaveTextContent(/1$/)
    await userEvent.click(fold()!)
    expect(screen.queryByText(nameOf(of), { selector: '.rel-item__name, .rel-item__name *' })).toBeNull()
  })

  it.each(['owner', 'subsidiary', 'person'] as const)('closed at first, behind the others: %s', async of => {
    const rows = [['Old Report', OLD], ['In Force', { stake_percent: 2, filing_type: '13G' }], ['Lapsed', { ...OLD, stake_percent: 1, stale_reason: 'lei_lapsed' }]] as const
    const party = (name: string) => ({ id: name, name, type: 'company' })
    vi.mocked(getPersonProfile).mockReset().mockResolvedValue({ data: {
      person: { id: 'p', full_name: 'Jane Roe' }, positions: [], holdings: rows.map(([n, r]) => ({ entity: party(n), relationship: r })) } } as never)
    mockProfile.mockResolvedValue({ data: {
      entity: COMPANY, executives: [], owners: of === 'owner' ? rows.map(([n, r]) => ({ owner: party(n), relationship: r })) : [],
      subsidiaries: of === 'owner' ? [] : rows.map(([n, r]) => ({ entity: party(n), relationship: r })) } } as never)
    render(of === 'person' ? <NodePanel node={{ id: 'p', label: 'Jane Roe', nodeType: 'person', raw: { id: 'p' } } as never} refreshKey={0} />
                           : <NodePanel node={entityNode('c', COMPANY.name)} refreshKey={0} />)
    await screen.findByText('In Force')
    const names = () => [...document.querySelectorAll('.rel-item__name')].map(n => n.textContent).filter(n => rows.some(([name]) => name === n))
    expect(names()).toEqual(['In Force', 'Lapsed'])
    expect(screen.queryByTestId('as-of-badge')).toBeNull()                     // their days are in the menu
    await userEvent.click(fold()!)
    expect(names()).toEqual(['In Force', 'Lapsed', 'Old Report'])
  })

  it('there is none where every report is in force', async () => {
    await showHolding('owner', { ...OLD, stale: false })
    expect(fold()).toBeNull()
  })

  it('how many of its shares were issued is in the menu alone: none of them is in a total', async () => {
    const row = await showHolding('owner', { ...OLD, held: { pct: 0, shares: 0 } }, { fold: true })
    expect(within(row).queryByTestId('held-badge')).toBeNull()
    expect(menuLines(row)['Of which held']).toMatch(/^0% — 0 shares\./)
  })

  it('the day a report was filed stands for the day it is of', async () => {
    const row = await showHolding('owner', { ...OLD, event_date: undefined }, { fold: true })
    expect(within(row).getByTestId('as-of-badge')).toHaveTextContent(/^as of Feb 2024$/)
  })

  it('the tree of all levels keeps the row in its place, for what hangs below it', async () => {
    const row = await showHolding('tree', OLD)
    expect(fold()).toBeNull()
    expect(row).toHaveClass('rel-item--stale')
    expect(within(row).getByTestId('as-of-badge')).toHaveTextContent(/^as of Dec 2023$/)
  })

  it.each(['owner', 'subsidiary'] as const)('a box picked in the graph opens them: %s', async of => {
    const rel = OLD, id = of === 'owner' ? 'h' : 'c'
    mockProfile.mockResolvedValue({ data: {
      entity: of === 'owner' ? COMPANY : HOLDER, executives: [], owners: of === 'owner' ? [{ owner: HOLDER, relationship: rel }] : [],
      subsidiaries: of === 'owner' ? [] : [{ entity: COMPANY, relationship: rel }] } } as never)
    const node = of === 'owner' ? entityNode('c', COMPANY.name) : entityNode('h', HOLDER.name), onPickMiss = vi.fn()
    const { rerender } = render(<NodePanel node={node} refreshKey={0} onNavigate={() => {}} onPickMiss={onPickMiss} />)
    await screen.findByRole('button', { name: /^Earlier reports/ })
    expect(document.querySelector(`[data-graph-focus="${id}"]`)).toBeNull()
    rerender(<NodePanel node={node} refreshKey={0} onNavigate={() => {}} onPickMiss={onPickMiss} graphPickId={id} />)
    await waitFor(() => expect(document.querySelector(`[data-graph-focus="${id}"]`)).toHaveClass('rel-item--graph-pick'))
    expect(onPickMiss).not.toHaveBeenCalled()
  })

  // not filed yet at the end of 2020, in force through 2024, and nobody's word for the end of 2025
  it.each([['2020-12-31', false], ['2024-12-31', false], ['2025-12-31', true]])('in the view of a past year only where it had run out by then: %s', async (asOf, folded) => {
    await showHolding('owner', OLD, { asOf, fold: folded })
    expect(fold() !== null).toBe(folded)
  })

  // Baidu at the end of 2008 had reports of 2013 and 2019 among its earlier ones
  it.each(SIDES)('in a year before the report the row is undocumented, and has no month: %s', async of => {
    const row = await showHolding(of, OLD, { asOf: '2020-12-31' })
    expect(fold()).toBeNull()
    expect(within(row).queryByTestId('as-of-badge')).toBeNull()
  })
})

describe("a figure of the holder's own quarterly list (backend findings item 283)", () => {
  // as `relAsRead` hands it over: the list's figure and count, and what the last report had said
  const LISTED = { stake_percent: 29.99, ownership_type: 'controlling', stake_view: 'ownership', stake_basis: 'listed', listed_day: '2026-09-30',
                   own_list_day: '2026-09-30', own_list_shares: 29_500_000, own_list_url: LIST, own_list_why: 'not_restated', shares: 29_500_000,
                   filed_percent: 42.9, filing_type: '13D/A', event_date: '2023-12-31', source_date: '2024-02-14', source_url: REPORT, source_id: 'sec-edgar',
                   reported: { stake_percent: 42.9, shares: 39_900_000 } }

  it.each(SIDES)('the row says what month it is of, and on hover whose word it is and what the report said: %s', async of => {
    const row = await showHolding(of, LISTED)
    const badge = within(row).getByTestId('as-of-badge')
    expect(badge).toHaveTextContent(/^as of Sep 2026$/)
    expect(badge.title).toBe("From the holder's own quarterly list (Form 13F) of Sep 30, 2026. Its last ownership report is older. That report said 42.9%.")
    expect(row.textContent).toContain('29.99%')
    expect(row).not.toHaveClass('rel-item--stale')
    expect(screen.queryByRole('button', { name: /^Earlier reports/ })).toBeNull()
  })

  it('the menu has both counts, each with its day, and no line that mixes them', async () => {
    const said = menuLines(await showHolding('owner', LISTED))
    expect(said['Ownership']).toBe('29.99%')
    expect(said['Its own quarterly list']).toBe('29,500,000 shares on Sep 30, 2026 (Form 13F). The percentage above is of these.')
    expect(said['Last ownership report']).toBe('42.9%, 39,900,000 shares, as of Dec 31, 2023, filed Feb 14, 2024')
    for (const label of ['As filed', 'Shares', 'As of', 'Filed']) expect(said).not.toHaveProperty(label)
  })

  it.each(SIDES)('beside a report in force the row has no month, and the menu the same two counts (item 493): %s', async of => {
    const row = await showHolding(of, { ...LISTED, own_list_why: null })
    expect(within(row).queryByTestId('as-of-badge')).toBeNull()
    expect(row.textContent).toContain('29.99%')
    const said = menuLines(row)
    expect([said['Its own quarterly list'], said['Last ownership report']]).toEqual([
      '29,500,000 shares on Sep 30, 2026 (Form 13F). The percentage above is of these.',
      '42.9%, 39,900,000 shares, as of Dec 31, 2023, filed Feb 14, 2024'])
  })

  it.each([
    ['the votes of a table', { stake_percent: 46, stake_basis: 'stated', voting_power_pct: 46, other_percent: 29.99 }, ['Voting power', '46%', 'Ownership', '29.99%']],
    ['no votes known', { stake_percent: null, stake_basis: null, other_percent: 29.99 }, ['Ownership', '29.99%']],
    ['one vote a share', { stake_basis: 'ownership', voting_power_pct: 29.99, other_percent: 29.99 }, ['Voting power', '29.99% — one share class, votes as owned']],
  ])('in the voting reading too the percentage above the list is the one of its shares: %s', async (_, more, above) => {
    const said = Object.entries(menuLines(await showHolding('owner', { ...LISTED, own_list_why: null, stake_view: 'voting', other_basis: 'listed', ...more }))).flat()
    const list = said.indexOf('Its own quarterly list')
    expect(said[list + 1]).toMatch(/The percentage above is of these\.$/)
    expect(said.slice(0, list)).toEqual(above)
  })

  it.each([
    ['a ceiling', { reported: { stake_percent: 5, stake_is_upper_bound: true, shares: null } }, 'less than 5%, as of Dec 31, 2023, filed Feb 14, 2024'],
    ['one filed on its day', { event_date: '2024-02-14', reported: { stake_percent: 5 } }, '5%, filed Feb 14, 2024'],
    ['one without a percentage', { reported: { stake_percent: null, shares: 1_000 } }, '1,000 shares, as of Dec 31, 2023, filed Feb 14, 2024'],
  ])('the last report in words: %s', async (_, more, text) => {
    const row = await showHolding('owner', { ...LISTED, ...more })
    expect(menuLines(row)['Last ownership report']).toBe(text)
    const was = more.reported.stake_percent
    expect(within(row).getByTestId('as-of-badge').title.endsWith(was == null ? 'report is older.' : `That report said ${'stake_is_upper_bound' in more.reported ? '< ' : ''}5%.`)).toBe(true)
  })

  it('the menu opens the report, and the list', async () => {
    menuLines(await showHolding('owner', LISTED))
    expect(menuLinks()).toEqual([['sec.gov', REPORT], ['Its own quarterly list (Form 13F)', LIST]])
  })

  it('a list that only bears the report out is named in the menu, and the report stays as it is', async () => {
    const row = await showHolding('owner', { stake_percent: 4.2, stake_view: 'ownership', stake_basis: 'filed', filed_percent: 4.2, shares: 1_000, own_list_day: '2026-09-30',
                                             own_list_url: LIST, event_date: '2026-09-30', source_date: '2026-11-14', source_url: REPORT, source_id: 'sec-edgar' })
    expect(within(row).queryByTestId('as-of-badge')).toBeNull()
    const said = menuLines(row)
    expect(said['Its own quarterly list']).toBe("The list of Sep 30, 2026 (Form 13F) still names these shares, so the holder's last report stands.")
    expect([said['Shares'], said['As of'], said['Filed'], said['Last ownership report']]).toEqual(['1,000', 'Sep 30, 2026', 'Nov 14, 2026', undefined])
    expect(menuLinks()).toEqual([['sec.gov', REPORT], ['Its own quarterly list (Form 13F)', LIST]])
  })

  it('an address that is none of the web is no link', async () => {
    menuLines(await showHolding('owner', { ...LISTED, own_list_url: 'javascript:alert(1)' }))
    expect(menuLinks()).toEqual([['sec.gov', REPORT]])
  })
})

describe('the least a holder has, and its shares of two classes (backend findings items 474 and 375)', () => {
  // Capital World at Zillow: 13 % of Class A by its 13G, and the Class C its list names
  const ZILLOW = { stake_percent: 8.09, stake_view: 'ownership', stake_basis: 'company', filed_percent: 13, share_class: 'Class A Common Stock', source_id: 'sec-edgar',
                   filing_type: '13G/A', source_url: REPORT, shares: 5_379_613,
                   classes: [{ name: 'Class A', pct: 13, shares: 5_379_613 },
                             { name: 'Class C', pct: 7.2252, shares: 12_853_905, day: '2026-09-30', url: LIST }] }

  it.each(SIDES)('the one line names both classes, and says how many of each and by what: %s', async of => {
    const row = await showHolding(of, ZILLOW)
    const badge = within(row).getByTestId('classes-badge')
    expect(badge).toHaveTextContent(/^Class A \+ C$/)
    expect(badge.title).toBe('13% of Class A (5,379,613 shares); 7.23% of Class C (12,853,905 shares) by its own quarterly list of Sep 30, 2026')
  })

  it('the menu says it too, and opens the list', async () => {
    const said = menuLines(await showHolding('owner', ZILLOW))
    expect(said['Ownership']).toBe('8.09% of the whole company')
    expect(said['Share classes']).toBe('13% of Class A (5,379,613 shares); 7.23% of Class C (12,853,905 shares) by its own quarterly list of Sep 30, 2026')
    expect(menuLinks()).toEqual([['sec.gov', REPORT], ['Its own quarterly list (Form 13F)', LIST]])
  })

  it('one list that gives the count and a class is one link', async () => {
    menuLines(await showHolding('owner', { ...ZILLOW, own_list_url: LIST, own_list_day: '2026-09-30' }))
    expect(menuLinks()).toEqual([['sec.gov', REPORT], ['Its own quarterly list (Form 13F)', LIST]])
  })

  it('the percentages have two decimals, and a part too small for them is there', async () => {
    const said = (classes: unknown[]) => showHolding('owner', { ...ZILLOW, classes }).then(row => within(row).getByTestId('classes-badge').title)
    expect(await said([{ name: 'Class A', pct: 23.3874, shares: 9_681_997 }, { name: 'Class C', pct: 0, shares: 0, day: '2026-09-30', url: LIST }]))
      .toBe('23.39% of Class A (9,681,997 shares); 0% of Class C (0 shares) by its own quarterly list of Sep 30, 2026')
    cleanup()
    expect(await said([{ name: 'Class A', pct: 0.0034, shares: 1_400 }, { name: 'Class C', pct: 7.2252, shares: null }]))
      .toBe('<0.01% of Class A (1,400 shares); 7.23% of Class C')
  })

  it('a second report is named as one, with its class on the link', async () => {
    // John C. Malone at Liberty Live Holdings
    const row = await showHolding('owner', { ...ZILLOW, stake_percent: 3.54, classes: [
      { name: 'Series A', pct: 3.1, shares: 791_925 },
      { name: 'Series B', pct: 97.4, shares: 2_465_003, day: '2025-12-15', url: 'https://www.sec.gov/on-series-b', form: '13D' }] })
    const said = menuLines(row)
    expect(said['Share classes']).toBe('3.1% of Series A (791,925 shares); 97.4% of Series B (2,465,003 shares) by its Schedule 13D as of Dec 15, 2025')
    expect(menuLinks()).toEqual([['sec.gov', REPORT], ['Its report on Series B', 'https://www.sec.gov/on-series-b']])
  })

  it('shares the first count has too are said to be in it, and a class without a name or a percentage is said so', async () => {
    const row = await showHolding('owner', { ...ZILLOW, classes: [
      { name: null, pct: 5, shares: 100 }, { name: 'Class B', pct: null, shares: 40, day: '2025-12-15', url: REPORT, form: '13G/A', counted: true }] })
    expect(within(row).getByTestId('classes-badge')).toHaveTextContent(/^one share class \+ Class B$/)
    expect(menuLines(row)['Share classes']).toBe(
      '5% of one share class (100 shares); Class B (40 shares) by its Schedule 13G/A as of Dec 15, 2025 (already in the first count)')
  })

  it.each(SIDES)('"at least" stands on the row in words, and in the menu: %s', async of => {
    const row = await showHolding(of, { ...ZILLOW, stake_percent: 2.39, partial: true, classes: undefined })
    expect(row.textContent).toContain('at least 2.39%')
    expect(within(row).queryByTestId('classes-badge')).toBeNull()
    expect(menuLines(row)['Ownership']).toBe('at least 2.39% of the whole company')
  })

  it("the menu of a list's figure says it as well", async () => {
    const row = await showHolding('owner', { stake_percent: 6.06, stake_view: 'ownership', stake_basis: 'listed', listed_day: '2026-09-30', own_list_day: '2026-09-30',
                                             shares: 9, partial: true, reported: {} })
    expect(menuLines(row)['Ownership']).toBe('at least 6.06%')
  })

  // each holder's least; 0.84 % is below what the list shows unless asked for
  it.each([['one', [2.39], {}, '1 holder has at least the percentage shown, so the total is a minimum.'],
           ['those on the rows', [4.36, 2.39, 0.84], {}, '2 holders have at least the percentages shown, so the total is a minimum.'],
           ['none on a row', [0.84], {}, null], ['none in the total', [2.39], { partial_owners: 0 }, null],
           ['no total', [2.39], { disclosed_pct: null }, null]] as [string, number[], object, string | null][])(
    'says of the total that it is a minimum, of the holders it lists: %s', async (_, least, more, text) => {
      mockProfile.mockResolvedValue({ data: {
        entity: COMPANY, executives: [], subsidiaries: [], ownership: { disclosed_pct: 18.09, partial_owners: least.length, ...more },
        owners: [{ owner: HOLDER, relationship: { ...ZILLOW, stake_percent: 10.5 } }, ...least.map((stake_percent, i) => (
          { owner: { id: `h${i}`, name: `Holder ${i} Example LP` }, relationship: { ...ZILLOW, stake_percent, partial: true } }))] } } as never)
      render(<NodePanel node={entityNode('c', COMPANY.name)} refreshKey={0} stakeFilter={DEFAULT_STAKE} />)
      await screen.findByText(HOLDER.name)
      if (text) expect(screen.getByTestId('partial-note')).toHaveTextContent(text)
      else expect(screen.queryByTestId('partial-note')).toBeNull()
    })
})

describe('how many of the shares a statement counts are issued (backend findings item 252)', () => {
  // Slate Path at Wolfspeed: 9.99 % with its warrants, 5,245,956 shares on its list
  const HELD = { stake_percent: 9.99, stake_view: 'ownership', stake_basis: 'filed', filed_percent: 9.99, shares: 6_438_156, source_id: 'sec-edgar', source_url: REPORT,
                 held: { pct: 8.1401, shares: 5_245_956, day: '2026-09-30', url: LIST } }

  it("says that the number is of the holder's own list, and opens it", async () => {
    const row = await showHolding('owner', HELD)
    const badge = within(row).getByTestId('held-badge')
    expect(badge).toHaveTextContent(/^held 8\.14%$/)
    expect(badge.title).toMatch(/^Filed: 9\.99% .* Its own quarterly list of Sep 30, 2026 shows 5,245,956 shares, 8\.14%, and only that is added to the total\.$/)
    expect(menuLines(row)['Of which held']).toMatch(/^8\.14% — 5,245,956 shares, by the holder's own quarterly list of Sep 30, 2026\./)
    expect(menuLinks()).toEqual([['sec.gov', REPORT], ['Its own quarterly list (Form 13F)', LIST]])
  })

  it('names what the report says, where the row has another figure', async () => {
    // NVIDIA at Nebius: 9.3 % filed, 7.98 by today's shares, and nearly all of it still to be issued
    const row = await showHolding('owner', { ...HELD, stake_percent: 7.98, filed_percent: 7.9834, filed_stake_percent: 9.3, held: { pct: 0.4619, shares: 1_190_476 } })
    expect(within(row).getByTestId('held-badge').title).toMatch(/^Filed: 9\.3% .* It holds 0\.46% today/)
  })

  const sum = { exceeds_100: true, exceeds_pct: 103.5, disclosed_pct: 103.5 }
  const warning = () => document.querySelector('.ownership-warning')?.textContent ?? ''

  it.each([['the company', {}, 'Disclosed ownership sums to 103.5%'],
           ['one class', { disclosed_pct: null, exceeds_class: 'Class A Common Stock' }, 'Class A Common Stock sum to 103.5%']])(
    'a total over 100 % names them as a reason where somebody may count some: %s', async (_, more, text) => {
      await showHolding('owner', HELD, { ownership: { ...sum, ...more, unissued_owners: 2 } })
      expect(warning()).toContain(text)
      expect(warning()).toMatch(/overlapping .*, or shares still to be issued that 2 holders may be counting$/)
    })

  it.each([0, undefined])('and only there: %s', async unissued_owners => {
    await showHolding('owner', HELD, { ownership: { ...sum, unissued_owners } })
    expect(warning()).toContain('103.5%')
    expect(warning()).not.toContain('still to be issued')
  })
})
