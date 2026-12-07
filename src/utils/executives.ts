import type { ExecutiveEntry, RoleRelationship } from '../types'

/** Is this seat known from Wikidata alone? The edge is Wikidata's and no other
 *  source's claim asserts it — a seat a register wrote, or one a register
 *  confirms, is not. */
export function wikidataOnly(role: RoleRelationship | null | undefined): boolean {
  if (role?.source_id !== 'wikidata') return false
  return !(role.asserted_by ?? []).some(name => !/wikidata/i.test(name))
}

/** The officers a company's panel lists (the user, 2026-12-07): once one seat
 *  comes from somewhere other than Wikidata — a Form 4, a proxy, Companies
 *  House — the seats only Wikidata knows are left out, because a register's
 *  list of who serves is the one to read and Wikidata's adds former and
 *  loosely dated holders beside it. A company only Wikidata describes keeps
 *  its whole list. Founders are not officers here: they have their own
 *  section and always stay. */
export function listedExecutives(executives: ExecutiveEntry[]): ExecutiveEntry[] {
  const officers = executives.filter(e => e.role?.role !== 'Founder')
  if (officers.every(e => wikidataOnly(e.role))) return officers
  return officers.filter(e => !wikidataOnly(e.role))
}
