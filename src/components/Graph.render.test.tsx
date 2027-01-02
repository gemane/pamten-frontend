/**
 * What stands on the graph's canvas: the Filters and the buttons, from the graph the
 * component is given. The drawing itself is Cytoscape's; a stand-in takes every call to
 * it, since a test has no canvas (what is drawn: Graph.test.ts).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import Graph from './Graph'
import { DEFAULT_STAKE, type StakeFilter } from './GraphStakeFilter'
import { getHistory, getStats } from '../services/api'
import type { GraphElement, NodeData } from '../types'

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

function Shown({ selected }: { selected: string }) {
  const [stake, setStake] = useState<StakeFilter>(DEFAULT_STAKE)
  return <Graph elements={GRAPH} centerId="co" selectedNode={node(selected)} onNodeClick={() => {}} onExpand={() => {}}
                theme="light" stakeFilter={stake} onStakeFilterChange={setStake} />
}
const open = async () => { await userEvent.click(screen.getByRole('button', { name: /^Filters/ })); return screen.getByRole('dialog', { name: 'Filters' }) }
const choose = async (row: string, name: string) =>
  userEvent.click(within(within(await open()).getByRole('group', { name: row })).getByRole('button', { name }))
const expand = () => screen.queryByRole('button', { name: /^Expand graph/ })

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
