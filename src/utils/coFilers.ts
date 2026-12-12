/** The co-filers of a joint 13G, for a holding's menu (findings item 241).
 *
 *  A fund family or a parent with its subsidiaries files ONE statement; the
 *  graph draws one holding, from the filer of record, and the backend keeps
 *  the statement's other reporting persons on it (`relationship.co_filers`).
 *  They are the filing's words, not nodes: nothing to click, nothing to sum.
 *  A co-filer carries figures only where its own count is not the filer's. */
import type { CoFiler } from '../types'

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

/** One co-filer: its name, and its own figure where the filing states another
 *  than the filer's — the percentage, or the count when there is none. */
export function coFilerLabel(c: CoFiler): string {
  if (typeof c.percent === 'number') return `${c.name} (${c.percent}%)`
  if (typeof c.shares === 'number') return `${c.name} (${c.shares.toLocaleString()})`
  return c.name
}

/** The menu's line: the first names, and how many more there are (`more`
 *  words the rest — "and 3 more"). Empty for a statement filed alone. */
export function coFilersText(rows: CoFiler[], more: (count: number) => string): string {
  if (!rows.length) return ''
  const shown = rows.slice(0, CO_FILERS_SHOWN).map(coFilerLabel)
  const rest = rows.length - shown.length
  return rest > 0 ? [...shown, more(rest)].join(' · ') : shown.join(' · ')
}
