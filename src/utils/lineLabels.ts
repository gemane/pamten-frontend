import type { GraphElement } from '../types'

/** Complete each holding's line label with what hangs below the company it
 *  reaches: "45% · 735 subsidiaries", or "735 subsidiaries" where no stake is
 *  stated. Done on the elements rather than in the stylesheet so the text
 *  lands where every line's label lands — beside the company, in the room the
 *  tree layout keeps for it (`treeLayout` measures `data.label`) — and not as
 *  a second label drawn across the line. `below` words the number in the
 *  viewer's language. Elements with nothing to add are returned as they are. */
export function withLineLabels(elements: GraphElement[], below: (n: number) => string): GraphElement[] {
  return elements.map(el => {
    const d = el.data
    if (!('source' in d) || d.edgeType !== 'owns') return el
    const n = d.descendants
    if (typeof n !== 'number' || n <= 0) return el
    const base = String(d.label ?? '')
    return { data: { ...d, label: base ? `${base} · ${below(n)}` : below(n) } }
  })
}

/** In the voting-power reading, add what the holder OWNS to its line:
 *  "88% · owns 75.17%" (findings item 176). The ownership reading needs no
 *  such addition — there the vote has a line of its own, the dashed voting
 *  line (`buildElements`), wherever it is another number. Only where it says
 *  something: the ownership is known and is not the number already shown (a
 *  company with one share class votes as it is owned). A holder nobody states
 *  a voting power for still gets it: "owns 2.66%" on a line without a vote.
 *  `owns` words the number in the viewer's language, and says where it is the
 *  least the holder has. Before `withLineLabels`, so the subsidiaries count
 *  stays last. */
export function withOtherReading(elements: GraphElement[], owns: (pct: number, atLeast?: boolean | null) => string): GraphElement[] {
  return elements.map(el => {
    const d = el.data
    if (!('source' in d) || d.edgeType !== 'owns' || d.stakeView !== 'voting') return el
    const other = d.otherPct
    if (typeof other !== 'number' || other === d.stakePct) return el
    const base = String(d.label ?? '')
    const said = owns(other, d.otherPartial)
    return { data: { ...d, label: base ? `${base} · ${said}` : said } }
  })
}
