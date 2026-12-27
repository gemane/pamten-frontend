/**
 * How much of a company someone has to hold before the graph draws the link.
 *
 * Bands, not a slider. Ownership data is reported in bands — Companies House
 * PSC states "more than 25%", "more than 50%", "75% or more", and never a
 * number — so a continuous control offers precision the sources do not have,
 * and asks the reader to invent a number where the law already has names for
 * the ones that matter.
 *
 * The bands and their rules live here; the control itself is a row in the
 * graph's Filters panel (`GraphFilters`).
 */
import { endedBy } from '../utils/asOf'

export interface StakeFilter {
  id: string
  /** Percent to compare against. 0 with `inclusive` means "everything". */
  min: number
  /** `≥ min` when true, `> min` when false — following how each threshold is
   *  written in the rules it comes from. */
  inclusive: boolean
}

export const STAKE_FILTERS: StakeFilter[] = [
  { id: 'any',   min: 0,  inclusive: true },
  { id: 'gte1',  min: 1,  inclusive: true },
  { id: 'gte5',  min: 5,  inclusive: true },
  { id: 'gte25', min: 25, inclusive: true },
  { id: 'gt50',  min: 50, inclusive: false },
  { id: 'gt75',  min: 75, inclusive: false },
]

export const ANY_STAKE = STAKE_FILTERS[0]

// The default view hides only stakes stated BELOW 1% — the long tail of tiny
// 13F positions (Nvidia's 0.9% of SpaceX and the like) that clutter both the
// graph and the list without changing the ownership picture. Undisclosed
// stakes are still kept (keepsEdge keeps null), so this hides nothing the
// sources declined to quantify — it only trims the smallest disclosed ones.
export const DEFAULT_STAKE = STAKE_FILTERS[1]

/**
 * Whether a relationship survives the filter.
 *
 * An undisclosed stake is **kept**, always. Most ownership links state no
 * percentage at all — 26 of 115 on the Barclays graph, 1 of 28 on Microsoft's —
 * and hiding what the sources decline to quantify would quietly delete most of
 * the graph and present the remainder as the whole picture.
 */
export function keepsEdge(stake: number | null | undefined, filter: StakeFilter): boolean {
  if (stake == null) return true
  return filter.inclusive ? stake >= filter.min : stake > filter.min
}

/**
 * The percentage to filter on. Uses the stored stake, but falls back to
 * shares / shares_outstanding when the stake is null — because "null" hides
 * two very different things: a genuinely undisclosed stake (keep it, we can't
 * judge), and one the writer left null only because it fell below the
 * percentage precision floor (a 13F holder with 5,000 of 12bn shares). The
 * latter is knowably tiny, and without this the SMALLEST holders slip through
 * the filter while larger ones are hidden. A truly undisclosed edge — no
 * shares, no denominator — still returns null and is still kept.
 */
export function effectiveStakePct(
  stake: number | null | undefined,
  shares?: number | null,
  sharesOutstanding?: number | null,
): number | null {
  if (stake != null) return stake
  if (shares != null && sharesOutstanding) return (shares / sharesOutstanding) * 100
  return null
}

/** What the filter reads of one ownership link. */
export interface StakeFacts {
  stake?: number | null
  shares?: number | null
  sharesOutstanding?: number | null
  /** the security the count is of, as the filing words it */
  shareClass?: string | null
  filingType?: string | null
  /** ended (`endedBy`) or dimmed (`stale`): its share total is not borrowed */
  past?: boolean
}

/** The filter's facts of a relationship as the API returns it. */
export function stakeFacts(rel: {
  stake_percent?: number | null, shares?: number | null, shares_outstanding?: number | null,
  share_class?: string | null, filing_type?: string | null, until?: string | null, stale?: boolean | null,
} | null | undefined): StakeFacts {
  return { stake: rel?.stake_percent, shares: rel?.shares, sharesOutstanding: rel?.shares_outstanding,
           shareClass: rel?.share_class, filingType: rel?.filing_type, past: endedBy(rel, null) || !!rel?.stale }
}

// A title that names a bundle of shares — a depositary receipt, Televisa's
// CPO (117 shares), a unit. Its count over a total of shares is too small by
// what one bundle holds, so such a row keeps its unknown size.
const BUNDLE = /depositar|\b(?:ADS|ADR|GDS|GDR|CPO)s?\b|participation\s+certificate|certificados?\s+de\s+participaci|\bunits?\b/i

/** "Class B Common Stock", "Series C Liberty Live Group Common Stock" → the letter. */
function classLetter(title: string | null | undefined): string | null {
  const m = /\b(?:class|series)\s+([A-Z])\b/i.exec(title ?? '')
  return m ? m[1].toUpperCase() : null
}

/**
 * The share total to judge a count-only insider holding by: the one another
 * holder's filing about the same company states.
 *
 * An insider report (Form 4) states a number of shares and never a
 * percentage; the server adds one where it knows the company's share count
 * for that class, and where it does not the row had no size at all — so the
 * sixteen directors and officers of Dick's Sporting Goods, the largest with
 * 321,763 of 65 million shares, stayed in the list under every band while
 * funds holding ten times as much were hidden. Their neighbours' 13D/G
 * filings state the total.
 *
 * Careful in three ways, since this only ever HIDES a row:
 * - the total of the same class letter where a neighbour names it, else the
 *   SMALLEST total stated — the row's share is then at most what is computed;
 * - never for a count of receipts or another bundle;
 * - never from a closed or dimmed neighbour, whose total may predate a split.
 * Used for filtering only; the row still shows its count and no percentage.
 */
export function borrowedTotal(row: StakeFacts, others: StakeFacts[]): number | null {
  if (row.stake != null || row.shares == null || row.sharesOutstanding) return null
  if (row.filingType !== 'Form 4' || BUNDLE.test(row.shareClass ?? '')) return null
  const stated = others.filter(o => !o.past && o.sharesOutstanding)
  if (!stated.length) return null
  const letter = classLetter(row.shareClass)
  const same = letter ? stated.filter(o => classLetter(o.shareClass) === letter) : []
  return Math.min(...(same.length ? same : stated).map(o => o.sharesOutstanding as number))
}

/** `effectiveStakePct` of a row among the other holdings in the same company. */
export function stakePctAmong(row: StakeFacts, others: StakeFacts[]): number | null {
  return effectiveStakePct(row.stake, row.shares, row.sharesOutstanding || borrowedTotal(row, others))
}

/** "Any", "≥25%", ">50%" — the label on the button and in the list. */
export function filterLabel(filter: StakeFilter, anyLabel: string): string {
  if (filter.min === 0) return anyLabel
  return `${filter.inclusive ? '≥' : '>'}${filter.min}%`
}
