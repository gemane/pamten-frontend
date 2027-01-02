import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TimelinePanel from './TimelinePanel'

vi.mock('../services/api', () => ({ getHistory: vi.fn() }))
import { getHistory } from '../services/api'
const mockHistory = vi.mocked(getHistory)

const ev = (o: Record<string, unknown>) => ({ active: true, stake_percent: null, ownership_type: 'controlling', ...o })

beforeEach(() => { mockHistory.mockReset() })

describe('a real acquisition, and a running holding', () => {
  it('the acquisition reader\'s closing date reads "Acquired", with the price and the filing', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_out', since: '2026-03-11', party: { id: 'wiz', name: 'WIZ, INC.' },
           start_kind: 'acquired', value_usd: 2.95e10,
           since_source_url: 'https://www.sec.gov/Archives/edgar/data/1652044/000165204426000071/goog-20260331_htm.xml' }),
      ev({ kind: 'ownership_in', since: '2026-03-10', party: { id: 'g', name: 'Alphabet, Inc.' },
           start_kind: 'acquired', value_usd: 5.9e9 }),
      ev({ kind: 'ownership_out', since: '2019-01-01', party: { id: 'k', name: 'Listed Ltd' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    await screen.findByText('WIZ, INC.')
    expect(screen.getByText('Acquired')).toBeInTheDocument()
    expect(screen.getByText('Acquired by')).toBeInTheDocument()
    expect(screen.getByText('Owns')).toBeInTheDocument()                 // the list's edge stays "Owns"
    const deals = screen.getAllByTestId('tl-deal')
    expect(deals[0]).toHaveTextContent('for $29.5 bn')
    expect(deals[0].querySelector('a')).toHaveAttribute('href', expect.stringContaining('goog-20260331_htm.xml'))
    expect(deals[1]).toHaveTextContent('for $5.9 bn')
    expect(deals[1].querySelector('a')).toBeNull()
    // no state badge on a running holding: a timeline tells transitions
    expect(screen.queryByText('ongoing')).toBeNull()
    expect(screen.queryByText('Active')).toBeNull()
  })

  it('a 13F holding carries a market value, which is not a price: no "for …"', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2020-03-31', since_basis: 'first_reported', stake_percent: 1.2,
           party: { id: 'v', name: 'Vanguard Group' }, value_usd: 1.2e9 }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    await screen.findByText('Vanguard Group')
    expect(screen.queryByTestId('tl-deal')).toBeNull()
    expect(screen.getByText('Owned by')).toBeInTheDocument()
  })

  it('a proceeding the register recorded reads as a dated state, by the recording when the event is undated (item 85d)', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'legal_event', event: 'liquidation', status: 'in_progress', since: '2025-04-28', dated_by: 'effective',
        until: null, active: true, party: null },
      { kind: 'legal_event', event: 'insolvency', status: 'in_progress', since: '2026-10-12', dated_by: 'recorded',
        until: null, active: true, party: null },
      { kind: 'legal_event', event: 'voluntary_arrangement', status: 'completed', since: '2024-06-20', dated_by: 'effective',
        until: null, active: false, party: null },
    ] } as never)
    render(<TimelinePanel entityId="dt" />)
    const rows = await screen.findAllByTestId('tl-legal-event')
    expect(rows).toHaveLength(3)
    expect(rows.some(r => r.textContent?.includes('Liquidation') && r.textContent?.includes('In progress since 2025-04-28.'))).toBe(true)
    expect(rows.some(r => r.textContent?.includes('Insolvency')
      && r.textContent?.includes('The register states no date for the event itself; 2026-10-12 is the day it recorded it.'))).toBe(true)
    expect(rows.some(r => r.textContent?.includes('Voluntary arrangement') && r.textContent?.includes('Completed on 2024-06-20.'))).toBe(true)
    expect(screen.queryByTestId('tl-dissolved')).toBeNull()
  })

  it('a company that merged reads "Merged" with its successor, and what ended with it says so (item 85c)', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'merged', party: null, since: '2014-10-12', until: null, active: false,
        successors: [{ id: 'prh', name: 'Penguin Random House LLC', type: 'company' }] },
      ev({ kind: 'role', role: 'CEO', since: '2010-01-01', until: '2014-10-12', until_reason: 'merged',
           party: { id: 'a', full_name: 'Ann Chief' } }),
      ev({ kind: 'ownership_out', since: '2005-01-01', until: '2014-10-12', until_reason: 'merged',
           party: { id: 's', name: 'Random House of Canada' } }),
    ] } as never)
    render(<TimelinePanel entityId="rh" />)
    const end = await screen.findByTestId('tl-merged')
    expect(end).toHaveTextContent('Merged')
    expect(end).toHaveTextContent('Penguin Random House LLC')
    expect(end).toHaveTextContent('The source records the merger into Penguin Random House LLC on 2014-10-12.')
    expect(screen.queryByTestId('tl-dissolved')).toBeNull()
    const ended = screen.getAllByTestId('tl-ended')
    expect(ended.some(r => r.textContent?.includes('CEO until the company merged into its successor'))).toBe(true)
    expect(ended.some(r => r.textContent?.includes('Ended when the company merged into its successor on 2014-10-12'))).toBe(true)
  })

  it('a merger whose successor the source does not name, and a break-up, are worded as such', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'merged', party: null, since: '2015-09-01', until: null, active: false, successors: [] },
      { kind: 'split', party: null, since: '2016-01-01', until: null, active: false,
        successors: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }] },
    ] } as never)
    render(<TimelinePanel entityId="m" />)
    const rows = await screen.findAllByTestId('tl-merged')
    expect(rows.some(r => r.textContent?.includes('The source records the merger on 2015-09-01; it does not name the successor.'))).toBe(true)
    expect(rows.some(r => r.textContent?.includes('Split up') && r.textContent?.includes('Alpha, Beta'))).toBe(true)
  })

  it('the company\'s own end reads "Dissolved" with the date, and a seat it ended says so', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'dissolved', party: null, since: '2023-03-15', until: null, active: false },
      ev({ kind: 'role', role: 'CEO', since: '2015-01-01', until: '2023-03-15', until_reason: 'dissolution',
           party: { id: 'a', full_name: 'Ann Chief' } }),
      ev({ kind: 'ownership_in', since: '2010-01-01', until: '2023-03-15', until_reason: 'dissolution',
           party: { id: 'p', name: 'Parent plc' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-dissolved')
    expect(end).toHaveTextContent('Dissolved')
    expect(end).toHaveTextContent('The source records the company as dissolved on 2023-03-15.')
    const ended = screen.getAllByTestId('tl-ended')
    expect(ended.some(r => r.textContent?.includes('CEO until the company was dissolved'))).toBe(true)
    expect(ended.some(r => r.textContent?.includes("Ended by the company's dissolution on 2023-03-15"))).toBe(true)
  })

  it('a new share total is one entry of its own: the count, its class, how many holdings it moved', async () => {
    // findings item 213: State Street's 5.5 % of a company became 3.93 % the day
    // the company reported more shares — the holder filed nothing, so the
    // timeline tells the total once and no "dropped below 5 %"
    mockHistory.mockResolvedValue({ data: [
      { kind: 'share_total', party: null, direction: null, since: '2026-11-16', until: null, active: null,
        shares_outstanding: 140000000, share_class: 'Common Stock', holders: 2, source_id: 'sec-edgar' },
      ev({ kind: 'ownership_in', since: '2026-02-09', party: { id: 'ss', name: 'State Street Corp' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const row = await screen.findByTestId('tl-share-total')
    expect(row).toHaveTextContent('Share total')
    expect(row).toHaveTextContent('140,000,000 shares · Common Stock')
    expect(row).toHaveTextContent('The total reported for 2026-11-16. The percentages of 2 holdings were recalculated against it.')
    expect(screen.queryByTestId('tl-crossing')).toBeNull()
  })

  it('a share total far above the statements says by how much and what was completed in between', async () => {
    // findings item 257: Skyworks counted 150 M shares before it merged with Qorvo and 235 M after
    mockHistory.mockResolvedValue({ data: [
      { kind: 'share_total', party: null, since: '2026-11-04', shares_outstanding: 234854620, share_class: 'Common Stock',
        holders: 8, rise_percent: 56.1, statements_from: '2026-03-31', deals: [
          { day: '2026-10-05', kind: 'share_merger', other_cik: '0001604778', other_name: 'Qorvo, Inc.',
            source_url: 'https://www.sec.gov/Archives/edgar/data/4127/x-index.htm' },
          { day: '2026-10-20', kind: 'completion', other_cik: null, other_name: null, source_url: null },
        ] },
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const row = await screen.findByTestId('tl-share-total')
    expect(screen.getByTestId('tl-share-total-rise')).toHaveTextContent(
      'About 56 % more shares than the oldest of these statements counted (2026-03-31). Across such a rise a recalculated percentage is an estimate')
    const deals = screen.getAllByTestId('tl-share-total-deal')
    expect(deals).toHaveLength(2)
    expect(deals[0]).toHaveTextContent('On 2026-10-05 the company reported its merger with Qorvo, Inc. as completed, with shares issued for it.')
    expect(deals[0].querySelector('a')).toHaveAttribute('href', 'https://www.sec.gov/Archives/edgar/data/4127/x-index.htm')
    expect(deals[1]).toHaveTextContent('On 2026-10-20 the company reported an acquisition or a sale as completed.')
    expect(deals[1].querySelector('a')).toBeNull()
    expect(row).toHaveTextContent('The percentages of 8 holdings were recalculated against it.')
  })

  it('a share total that hardly moved says nothing more, and a rise without a statement day names none', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'share_total', party: null, since: '2026-11-16', shares_outstanding: 52000000, share_class: null, holders: 1,
        rise_percent: null, statements_from: null, deals: [] },
      { kind: 'share_total', party: null, since: '2025-11-16', shares_outstanding: 40000000, share_class: null, holders: 1,
        rise_percent: 50, statements_from: null, deals: [] },
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    await screen.findAllByTestId('tl-share-total')
    const rises = screen.getAllByTestId('tl-share-total-rise')
    expect(rises).toHaveLength(1)
    expect(rises[0]).toHaveTextContent('About 50 % more shares than these statements counted.')
    expect(screen.queryByTestId('tl-share-total-deal')).toBeNull()
  })

  it('a share total that moved one holding, with no class named', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'share_total', party: null, since: '2026-11-16', shares_outstanding: 52000000, share_class: null, holders: 1 },
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const row = await screen.findByTestId('tl-share-total')
    expect(row).toHaveTextContent('52,000,000 shares')
    expect(row).not.toHaveTextContent('·')
    expect(row).toHaveTextContent('The percentage of 1 holding was recalculated against it.')
  })

  it('a rename reads "Renamed", the old name then the new, under the year the old name ended', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'renamed', party: null, since: '2021-08-20', until: null, active: false,
        former_name: 'BRIGHTSTAR 20:20 UK LIMITED', new_name: 'LIKEWIZE SERVICES UK LIMITED' },
      { kind: 'renamed', party: null, since: '2013-11-27', until: null, active: false,
        former_name: '20:20 MOBILE 1 LIMITED', new_name: 'BRIGHTSTAR 20:20 UK LIMITED' },
      ev({ kind: 'ownership_in', since: '2018-11-09', party: { id: 'sb', name: 'Softbank Group Corp' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const rows = await screen.findAllByTestId('tl-renamed')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Renamed')
    expect(rows[0]).toHaveTextContent('BRIGHTSTAR 20:20 UK LIMITED → LIKEWIZE SERVICES UK LIMITED')
    expect(rows[0]).toHaveTextContent('The register records the change of name on 2021-08-20.')
    expect(rows[0].querySelector('[aria-label="became"]')).not.toBeNull()
    // filed under its own year, between the holding's 2018 and the older rename
    const years = screen.getAllByText(/^20\d\d$/).map(e => e.textContent)
    expect(years).toEqual(['2021', '2018', '2013'])
    // a rename is a transition in itself: no derived "ended" or "no longer confirmed" row
    expect(screen.queryByTestId('tl-ended')).toBeNull()
    expect(screen.queryByTestId('tl-dimmed')).toBeNull()
  })

  it('a rename whose successor is unknown shows the old name alone', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'renamed', party: null, since: '2020-01-01', former_name: 'Old Co', new_name: null },
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const row = await screen.findByTestId('tl-renamed')
    expect(row).toHaveTextContent('Old Co')
    expect(row.textContent).not.toContain('→')
  })

  it('formats a price the way the panel says it', async () => {
    const { formatUsd } = await import('./TimelinePanel')
    expect(formatUsd(2.95e10)).toBe('$29.5 bn')
    expect(formatUsd(5.9e9)).toBe('$5.9 bn')
    expect(formatUsd(2.7e9)).toBe('$2.7 bn')
    expect(formatUsd(150e9)).toBe('$150 bn')
    expect(formatUsd(2.7e6)).toBe('$2.7 m')
    expect(formatUsd(950000)).toBe('$950,000')
  })
})

describe('an end is a transition too', () => {
  it('an ended holding gets its own entry under the year it ended, saying how the source states it', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2020-03-31', since_basis: 'first_reported', until: '2024-02-13',
           active: false, filing_type: '13G/A', until_reason: null, party: { id: 'v', name: 'Vanguard Group' },
           source_url: 'https://www.sec.gov/Archives/edgar/data/1/0009/amend.xml' }),
      ev({ kind: 'ownership_out', since: '2016-04-06', since_basis: 'register_start', until: '2021-03-31',
           active: false, filing_type: 'PSC', until_reason: 'ceased', party: { id: 'c', name: 'Ceased Ltd' } }),
      ev({ kind: 'ownership_out', since: '2015-01-01', until: '2024-01-10', active: false,
           filing_type: 'RR', until_reason: 'gleif_dropped', party: { id: 'd', name: 'Dropped GmbH' } }),
      ev({ kind: 'ownership_out', since: '2019-01-01', party: { id: 'k', name: 'Kept Ltd' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    await screen.findByText('Kept Ltd')
    const ends = screen.getAllByTestId('tl-ended')
    expect(ends).toHaveLength(3)                                     // Kept Ltd has no end
    const by = (name: string) => ends.find(e => e.textContent!.includes(name))!
    expect(by('Vanguard Group')).toHaveTextContent('No longer owned by')
    expect(by('Vanguard Group')).toHaveTextContent('amended ownership report of 2024-02-13')
    expect(by('Vanguard Group').querySelector('a')).toHaveAttribute('href', expect.stringContaining('amend.xml'))
    expect(by('Ceased Ltd')).toHaveTextContent('No longer owns')
    expect(by('Ceased Ltd')).toHaveTextContent('ceased to be a person with significant control on 2021-03-31')
    expect(by('Ceased Ltd').querySelector('a')).toBeNull()
    expect(by('Dropped GmbH')).toHaveTextContent('no longer appears in GLEIF')
    // filed under the years they ended, while the start rows keep their "until" badge
    expect(screen.getByText('2021')).toBeInTheDocument()
    expect(screen.getAllByText('until 2024')).toHaveLength(2)      // Vanguard and Dropped GmbH
    expect(screen.queryByText(/sold/i)).toBeNull()
  })

  it('an end that lies ahead reads as announced, for a seat and for a holding (backend findings item 415)', async () => {
    const thisYear = String(new Date().getUTCFullYear())
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'role', role: 'CFO', since: '2018-06-18', until: '2099-02-11', party: { id: 'b', full_name: 'Kathryn Bueker' } }),
      ev({ kind: 'role', role: 'COO', since: '2015-01-01', until: '2020-03-31', active: false, party: { id: 'l', full_name: 'Left Longago' } }),
      ev({ kind: 'role', role: 'CEO', since: `${thisYear}-01-01`, party: { id: 'n', full_name: 'New Chief' } }),
      // GLEIF: "until 2065-05-21", and the relationship is active
      ev({ kind: 'ownership_in', since: '2017-05-22', until: '2098-05-21', filing_type: 'RR', party: { id: 'g', name: 'Holder SA' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" onYearSelect={() => {}} />)
    await screen.findAllByText('Kathryn Bueker')
    const ends = screen.getAllByTestId('tl-ended')
    const by = (name: string) => ends.find(e => e.textContent!.includes(name))!
    expect(by('Kathryn Bueker')).toHaveTextContent('No longer CFO')
    expect(within(by('Kathryn Bueker')).getByText('announced'))
      .toHaveAttribute('title', 'Announced for a day ahead; it still applies until then.')
    expect(by('Holder SA')).toHaveTextContent('The source names 2098-05-21 as the day it ends.')
    expect(within(by('Holder SA')).getByText('announced')).toBeInTheDocument()
    expect(within(by('Left Longago')).queryByText('announced')).toBeNull()
    // a year that has not begun is no way into the past
    expect(screen.getByText('2099').closest('button')).toBeNull()
    expect(screen.getByText('2020').closest('button')).not.toBeNull()
    expect(screen.getByText(thisYear).closest('button')).not.toBeNull()
  })

  it("a holding that stands under the parent since says so, not that the holder sold", async () => {
    // findings items 34 and 469: BlackRock Finance's 13G/A of 2024 under BlackRock, Inc.'s of 2025, or under
    // the row the company's proxy of 2026 gives BlackRock, Inc.
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2023-12-31', until: '2025-03-31', active: false, filing_type: '13G/A',
           until_reason: 'reported_by_parent', party: { id: 'bf', name: 'BlackRock Finance, Inc.' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-ended')
    expect(end).toHaveTextContent("reported under the filer's parent company")
    expect(end).toHaveTextContent("or in the company's proxy statement")
    expect(end).toHaveTextContent('2025-03-31')
    expect(end).not.toHaveTextContent('no longer holds a reportable stake')
  })

  it('… and one that stands in the newer report of somebody it reports with', async () => {
    // findings item 385: Farallon Capital Partners' 13G on Agios of February under Farallon Capital Management's of August
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2026-02-09', until: '2026-06-30', active: false, filing_type: '13G/A',
           until_reason: 'reported_by_co_filer', party: { id: 'fp', name: 'Farallon Capital Partners, L.P.' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-ended')
    expect(end).toHaveTextContent('From 2026-06-30 the holding is in a newer ownership report by a company or person that reports together with this holder')
    expect(end).not.toHaveTextContent('no longer holds a reportable stake')
  })

  it('a holding whose shares ceased to exist says so, not that the holder sold', async () => {
    // findings item 99: SoftBank's 13D/A on Sprint, ended by the NYSE's 25-NSE of 2020-04-01
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2013-07-10', until: '2020-04-01', active: false, filing_type: '13D/A',
           until_reason: 'class_ended', party: { id: 'sb', name: 'SoftBank Group Corp' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-ended')
    expect(end).toHaveTextContent('the shares this ownership report is about ceased to exist')
    expect(end).toHaveTextContent('2020-04-01')
    expect(end).not.toHaveTextContent('no longer holds a reportable stake')
  })

  it("a holding the issuer's own table no longer lists says so, and that the end may be earlier", async () => {
    // findings item 99: Apollo's 16.16 % of Sirius XM (13D/A 2003), absent from the 2026 proxy
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2003-03-12', until: '2026-04-10', active: false, filing_type: '13D/A',
           until_reason: 'not_in_issuer_table', party: { id: 'ap', name: 'Apollo Investment Fund IV' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-ended')
    expect(end).toHaveTextContent("no longer lists this holder among its shareholders of more than 5 %")
    expect(end).toHaveTextContent('may have fallen below 5 % earlier')
    expect(end).not.toHaveTextContent('no longer holds a reportable stake')
  })

  it("a holding the holder's own list no longer names says so, with the list, and not that it was sold", async () => {
    // backend findings item 283
    const LIST = 'https://www.sec.gov/Archives/edgar/data/1/a-list-index.htm'
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2024-02-14', until: '2026-06-30', active: false, filing_type: '13G/A',
           until_reason: 'not_in_own_list', until_source_url: LIST, source_url: 'https://www.sec.gov/the-report',
           party: { id: 'm', name: 'Example Manager LP' } }),
      ev({ kind: 'ownership_in', since: '2024-02-14', until: '2026-03-31', active: false, filing_type: '13G/A',
           until_reason: 'not_in_own_list', until_source_url: 'javascript:alert(1)', party: { id: 'n', name: 'Other Manager LP' } }),
      ev({ kind: 'ownership_in', since: '2024-02-14', until: '2026-02-28', active: false, filing_type: '13G/A',
           until_reason: 'not_in_issuer_table', until_source_url: LIST, party: { id: 'o', name: 'Third Manager LP' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const [own, unsafe, table] = await screen.findAllByTestId('tl-ended')
    expect(own).toHaveTextContent("By 2026-06-30 the holder's own quarterly list (Form 13F) no longer names these shares, which an earlier one did")
    expect(own).not.toHaveTextContent('no longer holds a reportable stake')
    expect(within(own).getByRole('link', { name: 'filing' })).toHaveAttribute('href', LIST)
    expect(within(unsafe).queryByRole('link', { name: 'filing' })).toBeNull()
    expect(within(table).queryByRole('link', { name: 'filing' })).toBeNull()        // as it was
  })

  it('a holding that passed to the holder\'s estate says so, not that they sold', async () => {
    // findings item 341: Warren Buffett's 13D/A on Berkshire; his estate reports the shares since 2026-12-14
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2026-11-16', until: '2026-12-14', active: false, filing_type: '13D/A',
           until_reason: 'passed_to_estate', party: { id: 'wb', full_name: 'Warren Buffett' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-ended')
    expect(end).toHaveTextContent('from 2026-12-14 their estate reports the holding')
    expect(end).not.toHaveTextContent('no longer holds a reportable stake')
  })

  it('a holding whose holder became the company\'s subsidiary says so', async () => {
    // findings item 99 part 3: Texaco's 13D of 2000 on Chevron; Chevron's Exhibit 21 names Texaco
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2000-10-15', until: '2026-02-24', active: false, filing_type: '13D',
           until_reason: 'holder_is_subsidiary', party: { id: 'tx', name: 'Texaco Inc' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-ended')
    expect(end).toHaveTextContent('had become a subsidiary of the company itself')
    expect(end).not.toHaveTextContent('no longer holds a reportable stake')
  })

  it('a role that ended is a transition as well', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'role', role: 'CEO', since: '2000-01-01', until: '2011-08-24', active: false,
           party: { id: 'sj', full_name: 'Steve Jobs' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-ended')
    expect(end).toHaveTextContent('No longer CEO')
    expect(end).toHaveTextContent('Steve Jobs')
    expect(end.querySelector('.tl-event__reason')).toBeNull()      // no source reason for roles
    expect(screen.getByText('2011')).toBeInTheDocument()
  })

  it('a seat the holder\'s death ended reads as the death, not as leaving', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'role', role: 'Board Member', since: '1990-01-01', until: '2022-05-17', active: false,
           until_reason: 'death', party: { id: 'bp', full_name: 'Byung-Gook Park' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const end = await screen.findByTestId('tl-ended')
    expect(end).toHaveTextContent('Died while Board Member')
    expect(end).not.toHaveTextContent('No longer')
    expect(screen.getByText('died 2022')).toBeInTheDocument()       // the start row's badge
    expect(screen.queryByText('until 2022')).toBeNull()
  })
})

describe('why a holding went grey', () => {
  it('a dimmed holding reads "not confirmed", and gets a dated entry saying why', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2020-03-31', since_basis: 'first_reported', stake_percent: 1.2,
           party: { id: 'v', name: 'Vanguard Group' }, stale: true, stale_since: '2026-06-30',
           stale_reason: '13f_not_confirmed', stale_source_url: null }),
      ev({ kind: 'ownership_out', since: '2019-01-01', party: { id: 'k', name: 'Kept Ltd' } }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    await screen.findByText('Kept Ltd')
    // the holding's own row: dimmed, not "Active" — with the reason on hover
    const badge = screen.getByText('not confirmed')
    expect(badge).toHaveAttribute('title', expect.stringContaining('2026-06-30'))
    expect(screen.queryByText('ongoing')).toBeNull()                // Kept Ltd carries no state badge
    // the dated entry under 2026, in words
    const entry = screen.getByTestId('tl-dimmed')
    expect(entry).toHaveTextContent('No longer confirmed')
    expect(entry).toHaveTextContent('Vanguard Group')
    expect(entry).toHaveTextContent('quarter ending 2026-06-30')
    expect(screen.getByText('2026')).toBeInTheDocument()
    expect(entry.querySelector('a')).toBeNull()                      // a 13F has no newer list to link
  })

  it('words a 13D/G statement older than its restatement window', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2014-02-14', since_basis: 'first_reported', stake_percent: 7.11,
           party: { id: 'm', name: 'Macquarie Bank' }, stale: true, stale_since: '2014-02-14',
           stale_reason: 'not_restated', stale_source_url: null }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    const entry = await screen.findByTestId('tl-dimmed')
    expect(entry).toHaveTextContent('No longer confirmed')
    expect(entry).toHaveTextContent('last Schedule 13D/G, filed 2014-02-14')
    expect(entry).not.toHaveTextContent('No newer source confirms this')
  })

  it('words a row of the last ownership table a company filed', async () => {
    // a bankrupt company: nobody says that its shares ended, and it files no proxy any more
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2002-06-03', since_basis: 'first_reported', stake_percent: 9.1, filing_type: 'DEF 14A',
           party: { id: 'x', name: 'Example Capital' }, stale: true, stale_since: '2002-08-05',
           stale_reason: 'table_outdated', stale_source_url: null }),
    ] } as never)
    render(<TimelinePanel entityId="gone" />)
    const entry = await screen.findByTestId('tl-dimmed')
    expect(entry).toHaveTextContent('last ownership table that names the holder, filed 2002-08-05')
    expect(entry).not.toHaveTextContent('No newer source confirms this')
  })

  it("words a 13D/G that is the holder's last report and links it", async () => {
    // findings item 35: BlackRock, Inc.'s 13G/A on Tesla ticks Item 5 — 4.96 % as of 2026-09-30
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2020-01-01', stake_percent: 4.96, filing_type: '13G/A',
           party: { id: 'blk', name: 'BlackRock, Inc.' }, stale: true, stale_since: '2026-09-30',
           stale_reason: 'final_report',
           stale_source_url: 'https://www.sec.gov/Archives/edgar/data/1318605/000201238326003852/index.htm' }),
    ] } as never)
    render(<TimelinePanel entityId="tsla" />)
    const entry = await screen.findByTestId('tl-dimmed')
    expect(entry).toHaveTextContent('as of 2026-09-30 puts it at 5 % or less')
    expect(entry).not.toHaveTextContent('No newer source confirms this')
    expect(entry.querySelector('a')).toHaveAttribute('href', expect.stringContaining('000201238326003852'))
  })

  it('links the newer subsidiary list when there is one', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_out', since: '2014-12-31', since_basis: 'first_listed',
           party: { id: 'd', name: 'Dropped GmbH' }, stale: true, stale_since: '2025-12-31',
           stale_reason: 'ex21_not_listed',
           stale_source_url: 'https://www.sec.gov/Archives/edgar/data/1/0002/ex21.htm' }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    const entry = await screen.findByTestId('tl-dimmed')
    expect(entry).toHaveTextContent('newer subsidiary list dated 2025-12-31')
    const link = entry.querySelector('a')!
    expect(link).toHaveAttribute('href', 'https://www.sec.gov/Archives/edgar/data/1/0002/ex21.htm')
    expect(link).toHaveTextContent('the newer list')
  })

  it("the link of a holder's last report is that report, and no newer list", async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2025-03-31', party: { id: 'h', name: 'Holder Inc' }, stale: true, stale_since: '2025-03-31',
           stale_reason: 'final_report', stale_source_url: 'https://www.sec.gov/Archives/edgar/data/1/0003/13ga.htm' }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    expect((await screen.findByTestId('tl-dimmed')).querySelector('a')).toHaveTextContent(/^filing$/)
  })

  it('a holding dimmed before the reason was recorded keeps the badge but gets no dated entry', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2018-01-01', party: { id: 'w', name: 'Old Mark Inc' }, stale: true }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    await screen.findByText('Old Mark Inc')
    expect(screen.getByText('not confirmed')).toHaveAttribute('title', expect.stringContaining('No newer source'))
    expect(screen.queryByTestId('tl-dimmed')).toBeNull()
  })

  it('an unknown reason code reads as the generic reason, and a fresh holding gets nothing', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2018-01-01', party: { id: 'u', name: 'Odd Reason Co' },
           stale: true, stale_since: '2025-01-01', stale_reason: 'something_new' }),
      ev({ kind: 'ownership_in', since: '2021-01-01', party: { id: 'f', name: 'Fresh Co' }, stale: false }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    const entry = await screen.findByTestId('tl-dimmed')
    expect(entry).toHaveTextContent('No newer source confirms this')
    expect(screen.getAllByTestId('tl-dimmed')).toHaveLength(1)
  })
})

describe('TimelinePanel', () => {
  it('says "Owns" / "Owned by", never "Acquired" — a list is not a purchase', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_out', since: '2019-08-13', party: { id: 'dj', name: 'Dow Jones & Company, Inc.' } }),
      ev({ kind: 'ownership_in', since: '2013-06-28', party: { id: 'p', name: 'Parent Holdings' } }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    expect(await screen.findByText('Dow Jones & Company, Inc.')).toBeInTheDocument()
    expect(screen.getByText('Owns')).toBeInTheDocument()
    expect(screen.getByText('Owned by')).toBeInTheDocument()
    expect(screen.queryByText(/Acquired/)).toBeNull()
  })

  it('marks a start date that is only a lower bound, and nothing else', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_out', since: '2014-08-14', since_basis: 'first_listed',
           party: { id: 'dj', name: 'Dow Jones & Company, Inc.' } }),
      ev({ kind: 'ownership_out', since: '2020-01-01', party: { id: 'x', name: 'Stated Start Ltd' } }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    const badge = await screen.findByText('since 2014 or earlier')
    expect(badge).toHaveAttribute('title', expect.stringContaining('2014'))
    expect(screen.getAllByText(/or earlier/)).toHaveLength(1)
  })

  it('says "first listed" where the list for the year before does not name it', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_out', since: '2025-06-30', since_basis: 'newly_listed',
           party: { id: 'st', name: 'Storyful Limited' } }),
      ev({ kind: 'ownership_out', since: '2013-06-30', since_basis: 'first_listed',
           party: { id: 'dj', name: 'Dow Jones & Company, Inc.' } }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    const badge = await screen.findByText('first listed 2025')
    expect(badge).toHaveAttribute('title', expect.stringContaining('year before'))
    expect(screen.getByText('since 2013 or earlier')).toBeInTheDocument()
    expect(screen.queryByText('since 2025 or earlier')).toBeNull()
    expect(screen.getAllByText(/first listed/)).toHaveLength(1)
  })

  it('an amendment and the PSC register start are lower bounds too, each with its reason', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_in', since: '2025-12-31', since_basis: 'amendment',
           party: { id: 'v', name: 'Vanguard Group' } }),
      ev({ kind: 'ownership_in', since: '2016-04-06', since_basis: 'register_start',
           party: { id: 'g', name: 'Group Holdings Ltd' } }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    const amend = await screen.findByText('since 2025 or earlier')
    expect(amend).toHaveAttribute('title', expect.stringContaining('amendment'))
    const reg = screen.getByText('since 2016 or earlier')
    expect(reg).toHaveAttribute('title', expect.stringContaining('6 April 2016'))
  })

  it('a subsidiary list without a start date sits under "No date recorded", not this year', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_out', since: null, party: { id: 'st', name: 'Storyful Limited' } }),
    ] } as never)
    render(<TimelinePanel entityId="nc" />)
    expect(await screen.findByText('No date recorded')).toBeInTheDocument()
    expect(screen.queryByText('2026')).toBeNull()
  })
})

describe('time travel from the timeline', () => {
  const two = [ev({ kind: 'ownership_out', since: '2019-03-01', party: { id: 'a', name: 'Alpha' } }),
               ev({ kind: 'ownership_out', since: '2014-08-14', party: { id: 'b', name: 'Beta' } }),
               ev({ kind: 'ownership_out', since: null, party: { id: 'c', name: 'Gamma' } })]

  it('a dated year is a button that asks for the end of that year; the undated group is not', async () => {
    mockHistory.mockResolvedValue({ data: two } as never)
    const onYearSelect = vi.fn()
    render(<TimelinePanel entityId="nc" onYearSelect={onYearSelect} />)
    await userEvent.click(await screen.findByRole('button', { name: /2019/ }))
    expect(onYearSelect).toHaveBeenCalledWith('2019-12-31')
    expect(screen.getByText('No date recorded').closest('button')).toBeNull()
  })

  it('the selected year is pressed, and clicking it again asks for the present', async () => {
    mockHistory.mockResolvedValue({ data: two } as never)
    const onYearSelect = vi.fn()
    render(<TimelinePanel entityId="nc" asOf="2014-12-31" onYearSelect={onYearSelect} />)
    const selected = await screen.findByRole('button', { name: /2014/ })
    expect(selected).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /2019/ })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(selected)
    expect(onYearSelect).toHaveBeenCalledWith(null)
  })

  it('without a handler the years are plain headings, as before', async () => {
    mockHistory.mockResolvedValue({ data: two } as never)
    render(<TimelinePanel entityId="nc" />)
    expect(await screen.findByText('2019')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('a holding crossing the 5 % line', () => {
  it('reads "Holder reached 5 %" with the move and the filing, under the statement\'s year', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'stake_reached', direction: 'in', party: { id: 'br', name: 'BlackRock' }, since: '2025-02-13',
        since_basis: null, until: null, active: null, stake_percent: 7.3, previous_percent: 4.8,
        source_id: 'sec', filing_type: '13G/A', source_url: 'https://www.sec.gov/Archives/13ga.htm' },
      { kind: 'stake_dropped', direction: 'out', party: { id: 'li', name: 'LinkedIn' }, since: '2026-01-05',
        since_basis: null, until: null, active: null, stake_percent: 3.0, previous_percent: 9.0, source_id: 'gleif' },
      ev({ kind: 'ownership_in', since: '2019-01-01', party: { id: 'v', name: 'Vanguard Group' } }),
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    const rows = await screen.findAllByTestId('tl-crossing')
    expect(rows).toHaveLength(2)
    expect(screen.getByText('Holder reached 5 %')).toBeInTheDocument()
    expect(screen.getByText('Holding fell below 5 %')).toBeInTheDocument()
    const moves = screen.getAllByTestId('tl-crossing-move')
    expect(moves[0]).toHaveTextContent('9 % → 3 %')          // newest year first: 2026 (LinkedIn)
    expect(moves[1]).toHaveTextContent('4.8 % → 7.3 %, as stated on 2025-02-13')
    expect(moves[1].querySelector('a')).toHaveAttribute('href', 'https://www.sec.gov/Archives/13ga.htm')
    expect(moves[0].querySelector('a')).toBeNull()
    // the crossing is a transition, not a holding: no stake badge, no "Owned by"
    expect(screen.getAllByText('Owned by')).toHaveLength(1)
  })

  it('a drop on a statement that says "Less than 5%" reads "< 5 %"', async () => {
    // findings item 291: Columbia Wanger's closing 13G/A on Pool
    mockHistory.mockResolvedValue({ data: [
      { kind: 'stake_dropped', direction: 'in', party: { id: 'cw', name: 'Columbia Wanger' }, since: '2015-02-10',
        stake_percent: 5, stake_is_upper_bound: true, previous_percent: 7.3, source_id: 'sec' },
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    expect(await screen.findByTestId('tl-crossing-move')).toHaveTextContent('7.3 % → < 5 %, as stated on 2015-02-10')
    expect(screen.getByText(/fell below 5 %/)).toBeInTheDocument()
  })

  it('a stake withdrawn reads "not stated"', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'stake_dropped', direction: 'in', party: { id: 'br', name: 'BlackRock' }, since: '2025-02-13',
        stake_percent: null, previous_percent: 7.3, source_id: 'sec' },
    ] } as never)
    render(<TimelinePanel entityId="x" />)
    expect(await screen.findByTestId('tl-crossing-move')).toHaveTextContent('7.3 % → not stated')
  })
})

describe("the company's own beginning", () => {
  it('reads "Founded" under the year and "Incorporated" under its day, each in its own words', async () => {
    mockHistory.mockResolvedValue({ data: [
      ev({ kind: 'ownership_out', since: '1990-05-01', party: { id: 's', name: 'Sub Ltd' } }),
      { kind: 'incorporated', party: null, since: '1977-01-03', until: null, active: false },
      { kind: 'founded', party: null, since: '1976', until: null, active: false },
    ] } as never)
    render(<TimelinePanel entityId="apple" />)
    const founded = await screen.findByTestId('tl-founded')
    expect(founded).toHaveTextContent('Founded')
    expect(founded).toHaveTextContent('The business began in 1976, as Wikidata records it.')
    const incorporated = screen.getByTestId('tl-incorporated')
    expect(incorporated).toHaveTextContent('Incorporated')
    expect(incorporated).toHaveTextContent('The register records the incorporation on 1977-01-03.')
    // no party to name: never the "?" an unknown kind's row would show
    expect(founded).not.toHaveTextContent('?')
    expect(incorporated).not.toHaveTextContent('?')
  })

  it('files each under its own year, the founding last', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'incorporated', party: null, since: '1977-01-03', until: null, active: false },
      { kind: 'founded', party: null, since: '1976', until: null, active: false },
    ] } as never)
    const { container } = render(<TimelinePanel entityId="apple" onYearSelect={() => {}} />)
    await screen.findByTestId('tl-founded')
    const groups = [...container.querySelectorAll('.tl-group')]
    expect(groups.map(g => g.querySelector('[data-testid]')?.getAttribute('data-testid')))
      .toEqual(['tl-incorporated', 'tl-founded'])
    expect(groups[0]).toHaveTextContent('1977')
    expect(groups[1]).toHaveTextContent('1976')
  })

  it('tells both when they fall in one year, the day above the year', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'incorporated', party: null, since: '2015-07-23', until: null, active: false },
      { kind: 'founded', party: null, since: '2015', until: null, active: false },
    ] } as never)
    const { container } = render(<TimelinePanel entityId="alphabet" />)
    await screen.findByTestId('tl-founded')
    const groups = container.querySelectorAll('.tl-group')
    expect(groups).toHaveLength(1)
    expect([...groups[0].querySelectorAll('[data-testid^="tl-"]')].map(r => r.getAttribute('data-testid')))
      .toEqual(['tl-incorporated', 'tl-founded'])
  })

  it('a founding year is a way into the past like any other year', async () => {
    mockHistory.mockResolvedValue({ data: [
      { kind: 'founded', party: null, since: '1976', until: null, active: false },
    ] } as never)
    const onYearSelect = vi.fn()
    render(<TimelinePanel entityId="apple" onYearSelect={onYearSelect} />)
    await screen.findByTestId('tl-founded')
    await userEvent.click(screen.getByRole('button', { name: /1976/ }))
    expect(onYearSelect).toHaveBeenCalledWith('1976-12-31')
  })
})

it('says that it could not be loaded, and asks once more when told to', async () => {
  mockHistory.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ data: [
    ev({ kind: 'ownership_out', since: '2019-01-01', party: { id: 'k', name: 'Listed Ltd' } }),
  ] } as never)
  render(<TimelinePanel entityId="x" />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load timeline.')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Listed Ltd')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
})
