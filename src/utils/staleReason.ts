/** Why a holding is dimmed, in words — one wording for the Timeline's
 *  "No longer confirmed" entry and for the row in the panel, so the two can
 *  never tell different stories about the same edge. */
import { ranOutBy, type Tenure } from './asOf'

/** The reasons the backend writes (edge_schema.STALE_REASONS); anything else
 *  reads as the generic one. */
const KNOWN_REASONS = new Set(['13f_not_confirmed', 'ex21_not_listed', 'unconfirmed', 'lei_lapsed', 'not_restated', 'table_outdated',
                               'final_report'])

export const staleReasonKey = (reason: string | null | undefined): string =>
  `timeline.reason.${reason && KNOWN_REASONS.has(reason) ? reason : 'unknown'}`

/** The reasons that say a report of a holding is too old to stand for today: nobody
 *  says the shares are gone, and nobody that they are still there. Not a register's
 *  lapsed record, a subsidiary missing from a newer list or a statement of Wikidata's:
 *  those are of another kind. */
const REPORT_RAN_OUT = new Set(['final_report', 'not_restated', 'table_outdated', '13f_not_confirmed'])

/** Such a holding stands folded away under "Earlier reports" in a list of holders or
 *  holdings (backend findings item 283). In the view of a past year only where the report
 *  had run out by then: before that it stood for its day, and one of a later year is none
 *  of that time's earlier reports but not documented yet. */
export const isEarlierReport = (rel: Tenure | null | undefined, asOf: string | null = null): boolean =>
  !!rel?.stale && REPORT_RAN_OUT.has(rel.stale_reason ?? '') && (!asOf || ranOutBy(rel, asOf))
