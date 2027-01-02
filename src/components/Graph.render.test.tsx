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
const holding = (source: string, target: string, stakePct: number): GraphElement =>
  ({ data: { id: `${source}__owns__${target}`, source, target, label: '', edgeType: 'owns', stakePct } })

const GRAPH: GraphElement[] = [
  ...['co', 'large', 'small'].map(id => ({ data: node(id) })), holding('large', 'co', 19.2), holding('small', 'co', 2.5),
]

function Shown({ selected, handle }: { selected?: string; handle?: Ref<GraphHandle> }) {
  const [stake, setStake] = useState<StakeFilter>(DEFAULT_STAKE)
  return <Graph ref={handle} elements={GRAPH} centerId="co" selectedNode={selected ? node(selected) : null} onNodeClick={() => {}} onExpand={() => {}}
                theme="light" stakeFilter={stake} onStakeFilterChange={setStake} />
}
const open = async () => { await userEvent.click(screen.getByRole('button', { name: /^Filters/ })); return screen.getByRole('dialog', { name: 'Filters' }) }
const choose = async (row: string, name: string) =>
  userEvent.click(within(within(await open()).getByRole('group', { name: row })).getByRole('button', { name }))
const expand = () => screen.queryByRole('button', { name: /^Expand graph/ })

describe('the exported picture', () => {
  // what it is drawn with: a page of its own size, and the words around the graph
  const words = async () => {
    vi.mocked(drawExport).mockReset()
    vi.mocked(loadImage).mockResolvedValue({ naturalWidth: 640, naturalHeight: 380 } as HTMLImageElement)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: (s: string) => ({ width: 20 * s.length }) } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==')
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const handle = createRef<GraphHandle>()
    render(<Shown handle={handle} />)
    await act(async () => { await handle.current!.exportPng() })
    const [, layout, , text] = vi.mocked(drawExport).mock.calls[0]
    return { layout, text }
  }
  afterEach(() => vi.restoreAllMocks())

  it('is as wide as its words need', async () => {
    const { layout, text } = await words()
    expect(layout.graph.w).toBe(640)
    expect(layout.width).toBeGreaterThan(20 * (text.filters.length + 'Company'.length))
  })
})

describe('the button for the chosen box', () => {
  it('goes with the box when the minimum stake hides it', async () => {
    render(<Shown selected="small" />)
    expect(expand()).toBeInTheDocument()
    await choose('Minimum stake', '≥5%')
    expect(expand()).toBeNull()
  })

  it('is not there for the company in the middle', () => {
    render(<Shown selected="co" />)
    expect(expand()).toBeNull()
  })
})
