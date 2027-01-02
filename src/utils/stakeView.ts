/**
 * The "Ownership / Voting power" switch (findings item 176).
 *
 * A holding has two readings and the backend serves both on every
 * relationship (`relationship.views`, app/stake_views.py): what the holder
 * OWNS of the company — its share of the whole company where the company has
 * several share classes, else the percentage as filed — and what it controls
 * of the VOTE. Each adds up only on its own, so the app shows one at a time.
 *
 * The rest of the app reads `stake_percent` and `ownership_type` wherever it
 * shows, filters, sorts or draws a holding. Rather than teach every one of
 * those places about readings, the API layer hands them the relationship AS
 * THE CHOSEN READING SEES IT (`relAsRead`): `stake_percent` and
 * `ownership_type` are the reading's, and what the source filed, the other
 * reading and the basis ride along for the row menu and the edge label.
 * Changing the switch reloads what is on screen, like the year and the
 * "all levels" setting.
 */
import type { FullProfile, OwnsRelationship, PersonProfile, SubsidiaryTree } from '../types'

export type StakeView = 'ownership' | 'voting'

/** localStorage key — the reading survives a reload, like the map's basis. */
export const STAKE_VIEW_KEY = 'stake-view'

export function readStakeView(): StakeView {
  try {
    return localStorage.getItem(STAKE_VIEW_KEY) === 'voting' ? 'voting' : 'ownership'
  } catch {
    return 'ownership'
  }
}

// The reading in force. Module state, not React state: the API layer applies
// it to every profile it returns, outside any component. App owns the React
// copy and sets this before it reloads (`setStakeView`).
let current: StakeView = readStakeView()

export const currentStakeView = (): StakeView => current

export function setStakeView(view: StakeView): void {
  current = view
  try { localStorage.setItem(STAKE_VIEW_KEY, view) } catch { /* private mode: the session keeps it */ }
}

/** A derived percentage carries four decimals from the division; two say
 *  everything a row or a line can use. A filed number stays as filed. An
 *  estimate is one in the voting reading as well, where its basis is only
 *  that it is what the holder owns, and so is a list's figure (`listed`). */
function shown(r?: NonNullable<OwnsRelationship['views']>[StakeView] | null, listed = false): number | null {
  if (r?.pct == null) return null
  return (listed || r.basis === 'company' || r.basis === 'merger' || r.merger) && r.pct >= 0.01 ? Math.round(r.pct * 100) / 100 : r.pct
}

/** Does the holder's own quarterly list give the figure, being a later word than its
 *  report (backend findings items 283 and 493)? */
const isListed = (rel: OwnsRelationship) => rel.views?.ownership.basis === 'listed'

/** … then the row's count is the list's as well, and the report's numbers stand
 *  behind it: its count, its total and the ceiling it stated say nothing of today.
 *  Its percentage is the one it stated, not that count divided by today's shares; a
 *  filing group's line has its figures in fields of their own. `votes`: those that do
 *  say something. */
function asListed(rel: OwnsRelationship, votes: number | null): Partial<OwnsRelationship> {
  return {
    listed_day: rel.own_list_day ?? null,
    shares: rel.own_list_shares ?? null, shares_outstanding: null, denominator_date: null,
    voting_power_pct: votes, voting_shares: null, bloc_percent: null, filed_stake_percent: null,
    stake_is_upper_bound: null, count_contradicts_percent: null,
    reported: { stake_percent: rel.filed_stake_percent ?? rel.stake_percent ?? rel.bloc_percent, stake_is_upper_bound: rel.stake_is_upper_bound,
                shares: rel.shares ?? rel.voting_shares },
  }
}

/**
 * A relationship as `view` reads it. A relationship the server sent without
 * readings (an older backend, a timeline row) comes back untouched in the
 * ownership reading; in the voting reading it shows its stated voting power,
 * or nothing — the client makes no number up.
 */
export function relAsRead<T extends OwnsRelationship>(rel: T, view: StakeView): T
export function relAsRead<T extends OwnsRelationship>(rel: T | undefined | null, view: StakeView): T | undefined | null
export function relAsRead<T extends OwnsRelationship>(rel: T | undefined | null, view: StakeView): T | undefined | null {
  if (!rel || rel.stake_view) return rel
  const filed = { filed_percent: rel.stake_percent ?? null, filed_type: rel.ownership_type ?? null, stake_view: view }
  const v = rel.views?.[view]
  if (!v) {
    if (view === 'ownership') return { ...rel, ...filed, stake_basis: rel.stake_percent != null ? 'filed' : null }
    return { ...rel, ...filed, stake_percent: rel.voting_power_pct ?? null,
             stake_basis: rel.voting_power_pct != null ? 'stated' : null,
             other_percent: rel.stake_percent ?? null, other_basis: rel.stake_percent != null ? 'filed' : null }
  }
  const other = rel.views?.[view === 'ownership' ? 'voting' : 'ownership']
  const listed = isListed(rel)
  const pct = shown(v, listed)
  return {
    ...rel, ...filed,
    stake_percent: pct,
    ownership_type: (v.type ?? rel.ownership_type) as T['ownership_type'],
    stake_basis: v.basis ?? null,
    // what the holder holds of its filed count, and what an estimate across a
    // share merger stands on: beside the percentage they belong to, in the
    // voting reading too where that is the one shown as the votes
    held: v.held ?? null,
    merger: v.merger ?? null,
    of_class: v.of_class ?? null,
    partial: v.partial ?? null,
    classes: v.classes ?? null,
    other_percent: shown(other, listed),
    other_partial: other?.partial ?? null,
    other_basis: other?.basis ?? null,
    // In the voting reading the number shown IS the voting power: nothing
    // "votes more than it owns" beside it (the ⚡ marker, a second line). In the
    // ownership reading a filing group's part of a company's only class of
    // shares is its votes, and the server says so (basis "bloc").
    voting_power_pct: view === 'voting' ? pct
      : rel.voting_power_pct ?? (other?.basis === 'bloc' ? other.pct : rel.voting_power_pct),
    // … the votes the company's own table states, beside a report in force
    ...(listed ? asListed(rel, view === 'voting' ? pct : other?.basis === 'stated' ? other.pct : null) : {}),
  }
}

/** What a filing group reports of one share class, where that is NOT its share
 *  of the votes: the company has several classes ("54% of Class A" beside
 *  93.7 % of the votes, backend findings item 378). Null where the figure is on
 *  show as the votes already, or where there is none. `cls`: the class by its
 *  letter, null when its title names none. */
export function classPart(rel?: Pick<OwnsRelationship, 'bloc_percent' | 'share_class' | 'views'> | null): { pct: number; cls: string | null } | null {
  if (rel?.bloc_percent == null || !rel.views || rel.views.voting.basis === 'bloc') return null
  const named = /\b(class|series)\s+([a-z]|\d{1,2})\b/i.exec(rel.share_class ?? '')
  return { pct: rel.bloc_percent, cls: named ? `${named[1][0].toUpperCase()}${named[1].slice(1).toLowerCase()} ${named[2].toUpperCase()}` : null }
}

/** … as a row says it. Not in the ownership reading where the group's own figure
 *  is the number on the row: that is of the same class, and says so (`of_class`),
 *  or of the whole company (backend findings item 394). */
export const classPartOnRow = (rel?: Pick<OwnsRelationship, 'bloc_percent' | 'share_class' | 'views' | 'stake_view' | 'stake_percent'> | null) =>
  rel?.stake_view === 'ownership' && rel.stake_percent != null ? null : classPart(rel)

/** What the statement behind a recalculated percentage says itself, and whether
 *  that is another number than ours: "35.9 %" where the page shows 27.58, but
 *  not "7.3 %" beside 7.3012, which is the same to the statement's own decimals.
 *  Null where nothing was divided again — the percentage IS the filed one —
 *  and on a past date, whose number is another statement's. A filing group
 *  states no stake: its figure is `bloc_percent` (backend findings item 391). */
export function asStated(rel?: Pick<OwnsRelationship, 'filed_stake_percent' | 'stake_percent' | 'bloc_percent' | 'filed_percent'
  | 'stake_view' | 'stake_as_of'> | null): { pct: number; another: boolean } | null {
  const pct = rel?.filed_stake_percent
  if (rel == null || pct == null || rel.stake_as_of) return null
  const ours = (rel.stake_view ? rel.filed_percent : rel.stake_percent) ?? rel.bloc_percent
  const decimals = String(pct).split('.')[1]?.length ?? 0
  return { pct, another: ours == null || Number(ours.toFixed(decimals)) !== pct }
}

/** The percentage its statement puts beside a holder, whatever the row shows in
 *  its place: one divided again, or a share of the whole company. */
export const filedPct = (rel: Parameters<typeof asStated>[0]): number | null =>
  asStated(rel)?.pct ?? (rel?.stake_view ? rel.filed_percent : rel?.stake_percent) ?? rel?.bloc_percent ?? rel?.stake_percent ?? null

/** The votes a holding casts, whatever reading the app is in: the server's
 *  voting reading, or the stated figure of a server without readings. */
export const votesOf = (rel?: Pick<OwnsRelationship, 'voting_power_pct' | 'views'> | null): number | null =>
  (rel?.views ? rel.views.voting.pct : rel?.voting_power_pct) ?? null

/** A company's profile as `view` reads it: every owner's and subsidiary's
 *  relationship, and the summary of that reading in place of the filed one
 *  (kept under `filed`). */
export function profileAsRead(profile: FullProfile, view: StakeView): FullProfile {
  const summary = profile.ownership
  const read = summary?.views?.[view]
  return {
    ...profile,
    owners: profile.owners?.map(o => ({ ...o, relationship: relAsRead(o.relationship, view) })),
    subsidiaries: profile.subsidiaries?.map(s => ({ ...s, relationship: relAsRead(s.relationship, view) })),
    voting_groups: groupsAsRead(profile.voting_groups, view),
    ownership: summary && read ? { ...summary, ...read, filed: summary, stake_view: view } : summary,
  }
}

/** What a node's filing groups hold, as `view` reads it — the line from the
 *  group to the company is drawn from here. */
function groupsAsRead(groups: FullProfile['voting_groups'], view: StakeView): FullProfile['voting_groups'] {
  return groups?.map(g => ({ ...g, holds: g.holds?.map(h => ({ ...h, relationship: relAsRead(h.relationship, view) })) }))
}

export function personAsRead(profile: PersonProfile, view: StakeView): PersonProfile {
  return { ...profile,
           voting_groups: groupsAsRead(profile.voting_groups, view),
           holdings: profile.holdings?.map(h => ({ ...h, relationship: relAsRead(h.relationship, view) })) }
}

export function treeAsRead(tree: SubsidiaryTree, view: StakeView): SubsidiaryTree {
  return { ...tree, edges: tree.edges?.map(e => ({ ...e, relationship: relAsRead(e.relationship, view) })) }
}

/** The held shares as the row and the menu print them: two decimals, "0" for
 *  a count that is all still to be issued, "<0.01" for a part too small for a
 *  percentage — it is known, and next to nothing. */
export function heldPctLabel(held: { pct: number | null; shares: number }): string {
  if (!held.shares) return '0'
  if (held.pct == null || held.pct < 0.01) return '<0.01'
  return String(Math.round(held.pct * 100) / 100)
}

/** A percentage of an estimate's parts as the row prints it: two decimals. */
export const roundedPct = (pct: number | null | undefined): string =>
  pct == null ? '?' : String(Math.round(pct * 100) / 100)

/** Whether the percentage on show is a CEILING the filing states — "Less
 *  than 5%" (`stake_is_upper_bound`, findings item 291). Only for the filed
 *  figure — as filed, or votes read off it ('ownership'): a stated voting
 *  power or a share of the whole company put in its place by a reading
 *  (`relAsRead`) is a number of its own. */
export function isUpperBound(rel?: Pick<OwnsRelationship, 'stake_is_upper_bound' | 'stake_percent' | 'stake_basis'> | null): boolean {
  return !!rel?.stake_is_upper_bound && rel.stake_percent != null
    && (rel.stake_basis == null || rel.stake_basis === 'filed' || rel.stake_basis === 'ownership')
}

/** A percentage as text, with the "<" of a ceiling and the "≥" of what is the least a
 *  holder has: "5%", "< 5%" or "≥ 5%". */
export function percentText(percent: number, upperBound?: boolean | null, atLeast?: boolean | null): string {
  return `${upperBound ? '< ' : atLeast ? '≥ ' : ''}${percent}%`
}
