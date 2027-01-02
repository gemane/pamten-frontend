import { describe, it, expect, afterEach } from 'vitest'
import { setViewerLanguages } from './displayName'
import { buildElements, buildElementsUpward, buildElementsDownward, buildPersonElements, buildPersonProfileElements, buildTreeElements, isDrawableOwnership } from './buildElements'
import type { Entity, Person, FullProfile, PersonProfile, OwnerEntry, SubsidiaryEntry, ExecutiveEntry, OwnsRelationship, EdgeData, SubsidiaryTree } from '../types'

// ── fixtures ────────────────────────────────────────────────────────────────

function entity(id: string, name = id): Entity {
  return { id, name, type: 'company' }
}

function person(id: string, full = id): Person {
  return { id, first_name: full, last_name: 'X', full_name: full }
}

function makeProfile(
  center: Entity,
  opts: { owners?: OwnerEntry[]; subsidiaries?: SubsidiaryEntry[]; executives?: ExecutiveEntry[] } = {},
): FullProfile {
  return {
    entity: center,
    owners: opts.owners ?? [],
    subsidiaries: opts.subsidiaries ?? [],
    executives: opts.executives ?? [],
  }
}

const rel = (r: OwnsRelationship): OwnsRelationship => r

const ids = (els: { data: { id: string } }[]) => els.map(e => e.data.id)
const edges = (els: { data: { id: string } }[]) => els.filter(e => 'source' in e.data)
const nodes = (els: { data: { id: string } }[]) => els.filter(e => !('source' in e.data))

// ── buildElements ─────────────────────────────────────────────────────────────

describe('buildElements', () => {
  it('emits the center, subsidiaries (out edges) and owners (in edges)', () => {
    const profile = makeProfile(entity('acme'), {
      subsidiaries: [{ entity: entity('sub'), relationship: rel({ stake_percent: 60 }) }],
      owners: [{ owner: entity('owner'), relationship: rel({ stake_percent: 40 }) }],
    })
    const els = buildElements(profile, new Set())

    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['acme', 'owner', 'sub'])
    expect(ids(edges(els)).sort()).toEqual(['acme__owns__sub', 'owner__owns__acme'])
  })

  it('carries what the stake filter judges a count-only holding by', () => {
    // findings item 172: the class and the kind of filing, beside the counts
    const profile = makeProfile(entity('acme'), {
      owners: [{ owner: person('officer'), relationship: rel({
        stake_percent: null, shares: 321_763, shares_outstanding: null, share_class: 'Common Stock', filing_type: 'Form 4' }) }],
    })
    const edge = edges(buildElements(profile, new Set()))[0].data as EdgeData
    expect([edge.shares, edge.sharesOutstanding, edge.shareClass, edge.filingType])
      .toEqual([321_763, null, 'Common Stock', 'Form 4'])
  })

  it('emits a separate votes edge only when voting power differs from stake', () => {
    const withDiff = buildElements(makeProfile(entity('acme'), {
      owners: [{ owner: entity('o'), relationship: rel({ stake_percent: 30, voting_power_pct: 55 }) }],
    }), new Set())
    expect(ids(withDiff)).toContain('o__votes__acme')

    const equal = buildElements(makeProfile(entity('acme'), {
      owners: [{ owner: entity('o'), relationship: rel({ stake_percent: 30, voting_power_pct: 30 }) }],
    }), new Set())
    expect(ids(equal)).not.toContain('o__votes__acme')

    const noVote = buildElements(makeProfile(entity('acme'), {
      owners: [{ owner: entity('o'), relationship: rel({ stake_percent: 30 }) }],
    }), new Set())
    expect(ids(noVote)).not.toContain('o__votes__acme')
  })

  it('dedupes against loadedIds: a repeat build with the same set emits nothing', () => {
    const profile = makeProfile(entity('acme'), {
      subsidiaries: [{ entity: entity('sub'), relationship: rel({ stake_percent: 60 }) }],
    })
    const seen = new Set<string>()
    const first = buildElements(profile, seen)
    expect(first.length).toBeGreaterThan(0)
    const second = buildElements(profile, seen)
    expect(second).toEqual([])
  })

  it('still emits edges when only the nodes were previously loaded', () => {
    // guards the incremental-expand behaviour: pre-marking nodes must not
    // swallow the edges between them
    const profile = makeProfile(entity('acme'), {
      subsidiaries: [{ entity: entity('sub'), relationship: rel({ stake_percent: 60 }) }],
    })
    const seen = new Set<string>(['acme', 'sub'])  // nodes known, edge not
    const els = buildElements(profile, seen)
    expect(nodes(els)).toEqual([])
    expect(ids(edges(els))).toEqual(['acme__owns__sub'])
  })

  it('marks a person owner with nodeType person', () => {
    const els = buildElements(makeProfile(entity('acme'), {
      owners: [{ owner: person('p1', 'Jane Doe'), relationship: rel({ stake_percent: 10 }) }],
    }), new Set())
    const p = nodes(els).find(e => e.data.id === 'p1')!
    expect((p.data as unknown as { nodeType: string }).nodeType).toBe('person')
  })

  it('does not add executives (non-owners) to the graph — ownership only', () => {
    const els = buildElements(makeProfile(entity('acme'), {
      owners: [{ owner: person('own', 'Owner'), relationship: rel({ stake_percent: 10 }) }],
      executives: [{ person: person('ceo', 'Chief'), role: { role: 'CEO' } }],
    }), new Set())
    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['acme', 'own'])   // no 'ceo'
    expect(ids(edges(els))).toEqual(['own__owns__acme'])                     // no role edge
  })
})

// ── directional builders ────────────────────────────────────────────────────

describe('buildElementsUpward / Downward', () => {
  const profile = makeProfile(entity('acme'), {
    owners: [{ owner: entity('owner'), relationship: rel({ stake_percent: 40 }) }],
    subsidiaries: [{ entity: entity('sub'), relationship: rel({ stake_percent: 60 }) }],
  })

  it('upward emits only owners (incoming edges), ignoring subsidiaries', () => {
    const els = buildElementsUpward(profile, new Set())
    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['owner'])
    expect(ids(edges(els))).toEqual(['owner__owns__acme'])
  })

  it('downward emits only subsidiaries (outgoing edges), ignoring owners', () => {
    const els = buildElementsDownward(profile, new Set())
    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['sub'])
    expect(ids(edges(els))).toEqual(['acme__owns__sub'])
  })
})

// ── buildPersonElements ─────────────────────────────────────────────────────

describe('buildPersonElements', () => {
  it('emits the person and owned entities (owns edges) only — ownership graph', () => {
    const els = buildPersonElements(
      { person: person('p1', 'Jane') },
      [{ entity: entity('ownco'), relationship: { stake_percent: 25 } }],
    )
    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['ownco', 'p1'])
    expect(ids(edges(els)).sort()).toEqual(['p1__owns__ownco'])
  })

  it('emits a separate votes edge only when voting power differs from stake', () => {
    const els = buildPersonElements(
      { person: person('p1') },
      [{ entity: entity('ownco'), relationship: { stake_percent: 10, voting_power_pct: 30 } as OwnsRelationship }],
    )
    expect(ids(edges(els))).toContain('p1__votes__ownco')
  })
})

// ── buildPersonProfileElements ───────────────────────────────────────────────

describe('buildPersonProfileElements', () => {
  const profile: PersonProfile = {
    person: person('musk', 'Elon Musk'),
    positions: [{ entity: entity('spacex', 'SpaceX'), role: { role: 'CEO' } }],
    holdings:  [{ entity: entity('tesla', 'Tesla'), relationship: { stake_percent: 20.5, ownership_type: 'controlling' } }],
  }

  it('draws holdings as owns edges AND current positions as one role edge per company', () => {
    const els = buildPersonProfileElements(profile)
    // spacex is a position (role, no stake) → a dashed role edge, so a person who
    // leads a company without a disclosed stake is not a lone node
    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['musk', 'spacex', 'tesla'])
    expect(ids(edges(els)).sort()).toEqual(['musk__owns__tesla', 'musk__role__spacex'])
    const role = edges(els).find(e => e.data.id === 'musk__role__spacex')!.data as EdgeData
    expect(role.edgeType).toBe('role')
    expect(role.label).toBe('CEO')
    expect(role.stakePct).toBeNull()
  })

  it('collapses several roles at one company into one edge labelled with all of them', () => {
    const jassy: PersonProfile = {
      person: person('jassy', 'Andy Jassy'),
      positions: [
        { entity: entity('amzn', 'Amazon'), role: { role: 'CEO' } },
        { entity: entity('amzn', 'Amazon'), role: { role: 'Chairman' } },
        { entity: entity('amzn', 'Amazon'), role: { role: 'President' } },
        { entity: entity('amzn', 'Amazon'), role: { role: 'CEO' } },      // a duplicate row
      ],
      holdings: [],
    }
    const els = buildPersonProfileElements(jassy)
    expect(ids(edges(els))).toEqual(['jassy__role__amzn'])
    expect((edges(els)[0].data as EdgeData).label).toBe('CEO · Chairman · President')
  })

  it('leaves ended roles out — a company whose only roles ended draws nothing', () => {
    const p: PersonProfile = {
      person: person('jobs', 'Steve Jobs'),
      positions: [
        { entity: entity('apple', 'Apple'), role: { role: 'CEO', until: '2011-08-24' } },
        { entity: entity('apple', 'Apple'), role: { role: 'Chairman' } },
        { entity: entity('next', 'NeXT'),  role: { role: 'CEO', until: '1997-02-01' } },
      ],
      holdings: [],
    }
    const els = buildPersonProfileElements(p)
    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['apple', 'jobs'])
    expect((edges(els)[0].data as EdgeData).label).toBe('Chairman')   // not "CEO · Chairman"
  })

  it.each([[null, ['alight']], ['2025-12-31', ['alight', 'brk']], ['2017-12-31', ['brk']]])(
    'draws the holdings in force on the day, as the panel lists them: %s', (asOf, held) => {
      const p: PersonProfile = {
        person: person('wb', 'Warren Buffett'), positions: [],
        holdings: [
          { entity: entity('brk', 'Berkshire Hathaway'), relationship: { stake_percent: 38.4, until: '2026-12-14' } },
          { entity: entity('alight', 'Alight'), relationship: { stake_percent: 5.1, since: '2018-02-01' } },
        ],
      } as PersonProfile
      expect(nodes(buildPersonProfileElements(p, new Set(), asOf)).map(e => e.data.id).sort()).toEqual([...held, 'wb'].sort())
    })

  it('draws a seat whose end is only announced (backend findings item 415)', () => {
    const p: PersonProfile = {
      person: person('b', 'Kathryn Bueker'),
      positions: [{ entity: entity('hubs', 'HubSpot'), role: { role: 'CFO', since: '2018-06-18', until: '2099-02-11' } }],
      holdings: [],
    }
    expect(edges(buildPersonProfileElements(p)).map(e => (e.data as EdgeData).label)).toEqual(['CFO'])
    expect(edges(buildPersonProfileElements(p, new Set(), '2099-12-31'))).toEqual([])
  })

  it('a company with both a stake and a role gets both edges', () => {
    const p: PersonProfile = {
      person: person('musk', 'Elon Musk'),
      positions: [{ entity: entity('tesla', 'Tesla'), role: { role: 'CEO' } }],
      holdings:  [{ entity: entity('tesla', 'Tesla'), relationship: { stake_percent: 20.5 } }],
    }
    const els = buildPersonProfileElements(p)
    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['musk', 'tesla'])   // one Tesla node
    expect(ids(edges(els)).sort()).toEqual(['musk__owns__tesla', 'musk__role__tesla'])
  })

  it('tolerates a position row without a role object', () => {
    const p = { person: person('x'), positions: [{ entity: entity('e') }], holdings: [] } as unknown as PersonProfile
    expect(edges(buildPersonProfileElements(p))).toHaveLength(0)
  })

  it('carries the stake % onto the owns edge', () => {
    const els = buildPersonProfileElements(profile)
    const ownsEdge = edges(els).find(e => e.data.id === 'musk__owns__tesla')
    expect((ownsEdge!.data as unknown as { label: string }).label).toBe('20.5%')
  })

  it('puts a question mark after a percentage its share count contradicts', () => {
    // findings item 289
    const p: PersonProfile = {
      person: person('link', 'Link Co'), positions: [],
      holdings: [{ entity: entity('khc', 'Kraft Heinz'), relationship: { stake_percent: 10, shares: 1, count_contradicts_percent: true } },
                 { entity: entity('other', 'Other'), relationship: { stake_percent: 10, shares: 1000 } }],
    }
    const label = (id: string) => (edges(buildPersonProfileElements(p)).find(e => e.data.id === id)!.data as unknown as { label: string }).label
    expect([label('link__owns__khc'), label('link__owns__other')]).toEqual(['10% ?', '10%'])
  })

  it('labels the edge "< 5%" where the filing states only a ceiling', () => {
    // findings item 291
    const p: PersonProfile = {
      person: person('ubs', 'A Holder'), positions: [],
      holdings: [{ entity: entity('bidu', 'Baidu'), relationship: { stake_percent: 5, stake_is_upper_bound: true } },
                 { entity: entity('other', 'Other'), relationship: { stake_percent: 5 } }],
    }
    const label = (id: string) => (edges(buildPersonProfileElements(p)).find(e => e.data.id === id)!.data as unknown as { label: string }).label
    expect([label('ubs__owns__bidu'), label('ubs__owns__other')]).toEqual(['< 5%', '5%'])
  })

  it('labels the edge "≥ 2.39%" where the holder has at least that, and tells the tooltip', () => {
    // backend findings item 474
    const p: PersonProfile = {
      person: person('b', 'A Founder'), positions: [],
      holdings: [{ entity: entity('z', 'Zillow'), relationship: { stake_percent: 2.39, partial: true, voting_power_pct: 50 } },
                 { entity: entity('other', 'Other'), relationship: { stake_percent: 5 } },
                 { entity: entity('votes', 'Votes'), relationship: { stake_percent: 50, stake_view: 'voting', other_percent: 2.39, other_partial: true } }],
    }
    const edge = (id: string) => edges(buildPersonProfileElements(p)).find(e => e.data.id === id)!.data as unknown as { label: string; partial: unknown; otherPartial: unknown }
    expect([edge('b__owns__z').label, edge('b__owns__z').partial, edge('b__votes__z').partial]).toEqual(['≥ 2.39%', true, true])
    expect([edge('b__owns__other').label, edge('b__owns__other').partial]).toEqual(['5%', null])
    // in the voting reading the line adds what is owned: that it is the least goes with it
    expect([edge('b__owns__votes').otherPartial, edge('b__owns__other').otherPartial]).toEqual([true, null])
  })

  it('emits nothing but the person node when there are neither holdings nor positions', () => {
    const els = buildPersonProfileElements({ person: person('solo'), positions: [], holdings: [] })
    expect(nodes(els).map(e => e.data.id)).toEqual(['solo'])
    expect(edges(els)).toHaveLength(0)
  })

  it('respects a shared loadedIds set so a person can be expanded incrementally', () => {
    const twoHoldings: PersonProfile = {
      person: person('musk', 'Elon Musk'),
      positions: [],
      holdings: [
        { entity: entity('tesla', 'Tesla'),   relationship: { stake_percent: 20.5 } },
        { entity: entity('spacex', 'SpaceX'), relationship: { stake_percent: 42 } },
      ],
    }
    // person + tesla holding already in the graph; expanding pulls in only the new bits
    const seen = new Set<string>(['musk', 'tesla', 'musk__owns__tesla'])
    const els = buildPersonProfileElements(twoHoldings, seen)
    expect(nodes(els).map(e => e.data.id)).toEqual(['spacex'])
    expect(ids(edges(els))).toEqual(['musk__owns__spacex'])
  })
})

// ── Redundant ownership shortcuts ─────────────────────────────────────────────
//
// GLEIF records "X is the ultimate parent of Y" alongside the chain that already
// links them, so many indirect edges duplicate a drawn path. But not all: for 58
// of 484 owned entities the ultimate-parent edge is the ONLY inbound ownership
// there is, and an earlier version that filtered on `direct_or_indirect` removed
// those companies from the graph entirely.
//
// So the graph hides only edges a maintenance pass has PROVEN redundant. Absent
// means unproven, and unproven means drawn.

describe('isDrawableOwnership', () => {
  it('hides an edge proven redundant', () => {
    expect(isDrawableOwnership({ shortcut: true })).toBe(false)
  })

  it('draws an edge proven load-bearing', () => {
    expect(isDrawableOwnership({ shortcut: false })).toBe(true)
  })

  it('draws an unproven edge — including an indirect one', () => {
    // The regression: filtering by kind hid 58 companies whose only owner link
    // was an ultimate-parent edge. Nothing is hidden until it is checked.
    expect(isDrawableOwnership({ direct_or_indirect: 'indirect' } as never)).toBe(true)
    expect(isDrawableOwnership({})).toBe(true)
    expect(isDrawableOwnership(null)).toBe(true)
    expect(isDrawableOwnership(undefined)).toBe(true)
  })
})

describe('buildElements and ownership shortcuts', () => {
  const profile = (): FullProfile => ({
    entity: { id: 'p', name: 'Parent', type: 'company' } as Entity,
    owners: [], executives: [],
    subsidiaries: [
      { entity: { id: 'd', name: 'Direct Co', type: 'company' } as Entity,
        relationship: { direct_or_indirect: 'direct' } },
      { entity: { id: 'r', name: 'Redundant Co', type: 'company' } as Entity,
        relationship: { direct_or_indirect: 'indirect', shortcut: true } },
      { entity: { id: 'l', name: 'Load Bearing Co', type: 'company' } as Entity,
        relationship: { direct_or_indirect: 'indirect', shortcut: false } },
      { entity: { id: 'u', name: 'Unchecked Co', type: 'company' } as Entity,
        relationship: { direct_or_indirect: 'indirect' } },
    ],
  } as FullProfile)

  const ids = (els: ReturnType<typeof buildElements>) =>
    els.filter(e => !('source' in e.data)).map(e => e.data.id)

  it('omits only the proven-redundant shortcut', () => {
    expect(ids(buildElements(profile(), new Set()))).toEqual(['p', 'd', 'l', 'u'])
  })

  it('keeps a company whose only link is an ultimate-parent edge', () => {
    // Exactly the 58 that vanished. This is the test that would have caught it.
    expect(ids(buildElements(profile(), new Set()))).toContain('l')
  })

  it('keeps an indirect edge nobody has checked yet', () => {
    expect(ids(buildElements(profile(), new Set()))).toContain('u')
  })

  it('marks a surviving indirect edge so it can be drawn dashed', () => {
    const edges = buildElements(profile(), new Set())
      .filter(e => 'source' in e.data)
      .map(e => e.data as EdgeData)
    const loadBearing = edges.find(d => d.target === 'l')
    expect(loadBearing?.directOrIndirect).toBe('indirect')
  })

  it('applies the same rule when expanding a node', () => {
    expect(ids(buildElementsDownward(profile(), new Set()))).toEqual(['d', 'l', 'u'])
  })
})

// ── Voting groups on the canvas ─────────────────────────────────────────────

describe('the voting relationship is drawn from both ends', () => {
  const rel = (o: Partial<OwnsRelationship>): OwnsRelationship => o as OwnsRelationship

  it('draws a votes edge when the bloc is an owner', () => {
    const els = buildElements(makeProfile(entity('abi', 'AB InBev'), {
      owners: [{ owner: entity('altria', 'Altria'),
                 relationship: rel({ stake_percent: 8.1, voting_power_pct: 51.9 }) }],
    }), new Set())
    const kinds = els.map(e => (e.data as EdgeData).edgeType).filter(Boolean)
    expect(kinds).toContain('votes')
  })

  it('draws it when the same pair is seen from the other side', () => {
    // Centring Altria used to show an 8.1% holding and no bloc at all: the
    // subsidiary loop never emitted the parallel edge the owners loop did, so
    // the same fact was visible or invisible depending on where you stood.
    const els = buildElements(makeProfile(entity('altria', 'Altria'), {
      subsidiaries: [{ entity: entity('abi', 'AB InBev'),
                       relationship: rel({ stake_percent: 8.1, voting_power_pct: 51.9 }) }],
    }), new Set())
    const votes = els.filter(e => (e.data as EdgeData).edgeType === 'votes')
    expect(votes).toHaveLength(1)
    expect((votes[0].data as EdgeData).votingPowerPct).toBe(51.9)
  })

  it('in the voting-power reading the owns line IS the vote: no second line, and what is owned rides along', () => {
    // utils/stakeView has put the vote in `stake_percent` (findings item 176)
    const els = buildElements(makeProfile(entity('sdh', 'Smith Douglas Homes'), {
      owners: [{ owner: entity('bradbury', 'Bradbury'),
                 relationship: rel({ stake_percent: 88, voting_power_pct: 88, stake_view: 'voting', other_percent: 75.17 }) }],
    }), new Set())
    expect(els.filter(e => (e.data as EdgeData).edgeType === 'votes')).toHaveLength(0)
    const owns = els.find(e => (e.data as EdgeData).edgeType === 'owns')!.data as EdgeData
    expect([owns.label, owns.stakePct, owns.stakeView, owns.otherPct]).toEqual(['88%', 88, 'voting', 75.17])
  })

  it('in the ownership reading the vote keeps its dashed line beside the share of the company', () => {
    const els = buildElements(makeProfile(entity('sdh', 'Smith Douglas Homes'), {
      owners: [{ owner: entity('bradbury', 'Bradbury'),
                 relationship: rel({ stake_percent: 75.17, voting_power_pct: 88, stake_view: 'ownership', other_percent: 88 }) }],
    }), new Set())
    const votes = els.filter(e => (e.data as EdgeData).edgeType === 'votes')
    expect(votes).toHaveLength(1)
    expect((votes[0].data as EdgeData).label).toBe('88%')
    const owns = els.find(e => (e.data as EdgeData).edgeType === 'owns')!.data as EdgeData
    expect([owns.label, owns.stakeView, owns.otherPct]).toEqual(['75.17%', 'ownership', 88])
  })

  it('an edge without a reading carries none', () => {
    const els = buildElements(makeProfile(entity('abi', 'AB InBev'), {
      owners: [{ owner: entity('altria', 'Altria'), relationship: rel({ stake_percent: 8.1 }) }],
    }), new Set())
    const owns = els.find(e => (e.data as EdgeData).edgeType === 'owns')!.data as EdgeData
    expect([owns.stakeView, owns.otherPct]).toEqual([null, null])
  })

  it('adds no votes edge when voting equals the stake', () => {
    const els = buildElements(makeProfile(entity('altria'), {
      subsidiaries: [{ entity: entity('abi'),
                       relationship: rel({ stake_percent: 5.7, voting_power_pct: 5.7 }) }],
    }), new Set())
    expect(els.some(e => (e.data as EdgeData).edgeType === 'votes')).toBe(false)
  })
})

describe('filing-group membership on the canvas', () => {
  it('draws the parties when the group is the centre', () => {
    const profile = {
      ...makeProfile(entity('g1', 'Voting group · 9 parties')),
      group_members: [
        { kind: 'entity' as const, party: entity('m1', 'Stichting') },
        { kind: 'person' as const, party: person('m2', 'Jorge Paulo Lemann') },
      ],
    }
    const els = buildElements(profile, new Set())
    const members = els.filter(e => (e.data as EdgeData).edgeType === 'member')
    expect(members).toHaveLength(2)
    // Membership points at the group, never the other way — nobody owns an
    // agreement.
    expect(members.every(e => (e.data as EdgeData).target === 'g1')).toBe(true)
    expect(els.some(e => e.data.id === 'm2' && (e.data as { nodeType?: string }).nodeType === 'person')).toBe(true)
  })

  it('draws the group when a party is the centre', () => {
    // The mirror. Clicking a member from the group's panel used to land on a
    // graph with no sign of the bloc it had just come from.
    const profile = {
      ...makeProfile(entity('m1', 'Stichting')),
      voting_groups: [{ group: { ...entity('g1', 'Voting group · 9 parties'),
                                 type: 'voting_group' as const } }],
    }
    const els = buildElements(profile, new Set())
    const edge = els.find(e => (e.data as EdgeData).edgeType === 'member')
    expect(edge).toBeDefined()
    expect((edge!.data as EdgeData).source).toBe('m1')
    expect((edge!.data as EdgeData).target).toBe('g1')
    const node = els.find(e => e.data.id === 'g1')
    expect((node!.data as { entitySubtype?: string }).entitySubtype).toBe('voting_group')
  })

  it('draws the line on from the group to the company its bloc controls', () => {
    // Berkshire's DaVita group was a dead end below Berkshire (2026-10-26):
    // the group's own edge — voting power, no stake — now comes with it.
    const profile = {
      ...makeProfile(entity('brk', 'Berkshire Hathaway')),
      voting_groups: [{ group: { ...entity('g1', 'Voting group · 9 parties'), type: 'voting_group' as const },
                        holds: [{ entity: entity('dva', 'DaVita Inc.'),
                                  relationship: { voting_power_pct: 45, stake_percent: null } as never }] }],
    }
    const els = buildElements(profile, new Set())
    const toDva = els.filter(e => (e.data as EdgeData).source === 'g1' && (e.data as EdgeData).target === 'dva')
    expect(toDva.map(e => (e.data as EdgeData).edgeType).sort()).toEqual(['owns', 'votes'])
    const owns = toDva.find(e => (e.data as EdgeData).edgeType === 'owns')!.data as EdgeData
    expect(owns.stakePct).toBeNull()                                     // no stake: the members hold the shares
    expect(toDva.find(e => (e.data as EdgeData).edgeType === 'votes')!.data.label).toBe('45%')
    expect(els.some(e => e.data.id === 'dva')).toBe(true)
  })

  it('carries no stake, so no filter or sum can treat it as ownership', () => {
    const profile = {
      ...makeProfile(entity('g1', 'Voting group · 3 parties')),
      group_members: [{ kind: 'entity' as const, party: entity('m1') }],
    }
    const edge = buildElements(profile, new Set())
      .find(e => (e.data as EdgeData).edgeType === 'member')
    expect((edge!.data as EdgeData).stakePct).toBeNull()
    expect((edge!.data as EdgeData).label).toBe('')
  })

  it('adds nothing for an ordinary company', () => {
    const els = buildElements(makeProfile(entity('c1')), new Set())
    expect(els.some(e => (e.data as EdgeData).edgeType === 'member')).toBe(false)
  })
})

describe('expanding a voting group', () => {
  const groupProfile = () => ({
    ...makeProfile({ ...entity('g1', 'Voting group · 9 parties'),
                     type: 'voting_group' as const }),
    group_members: [
      { kind: 'entity' as const, party: entity('m1', 'Stichting') },
      { kind: 'person' as const, party: person('m2', 'Jorge Paulo Lemann') },
    ],
  })

  // Expand routes through the DIRECTIONAL builders, not buildElements. A group
  // whose only edge is to the company it votes takes the upward path, where it
  // has no owners — so before this it found nothing and said "no new
  // connections", while "open as center" worked fine.
  it('brings in the parties when expanded upward', () => {
    const els = buildElementsUpward(groupProfile(), new Set())
    const members = els.filter(e => (e.data as EdgeData).edgeType === 'member')
    expect(members).toHaveLength(2)
  })

  it('brings them in downward too', () => {
    const els = buildElementsDownward(groupProfile(), new Set())
    expect(els.filter(e => (e.data as EdgeData).edgeType === 'member')).toHaveLength(2)
  })

  it('all three builders agree', () => {
    const count = (f: typeof buildElements) =>
      f(groupProfile(), new Set()).filter(e => (e.data as EdgeData).edgeType === 'member').length
    expect(count(buildElements)).toBe(2)
    expect(count(buildElementsUpward)).toBe(2)
    expect(count(buildElementsDownward)).toBe(2)
  })

  it('does not re-add what the canvas already holds', () => {
    // Expanding twice must not duplicate an edge or a node.
    const seen = new Set<string>()
    const first = buildElementsUpward(groupProfile(), seen)
    const second = buildElementsUpward(groupProfile(), seen)
    expect(first.length).toBeGreaterThan(0)
    expect(second).toHaveLength(0)
  })

  it('draws the group when a member is expanded', () => {
    const memberProfile = {
      ...makeProfile(entity('m1', 'Stichting')),
      voting_groups: [{ group: { ...entity('g1', 'Voting group · 9 parties'),
                                 type: 'voting_group' as const } }],
    }
    const els = buildElementsUpward(memberProfile, new Set())
    const edge = els.find(e => (e.data as EdgeData).edgeType === 'member')
    expect((edge!.data as EdgeData).source).toBe('m1')
    expect((edge!.data as EdgeData).target).toBe('g1')
  })
})

describe("a person's graph shows the bloc they vote in", () => {
  // buildPersonProfileElements was the fifth builder to need this, after
  // buildElements and its two directional variants. Three of AB InBev's nine
  // parties are people.
  const profile = () => ({
    person: person('p1', 'Jorge Paulo Lemann'),
    positions: [],
    holdings: [],
    voting_groups: [{ group: { ...entity('g1', 'Voting group · 9 parties'),
                               type: 'voting_group' as const } }],
  })

  it('draws the group and the edge to it', () => {
    const els = buildPersonProfileElements(profile(), new Set())
    const edge = els.find(e => (e.data as EdgeData).edgeType === 'member')
    expect(edge).toBeDefined()
    expect((edge!.data as EdgeData).source).toBe('p1')
    expect((edge!.data as EdgeData).target).toBe('g1')
    expect(els.some(e => e.data.id === 'g1')).toBe(true)
  })

  it('draws nothing extra for a person in no group', () => {
    const els = buildPersonProfileElements(
      { person: person('p1'), positions: [], holdings: [] }, new Set())
    expect(els.some(e => (e.data as EdgeData).edgeType === 'member')).toBe(false)
  })
})

describe('every builder emits the same edge, whichever way you stand', () => {
  // The generalisation of "all three builders agree". Seven bugs came from a
  // field emitted on one path and not its siblings; this test renders ONE
  // maximal relationship through every builder and requires the same key set
  // and the same values on the resulting edges — so the next field added to
  // one builder fails here, before a person has to notice it on two screens.
  const REL: OwnsRelationship = {
    stake_percent: 8.05, voting_power_pct: 51.9, ownership_type: 'minority',
    direct_or_indirect: 'direct', of_class: { name: 'Class A' },
    co_filers: [{ name: 'A Fund' }, { name: 'Its Manager' }], own_line: { percent: 0.7 },
  } as OwnsRelationship

  const abi = entity('abi', 'AB InBev')
  const altria = entity('altria', 'Altria')

  const edgesOf = (els: ReturnType<typeof buildElements>) => {
    const owns = els.find(e => (e.data as EdgeData).edgeType === 'owns')!.data as EdgeData
    const votes = els.find(e => (e.data as EdgeData).edgeType === 'votes')?.data as EdgeData
    return { owns, votes }
  }

  const fromEveryBuilder = () => ({
    centre_owned: edgesOf(buildElements(makeProfile(abi, {
      owners: [{ owner: altria, relationship: REL }] }), new Set())),
    centre_owns: edgesOf(buildElements(makeProfile(altria, {
      subsidiaries: [{ entity: abi, relationship: REL }] }), new Set())),
    upward: edgesOf(buildElementsUpward(makeProfile(abi, {
      owners: [{ owner: altria, relationship: REL }] }), new Set())),
    downward: edgesOf(buildElementsDownward(makeProfile(altria, {
      subsidiaries: [{ entity: abi, relationship: REL }] }), new Set())),
    person: edgesOf(buildPersonElements({ person: person('p1', 'Somebody') },
      [{ entity: abi, relationship: REL }], new Set())),
  })

  it('the owns edge carries identical keys and values everywhere', () => {
    const all = fromEveryBuilder()
    const reference = all.centre_owned.owns
    for (const [name, { owns }] of Object.entries(all)) {
      expect(Object.keys(owns).sort(), `${name}: key set differs`)
        .toEqual(Object.keys(reference).sort())
      for (const k of ['stakePct', 'votingPowerPct', 'ownershipType',
                       'directOrIndirect', 'label', 'ofClass', 'others'] as const) {
        expect(owns[k], `${name}.${k}`).toEqual(reference[k])
      }
    }
    // Parity alone is not enough — five builders dropping a field EQUALLY
    // still agree with each other. Anchor the reference to the input.
    expect(reference.stakePct).toBe(8.05)
    expect(reference.votingPowerPct).toBe(51.9)
    expect(reference.ownershipType).toBe('minority')
    expect(reference.directOrIndirect).toBe('direct')
    expect(reference.label).toBe('8.05%')
    expect(reference.ofClass).toEqual({ name: 'Class A' })
    expect(reference.others).toBe(2)
  })

  it('the votes edge exists everywhere the bloc differs from the stake', () => {
    // buildElementsDownward emitted NO votes edge until the audit; this is the
    // regression pin for that entire bug class.
    const all = fromEveryBuilder()
    for (const [name, { votes }] of Object.entries(all)) {
      expect(votes, `${name}: no votes edge`).toBeDefined()
      expect(votes!.votingPowerPct, `${name}`).toBe(51.9)
      expect(votes!.stakePct, `${name}: the person builder used to drop this`)
        .toBe(8.05)
      expect(votes!.ofClass, `${name}`).toEqual({ name: 'Class A' })
      expect(votes!.others, `${name}`).toBe(2)
    }
  })

  it('the shortcut filter applies from both sides', () => {
    // It used to apply on the subsidiary side only, so a proven-shortcut edge
    // was hidden from the parent's view and drawn from the child's.
    const shortcutRel = { ...REL, shortcut: true } as OwnsRelationship
    const asOwner = buildElements(makeProfile(abi, {
      owners: [{ owner: altria, relationship: shortcutRel }] }), new Set())
    const asSub = buildElements(makeProfile(altria, {
      subsidiaries: [{ entity: abi, relationship: shortcutRel }] }), new Set())
    expect(asOwner.some(e => (e.data as EdgeData).edgeType === 'owns')).toBe(false)
    expect(asSub.some(e => (e.data as EdgeData).edgeType === 'owns')).toBe(false)
  })

  it('both sides get sized by control', () => {
    // `importance` existed on the owners loop only, so a subsidiary was never
    // sized however large the holding.
    const all = fromEveryBuilder()
    void all
    const els = buildElements(makeProfile(altria, {
      subsidiaries: [{ entity: abi, relationship: REL }] }), new Set())
    const node = els.find(e => e.data.id === 'abi')!.data as { importance?: number }
    expect(node.importance).toBe(51.9)
  })
})

describe('buildTreeElements — the "all levels" view', () => {
  const tree: SubsidiaryTree = {
    root_id: 'c',
    nodes: [
      { entity: entity('a', 'A'), parent_id: 'c', depth: 1 },
      { entity: entity('b', 'B'), parent_id: 'c', depth: 1 },
      { entity: entity('a1', 'A1'), parent_id: 'a', depth: 2 },
    ],
    edges: [
      { from_id: 'c', to_id: 'a', depth: 1, relationship: { stake_percent: 100 } },
      { from_id: 'c', to_id: 'b', depth: 1, relationship: {} },
      { from_id: 'a', to_id: 'a1', depth: 2, relationship: { stake_percent: 66 } },
      { from_id: 'b', to_id: 'a1', depth: 2, relationship: { stake_percent: 34 } },   // co-holder
      { from_id: 'a1', to_id: 'c', depth: 3, relationship: {} },                       // back to the root
    ],
    truncated: false,
  }

  it('draws each holding from its actual holder, a company once, co-holders included', () => {
    const els = buildTreeElements(tree, new Set(['c']))
    expect(nodes(els).map(e => e.data.id).sort()).toEqual(['a', 'a1', 'b'])
    expect(ids(edges(els)).sort()).toEqual(['a__owns__a1', 'b__owns__a1', 'c__owns__a', 'c__owns__b'])
    const e = edges(els).find(x => x.data.id === 'a__owns__a1')!.data as EdgeData
    expect([e.source, e.target, e.stakePct]).toEqual(['a', 'a1', 66])
  })

  it('adds nothing the profile already drew', () => {
    const loaded = new Set(['c', 'a', 'c__owns__a'])
    const els = buildTreeElements(tree, loaded)
    expect(ids(els)).not.toContain('a')
    expect(ids(els)).not.toContain('c__owns__a')
    expect(ids(els)).toContain('a__owns__a1')
  })
})

describe('the as-of view: dates travel on the edges', () => {
  it('every builder carries since / sinceBasis / until / sourceDate / stale and its reason on its ownership edges', () => {
    const rel = { stake_percent: 10, since: '2013-06-30', since_basis: 'first_listed',
                  until: null, source_date: '2026-08-07', stale: true, stale_reason: 'final_report' }
    const prof: FullProfile = {
      entity: entity('c', 'Centre'),
      owners: [{ owner: entity('o', 'Owner'), relationship: rel }],
      subsidiaries: [{ entity: entity('s', 'Sub'), relationship: rel }],
      executives: [],
    }
    for (const built of [buildElements(prof, new Set()), buildElementsUpward(prof, new Set()),
                         buildElementsDownward(prof, new Set())]) {
      for (const e of edges(built)) {
        const d = e.data as EdgeData
        expect([d.since, d.sinceBasis, d.until, d.sourceDate, d.stale, d.staleReason])
          .toEqual(['2013-06-30', 'first_listed', null, '2026-08-07', true, 'final_report'])
      }
    }
  })

  it('a person\'s role edges follow the day: ended-by-then and started-after go, the rest stay', () => {
    const prof: PersonProfile = {
      person: person('p', 'P'),
      positions: [
        { entity: entity('a', 'A'), role: { role: 'CEO', since: '2005-01-01', until: '2011-08-24' } },
        { entity: entity('b', 'B'), role: { role: 'CEO', since: '2011-08-24' } },
        { entity: entity('c', 'C'), role: { role: 'Director', since: '2020-01-01' } },
      ],
      holdings: [],
    }
    // the present: any ended seat is gone (today's rule)
    expect(ids(edges(buildPersonProfileElements(prof, new Set()))).sort()).toEqual(['p__role__b', 'p__role__c'])
    // end of 2010: the seat that ends in 2011 is still held; the ones starting later are not
    expect(ids(edges(buildPersonProfileElements(prof, new Set(), '2010-12-31')))).toEqual(['p__role__a'])
    // end of 2015: b only
    expect(ids(edges(buildPersonProfileElements(prof, new Set(), '2015-12-31')))).toEqual(['p__role__b'])
    const b = edges(buildPersonProfileElements(prof, new Set(), '2015-12-31'))[0].data as EdgeData
    expect(b.since).toBe('2011-08-24')
  })
})

// ── names the viewer reads ───────────────────────────────────────────────────

describe('company labels follow utils/displayName', () => {
  const korea: Entity = { ...entity('kr', '네슬레코리아 유한책임회사'), other_names: ['Nestle Korea'] }
  const label = (els: { data: { id: string; label?: string } }[], id: string) => els.find(e => e.data.id === id)?.data.label
  afterEach(() => setViewerLanguages(null))

  it('a subsidiary, an owner and the centre in the Latin name for a non-Hangul reader', () => {
    setViewerLanguages(['de-AT'])
    const els = buildElements(makeProfile(korea, {
      subsidiaries: [{ entity: { ...korea, id: 'sub' }, relationship: rel({ stake_percent: 100 }) }],
      owners: [{ owner: { ...korea, id: 'own' }, relationship: rel({ stake_percent: 100 }) }],
    }), new Set())
    expect(label(els, 'kr')).toBe('Nestle Korea')
    expect(label(els, 'sub')).toBe('Nestle Korea')
    expect(label(els, 'own')).toBe('Nestle Korea')
  })

  it('the legal name for a reader of Hangul; a person keeps their name', () => {
    setViewerLanguages(['ko-KR'])
    const els = buildElements(makeProfile(entity('acme'), {
      subsidiaries: [{ entity: korea, relationship: rel({ stake_percent: 100 }) }],
      owners: [{ owner: person('p', '김철수'), relationship: rel({ stake_percent: 10 }) }],
    }), new Set())
    expect(label(els, 'kr')).toBe('네슬레코리아 유한책임회사')
    expect(label(els, 'p')).toBe('김철수')
  })

  it('a person\'s companies too — held and run', () => {
    setViewerLanguages(['en'])
    const held = buildPersonElements({ person: person('p') }, [{ entity: korea, relationship: rel({ stake_percent: 5 }) }] as never)
    expect(label(held, 'kr')).toBe('Nestle Korea')
    const run = buildPersonProfileElements({ person: person('p'), holdings: [],
      positions: [{ entity: korea, role: { role: 'CEO' } }] } as never)
    expect(label(run, 'kr')).toBe('Nestle Korea')
  })
})

describe('companies below the company a line reaches', () => {
  it('carries the relationship\'s descendants onto the owns edge, and nothing onto the votes edge', () => {
    const sub = entity('sub')
    const profile = makeProfile(entity('top'), { subsidiaries: [
      { entity: sub, relationship: rel({ stake_percent: 60, voting_power_pct: 80, descendants: 12 }) },
    ] })
    const els = buildElements(profile, new Set())
    const owns = edges(els).find(e => e.data.id === 'top__owns__sub')!.data as EdgeData
    const votes = edges(els).find(e => e.data.id === 'top__votes__sub')!.data as EdgeData
    expect(owns.descendants).toBe(12)
    expect(owns.label).toBe('60%')                  // the data label stays the stake; the stylesheet adds the rest
    expect(votes.descendants).toBeUndefined()
  })

  it('is null when the profile did not say', () => {
    const els = buildElements(makeProfile(entity('top'), { subsidiaries: [
      { entity: entity('sub'), relationship: rel({}) },
    ] }), new Set())
    expect((edges(els)[0].data as EdgeData).descendants).toBeNull()
  })

  it('reaches the tree\'s lines too', () => {
    const tree: SubsidiaryTree = {
      root_id: 'top', truncated: false,
      nodes: [{ entity: entity('a'), parent_id: 'top', depth: 1 }, { entity: entity('b'), parent_id: 'a', depth: 2 }],
      edges: [{ from_id: 'top', to_id: 'a', depth: 1, relationship: rel({ descendants: 1 }) },
              { from_id: 'a', to_id: 'b', depth: 2, relationship: rel({ descendants: 0 }) }],
    }
    const by = Object.fromEntries(edges(buildTreeElements(tree, new Set())).map(e => [e.data.id, (e.data as EdgeData).descendants]))
    expect(by).toEqual({ top__owns__a: 1, a__owns__b: 0 })
  })
})
