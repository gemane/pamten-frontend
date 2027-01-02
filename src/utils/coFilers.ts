/** The co-filers of a joint 13G, for a holding's menu and its row (findings items 241, 385).
 *
 *  A fund family or a parent with its subsidiaries files ONE statement; the
 *  graph draws one holding, from the filer of record, and the backend keeps
 *  the statement's other reporting persons on it (`relationship.co_filers`).
 *  They are the filing's words, not nodes: nothing to click, nothing to sum.
 *  A co-filer carries figures only where its own count is not the holding's.
 *
 *  The holding states the report's figure. Where that is not the filer's own
 *  line, the filer is read with the others ("ICONIQ Strategic Partners III and
 *  23 others", `othersInReport`) and its line comes apart (`own_line`). */
import type { CoFiler, OwnsRelationship } from '../types'

/** How many names the menu lists before "and N more" — Berkshire's statement
 *  on Sirius XM names ten, some funds' thirty; the filing is one tap away. */
export const CO_FILERS_SHOWN = 8

/** The list as the API serves it — and nothing else: an endpoint that does not
 *  decode it hands over the stored text, which is not a list of anybody. */
export function coFilersOf(value: unknown): CoFiler[] {
  if (!Array.isArray(value)) return []
  return value.filter((c): c is CoFiler =>
    !!c && typeof c === 'object' && typeof (c as CoFiler).name === 'string' && (c as CoFiler).name !== '')
}

/** A line's own figure: the percentage, or the count when there is none. */
export function lineFigure(line?: Pick<CoFiler, 'shares' | 'percent'> | null): string | null {
  if (typeof line?.percent === 'number') return `${line.percent}%`
  return typeof line?.shares === 'number' ? line.shares.toLocaleString() : null
}

/** One co-filer: its name, and its own figure where the filing states another
 *  than the holding's. */
export function coFilerLabel(c: CoFiler): string {
  const figure = lineFigure(c)
  return figure ? `${c.name} (${figure})` : c.name
}

/** With how many others the filer of a joint report states the holding's figure —
 *  null where it is its own, and on a past date, whose number is another
 *  report's. */
export function othersInReport(rel?: Pick<OwnsRelationship, 'co_filers' | 'own_line' | 'stake_as_of'> | null): number | null {
  if (!rel?.own_line || rel.stake_as_of) return null
  return coFilersOf(rel.co_filers).length || null
}

/** The menu's line: the first names, and how many more there are (`more`
 *  words the rest — "and 3 more"). Empty for a statement filed alone. */
export function coFilersText(rows: CoFiler[], more: (count: number) => string): string {
  if (!rows.length) return ''
  const shown = rows.slice(0, CO_FILERS_SHOWN).map(coFilerLabel)
  const rest = rows.length - shown.length
  return rest > 0 ? [...shown, more(rest)].join(' · ') : shown.join(' · ')
}
