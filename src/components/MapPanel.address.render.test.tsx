import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

// The letterbox view in the map panel: under a selected company, who else is
// registered at its registered office (the user, 2026-11-21) — since
// 2026-11-22 the only place that lists them.
vi.mock('../services/api', () => ({ getCompaniesAtAddress: vi.fn() }))
vi.mock('./ReportModal', () => ({ default: () => null }))

import MapPanel, { PANEL_DOOR_ROWS } from './MapPanel'
import { getCompaniesAtAddress } from '../services/api'
import { setViewerLanguages } from '../utils/displayName'
import type { Entity, NodeData } from '../types'

const CSC = 'C/O Corporation Service Company, 251 Little Falls Drive, Wilmington, 19808, US'
const co = (id: string, name: string) => ({ id, name, type: 'company' } as Entity)
const context = (address?: string): NodeData => ({
  id: 'A', label: 'Alpha Holdings LLC', nodeType: 'entity',
  raw: { ...co('A', 'Alpha Holdings LLC'), address } as Entity,
})
const answer = (count: number, entities: Entity[]) =>
  vi.mocked(getCompaniesAtAddress).mockResolvedValue({ data: { key: 'k', address: CSC, count, entities } } as never)
const panel = (node: NodeData, onLoadEntity = vi.fn()) => {
  render(<MapPanel countryData={[]} selectedCountry={null} onSelectCountry={() => {}}
                   onLoadEntity={onLoadEntity} loading={false} contextNode={node} />)
  return onLoadEntity
}

beforeEach(() => { vi.mocked(getCompaniesAtAddress).mockReset() })      // braces: vitest calls what a hook returns
afterEach(cleanup)

describe('the address under the company\'s name', () => {
  const mount = (onOpenPin?: () => void) => {
    vi.mocked(getCompaniesAtAddress).mockResolvedValue({ data: { key: 'k', address: CSC, count: 1, entities: [] } } as never)
    render(<MapPanel countryData={[]} selectedCountry={null} onSelectCountry={() => {}} onLoadEntity={() => {}}
                     loading={false} contextNode={context(CSC)} onOpenPin={onOpenPin} />)
  }

  it('opens the street map of the pin when clicked (the user, 2026-11-22)', () => {
    const onOpenPin = vi.fn()
    mount(onOpenPin)
    fireEvent.click(screen.getByRole('button', { name: CSC }))
    expect(onOpenPin).toHaveBeenCalledTimes(1)
  })

  it('is plain text when the company has no pin to open', () => {
    mount(undefined)
    expect(screen.getByText(CSC)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: CSC })).toBeNull()
  })
})

describe('an address in another script (backend findings item 494)', () => {
  const OWN = '港南一丁目７番１号, 東京都 港区, 108-0075, JP', LATIN = '1-7-1, Konan, Minato-ku Tokyo, 108-0075, JP'
  const sony: NodeData = { id: 'A', label: 'Sony Group Corp', nodeType: 'entity',
                           raw: { ...co('A', 'Sony Group Corp'), country: 'JP', address: OWN, address_latin: LATIN } as Entity }
  afterEach(() => setViewerLanguages(null))

  it('is shown in both versions, and asked for with the original', async () => {
    setViewerLanguages(['en'])
    answer(2, [co('A', 'Sony Group Corp'), co('B', 'Beta Finance LLC')])
    panel(sony)
    expect(await screen.findByText('Beta Finance LLC')).toBeInTheDocument()
    expect([...document.querySelectorAll('.map-panel__address span')].map(s => [s.textContent, s.getAttribute('lang')]))
      .toEqual([[LATIN, null], [OWN, 'ja']])
    expect(getCompaniesAtAddress).toHaveBeenCalledWith(OWN, 0, PANEL_DOOR_ROWS + 1)
  })
})

describe('registered at the same address, in the map panel', () => {
  it('lists the others without the company itself, and loads one', async () => {
    answer(3, [co('A', 'Alpha Holdings LLC'), co('B', 'Beta Finance LLC'), co('C', 'Charlie Capital LLC')])
    const onLoad = panel(context(CSC))
    expect(await screen.findByText('Beta Finance LLC')).toBeInTheDocument()
    expect(getCompaniesAtAddress).toHaveBeenCalledWith(CSC, 0, PANEL_DOOR_ROWS + 1)
    expect(screen.getByText('Registered at the same address')).toBeInTheDocument()
    expect(screen.getAllByText('Alpha Holdings LLC')).toHaveLength(1)     // the header only
    fireEvent.click(screen.getByText('Charlie Capital LLC'))
    expect(onLoad).toHaveBeenCalledWith('C')
  })

  it('stands right under the company, above its subsidiaries (the one place that lists them)', async () => {
    answer(2, [co('A', 'Alpha Holdings LLC'), co('B', 'Beta Finance LLC')])
    const sub: NodeData = { id: 'S', label: 'Sub One Ltd', nodeType: 'entity', raw: co('S', 'Sub One Ltd') }
    render(<MapPanel countryData={[]} selectedCountry={null} onSelectCountry={() => {}} onLoadEntity={() => {}}
                     loading={false} contextNode={context(CSC)} contextSubsidiaries={[sub]} />)
    const door = await screen.findByText('Registered at the same address')
    const after = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(after(screen.getByText('Alpha Holdings LLC'), door)).toBe(true)
    expect(after(screen.getByText('Beta Finance LLC'), screen.getByText('Sub One Ltd'))).toBe(true)
    // the number stands in the title
    expect(door.parentElement).toHaveTextContent('Registered at the same address 1')
  })

  it('fetches the rest on "show more"', async () => {
    answer(44, Array.from({ length: PANEL_DOOR_ROWS + 1 }, (_, i) => co(`N${i}`, `Nominee ${i} LLC`)))
    panel(context(CSC))
    const more = await screen.findByRole('button', { name: `Show more (${PANEL_DOOR_ROWS + 1} of 43)` })
    answer(44, [co('Z', 'Zulu LLC')])
    fireEvent.click(more)
    expect(await screen.findByText('Zulu LLC')).toBeInTheDocument()
    expect(getCompaniesAtAddress).toHaveBeenLastCalledWith(CSC, PANEL_DOOR_ROWS + 1)
  })

  it('folds back to the rows it opened with, and opens again without asking the server', async () => {
    answer(44, Array.from({ length: PANEL_DOOR_ROWS + 1 }, (_, i) => co(`N${i}`, `Nominee ${i} LLC`)))
    panel(context(CSC))
    const more = await screen.findByRole('button', { name: /Show more/ })
    expect(screen.queryByRole('button', { name: 'Show less' })).toBeNull()      // nothing to fold yet
    answer(44, [co('Z', 'Zulu LLC')])
    fireEvent.click(more)
    expect(await screen.findByText('Zulu LLC')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(screen.queryByText('Zulu LLC')).toBeNull()
    expect(screen.getAllByText(/^Nominee \d+ LLC$/)).toHaveLength(PANEL_DOOR_ROWS + 1)
    expect(screen.queryByRole('button', { name: 'Show less' })).toBeNull()
    const calls = vi.mocked(getCompaniesAtAddress).mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: `Show more (${PANEL_DOOR_ROWS + 1} of 43)` }))
    expect(screen.getByText('Zulu LLC')).toBeInTheDocument()
    expect(getCompaniesAtAddress).toHaveBeenCalledTimes(calls)                  // what was fetched stays
  })

  it('shows nothing for a company alone there, and asks nothing without an address', async () => {
    answer(1, [co('A', 'Alpha Holdings LLC')])
    panel(context(CSC))
    await vi.waitFor(() => expect(getCompaniesAtAddress).toHaveBeenCalled())
    expect(screen.queryByText('Registered at the same address')).toBeNull()
    cleanup()
    vi.mocked(getCompaniesAtAddress).mockReset()
    panel(context(undefined))
    expect(getCompaniesAtAddress).not.toHaveBeenCalled()
  })

  // Every company + address is a list of its own (backend findings item 414).
  const shown = (node: NodeData) =>
    <MapPanel countryData={[]} selectedCountry={null} onSelectCountry={() => {}} onLoadEntity={() => {}}
              loading={false} contextNode={node} />
  const other = (id: string, name: string, address: string): NodeData =>
    ({ id, label: name, nodeType: 'entity', raw: { ...co(id, name), address } as Entity })
  const names = () => [...document.querySelectorAll('.map-panel__door .map-entity-name')].map(e => e.textContent)

  it('leaves out the company selected now, not the one before it at the same address', async () => {
    answer(2, [co('A', 'Alpha Holdings LLC'), co('B', 'Beta Finance LLC')])
    const { rerender } = render(shown(context(CSC)))
    await screen.findByText('Beta Finance LLC')
    rerender(shown(other('B', 'Beta Finance LLC', CSC)))
    await vi.waitFor(() => expect(names()).toEqual(['Alpha Holdings LLC']))
  })

  it('takes no answer for the address the reader has left', async () => {
    const late: ((v: unknown) => void)[] = []
    vi.mocked(getCompaniesAtAddress).mockImplementation(() => new Promise(resolve => { late.push(resolve as never) }))
    const { rerender } = render(shown(context(CSC)))
    rerender(shown(other('N', 'November GmbH', 'Am Ring 1, Wien, AT')))
    await vi.waitFor(() => expect(late).toHaveLength(2))
    late[1]({ data: { key: 'k2', address: 'Am Ring 1, Wien, AT', count: 2, entities: [co('N', 'November GmbH'), co('O', 'Oscar GmbH')] } })
    await screen.findByText('Oscar GmbH')
    late[0]({ data: { key: 'k', address: CSC, count: 44, entities: [co('S', 'Stranger LLC')] } })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(names()).toEqual(['Oscar GmbH'])
    expect(document.querySelector('.map-panel__door-count')).toHaveTextContent(/^1$/)
  })

  it('asks for more of the next company at the first click, though the one before was folded', async () => {
    answer(44, Array.from({ length: PANEL_DOOR_ROWS + 1 }, (_, i) => co(`N${i}`, `Nominee ${i} LLC`)))
    const { rerender } = render(shown(context(CSC)))
    const more = await screen.findByRole('button', { name: /Show more/ })
    answer(44, [co('Z', 'Zulu LLC')])
    fireEvent.click(more)
    await screen.findByText('Zulu LLC')
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    answer(30, Array.from({ length: PANEL_DOOR_ROWS + 1 }, (_, i) => co(`T${i}`, `Tenant ${i} GmbH`)))
    rerender(shown(other('N', 'November GmbH', 'Am Ring 1, Wien, AT')))
    await screen.findByText('Tenant 0 GmbH')
    fireEvent.click(screen.getByRole('button', { name: /Show more/ }))
    expect(getCompaniesAtAddress).toHaveBeenLastCalledWith('Am Ring 1, Wien, AT', PANEL_DOOR_ROWS + 1)
  })
})
