/**
 * The map's numbers and lists, when the answers do not come in the order they
 * were asked for. Each is kept under the question it answers, so none can stand
 * under another one, or be lost because it came first.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import type { MapBasis } from './utils/mapBasis'

vi.mock('./components/Graph', () => ({ default: () => <div data-testid="graph" /> }))
vi.mock('./components/MapView', () => ({
  default: ({ onBasisChange, onCountryClick, counted }: { onBasisChange?: (b: MapBasis) => void; onCountryClick: (c: string) => void; counted?: boolean }) => (
    <div data-testid="map" data-counted={String(counted)}>
      <button onClick={() => onBasisChange?.('jurisdiction')}>registered</button>
      <button onClick={() => onBasisChange?.('hq')}>headquarters</button>
      <button onClick={() => onCountryClick('US')}>click US</button>
    </div>
  ),
}))
vi.mock('./components/GraphLegend', () => ({ default: () => null }))
vi.mock('./components/ScraperPanel', () => ({ default: () => null }))
vi.mock('./components/SettingsPanel', () => ({ default: () => null }))
vi.mock('./components/AuthModal', () => ({ default: () => null }))
vi.mock('./components/ModeratorQueue', () => ({ default: () => null }))
vi.mock('./components/NodePanel', () => ({ default: () => null }))
vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuth: () => ({ user: null, logout: vi.fn() }),
}))
vi.mock('./services/api', () => ({
  reportEvent: vi.fn(),
  search: vi.fn(), ensureScrape: vi.fn(), getFullProfile: vi.fn(), getPersonProfile: vi.fn(),
  getEntitiesByCountry: vi.fn(), getCountryEntities: vi.fn(), getEntitiesWithoutCountry: vi.fn(),
  getEntitiesBySubdivision: vi.fn(), getSubdivisionEntities: vi.fn(), getCountries: vi.fn(),
  setUnauthorizedHandler: vi.fn(), authVerifyEmail: vi.fn(),
}))

import App from './App'
import { getCountries, getCountryEntities, getEntitiesByCountry, getEntitiesBySubdivision } from './services/api'

/** A request a test answers, or lets fail, when it wants to. */
function held(fn: (...a: never[]) => unknown) {
  const open: { args: unknown[]; answer: (data: unknown) => Promise<void>; fail: () => Promise<void> }[] = []
  vi.mocked(fn as never as (...a: unknown[]) => Promise<unknown>).mockImplementation((...args: unknown[]) =>
    new Promise((resolve, reject) => { open.push({ args,
      answer: data => act(async () => { resolve({ data }) }), fail: () => act(async () => { reject(new Error('down')) }) }) }))
  return open
}
const co = (id: string, name: string) => ({ id, name, type: 'company' })

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  localStorage.clear()
  vi.mocked(getCountries).mockResolvedValue({ data: [] } as never)
  vi.mocked(getEntitiesBySubdivision).mockResolvedValue({ data: [] } as never)
})

describe('the map, when answers come out of order', () => {
  it('shows the companies of a linked country though they came before the numbers', async () => {
    window.history.replaceState(null, '', '#map/c/US')
    const counts = held(getEntitiesByCountry), lists = held(getCountryEntities)
    render(<App />)
    await waitFor(() => expect(lists).toHaveLength(1))
    await lists[0].answer([co('a', 'Alpha Inc')])
    await counts[0].answer([{ country: 'US', count: 1 }])
    expect(await screen.findByText('Alpha Inc')).toBeInTheDocument()
  })

  it('does not put the numbers of one reading under the other', async () => {
    window.history.replaceState(null, '', '#map')
    const counts = held(getEntitiesByCountry)
    render(<App />)
    await waitFor(() => expect(counts).toHaveLength(1))
    await counts[0].answer([{ country: 'US', count: 11 }])
    await userEvent.click(screen.getByText('headquarters'))
    await userEvent.click(screen.getByText('registered'))
    for (const c of counts.slice(1).reverse()) await c.answer([{ country: 'US', count: c.args[0] === 'hq' ? 22 : 11 }])
    expect(screen.getByText('11')).toBeInTheDocument()
    expect(screen.queryByText('22')).toBeNull()
  })

  it('does not list the companies registered in a country as run from it', async () => {
    window.history.replaceState(null, '', '#map')
    const counts = held(getEntitiesByCountry), lists = held(getCountryEntities)
    render(<App />)
    await waitFor(() => expect(counts).toHaveLength(1))
    await counts[0].answer([{ country: 'US', count: 1 }])
    await userEvent.click(screen.getByText('click US'))
    await userEvent.click(screen.getByText('headquarters'))
    await counts[1].answer([{ country: 'US', count: 1 }])
    await lists[0].answer([co('a', 'Registered There Inc')])
    await userEvent.click(screen.getByText('click US'))
    await waitFor(() => expect(lists).toHaveLength(2))
    expect(lists[1].args.slice(0, 2)).toEqual(['US', 'hq'])
    await lists[1].answer([co('b', 'Run From There Inc')])
    expect(await screen.findByText('Run From There Inc')).toBeInTheDocument()
    expect(screen.queryByText('Registered There Inc')).toBeNull()
  })
})

describe('the map, when an answer does not come', () => {
  // The panel said "loading" for ever, and the map that there were no companies
  // yet (backend findings item 421).
  const again = () => userEvent.click(screen.getByRole('button', { name: 'Try again' }))

  it('says that the numbers could not be loaded, and asks again when told to', async () => {
    window.history.replaceState(null, '', '#map')
    const counts = held(getEntitiesByCountry)
    render(<App />)
    await waitFor(() => expect(counts).toHaveLength(1))
    expect(screen.getByText('Loading map data…')).toBeInTheDocument()
    expect(screen.getByTestId('map')).toHaveAttribute('data-counted', 'false')

    await counts[0].fail()
    expect(screen.getByRole('alert')).toHaveTextContent('The companies could not be loaded.')
    expect(screen.queryByText('Loading map data…')).toBeNull()
    expect(screen.getByTestId('map')).toHaveAttribute('data-counted', 'false')

    await again()
    expect(counts).toHaveLength(2)
    expect(screen.getByText('Loading map data…')).toBeInTheDocument()
    await counts[1].answer([{ country: 'US', count: 11 }])
    expect(screen.getByText('11')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('map')).toHaveAttribute('data-counted', 'true')
  })

  it('says it of one country\'s companies, and lists them when they come after all', async () => {
    window.history.replaceState(null, '', '#map')
    const counts = held(getEntitiesByCountry), lists = held(getCountryEntities)
    render(<App />)
    await waitFor(() => expect(counts).toHaveLength(1))
    await counts[0].answer([{ country: 'US', count: 1 }, { country: 'DE', count: 1 }])
    await userEvent.click(screen.getByText('click US'))
    await waitFor(() => expect(lists).toHaveLength(1))
    expect(screen.getByText('Loading entities…')).toBeInTheDocument()

    await lists[0].fail()
    expect(screen.getByRole('alert')).toHaveTextContent('The companies could not be loaded.')
    expect(screen.queryByText('Loading entities…')).toBeNull()

    await again()
    expect(lists).toHaveLength(2)
    expect(counts).toHaveLength(1)          // what has come is not asked for again
    await lists[1].answer([co('a', 'Alpha Inc')])
    expect(screen.getByText('Alpha Inc')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the other countries usable while one could not be loaded', async () => {
    window.history.replaceState(null, '', '#map')
    const counts = held(getEntitiesByCountry), lists = held(getCountryEntities)
    render(<App />)
    await waitFor(() => expect(counts).toHaveLength(1))
    await counts[0].answer([{ country: 'US', count: 1 }, { country: 'DE', count: 22 }])
    await userEvent.click(screen.getByText('click US'))
    await waitFor(() => expect(lists).toHaveLength(1))
    await lists[0].fail()
    await userEvent.click(screen.getByText('All countries'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('22')).toBeInTheDocument()
  })
})
