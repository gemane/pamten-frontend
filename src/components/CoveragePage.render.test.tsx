import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest'
import i18n from '../i18n'

vi.mock('../services/api', () => ({
  getScraperSources: vi.fn(),
  getScraperHealth: vi.fn(),
  getStats: vi.fn(),
}))

import CoveragePage from './CoveragePage'
import { getScraperSources, getScraperHealth, getStats } from '../services/api'
import type { ScraperSource, ScraperHealth } from '../types'

const mockSources = vi.mocked(getScraperSources)
const mockHealth = vi.mocked(getScraperHealth)
const mockStats = vi.mocked(getStats)

const src = (o: Partial<ScraperSource>): ScraperSource => ({
  name: 'sec_edgar', description: 'd', enabled: true, kind: 'instant',
  label: 'SEC EDGAR', url: 'https://www.sec.gov/edgar', credibility: 98,
  quality: 'statutory', region: 'US',
  coverage: 'Ownership of US-listed companies', ...o,
})

const health = (o: Partial<ScraperHealth> = {}): ScraperHealth => ({
  sources: [], datasets: [], import_lock: { held: false }, ...o,
})

/** The card of a source, found by its name. */
const card = async (label: string) => (await screen.findByText(label)).closest<HTMLElement>('.coverage__card')!

afterEach(() => i18n.changeLanguage('en'))
beforeEach(() => {
  mockSources.mockReset(); mockHealth.mockReset(); mockStats.mockReset()
  mockSources.mockResolvedValue({ data: [src({})] } as never)
  mockHealth.mockResolvedValue({ data: health() } as never)
  mockStats.mockResolvedValue({
    data: { companies: 1838, people: 306, relationships: 2394, sources: 4 },
  } as never)
})

describe('CoveragePage', () => {
  it('renders a source card with region, what it covers, and how far it is trusted', async () => {
    render(<CoveragePage />)
    const sec = await card('SEC EDGAR')
    expect(within(sec).getByText('US')).toBeTruthy()
    expect(within(sec).getByText(/^US-listed companies: holders of 5\s% and more/)).toBeTruthy()
    expect(within(sec).getByText(/Legally mandated filings/)).toHaveTextContent('Legally mandated filings · 98/100')
  })

  it('says what a source covers in the language of the page, not in the server\'s English', async () => {
    await i18n.changeLanguage('de')
    mockSources.mockResolvedValue({ data: [
      src({}), src({ name: 'open_corporates', label: 'OpenCorporates', region: '200+ jurisdictions', coverage: 'Company registrations' })] } as never)
    render(<CoveragePage />)
    expect((await card('SEC EDGAR')).querySelector('.coverage__what')).toHaveTextContent(/^In den USA börsennotierte Unternehmen/)
    expect(within(await card('OpenCorporates')).getByText('über 200 Rechtsordnungen')).toBeTruthy()
  })

  it('takes the server\'s sentence for a source it has no words for', async () => {
    mockSources.mockResolvedValue({ data: [src({ name: 'new_register', label: 'New register', region: 'AT', coverage: 'Companies of Austria' })] } as never)
    render(<CoveragePage />)
    const added = await card('New register')
    expect(within(added).getByText('Companies of Austria')).toBeTruthy()
    expect(within(added).getByText('AT')).toBeTruthy()
  })

  it('explains the chips of the cards above them', async () => {
    render(<CoveragePage />)
    await screen.findByText('SEC EDGAR')
    const heading = screen.getByRole('heading', { name: 'Where the data comes from' })
    const means = (chip: string) => screen.getAllByText(chip).map(e => e.closest('.help-item')).find(Boolean)
    for (const [chip, words] of [['Queried per company', /one company at a time/], ['Bulk dataset import', /whole dataset/], ['claims only', /draws no holding/]] as const) {
      const entry = means(chip)!
      expect(entry).toHaveTextContent(words)
      expect(heading.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(entry.compareDocumentPosition(document.querySelector('.coverage__cards')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('leads to each part of the page, and takes the focus there', async () => {
    render(<CoveragePage />)
    await screen.findByText('SEC EDGAR')
    const links = within(screen.getByRole('navigation', { name: 'On this page' })).getAllByRole('button')
    expect(links.map(b => b.textContent)).toEqual(['The graph', 'Holdings and positions', 'The timeline', 'The map', 'Where the data comes from'])
    const scrolled = vi.fn(), before = Element.prototype.scrollIntoView      // jsdom has none
    Element.prototype.scrollIntoView = scrolled
    onTestFinished(() => { Element.prototype.scrollIntoView = before })
    for (const link of links) {
      await userEvent.click(link)
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: link.textContent! }))
      expect(scrolled.mock.contexts.at(-1)).toBe(document.activeElement)
    }
    expect(location.hash).toBe('')      // what stands after the # is the app's route
  })

  it('shows the graph totals', async () => {
    render(<CoveragePage />)
    expect(await screen.findByText('1,838')).toBeTruthy()
    expect(screen.getByText('2,394')).toBeTruthy()
  })

  it('carries the help, open, between the totals and the cards', async () => {
    render(<CoveragePage />)
    await screen.findByText('1,838')
    const help = document.querySelector('section.graph-help')!
    expect(help).toBeTruthy()
    expect(document.querySelector('details')).toBeNull()
    expect(screen.getByText('Help — what the marks mean')).toBeTruthy()
    const stats = document.querySelector('.coverage__stats')!
    const cards = document.querySelector('.coverage__cards')!
    expect(stats.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(help.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('an instant source shows its last successful update from health', async () => {
    mockHealth.mockResolvedValue({ data: health({ sources: [{
      name: 'sec_edgar', label: 'SEC EDGAR', failure_streak: 0, runs_24h: 1,
      last_ok_at: new Date(Date.now() - 3600_000).toISOString(),
    }] }) } as never)
    render(<CoveragePage />)
    expect(await screen.findByText(/last updated 1h ago/)).toBeTruthy()
  })

  it('a bulk source shows data-as-of, lag and scope from the dataset', async () => {
    mockSources.mockResolvedValue({ data: [src({
      name: 'bods_gleif', label: 'GLEIF', kind: 'bulk', region: 'Global',
      coverage: 'Legal entities worldwide', quality: 'official', credibility: 92,
    })] } as never)
    mockHealth.mockResolvedValue({ data: health({ datasets: [{
      name: 'bods_gleif', label: 'GLEIF', scope: 'subset',
      last_publish_date: '2026-09-03 08:00:00', behind_days: 1,
    }] }) } as never)
    const { container } = render(<CoveragePage />)
    await screen.findByText('GLEIF')
    const fresh = container.querySelector('.coverage__fresh')
    expect(fresh?.textContent).toContain('data as of Sep 3, 2026')
    expect(fresh?.textContent).toContain('1 day behind')
    expect(fresh?.textContent).toContain('test subset')
  })

  it('a source health has never seen renders the muted never-ran state', async () => {
    render(<CoveragePage />)
    await screen.findByText('SEC EDGAR')
    expect(screen.getByText(/never ran/)).toBeTruthy()
  })

  it('a paused instant source wears the chip absorbed from the old catalogue', async () => {
    mockSources.mockResolvedValue({ data: [src({ enabled: false })] } as never)
    render(<CoveragePage />)
    await screen.findByText('SEC EDGAR')
    expect(screen.getByText(/on-demand lookups paused/)).toBeTruthy()
  })

  it('a claims-only source wears the claims-only chip', async () => {
    mockSources.mockResolvedValue({ data: [src({ data_mode: 'claims_only' })] } as never)
    render(<CoveragePage />)
    expect(within(await card('SEC EDGAR')).getByText(/claims only/)).toBeTruthy()
  })
})
