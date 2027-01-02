/**
 * What stands on the graph's canvas: the Filters and the buttons, from the graph the
 * component is given. The drawing itself is Cytoscape's; a stand-in takes every call to
 * it, since a test has no canvas (what is drawn: Graph.test.ts).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, useState, type Ref } from 'react'
import Graph, { type GraphHandle } from './Graph'
import { DEFAULT_STAKE, type StakeFilter } from './GraphStakeFilter'
import { getHistory, getStats } from '../services/api'
import { drawExport, loadImage } from '../utils/exportPng'
import type { GraphElement, NodeData } from '../types'

vi.mock('../utils/exportPng', async real => ({ ...await real<object>(), loadImage: vi.fn(), drawExport: vi.fn() }))
vi.mock('cytoscape', () => {
  const anything: unknown = new Proxy(() => {}, {
    get: (_, key) => key === 'length' ? 0 : key === Symbol.toPrimitive ? () => 0
      : key === Symbol.iterator ? Array.prototype[Symbol.iterator] : anything,
    apply: () => anything,
  })
  return { default: () => anything }
})
vi.mock('../services/api', () => ({ getStats: vi.fn(), getHistory: vi.fn() }))
beforeEach(() => {
  vi.mocked(getStats).mockReset().mockResolvedValue({ data: {} } as never)
  vi.mocked(getHistory).mockReset().mockResolvedValue({ data: [] } as never)
})

const node = (id: string): NodeData => ({ id, label: id, nodeType: 'entity', raw: { id, name: id, type: 'company' } })
const holding = (source: string, target: string, stakePct: number | null, extra = {}): GraphElement =>
  ({ data: { id: `${source}__owns__${target}`, source, target, label: '', edgeType: 'owns', stakePct, ...extra } })
const EARLIER = { stale: true, staleReason: 'final_report', staleSince: '2015-12-31' }

// Four holders of one company: one of today, two of old reports (one below 1 %), and a
// subsidiary whose register record has lapsed, which is dimmed for another reason.
const GRAPH: GraphElement[] = [
  ...['co', 'now', 'before', 'tiny', 'sub'].map(id => ({ data: node(id) })),
  holding('now', 'co', 19.2), holding('before', 'co', 2.5, EARLIER), holding('tiny', 'co', 0.3, EARLIER),
  holding('co', 'sub', null, { stale: true, staleReason: 'lei_lapsed' }),
]

function Shown({ selected, asOf = null, handle }: { selected?: string; asOf?: string | null; handle?: Ref<GraphHandle> }) {
  const [stake, setStake] = useState<StakeFilter>(DEFAULT_STAKE)
  const [earlier, setEarlier] = useState(true)
  return <Graph ref={handle} elements={GRAPH} centerId="co" selectedNode={selected ? node(selected) : null} onNodeClick={() => {}} onExpand={() => {}}
                theme="light" stakeFilter={stake} onStakeFilterChange={setStake}
                earlierReports={earlier} onEarlierReportsChange={setEarlier} asOf={asOf} onAsOfChange={() => {}} />
}
const open = async () => { await userEvent.click(screen.getByRole('button', { name: /^Filters/ })); return screen.getByRole('dialog', { name: 'Filters' }) }
const choose = async (row: string, name: string) =>
  userEvent.click(within(within(await open()).getByRole('group', { name: row })).getByRole('button', { name }))
const expand = () => screen.queryByRole('button', { name: /^Expand graph/ })

describe('the switch for earlier reports (backend findings item 283)', () => {
  const said = async () => within(await open()).getByRole('group', { name: 'Earlier reports' }).querySelector('p')?.textContent

  it('says how many the graph has, then how many it leaves out', async () => {
    render(<Shown />)
    expect(await said()).toBe('1 in this graph, dimmed: nothing newer confirms it.')     // the one under 1 % is not drawn
    await userEvent.keyboard('{Escape}')
    await choose('Earlier reports', 'Hidden')
    expect(await said()).toBe('1 left out of the graph. The list still has it.')
    await userEvent.keyboard('{Escape}')
    await choose('Minimum stake', 'Any')
    expect(await said()).toBe('2 left out of the graph. The list still has them.')
  })

  it('in the view of a past year counts those that had run out by then', async () => {
    render(<Shown asOf="2014-12-31" />)
    expect(await said()).toBe('None in this graph.')
  })

  it('a box it leaves out has no Expand button any more', async () => {
    render(<Shown selected="before" />)
    expect(expand()).toBeInTheDocument()
    await choose('Earlier reports', 'Hidden')
    expect(expand()).toBeNull()
    await choose('Earlier reports', 'Shown')
    expect(expand()).toBeInTheDocument()
  })
})

describe('the exported picture', () => {
  // what it is drawn with: a page of its own size, and the words around the graph
  const words = async (before = async () => {}) => {
    vi.mocked(drawExport).mockReset()
    vi.mocked(loadImage).mockResolvedValue({ naturalWidth: 640, naturalHeight: 380 } as HTMLImageElement)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: (s: string) => ({ width: 20 * s.length }) } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==')
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const handle = createRef<GraphHandle>()
    render(<Shown handle={handle} />)
    await before()
    await act(async () => { await handle.current!.exportPng() })
    const [, layout, , text] = vi.mocked(drawExport).mock.calls[0]
    return { layout, text }
  }
  afterEach(() => vi.restoreAllMocks())

  it('says what it leaves out, in the order of the Filters', async () => {
    expect((await words()).text.filters).toBe('Subsidiaries: Direct · Minimum stake: ≥1%')
  })

  it('and that it leaves out the earlier reports', async () => {
    const { text } = await words(() => choose('Earlier reports', 'Hidden'))
    expect(text.filters).toBe('Subsidiaries: Direct · Earlier reports: Hidden · Minimum stake: ≥1%')
  })

  it('is as wide as its words need', async () => {
    const { layout, text } = await words()
    expect(layout.graph.w).toBe(640)
    expect(layout.width).toBeGreaterThan(20 * (text.filters.length + 'Company'.length))
  })
})

describe('the button for the chosen box', () => {
  it('goes with the box when the minimum stake hides it', async () => {
    render(<Shown selected="before" />)
    expect(expand()).toBeInTheDocument()
    await choose('Minimum stake', '≥5%')
    expect(expand()).toBeNull()
  })

  it('is not there for the company in the middle', () => {
    render(<Shown selected="co" />)
    expect(expand()).toBeNull()
  })
})
