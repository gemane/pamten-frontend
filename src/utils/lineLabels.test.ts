import { describe, it, expect } from 'vitest'
import { withLineLabels, withOtherReading } from './lineLabels'
import type { GraphElement, EdgeData } from '../types'

const below = (n: number) => `${n} subsidiaries`
const edge = (over: Partial<EdgeData>): GraphElement =>
  ({ data: { id: 'a__owns__b', source: 'a', target: 'b', label: '60%', edgeType: 'owns', edgeDir: 'out', ...over } })
const label = (els: GraphElement[]) => (els[0].data as EdgeData).label

describe('withLineLabels — what hangs below, on the line\'s own label', () => {
  it('adds the subsidiaries to the stake, in the words it is given', () => {
    expect(label(withLineLabels([edge({ descendants: 12 })], below))).toBe('60% · 12 subsidiaries')
  })

  it('says only the count where no stake is stated', () => {
    expect(label(withLineLabels([edge({ label: '', descendants: 3 })], below))).toBe('3 subsidiaries')
  })

  it('leaves a line alone when nothing is below, or nothing is known', () => {
    for (const over of [{ descendants: 0 }, { descendants: null }, {}]) {
      const els = [edge(over)]
      const out = withLineLabels(els, below)
      expect(label(out)).toBe('60%')
      expect(out[0]).toBe(els[0])                         // the same object: memoised layouts stay valid
    }
  })

  it('touches only holdings — a role or a node is passed through', () => {
    const role = edge({ id: 'p__role__b', edgeType: 'role', label: 'CEO', descendants: 5 })
    const node: GraphElement = { data: { id: 'b', label: 'B', nodeType: 'entity', raw: {} as never } }
    const out = withLineLabels([role, node], below)
    expect(out[0]).toBe(role)
    expect(out[1]).toBe(node)
  })
})

describe('withOtherReading — what is owned, on a line that shows the vote', () => {
  const owns = (pct: number) => `owns ${pct}%`
  const voting = (over: Partial<EdgeData>) => edge({ label: '88%', stakePct: 88, stakeView: 'voting', otherPct: 75.17, ...over })

  it('adds the ownership to a voting line', () => {
    expect(label(withOtherReading([voting({})], owns))).toBe('88% · owns 75.17%')
  })

  it('says where that is the least the holder has', () => {
    const least = (pct: number, atLeast?: boolean | null) => `owns ${atLeast ? '≥ ' : ''}${pct}%`
    expect(label(withOtherReading([voting({ otherPartial: true })], least))).toBe('88% · owns ≥ 75.17%')
    expect(label(withOtherReading([voting({})], least))).toBe('88% · owns 75.17%')
  })

  it('says only the ownership where nobody states the vote', () => {
    expect(label(withOtherReading([voting({ label: '', stakePct: null, otherPct: 2.66 })], owns))).toBe('owns 2.66%')
  })

  it('adds nothing where the two are one number — one share class votes as it is owned', () => {
    const els = [voting({ label: '7.3%', stakePct: 7.3, otherPct: 7.3 })]
    expect(withOtherReading(els, owns)[0]).toBe(els[0])
  })

  it('adds nothing where the ownership is unknown', () => {
    expect(label(withOtherReading([voting({ otherPct: null })], owns))).toBe('88%')
  })

  it('leaves the ownership reading alone: there the vote has the dashed line of its own', () => {
    const els = [edge({ stakeView: 'ownership', stakePct: 60, otherPct: 88 })]
    expect(withOtherReading(els, owns)[0]).toBe(els[0])
  })

  it('leaves a line without a reading alone — a group\'s holding, an older server', () => {
    expect(label(withOtherReading([edge({ otherPct: 88 })], owns))).toBe('60%')
  })

  it('touches only holdings, and comes before the subsidiaries count', () => {
    const votes = voting({ id: 'a__votes__b', edgeType: 'votes' })
    expect(label(withOtherReading([votes], owns))).toBe('88%')
    expect(label(withLineLabels(withOtherReading([voting({ descendants: 12 })], owns), below)))
      .toBe('88% · owns 75.17% · 12 subsidiaries')
  })
})
