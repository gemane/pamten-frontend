import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import NodePanel from './NodePanel'
import { setViewerLanguages } from '../utils/displayName'
import type { NodeData, FullProfile, Entity, RegisteredAddress } from '../types'

// The letterbox view's pointer in the panel: how many companies are
// registered at the same office as the one open, and the way to the map.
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

import { getCompaniesAtAddress, getEntitySources, getFullProfile, getMediaImage } from '../services/api'

const CSC = 'C/O Corporation Service Company, 251 Little Falls Drive, Wilmington, 19808, US'
const KEY = 'c o corporation service company 251 little falls drive wilmington 19808 us'
const co = (id: string, name: string): Entity => ({ id, name, type: 'company' } as Entity)
const node = (id: string, label: string): NodeData => ({ id, label, nodeType: 'entity', raw: {} as Entity })
const withAddress = (section: RegisteredAddress | null): FullProfile => ({
  entity: { id: 'A', name: 'Alpha Holdings LLC', type: 'company', address: CSC } as Entity,
  owners: [], subsidiaries: [], executives: [], registered_address: section,
})

beforeEach(() => {
  vi.mocked(getFullProfile).mockReset()
  vi.mocked(getCompaniesAtAddress).mockReset()
  vi.mocked(getEntitySources).mockResolvedValue({ data: [] } as never)
  vi.mocked(getMediaImage).mockResolvedValue({ data: null } as never)
})
afterEach(cleanup)

describe('registered at the same address', () => {
  const section = { key: KEY, address: CSC, count: 2, entities: [co('B', 'Beta Finance LLC'), co('C', 'Charlie Capital LLC')] }

  it('shows the title and the number, and no list (the user, 2026-11-22: the list is the map panel\'s)', async () => {
    vi.mocked(getFullProfile).mockResolvedValue({ data: withAddress(section) } as never)
    render(<NodePanel node={node('A', 'Alpha Holdings LLC')} refreshKey={0} />)
    const block = await screen.findByTestId('same-address')
    expect(block).toHaveTextContent('Registered at the same address')
    expect(block).toHaveTextContent('2')
    expect(screen.getByRole('heading', { level: 2, name: /^Registered at the same address/ })).toBeInTheDocument()
    // nothing to open, nobody named, nothing fetched
    expect(screen.queryByRole('button', { name: /Registered at the same address/ })).toBeNull()
    expect(screen.queryByText('Beta Finance LLC')).toBeNull()
    expect(screen.queryByText('Charlie Capital LLC')).toBeNull()
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()
    expect(getCompaniesAtAddress).not.toHaveBeenCalled()
  })

  it('links the title to the map, where the list is', async () => {
    vi.mocked(getFullProfile).mockResolvedValue({ data: withAddress(section) } as never)
    const onViewOnMap = vi.fn()
    render(<NodePanel node={node('A', 'Alpha Holdings LLC')} refreshKey={0} onViewOnMap={onViewOnMap} />)
    fireEvent.click(await screen.findByRole('button', { name: /Registered at the same address/ }))
    expect(onViewOnMap).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Beta Finance LLC')).toBeNull()       // a link, not a section that opens
  })

  it('offers no way into the graph: the address is not drawn there (the user, 2026-11-22)', async () => {
    vi.mocked(getFullProfile).mockResolvedValue({ data: withAddress(section) } as never)
    render(<NodePanel node={node('A', 'Alpha Holdings LLC')} refreshKey={0} onViewOnMap={() => {}} />)
    await screen.findByTestId('same-address')
    expect(screen.queryByRole('button', { name: /Show in graph/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove from graph/ })).toBeNull()
  })

  it('stands right beneath the details', async () => {
    vi.mocked(getFullProfile).mockResolvedValue({ data: { ...withAddress(section),
      subsidiaries: [{ entity: co('S', 'Sub LLC'), relationship: {} }] } } as never)
    render(<NodePanel node={node('A', 'Alpha Holdings LLC')} refreshKey={0} />)
    const door = await screen.findByTestId('same-address')
    const details = screen.getByRole('button', { name: /^Details/ })
    const subs = screen.getByText(/^Subsidiaries/)
    const after = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(after(details, door)).toBe(true)
    expect(after(door, subs)).toBe(true)
  })

  it('shows nothing for a company alone at its address or without one', async () => {
    vi.mocked(getFullProfile).mockResolvedValue({ data: withAddress({ key: KEY, address: CSC, count: 0, entities: [] }) } as never)
    const { unmount } = render(<NodePanel node={node('A', 'Alpha Holdings LLC')} refreshKey={0} />)
    await screen.findAllByText('Alpha Holdings LLC')
    expect(screen.queryByTestId('same-address')).toBeNull()
    unmount()
    vi.mocked(getFullProfile).mockResolvedValue({ data: withAddress(null) } as never)
    render(<NodePanel node={node('A', 'Alpha Holdings LLC')} refreshKey={0} />)
    await screen.findAllByText('Alpha Holdings LLC')
    expect(screen.queryByTestId('same-address')).toBeNull()
  })
})

// Backend findings item 494: GLEIF keeps a version in Latin letters beside an
// address registered in another script.
describe('an address in another script', () => {
  const OWN = '北京市海淀区上地十街10号百度大厦A座, 北京, 100085, CN'
  const LATIN = 'Baidu Campus, No. 10, Shangdi 10th Street, Haidian District, Beijing, 100085, CN'
  const baidu = { id: 'B', name: 'Baidu, Inc.', type: 'company', country: 'KY', hq_country: 'CN', hq_city: '北京', hq_city_latin: 'Beijing',
                  hq_address: OWN, hq_address_latin: LATIN,
                  address: '板球广场, 哈钦斯, KY1-1111, KY', address_latin: 'Cricket Square, Hutchins Drive, KY1-1111, KY' } as Entity
  const show = async (entity: Entity) => {
    vi.mocked(getFullProfile).mockResolvedValue({ data: { entity, owners: [], subsidiaries: [], executives: [] } } as never)
    render(<NodePanel node={node('B', entity.name)} refreshKey={0} />)
    await screen.findByText(entity.name, { selector: 'h1' })
  }
  const row = (label: string) => screen.getByText(label, { selector: '.meta-label' }).closest('.meta-row')!
  const lines = (label: string) => [...row(label).querySelectorAll('.meta-value span')].map(s => [s.textContent, s.getAttribute('lang')])
  afterEach(() => setViewerLanguages(null))

  it('stands below the version the viewer can read, marked with its language', async () => {
    setViewerLanguages(['de-AT', 'en'])
    await show(baidu)
    expect(row('HQ')).toHaveTextContent('Beijing, China')
    expect(lines('Address')).toEqual([[LATIN, null], [OWN, 'zh-Hans']])
  })

  it('stands first for a reader of the script', async () => {
    setViewerLanguages(['zh-CN'])
    await show(baidu)
    expect(row('HQ')).toHaveTextContent('北京, China')
    expect(lines('Address')).toEqual([[OWN, 'zh-Hans'], [LATIN, null]])
  })

  it('and the registered address the same way', async () => {
    setViewerLanguages(['en'])
    await show(baidu)
    fireEvent.click(screen.getByRole('button', { name: /^Details/ }))
    expect(lines('Registered address')).toEqual([[baidu.address_latin, null], [baidu.address, 'zh-Hans']])
  })

  it('stands alone where the register has no other version, and an address in Latin letters has no second line', async () => {
    setViewerLanguages(['en'])
    await show({ ...baidu, hq_address_latin: undefined, hq_city_latin: undefined, address: CSC, address_latin: undefined } as Entity)
    expect(row('HQ')).toHaveTextContent('北京, China')
    expect(lines('Address')).toEqual([[OWN, 'zh-Hans']])
    fireEvent.click(screen.getByRole('button', { name: /^Details/ }))
    expect(lines('Registered address')).toEqual([[CSC, null]])
  })

  it('has no row of its own where it says what the headquarters\' row says', async () => {
    await show({ id: 'B', name: 'Beta AG', type: 'company', hq_city: 'Vienna', hq_country: 'AT', hq_address: 'Vienna, Austria' } as Entity)
    expect(row('HQ')).toHaveTextContent('Vienna, Austria')
    expect(screen.queryByText('Address', { selector: '.meta-label' })).toBeNull()
  })

  it('a city another source wrote in Latin letters stays as that source has it', async () => {
    setViewerLanguages(['en'])
    await show({ ...baidu, hq_city: 'BEIJING' } as Entity)
    expect(row('HQ')).toHaveTextContent('BEIJING, China')
  })
})
