/** Why a holding is dimmed, in words — one wording for the Timeline's
 *  "No longer confirmed" entry and for the row in the panel, so the two can
 *  never tell different stories about the same edge. */

/** The reasons the backend writes (edge_schema.STALE_REASONS); anything else
 *  reads as the generic one. */
const KNOWN_REASONS = new Set(['13f_not_confirmed', 'ex21_not_listed', 'unconfirmed', 'lei_lapsed', 'not_restated', 'table_outdated',
                               'final_report'])

export const staleReasonKey = (reason: string | null | undefined): string =>
  `timeline.reason.${reason && KNOWN_REASONS.has(reason) ? reason : 'unknown'}`
