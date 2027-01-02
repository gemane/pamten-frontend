/**
 * The "as of" rules — what a relationship's dates say about a chosen day.
 *
 * Time travel shows the graph and the panel as they stood at the end of a
 * year. Each relationship carries what its source said: a `since` (a stated
 * start; with `since_basis: 'first_listed'` only a LOWER bound, the oldest
 * annual subsidiary list naming it; with `'newly_listed'` the first list
 * naming it when the one before does not), an `until`, and a `source_date`
 * (the filing or snapshot that asserted it). Three answers follow:
 *
 *   present  — the sources show it existed on that day
 *   absent   — the sources show it did not (started later, or ended by then)
 *   unknown  — nothing documents that day: it exists now, and the evidence
 *              only starts later. Shown dimmed, never hidden: a flat Exhibit
 *              21 or a 13F says nothing about the past, and hiding what may
 *              have existed would make the past look emptier than it was.
 *
 * The evidence date is `since` when stated or bounded (a start date is the
 * source's own assertion that the holding existed by then), else the
 * `source_date`. With no as-of day only an end is judged, against today
 * (`endedBy`); every other rule is a no-op.
 *
 * Dates compare as ISO strings. Filers write partial dates ("2023-04-00"), and
 * a bare year ("2019") sorts before "2019-12-31" — which is the intended
 * reading, since as-of is always 31 December: founded "2019" exists at the
 * end of 2019; an `until` of "2019" counts as ended at that year's end.
 */
import type { EdgeData, Entity, Person } from '../types'

export type Presence = 'present' | 'unknown' | 'absent'

export interface Tenure {
  since?: string | null
  since_basis?: string | null
  until?: string | null
  source_date?: string | null
  /** No newer list or quarter confirms it (13F, Exhibit 21): silence, not an end. */
  stale?: boolean | null
  /** The day the evidence behind the mark is dated — the quarter that no longer
   *  lists it, the newer list, the last confirmation. Beats `source_date` for
   *  the dimming, which is what it was written for. */
  stale_since?: string | null
  /** Why it carries the mark (utils/staleReason). */
  stale_reason?: string | null
}

export const isAsOf = (s: string | null | undefined): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** A year clicked in the timeline means its last day. */
export const asOfFromYear = (year: string | number): string => `${year}-12-31`

export const asOfYear = (asOf: string): string => asOf.slice(0, 4)

/** The day the present is measured against: UTC, as every date the server
 *  writes and its own rule for what is in force (`edge_filters.not_ended`). */
export const today = (): string => new Date().toISOString().slice(0, 10)

/** Ended by the day; without one, by today. An end that lies ahead is an
 *  announcement: a company reports in December that its CFO leaves in
 *  February, and until then that is its CFO (backend findings item 415). */
export function endedBy(rel: Tenure | null | undefined, asOf: string | null): boolean {
  return !!rel?.until && rel.until <= (asOf ?? today())
}

/** The end a source has announced and that lies ahead, else null. */
export function announcedEnd(rel: Tenure | null | undefined): string | null {
  return rel?.until && !endedBy(rel, null) ? rel.until : null
}

/** A start after the day: a STATED one, or a FIRST LISTING (`newly_listed`: the
 *  annual list for the year before was read and does not name it, nor any
 *  older one — not proof, but the filings' own answer, and the user's call:
 *  hidden before that year). A lower bound (`first_listed`) never says
 *  "started after". */
/** Every `since_basis` but `newly_listed` says only "at least since" — the
 *  oldest Exhibit 21 naming it (`first_listed`), a 13D/G amendment
 *  (`amendment`), the UK PSC register's first day (`register_start`), and
 *  whatever the backend adds next. The backend's as-of clause reads the same
 *  rule (owns_merge.STATED_BASES), so the panel and the graph agree. */
export const isLowerBound = (basis: string | null | undefined): boolean =>
  !!basis && basis !== 'newly_listed'

export function startedAfter(rel: Tenure | null | undefined, asOf: string | null): boolean {
  if (!asOf || !rel?.since || isLowerBound(rel.since_basis)) return false
  return rel.since > asOf
}

/** When the sources first show the relationship existing. */
export function evidenceDate(rel: Tenure | null | undefined): string | null {
  return rel?.since || rel?.source_date || null
}

/** A STALE edge was last confirmed on its source_date and not since — a 13F
 *  position missing from the next quarter, a subsidiary a newer Exhibit 21
 *  no longer lists. Silence is not an end, so after that date it is not
 *  hidden, but not asserted either: dimmed. It used to show as present in
 *  every later year. */
export function ranOutBy(rel: Tenure | null | undefined, asOf: string): boolean {
  const confirmedUntil = rel?.stale_since || rel?.source_date
  return !!rel?.stale && !!confirmedUntil && asOf > confirmedUntil
}

export function edgePresence(rel: Tenure | null | undefined, asOf: string | null): Presence {
  if (!asOf) return 'present'
  if (startedAfter(rel, asOf) || endedBy(rel, asOf)) return 'absent'
  if (ranOutBy(rel, asOf)) return 'unknown'
  const evidence = evidenceDate(rel)
  return evidence && evidence <= asOf ? 'present' : 'unknown'
}

export type Lifespan = { founded?: number | null; incorporated_on?: string | null; dissolved_on?: string | null }

/** A company that began after the day did not exist, and one that had ceased
 *  by it no longer did; nothing else is certain. The register's incorporation
 *  date decides when it is known (the legal entity's start), else the year the
 *  business began; `dissolved_on` is the day it ceased (a partial date, the
 *  year alone, sorts before that year's end, so it is gone as of that year). */
export function nodeExists(entity: Lifespan | null | undefined, asOf: string | null): boolean {
  if (!asOf || !entity) return true
  if (entity.dissolved_on && entity.dissolved_on < asOf) return false
  if (entity.incorporated_on) return entity.incorporated_on <= asOf
  if (entity.founded != null) return String(entity.founded) <= asOf
  return true
}

/** A panel row: the party must have existed, and the relationship must not be absent. */
export function rowPresence(
  party: Entity | Person | null | undefined,
  rel: Tenure | null | undefined,
  asOf: string | null,
): Presence {
  if (!nodeExists(party as Lifespan | null, asOf)) return 'absent'
  return edgePresence(rel, asOf)
}

/** Edge data is camelCase; the rules read the API's snake_case shape. */
export function tenureOfEdge(d: EdgeData): Tenure {
  return { since: d.since ?? null, since_basis: d.sinceBasis ?? null,
           until: d.until ?? null, source_date: d.sourceDate ?? null, stale: d.stale ?? null,
           stale_since: d.staleSince ?? null, stale_reason: d.staleReason ?? null }
}
