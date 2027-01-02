import { othersInReport } from './coFilers'
import { entityLabel } from './displayName'
import type { GraphElement, FullProfile, PersonProfile, Entity, Person, GroupParty, OwnsRelationship, EntityType, SubsidiaryTree, VotingGroupEntry } from '../types'
import { endedBy, evidenceDate, startedAfter, type Tenure } from './asOf'
import { isUpperBound, percentText } from './stakeView'

// Cytoscape element builders. Each takes a `loadedIds`/`seen` set and only
// emits nodes/edges whose id isn't already present, so a graph can be grown
// incrementally without duplicating elements.

/**
 * Should this ownership edge be drawn?
 *
 * GLEIF records "X is the *ultimate* parent of Y" alongside the chain that
 * already links them, so many `indirect` edges are shortcuts for a path the
 * graph draws anyway. Drawn, they are indistinguishable from a real holding —
 * Barclays looks like it owns 118 companies outright when it directly owns 20.
 *
 * But NOT all of them are redundant. For 58 of 484 owned entities in the
 * database the ultimate-parent edge is the ONLY inbound ownership there is:
 * GLEIF recorded the top of the chain but not its steps, so no path reaches
 * them. Filtering on `direct_or_indirect` removed those companies from the
 * graph entirely — a regression this replaces.
 *
 * Whether a shortcut is genuinely redundant is a global property of the graph,
 * far too expensive to work out per request (measured: 223 ms for one profile
 * on the test subset). A maintenance pass computes it once and stamps
 * `shortcut` on the edge.
 *
 * The default is deliberately fail-safe: only an edge PROVEN redundant is
 * hidden. No flag — a new edge, or one the pass has not reached — is drawn.
 * Hiding something we have not checked is how the last version lost data.
 */
export function isDrawableOwnership(
  rel: { shortcut?: boolean | null } | null | undefined,
): boolean {
  return rel?.shortcut !== true
}

/** Nodes and edges for a filing group's membership, in whichever direction the
 *  profile supplies it.
 *
 *  Shared by all three builders. `buildElements` alone knew about membership at
 *  first, which meant "open as center" showed a group's parties and "expand"
 *  did not — expand routes through the directional builders, and a group whose
 *  only edge is to the company it votes takes the upward path, where it found
 *  no owners and reported "no new connections".
 *
 *  Membership is not directional in the ownership sense, so it is emitted on
 *  both paths: it is the group's defining relation, and expanding a group
 *  without it returns nothing worth having.
 */
function membershipElements(
  profile: { entity?: { id: string }; person?: { id: string }
             group_members?: GroupParty[]; voting_groups?: VotingGroupEntry[] },
  loadedIds: Set<string>,
): GraphElement[] {
  const selfId = profile.entity?.id ?? profile.person?.id
  if (!selfId) return []
  const els: GraphElement[] = []
  const edge = (memberId: string, groupId: string) => {
    const id = `${memberId}__member__${groupId}`
    if (loadedIds.has(id)) return
    loadedIds.add(id)
    els.push({ data: { id, source: memberId, target: groupId, label: '',
                       edgeType: 'member', edgeDir: 'out', stakePct: null } })
  }
  for (const m of profile.group_members ?? []) {
    const party = m.party
    if (!loadedIds.has(party.id)) {
      loadedIds.add(party.id)
      els.push({ data: {
        id: party.id, label: (party.name ?? party.full_name) || '?',
        nodeType: m.kind === 'person' ? 'person' : 'entity',
        entitySubtype: m.kind === 'person' ? null : (party.type ?? null),
        raw: party as Entity | Person,
      } })
    }
    edge(party.id, selfId)
  }
  for (const g of profile.voting_groups ?? []) {
    if (!loadedIds.has(g.group.id)) {
      loadedIds.add(g.group.id)
      els.push({ data: {
        id: g.group.id, label: entityLabel(g.group), nodeType: 'entity',
        entitySubtype: g.group.type ?? null, raw: g.group,
      } })
    }
    edge(selfId, g.group.id)
    // …and on from the group to the company its bloc controls: without it
    // the group was a dead end below its member (Berkshire → DaVita group,
    // 2026-10-26). The one ownership emitter, relative to the group.
    for (const h of g.holds ?? []) {
      els.push(...ownershipElements(g.group.id, h.entity, h.relationship, 'out', loadedIds))
    }
  }
  return els
}

/** One party of an ownership relationship, as the graph draws it. */
interface OwnershipParty {
  id: string
  name?: string
  full_name?: string
  type?: EntityType | null
  first_name?: string
}

/** Nodes and edges for ONE ownership relationship, whichever way it points.

 *  The sixth extraction of this session's recurring lesson: five hand-written
 *  loops each emitted "node + owns edge + conditional votes edge", and every
 *  field added to one drifted from the others — `buildElementsDownward` had no
 *  votes edge at all, the person builder's votes edge lacked `stakePct`,
 *  `importance` and `isDrawableOwnership` each applied on one side only. One
 *  emitter means one answer, from every entry point; the parity test in
 *  buildElements.test.ts holds it there.
 *
 *  `dir` is the edge's direction relative to the CENTRE: 'in' when the other
 *  party owns the centre, 'out' when the centre owns the other party.
 */
function ownershipElements(
  centreId: string,
  other: OwnershipParty,
  rel: OwnsRelationship | undefined,
  dir: 'in' | 'out',
  loadedIds: Set<string>,
): GraphElement[] {
  // A proven-shortcut edge is omitted from BOTH sides — it used to be filtered
  // on the subsidiary side only, so the same redundant edge was hidden from
  // the parent's view and drawn from the child's.
  if (!isDrawableOwnership(rel)) return []

  const els: GraphElement[] = []
  const stake = rel?.stake_percent
  const vote  = rel?.voting_power_pct
  // a group whose votes nobody states is as large as the class part it reports
  const importance = vote ?? stake ?? rel?.bloc_percent ?? 0
  const [source, target] = dir === 'in' ? [other.id, centreId] : [centreId, other.id]

  if (!loadedIds.has(other.id)) {
    loadedIds.add(other.id)
    els.push({ data: {
      id:            other.id,
      // a company in the name the viewer reads (utils/displayName)
      label:         (other.full_name === undefined ? entityLabel(other) : other.full_name) || '?',
      // A Person carries full_name; an Entity carries name. The profile's
      // owner objects have exactly one of the two.
      nodeType:      other.full_name !== undefined ? 'person' : 'entity',
      entitySubtype: other.type ?? null,
      raw:           other as Entity | Person,
      // Sized by control on either side — a subsidiary was never sized before.
      importance:    importance > 0 ? importance : undefined,
    } })
  }

  const ownsId = `${source}__owns__${target}`
  if (!loadedIds.has(ownsId)) {
    loadedIds.add(ownsId)
    els.push({ data: {
      id:             ownsId,
      source, target,
      // "< 5%" where the filing states only a ceiling (findings item 291), "≥ 2.39%"
      // where the holder has at least that (item 474); "10% ?" where its share
      // count contradicts the percentage (item 289)
      label:          stake != null
        ? percentText(stake, isUpperBound(rel), rel?.partial) + (rel?.count_contradicts_percent ? ' ?' : '')
        : '',
      edgeType:       'owns',
      edgeDir:        dir,
      ownershipType:  rel?.ownership_type || '',
      stakePct:       stake ?? null,
      ofClass:        rel?.of_class ?? null,
      partial:        rel?.partial ?? null,
      others:         othersInReport(rel),
      // Carried so the filter can compute an effective % for a below-floor
      // null stake (see effectiveStakePct); not displayed.
      shares:            rel?.shares ?? null,
      sharesOutstanding: rel?.shares_outstanding ?? null,
      // …and what a count-only insider holding is judged by (borrowedTotal)
      shareClass:        rel?.share_class ?? null,
      filingType:        rel?.filing_type ?? null,
      votingPowerPct: vote ?? null,
      // The reading the line is in and the other reading's number
      // (utils/stakeView): in the voting-power reading the label adds what is
      // owned; in the ownership reading the voting line below carries the vote.
      stakeView:      rel?.stake_view ?? null,
      otherPct:       rel?.other_percent ?? null,
      otherPartial:   rel?.other_partial ?? null,
      directOrIndirect: rel?.direct_or_indirect ?? '',
      // What hangs below the company reached: the line's label adds it.
      descendants:      rel?.descendants ?? null,
      ...tenureData(rel),
    } })
  }

  // The voting line, where the vote is another number than the one the owns
  // line shows. In the voting-power reading the owns line shows the vote
  // itself (utils/stakeView), so there is none — the label names what is
  // owned instead (`withOtherReading`).
  if (vote != null && vote !== stake) {
    const votesId = `${source}__votes__${target}`
    if (!loadedIds.has(votesId)) {
      loadedIds.add(votesId)
      els.push({ data: {
        id:             votesId,
        source, target,
        label:          `${vote}%`,
        edgeType:       'votes',
        edgeDir:        dir,
        votingPowerPct: vote,
        stakePct:       stake ?? null,
        ofClass:        rel?.of_class ?? null,
        partial:        rel?.partial ?? null,
        others:         othersInReport(rel),
        ...tenureData(rel),
      } })
    }
  }
  return els
}

/** The relationship's dates, carried on the edge for the as-of view (utils/asOf):
 *  the graph decides per edge whether it existed on the chosen day. */
function tenureData(rel: Tenure | null | undefined) {
  return { since: rel?.since ?? null, sinceBasis: rel?.since_basis ?? null,
           until: rel?.until ?? null, sourceDate: rel?.source_date ?? null,
           stale: rel?.stale ?? null, staleSince: rel?.stale_since ?? null,
           staleReason: rel?.stale_reason ?? null }
}

export function buildElements(profile: FullProfile, loadedIds: Set<string>): GraphElement[] {
  const els: GraphElement[] = []

  const { entity, subsidiaries = [], owners = [] } = profile

  if (!loadedIds.has(entity.id)) {
    loadedIds.add(entity.id)
    els.push({ data: {
      id:            entity.id,
      label:         entityLabel(entity),
      nodeType:      'entity',
      entitySubtype: entity.type,
      raw:           entity,
    } })
  }

  for (const sub of subsidiaries) {
    els.push(...ownershipElements(entity.id, sub.entity, sub.relationship, 'out', loadedIds))
  }

  for (const own of owners) {
    if (!own.owner) continue
    els.push(...ownershipElements(entity.id, own.owner, own.relationship, 'in', loadedIds))
  }

  els.push(...membershipElements(profile, loadedIds))

  return els
}

export function buildElementsUpward(profile: FullProfile, loadedIds: Set<string>): GraphElement[] {
  const els: GraphElement[] = [...membershipElements(profile, loadedIds)]
  const { entity, owners = [] } = profile
  for (const own of owners) {
    if (!own.owner) continue
    els.push(...ownershipElements(entity.id, own.owner, own.relationship, 'in', loadedIds))
  }
  return els
}

export function buildElementsDownward(profile: FullProfile, loadedIds: Set<string>): GraphElement[] {
  const els: GraphElement[] = [...membershipElements(profile, loadedIds)]
  const { entity, subsidiaries = [] } = profile
  for (const sub of subsidiaries) {
    els.push(...ownershipElements(entity.id, sub.entity, sub.relationship, 'out', loadedIds))
  }
  return els
}

interface PersonData {
  person?: Person
  [key: string]: unknown
}

interface OwnershipItem {
  entity?: Entity
  owned_entity?: Entity
  // The full relationship, not a two-field redeclaration: a narrowed copy was
  // the fourth parallel shape of OwnsRelationship, and its narrowness forced
  // an inline cast wherever a third field was needed.
  relationship?: OwnsRelationship
}

/** The companies a person currently leads, as ONE dashed role edge each.
 *
 *  A person's graph used to be ownership-only, so someone who runs a company
 *  without a disclosed stake — most executives — rendered as a lone node while
 *  the panel listed four roles. Positions are grouped per company: Jassy's
 *  CEO · Chairman · President of Amazon is one edge, not four parallel lines.
 *  A role with an `until` date is left out (the panel keeps the history), and
 *  a company whose only roles have ended draws nothing.
 *
 *  Person side only: a company's executives stay in its panel — SpaceX has 26,
 *  and drawn they would swamp its owners. A role edge carries no stake, and
 *  the stake filter never hides one (Graph.filterVisibleElements). */
function roleElements(
  person: Person,
  positions: PersonProfile['positions'] | undefined,
  loadedIds: Set<string>,
  asOf: string | null = null,
): GraphElement[] {
  const rolesByCompany = new Map<string, { entity: Entity; roles: string[]; tenure: Tenure }>()
  for (const pos of positions ?? []) {
    const entity = pos.entity
    const role = pos.role?.role
    // Ended seats are not drawn — ended by the chosen day, when there is one;
    // nor a seat that began after it.
    if (!entity?.id || !role || endedBy(pos.role, asOf) || startedAfter(pos.role, asOf)) continue
    const cur = rolesByCompany.get(entity.id) ?? { entity, roles: [], tenure: {} }
    if (!cur.roles.includes(role)) cur.roles.push(role)
    // One edge per company: the earliest evidence among its seats dates it.
    const ev = evidenceDate(pos.role)
    if (ev && (!cur.tenure.since || ev < cur.tenure.since)) cur.tenure = { since: ev }
    rolesByCompany.set(entity.id, cur)
  }
  const els: GraphElement[] = []
  for (const { entity, roles, tenure } of rolesByCompany.values()) {
    if (!loadedIds.has(entity.id)) {
      loadedIds.add(entity.id)
      els.push({ data: {
        id: entity.id, label: entityLabel(entity) || '?', nodeType: 'entity',
        entitySubtype: entity.type ?? null, raw: entity,
      } })
    }
    const id = `${person.id}__role__${entity.id}`
    if (loadedIds.has(id)) continue
    loadedIds.add(id)
    els.push({ data: { id, source: person.id, target: entity.id, label: roles.join(' · '),
                       edgeType: 'role', edgeDir: 'out', stakePct: null, ...tenureData(tenure) } })
  }
  return els
}

// Build the graph around a person from their full-profile: the person node,
// an entity node + owns edge for every entity they OWN, and a dashed role edge
// to every company they currently lead. Passing a shared loadedIds set lets the
// person be expanded incrementally into an existing graph.
// The profile has the ended holdings too, for the Timeline: not drawn, as the
// panel does not list them (Warren Buffett stood at 38.4 % of Berkshire after
// the shares had passed to the estate).
export function buildPersonProfileElements(profile: PersonProfile, loadedIds: Set<string> = new Set(),
                                           asOf: string | null = null): GraphElement[] {
  const holdings = (profile.holdings ?? []).filter(h => !endedBy(h.relationship, asOf) && !startedAfter(h.relationship, asOf))
  return [
    ...buildPersonElements({ person: profile.person }, holdings, loadedIds),
    ...roleElements(profile.person, profile.positions, loadedIds, asOf),
    // A person can be a party to a filing group — three of AB InBev's nine are
    // — and this is the fifth builder that had to be told so. The helper is
    // shared precisely so the answer is the same from every entry point.
    ...membershipElements(profile, loadedIds),
  ]
}

export function buildPersonElements(
  personData: PersonData,
  ownerships: OwnershipItem[],
  loadedIds: Set<string> = new Set(),
): GraphElement[] {
  const person = personData.person || (personData as unknown as Person)
  const els: GraphElement[] = []

  if (!loadedIds.has(person.id)) {
    loadedIds.add(person.id)
    els.push({ data: { id: person.id, label: person.full_name, nodeType: 'person', raw: person } })
  }

  // Entities the person owns — the same shared emitter as every other builder,
  // so a person's holding carries exactly the fields a company's would.
  const ownList = Array.isArray(ownerships) ? ownerships : []
  for (const item of ownList) {
    const entity = item.entity || item.owned_entity
    if (!entity?.id) continue
    els.push(...ownershipElements(person.id, entity, item.relationship, 'out', loadedIds))
  }

  return els
}

/** The whole subsidiary tree as graph elements: a node per company, an owns
 *  edge per holding, each drawn from its actual holder — so a grandchild hangs
 *  off its parent, not off the centre. Shares `loadedIds` with the other
 *  builders, so what the profile already drew is not drawn twice. A holding
 *  whose target is not in the tree's node list (the cross-holding back to the
 *  root) is drawn only if that node is already on the canvas. */
export function buildTreeElements(tree: SubsidiaryTree, loadedIds: Set<string>): GraphElement[] {
  const byId = new Map(tree.nodes.map(n => [n.entity.id, n.entity]))
  const els: GraphElement[] = []
  for (const e of tree.edges) {
    const child = byId.get(e.to_id)
    if (!child) continue
    els.push(...ownershipElements(e.from_id, child, e.relationship, 'out', loadedIds))
  }
  return els
}
