// Entity types
export type EntityType = 'company' | 'brand' | 'holding' | 'government' | 'foundation' | 'fund' | 'nonprofit' | 'person' | 'voting_group'

export type OwnershipType =
  | 'full'
  | 'majority'
  | 'minority'
  | 'controlling'
  | 'partnership'
  | 'passive'
  | 'active'
  | 'unknown'

type RoleType = string

type SourceType =
  | 'news'
  | 'register'
  | 'wikipedia'
  | 'user'
  | 'scraper'

// Node types
export interface Entity {
  id: string
  name: string
  type: EntityType
  /** A 13D group node only: a voting pact (the statement names an agreement over
   *  the votes) or a joint filing of one holder with its affiliates (findings
   *  item 103). Absent on a group written before 2026-11-11: read as a pact. */
  kind?: 'voting_pact' | 'joint_filing'
  country?: string
  founded?: number          // the year the business began — Wikidata's; a register never writes it
  revenue?: number          // the newest its Wikidata item states; what stands on the page is utils/figures
  revenue_currency?: string  // ISO 4217
  revenue_as_of?: number     // the year
  employees?: number
  employees_as_of?: number
  description?: string
  wikidata_id?: string
  sec_cik?: string
  hq_country?: string
  hq_city?: string
  hq_city_latin?: string     // the register's own version in Latin letters, where `hq_city` is in another script
  hq_lat?: number
  hq_lng?: number
  countries?: string[]      // all domiciles (dual-listed companies have >1)
  hq_locations?: string[]   // all HQs as "City|CC" strings
  source_statement_ids?: string[]  // BODS statement ids that declared this entity (>1 ⇒ collapsed from several filings)
  is_nominee?: boolean      // holder of record (nominee/custodian), not a beneficial owner
  // GLEIF LEI-CDF detail fields (surfaced in the node Details section)
  legal_form?: string       // resolved ISO 20275 ELF name, e.g. "Private Limited Company"
  website?: string
  nace_code?: string          // NACE Rev. 2 node of the principal industry statement (the sector tree)
  logo_url?: string                 // official site — Wikidata P856 / SEC submissions
  registration_authority?: string  // register name, e.g. "Companies Register"
  registration_number?: string     // the entity's id at that authority
  address?: string          // human-readable registered (legal) address
  /** The register's own version in Latin letters, where `address` is in another
   *  script (GLEIF: 北京市海淀区… → "Baidu Campus, No. 10, …"); the same of `hq_address`.
   *  utils/displayAddress picks what to show first. */
  address_latin?: string
  address_normalized?: string  // the matching key of `address` (lowercased, punctuation stripped) — the same-name dedup corroborator, never shown
  hq_address?: string       // full HQ address (map pin is geocoded from this)
  hq_address_latin?: string
  hq_geo_precision?: string  // 'exact' | 'approx' — how precisely hq_lat/hq_lng was geocoded
  reg_lat?: number          // the REGISTERED office, geocoded from `address` — an offshore
  reg_lng?: number          // company's agent's door, which is not where it is run
  reg_geo_precision?: string
  jurisdiction_code?: string  // ISO 3166-2 registration, e.g. 'US-DE' — sparse; absent means "not stated"
  incorporated_on?: string  // the legal entity's registration date (YYYY-MM-DD) as the register states it; `founded` is the year the business began (Wikidata) — two facts, two fields
  dissolved_on?: string     // the day the legal entity ceased, as a source states it (Wikidata P576 at its precision, GLEIF, Companies House); the "† YEAR" mark, the Details row, what time travel hides a node after
  end_kind?: 'dissolved' | 'merged' | 'split'   // how it ended when the source says (GLEIF's end event type, item 85c): the Details label and the timeline's end row word a merger apart from a winding-up
  gleif_events?: string[]   // GLEIF's proceedings of a living company, "TYPE|STATUS|effective|recorded" (utils/legalEvents, item 85d): the Status row when Companies House has none; the timeline rows come from the backend
  company_status?: string   // Companies House's status as the register words it ("Liquidation", "Active - Proposal to Strike off")
  active?: boolean          // three-valued: false once a register says the company ceased, true when one lists it as live, absent when none has said
  /** The register's other names — alternative-language legal names, a Latin
   *  transliteration of a non-Latin one (GLEIF: 네슬레코리아 유한책임회사 → "Nestle
   *  Korea"), previous names. utils/displayName picks what to show first. */
  other_names?: string[]
  // GLEIF Level 2 *reporting exceptions* — why the company names no parent. An LEI
  // holder must report its parent or file a reason, so these say "asked and declined",
  // which is a different fact from having no parent recorded at all. Direct and
  // ultimate are separate questions with separate answers. Comma-joined when a filer
  // gives more than one reason; the `_reference` is free text, often a URL pointing at
  // the parent it would not name.
  no_direct_parent_reason?: string
  no_ultimate_parent_reason?: string
  no_direct_parent_reason_reference?: string
  no_ultimate_parent_reason_reference?: string
}

export interface Person {
  id: string
  first_name: string
  last_name: string
  full_name: string
  aliases?: string[]
  nationalities?: string[]   // ISO-2 codes; the one field (the scalar twin went on 2026-10-25)
  birth_date?: string
  death_date?: string
  birth_place?: string
  // The birthplace's country, ISO-2 (Wikidata's P17 of the place); only beside a place
  birth_country?: string
  description?: string
  wikipedia_url?: string
}

/** How surely a value was READ — not who said it (that is the source's
 *  credibility) but how much of the value is our parser's doing:
 *  - `field`: a named field of structured data (XML/JSON) — the normal case
 *    (GLEIF, PSC, Wikidata, 13F, modern 13D/G).
 *  - `table`: a cell under a header the filer wrote (most Exhibit 21 rows) —
 *    also normal.
 *  - `form`: a numbered item of a regulator's form found in its text (an old
 *    13D/G cover page: the SEC's label, the filer's figure) — normal too.
 *  - `layout`: inferred from the page's layout (an indented parent, a heading,
 *    a header carried onto the next page, a headerless table).
 *  - `prose`: items written as text lines (a subsidiary list of
 *    "Name (Jurisdiction)" paragraphs).
 *  - `narrative`: a fact picked out of running text (an 8-K's departure
 *    sentence) — the weakest.
 *  - null: unknown (manual entry, data from before the grade). */
export type ReadFrom = 'field' | 'table' | 'form' | 'layout' | 'prose' | 'narrative'

export interface Source {
  id: string
  name: string
  url?: string
  credibility_score: number
  type: SourceType
  // Per-entry provenance (for later verification, e.g. by journalists):
  source_date?: string      // date the fact was recorded/published in the source
  last_scraped_at?: string  // when we last confirmed it against the source
  filing_type?: string      // which KIND of record: "13F", "13G/A", "RR", "PSC"…
  /** How surely the record's values were read (see ReadFrom). */
  read_from?: ReadFrom | null
  /** The language model that found some of the record's values, where one did
   *  (see `OwnsRelationship.read_by_model`). */
  read_by_model?: string | null
}

// Relationship types
/** One co-filer of a joint 13G: its name, the type code(s) of its cover, and
 *  its own count and percent of class — only where they are not the holding's. */
export interface CoFiler {
  name: string
  type?: string | null
  shares?: number | null
  percent?: number | null
}

export interface OwnsRelationship {
  /** Which security this percentage is a percentage OF — from the filing's
   *  cover page. Absent on pre-2024 SEC filings and on non-SEC sources. */
  share_class?: string | null
  /** What that security is, where it is not the company's own shares: one
   *  fund of an umbrella trust, preferred shares, debt. Such a percentage is
   *  shown with its label and is in no sum (findings item 239). */
  security_kind?: 'fund_series' | 'preferred' | 'debt' | null
  /** What the holder's own quarterly list (Form 13F) says of a holding whose last
   *  report is too old to stand for today (backend findings item 283): the last day
   *  of the list's quarter, the list, and the shares it names. Without a count the
   *  list only bears the report out. `own_list_why` is the `stale_reason` the
   *  holding would have without it; `own_list_partial` a list that is known to
   *  carry only a part. */
  own_list_day?: string | null
  own_list_url?: string | null
  own_list_shares?: number | null
  own_list_percent?: number | null
  own_list_partial?: boolean | null
  own_list_why?: string | null
  /** The filing's share count and its percentage cannot both be true: the
   *  company's own share count contradicts them by orders of magnitude
   *  (findings item 289). Both are shown as filed, the row is dimmed with a
   *  hint, and the holding is in no sum. */
  count_contradicts_percent?: boolean | null
  /** The filing states `stake_percent` as a CEILING — "Less than 5%" on a
   *  closing 13G/A (findings item 291). Shown "< 5%" and in no sum; read it
   *  through `isUpperBound` (utils/stakeView), which knows when the number
   *  on show is the filed one. */
  stake_is_upper_bound?: boolean | null
  /** Which kind of record states the holding: "13G/A", "Form 4", "13F", "RR"… */
  filing_type?: string | null
  /** When the record behind this edge was filed/published by its source. */
  source_date?: string | null
  /** The counts behind the percentage: a stake is `shares / shares_outstanding`.
   *  Kept because a count is what the filing states, while a percentage is a
   *  division against a denominator that moves — Bevco's went stale when AB
   *  InBev issued more shares, though its holding never changed. */
  shares?: number | null
  shares_outstanding?: number | null
  /** The filing date `shares_outstanding` comes from, when it is NEWER than this
   *  holding's own filing — the backend re-divided an old count by the issuer's
   *  latest total (Bevco: its 2020 count of AB InBev's 2026 total). */
  denominator_date?: string | null
  /** The day the filing states its numbers as of (13D/G "date of event") — not
   *  the day it was filed (`source_date`), which can be weeks later. */
  event_date?: string | null
  /** The count behind `voting_power_pct`. Belongs to the GROUP and is repeated
   *  by every member — display it, never sum it. */
  voting_shares?: number | null
  /** The other reporting persons of a joint 13G — a fund family, a parent
   *  with its subsidiaries — on the ONE holding the graph draws from the filer
   *  of record (utils/coFilers). The filing's words, not nodes. */
  co_filers?: CoFiler[] | null
  /** What the filer of a joint 13G states for itself, where the report's figure
   *  is another party's or its total: ICONIQ Strategic Partners III reports 9.4 %
   *  of Procore for 24 parties and 0.7 % of its own (backend findings item 385).
   *  Empty where nobody could read its line; absent where the figure is its own. */
  own_line?: Pick<CoFiler, 'shares' | 'percent'> | null
  /** Set by the backend staleness pass: a community-tier assertion nothing has
   *  re-confirmed for months. Wikidata has no retirement signal — a deleted
   *  statement just stops being seen — so age is the only evidence, and it is
   *  weak evidence, which is why this dims the row rather than removing it. */
  stale?: boolean | null
  /** Why it is dimmed and since when — the evidence behind `stale`, which the
   *  timeline turns into a dated "no longer confirmed" entry: `13f_not_confirmed`
   *  (the holder's 13F for the quarter ending `stale_since` no longer lists it),
   *  `ex21_not_listed` (the newer subsidiary list dated `stale_since`, linked in
   *  `stale_source_url`, no longer names it), `unconfirmed` (no source has
   *  confirmed it since `stale_since`), `lei_lapsed` (the GLEIF record lapsed;
   *  last updated `stale_since`), `not_restated` (the holder's last Schedule
   *  13D/G, filed `stale_since`, is older than the form's restatement window),
   *  `table_outdated` (the company's last ownership table that names the
   *  holder, filed `stale_since`, is older than 18 months).
   *  Edges marked before these existed carry none. */
  stale_since?: string | null
  stale_reason?: string | null
  stale_source_url?: string | null
  /** Companies below the owned company at any level, counted once each —
   *  stamped at read time from the tree walk, so the flat list and the tree
   *  agree. A lower bound when the profile's `descendants_truncated` is set. */
  descendants?: number | null
  /** GLEIF RR: 'direct' = the immediate parent, 'indirect' = the ultimate parent
   *  (a shortcut edge duplicating a path the graph already contains). Absent on
   *  Wikidata and SEC edges, which never state the distinction. */
  direct_or_indirect?: 'direct' | 'indirect' | null
  /** Set by the backend maintenance pass: this indirect edge is redundant because
   *  a pure-direct chain already reaches the same company, so the graph can omit
   *  it. Absent means unproven — always drawn. */
  shortcut?: boolean | null
  stake_percent?: number | null
  voting_power_pct?: number | null
  /** What a 13D filing group's statement reports (or one party's to a voting
   *  agreement, which repeats the bloc's): a percentage of ONE share class —
   *  no stake, and no share of the votes where the company has several
   *  classes. See utils/stakeView.classPart. */
  bloc_percent?: number | null
  /** What the 13D/G statement itself says, beside a `stake_percent` (a filing
   *  group: a `bloc_percent`) that is its share count over a NEWER total of the
   *  class, the one of `denominator_date`. See utils/stakeView.asStated. */
  filed_stake_percent?: number | null
  ownership_type?: OwnershipType | null
  /** The holding as a share of the WHOLE company, where the company has
   *  several classes of shares — the holder's count over every ordinary share
   *  (`company_shares`, counted on `company_as_of`). Beside `stake_percent`,
   *  which stays the filed percentage of one class. */
  company_percent?: number | null
  company_shares?: number | null
  company_as_of?: string | null
  /** The two readings the server gives every holding (app/stake_views.py):
   *  what the holder owns of the company and what it controls of the vote,
   *  each with what it stands on and the ownership type it makes. */
  views?: { ownership: StakeReading; voting: StakeReading }
  /** Set by the client once it has applied a reading (utils/stakeView.ts):
   *  `stake_percent` and `ownership_type` above are then THAT reading's.
   *  `filed_*` keep what the source stated, `other_*` the other reading. */
  stake_view?: 'ownership' | 'voting'
  stake_basis?: string | null
  /** The held shares of the reading (`StakeReading.held`). */
  held?: HeldShares | null
  /** What an estimate across a share merger stands on (`StakeReading.merger`),
   *  where `stake_percent` IS the estimate. */
  merger?: MergerEstimate | null
  /** The share class `stake_percent` is of (`StakeReading.of_class`). */
  of_class?: { name: string | null } | null
  /** `stake_percent` is the least the holder has (`StakeReading.partial`). */
  partial?: boolean | null
  /** What the holder has of each of the company's classes (`StakeReading.classes`). */
  classes?: ClassHeld[] | null
  /** The day `stake_percent` is of, where it is not the report's: that of the
   *  holder's own quarterly list, whose count then stands in `shares`. What the
   *  report had said stands in `reported`. */
  listed_day?: string | null
  reported?: Pick<OwnsRelationship, 'stake_percent' | 'stake_is_upper_bound' | 'shares' | 'shares_outstanding' | 'denominator_date'> | null
  filed_percent?: number | null
  filed_type?: OwnershipType | null
  other_percent?: number | null
  /** `other_percent` is the least the holder has, as `partial` says of `stake_percent` */
  other_partial?: boolean | null
  other_basis?: string | null
  since?: string | null
  until?: string | null
  /** How `since` is known when the source does not state the start. Every value
   *  but "newly_listed" is a LOWER bound — "first_listed" (oldest Exhibit 21),
   *  "amendment" (a 13D/G amendment), "register_start" (UK PSC, 2016-04-06) —
   *  see utils/asOf.isLowerBound. */
  since_basis?: string | null
  /** "withdrawn": the register record vanished (a correction), not a cessation. */
  until_reason?: string | null
  value_usd?: number
  source_id?: string
  credibility_score?: number
  source_url?: string | null   // deep link to the record that asserted it
  /** How many distinct sources assert this relationship (from the claims table),
   *  and their names. 0 + [] means "no claim rows" — edges older than claims —
   *  which is different from unknown, so the backend always sends both. */
  corroborations?: number
  asserted_by?: string[]
  /** How surely the parser read this relationship off its filing (see
   *  ReadFrom): field/table are the normal case, layout/prose get a hint. */
  read_from?: ReadFrom | null
  /** The language model that found this row in the issuer's ownership table,
   *  where our own reader had it differently or not at all. It only points at
   *  cells: the figures are the table's, taken from it and checked by code. */
  read_by_model?: string | null
  /** The pair has stake history: a source changed its number for a holding at
   *  or above 5 % at least once. The row offers the series
   *  (`getStakeHistory`); absent means the edge's number is the only one. */
  stake_history?: boolean
  /** Time travel only: the stake shown is the one the source stated on this
   *  day, read off the history, not the edge's current number. */
  stake_as_of?: string | null
  /** These shares are counted in ANOTHER owner's stake of the same company:
   *  `counted_in` is that owner's id. Read by a language model off a filing
   *  and checked by code against it — `counted_in_read_from` says which kind
   *  ('table': the footnotes of the issuer's own ownership table; 'statement':
   *  the holders' own filings), `counted_in_basis` whether the filing says so
   *  ('stated') or it follows from what it says ('inferred'),
   *  `counted_in_quote` the filing's words, `counted_in_via` the holders in
   *  between that have no node, `counted_in_source_url` the filing. The stake
   *  stays as filed; whether the TOTAL leaves it out is the backend's call
   *  (`OwnershipSummary.counted_in`), never derived from these fields. */
  counted_in?: string | null
  counted_in_extent?: 'full' | 'same_block' | null
  counted_in_basis?: 'stated' | 'inferred' | null
  counted_in_quote?: string | null
  counted_in_via?: string | null
  counted_in_model?: string | null
  counted_in_source_url?: string | null
  counted_in_read_from?: 'table' | 'statement' | null
}

/** One kept stake statement of a holding (`/relationships/stake-history`):
 *  what a source said the stake was, as of when, and what it said before.
 *  `previous_percent` null marks the first kept statement. */
/** One level of the NACE Rev. 2 sector tree, section first; labels per language
 *  where the bundle has them (EN and DE — Eurostat publishes those). */
export interface IndustryLevel {
  level: number
  code: string
  label: Record<string, string>
}

/** What one source said about a company's activity, in the source's own scheme. */
export interface IndustryStatement {
  scheme: string                   // 'us-sic' | 'uk-sic'
  scheme_name?: string | null      // "US SIC (SEC EDGAR)", "UK SIC 2007"
  code: string
  label?: string | null            // the source's own title for the code
  position?: number | null         // a UK company files up to four; 1 is the principal activity
  nace_code?: string | null
  tree?: IndustryLevel[]           // its own path down the NACE tree (the panel merges every statement's)
  source_id?: string | null
  source_name?: string | null
  source_url?: string | null
  source_date?: string | null
}

/** The company's sector: the NACE tree the panel draws and the statements behind it. */
export interface Industry {
  nace_code: string | null
  tree: IndustryLevel[]
  statements: IndustryStatement[]
}

export interface StakeHistoryRow {
  from_id: string
  to_id: string
  source_id?: string | null
  source_name?: string | null
  stake_percent: number | null
  previous_percent: number | null
  as_of: string | null
  filing_type?: string | null
  source_url?: string | null
  recorded_at?: string | null
  /** A 13D/G stake recalculated against a newer total of the class — a number
   *  the holder did not file; the same statement's filed percent is the row
   *  before it. With the total it was divided by, and the class. */
  restated?: boolean | null
  /** The statement gave this percent as a ceiling, "Less than 5%" (item 291). */
  stake_is_upper_bound?: boolean | null
  shares_outstanding?: number | null
  share_class?: string | null
  /** The class the percentage is of, in short ("Class B"): where the holding's rows are of several. */
  of_class?: string | null
}

export interface RoleRelationship {
  role: RoleType
  /** When the record behind this role was filed/published by its source. */
  source_date?: string | null
  /** The staleness mark, as on OWNS — a community-tier assertion nothing has
   *  confirmed for months. Backends may not set it on roles yet; the panel
   *  honours it if they do. */
  stale?: boolean | null
  since?: string | null
  until?: string | null
  since_basis?: string | null
  source_id?: string
  credibility_score?: number
  source_url?: string | null   // deep link to the record that asserted it
  /** Why the seat ended when no source said so: `death` — the holder died, and
   *  the graph closes a seat no later than its holder's death (2026-10-25). */
  until_reason?: string | null
  /** The record that stated the end, when it is not the one that drew the seat
   *  (an 8-K after a Form 4), or the person's Wikidata item for a death. */
  until_source_url?: string | null
  /** The language model that read this end out of the company's announcement,
   *  where our own reader had it differently or not at all. How the seat itself
   *  was read is `read_from`. */
  until_read_by_model?: string | null
  /** How many distinct sources assert this relationship (from the claims table),
   *  and their names. 0 + [] means "no claim rows" — edges older than claims —
   *  which is different from unknown, so the backend always sends both. */
  corroborations?: number
  asserted_by?: string[]
  /** How surely the parser read this role off its filing (see ReadFrom). */
  read_from?: ReadFrom | null
}

// API response types
export interface SearchResult {
  node: Entity | Person
  score: number
  type: 'Entity' | 'Person'
}

/** One reading of a holding. `basis`: `company` (the share of the whole
 *  company) or `filed` for ownership; `stated` (a source states the voting
 *  power) or `ownership` (one share class: one share, one vote) for voting;
 *  null with no number. */
interface StakeReading {
  pct: number | null
  /** … and `listed`: the shares on the holder's own quarterly list over the whole
   *  company's, where its last report is too old (`OwnsRelationship.own_list_day`). */
  basis: string | null
  type: OwnershipType | null
  /** Of a 13D/G's count, the shares the holder HOLDS — without the warrants,
   *  options and notes its filed percentage counts as well (findings item 253).
   *  `pct` above stays the filed figure; the sum of the reading takes these.
   *  `pct` here is null for a part too small for one. In the voting reading
   *  where that figure stands for the votes (`basis: 'ownership'`). */
  held?: HeldShares | null
  /** `pct` above is an ESTIMATE for a holder of both companies of a share
   *  merger whose statement is from before the closing (findings item 309) —
   *  this is what it stands on. `basis: 'merger'` in the ownership reading,
   *  `'ownership'` in the voting one where the estimate stands for the votes. */
  merger?: MergerEstimate | null
  /** `pct` is of one of the company's share classes and nobody can say of what
   *  part of the company (findings item 330): which one — "Class B", "Series A"
   *  — or null for "one of them". Only in the ownership reading. */
  of_class?: { name: string | null } | null
  /** At least `pct`: nobody says how much the holder has of the company's other
   *  class of shares (backend findings item 474), or its list is known to leave
   *  out a part of what it reports. */
  partial?: boolean
  /** The company's classes the holder has shares of, where another source than its
   *  statement names a second one: first the class the statement is about. Only in
   *  the ownership reading. */
  classes?: ClassHeld[]
}

/** What a holder has of one class of shares. The first row of a list is the class
 *  its statement is about; the others say where they come from: its own quarterly
 *  list of `day`, or another statement of its own (`form`, "13D/A"). `counted`:
 *  the statement's count has these shares too. */
export interface ClassHeld {
  name: string | null
  pct: number | null
  shares: number | null
  day?: string | null
  url?: string | null
  form?: string
  counted?: boolean
}

/** The parts of an estimate across a share merger: the percentage recalculated
 *  from the holder's statement, and what it held of the target before the
 *  merger closed on `day` (its statement about the target: `source_url`). */
export interface MergerEstimate {
  recalculated: number | null
  target_pct: number | null
  target_name: string | null
  day: string | null
  source_url: string | null
}

export interface HeldShares {
  pct: number | null
  shares: number
  /** Where the holder's own quarterly list says it, not its statement: the last
   *  day of the list's quarter, and the list (backend findings item 252). */
  day?: string | null
  url?: string | null
}

export interface OwnerEntry {
  owner: Entity | Person
  relationship: OwnsRelationship
}

export interface SubsidiaryEntry {
  entity: Entity
  relationship: OwnsRelationship
}

export interface ExecutiveEntry {
  person: Person
  role: RoleRelationship
}

/** True section sizes, independent of the per-section row limit. */
interface ProfileCounts {
  owners?: number | null
  subsidiaries?: number | null
  executives?: number | null
  dual_listed?: number | null
  succeeded_by?: number | null
  replaces?: number | null
}

export interface FullProfile {
  /** The walk behind each subsidiary's `descendants` hit its cap: every figure is a lower bound. */
  descendants_truncated?: boolean
  entity: Entity
  /** The sector tree and the statements behind it; null when no source said. */
  industry?: Industry | null
  counts?: ProfileCounts
  owners: OwnerEntry[]
  subsidiaries: SubsidiaryEntry[]
  executives: ExecutiveEntry[]
  dual_listed?: Entity[]              // paired legal entities of a dual-listed company
  succeeded_by?: SuccessionEntry[]    // entities this one was replaced by (Twitter → X Corp.)
  replaces?: SuccessionEntry[]        // entities this one replaced (its predecessors)
  ownership?: OwnershipSummary        // computed free-float residual + data-quality flag
  cross_holdings?: Entity[]           // entities in a reciprocal (circular) ownership with this one
  /** Parties to a filing group. Only present on a voting_group entity. */
  group_members?: GroupParty[]
  /** The parties a newer statement of the group no longer names, the last to
   *  leave first (findings item 339). Only on a voting_group entity. */
  former_members?: GroupParty[]
  /** The filing groups this entity is a party to — the mirror of the above,
   *  present on a member's profile so the graph can draw the bloc it votes in. */
  voting_groups?: VotingGroupEntry[]
  /** The company's registered office and the OTHER companies registered at
   *  it — the letterbox view; null when it states no registered office. */
  registered_address?: RegisteredAddress | null
}

/** Companies behind one registered-office door, read from the matching key
 *  every register importer stores (backend app/registered_address.py).
 *  `count` is the true number; `entities` a page of them by name. */
export interface RegisteredAddress {
  key: string
  address?: string | null
  count: number
  entities: Entity[]
  offset?: number
}

// Derived (not sourced) ownership breakdown, computed on read from the owners.
interface OwnershipSummary {
  disclosed_pct?: number | null   // sum of disclosed stakes
  free_float_pct?: number | null  // 100 − disclosed, when every owner's stake is known
  unknown_owners?: number         // owners with an unknown %
  /** The holders the reading's sum counts with the shares they hold rather
   *  than their filed percentage (`StakeReading.held`). */
  held_owners?: number
  /** Holders whose figure may count shares still to be issued, and nobody says
   *  how many: a sum of over 100 % can come from there. */
  unissued_owners?: number
  /** Holders who have at least what is shown (`StakeReading.partial`). */
  partial_owners?: number
  /** The holders the reading's sum counts with an estimate across a share
   *  merger (`StakeReading.merger`). */
  merger_owners?: number
  /** Holders of another security than the company's shares
   *  (`OwnsRelationship.security_kind`): listed, in no figure here. */
  other_security_owners?: number
  /** Holders whose filing states only a ceiling, "less than 5 %"
   *  (`OwnsRelationship.stake_is_upper_bound`): listed, in no figure here. */
  upper_bound_owners?: number
  /** Holders whose filing states a share count and a percentage that cannot
   *  both be true (`OwnsRelationship.count_contradicts_percent`): listed, in
   *  no figure here. */
  contradicted_owners?: number
  exceeds_100?: boolean           // disclosed stakes sum past 100% (overlapping sources/dates)
  /** The sum that passed 100 % — the total, or with several securities one
   *  security's (findings item 110) — and that security (null for the total). */
  exceeds_pct?: number | null
  exceeds_class?: string | null
  /** The filings name more than one security, so their percentages measure
   *  different wholes and no single total is meaningful. `disclosed_pct` is
   *  null when this is set; `by_class` carries the per-security totals. */
  multi_class?: boolean
  /** Every percentage is of the same one of the company's several share
   *  classes (`StakeReading.of_class`): what is left is left of that class,
   *  so there is no total and no free float. */
  one_class?: boolean
  by_class?: ShareClassTotal[]
  /** The owners the sums leave out because their shares are counted in
   *  another listed owner's stake, each with that owner (ids). They are still
   *  in the list with their own percent — this is why the total is lower. */
  counted_in?: { owner: string; in: string }[]
  /** The same summary of each reading (app/stake_views.py). The fields above
   *  are the filed sum as the server sends them; the client replaces them by
   *  the chosen reading's (utils/stakeView.ts) and keeps the filed ones here. */
  views?: { ownership: OwnershipSummary; voting: OwnershipSummary }
  filed?: OwnershipSummary
  stake_view?: 'ownership' | 'voting'
}

/** Disclosed ownership of ONE security. A 13D/G percentage is always a percent
 *  of a class, so a company with several classes has several denominators. */
interface ShareClassTotal {
  share_class?: string | null     // null = the filing did not name one
  disclosed_pct: number
  owners: number
}

/** A party to a filing group. They join by RELATED_TO, not OWNS — membership is
 *  not ownership — so they arrive in their own list rather than among owners. */
export interface GroupParty {
  /** Either shape — a member may be a company or a human being, and the filing
   *  says which via `kind`. Not `Entity & Partial<Person>`: that demands a
   *  `name` and a `type`, which a Person has neither of. */
  party: Partial<Entity> & Partial<Person> & { id: string }
  kind: 'entity' | 'person'
  /** The period of the membership, from the filing days of the group's
   *  statements (findings item 339): `since` the oldest one naming the party —
   *  a lower bound unless `since_basis` is `newly_listed` (an older statement
   *  does not name it: it joined) — and `until` the first one that no longer
   *  does. */
  membership?: { since?: string | null; since_basis?: string | null
                 until?: string | null; source_date?: string | null }
}

// A succession neighbour (predecessor/successor) plus when it took effect.
interface SuccessionEntry extends Entity {
  since?: string   // succession date (Wikidata P585), e.g. "2023-04-00"
}

interface PositionEntry {
  entity: Entity
  role: RoleRelationship
}

export interface HoldingEntry {
  entity: Entity
  relationship: OwnsRelationship
}

export interface PersonProfile {
  person: Person
  positions: PositionEntry[]   // HAS_ROLE → entity (CEO, Founder, Chairman, ...)
  holdings: HoldingEntry[]     // OWNS → entity
  /** Filing groups this person is a party to. A bloc's members are as often
   *  people as companies — AB InBev's includes Lemann, Sicupira and Telles. */
  voting_groups?: VotingGroupEntry[]
  /** Which records this person was made of and how sure each merge is, and who
   *  else carries the name and birth month. Absent from an older backend. */
  identity?: PersonIdentity | null
}

/** How sure a merge of two person records is — weakest to strongest: `likely`
 *  (name and birth month under an uncommon name, or name and company),
 *  `strong` (a birth date to the day, or the month beside a second fact, or a
 *  filing that names the person at both companies),
 *  `confirmed` (an editor merged them), `proof` (the source's own number). */
export type MergeTier = 'likely' | 'strong' | 'confirmed' | 'proof'

interface PersonMergeEntry {
  name: string | null
  at: string | null
  /** The evidence, as a code the client words (`identity.basis.*`). */
  basis: string
  tier: MergeTier
  /** The filing that shows the two records to be one person, where one does
   *  (basis `filing`); an older backend sends none. */
  evidence_url?: string | null
}

/** Another person of the same name and birth month that was NOT merged. */
export interface PersonNamesake {
  id: string
  full_name: string
  birth_date: string | null
  companies: string[]
}

export interface PersonIdentity {
  /** `tier` is the weakest of the entries' — null when nothing was merged. */
  merged: { count: number; tier: MergeTier | null; entries: PersonMergeEntry[] }
  /** null for a person without a birth month. */
  namesakes: { count: number; entries: PersonNamesake[] } | null
}

/** A filing group a node is a party to, and what the group's bloc controls:
 *  the company with the group's edge (voting power, no stake — the members
 *  hold the shares). `holds` lets the graph draw the line on from the group,
 *  which the member's own profile could not before 2026-10-26. */
export interface VotingGroupEntry {
  group: Entity
  holds?: { entity: Entity; relationship: OwnsRelationship }[]
}

export interface HistoryEntry {
  owner?: Entity | Person
  entity?: Entity
  person?: Person
  relationship: OwnsRelationship | RoleRelationship
  active?: boolean
  type?: string
}

// Graph element types (Cytoscape)
type NodeType = 'entity' | 'person'

export interface NodeData {
  id: string
  label: string
  nodeType: NodeType
  entitySubtype?: EntityType | null
  raw: Entity | Person
  importance?: number   // voting_power_pct or stake_percent — drives node size and arc radius
}

export interface EdgeData {
  id: string
  source: string
  target: string
  label: string
  edgeType: 'owns' | 'role' | 'votes' | 'member'
  edgeDir?: 'in' | 'out'
  ownershipType?: OwnershipType | string | null
  votingPowerPct?: number | null
  /** The reading `stakePct` is in, and the other reading's percentage — the
   *  line's label adds it (utils/lineLabels `withOtherReading`). */
  stakeView?: 'ownership' | 'voting' | null
  otherPct?: number | null
  otherPartial?: boolean | null
  stakePct?: number | null
  /** the share class `stakePct` is of (`StakeReading.of_class`), on the line's tooltip */
  ofClass?: { name: string | null } | null
  /** `stakePct` is the least the holder has (`StakeReading.partial`), there too */
  partial?: boolean | null
  /** how many others the percentage is reported for (`othersInReport`), there too */
  others?: number | null
  /** Counts behind the stake, carried so the filter can compute an effective
   *  percentage for a below-floor null stake. Not displayed. */
  shares?: number | null
  sharesOutstanding?: number | null
  /** The security the count is of and the kind of filing it is from: a
   *  count-only insider holding is judged by a neighbour's share total
   *  (GraphStakeFilter.borrowedTotal). Not displayed. */
  shareClass?: string | null
  filingType?: string | null
  /** 'indirect' here means an ultimate-parent link that survived the shortcut
   *  filter because nothing else reaches that company — drawn dashed, since it is
   *  still not a direct holding. */
  directOrIndirect?: string | null  /** The relationship's dates, for the as-of view (utils/asOf). */
  since?: string | null
  sinceBasis?: string | null
  until?: string | null
  sourceDate?: string | null
  /** the staleness mark of the relationship (see utils/asOf.edgePresence) */
  stale?: boolean | null
  /** the day the evidence behind the mark is dated (OwnsRelationship.stale_since) */
  staleSince?: string | null
  /** why it carries the mark: an earlier report can be left out (utils/staleReason) */
  staleReason?: string | null
  /** companies below the target at any level (OwnsRelationship.descendants), on the line's label */
  descendants?: number | null
}

export type GraphElement =
  | { data: NodeData }
  | { data: EdgeData }

// Auth types
export interface AuthUser {
  id: string
  email: string
  role: 'admin' | 'moderator' | 'contributor' | 'viewer'
  email_verified?: boolean
}

// Result of POST /scraper/ensure (on-demand enrichment).
export interface EnsureResult {
  scraped: boolean
  reason: string          // absent | never_on_demand | stale | deepen | forced | fresh | disabled | in_progress | busy | cooldown | recently_missed
  /** What was found. A name can be a company or a person, and searching a
   *  person's name used to produce a company node for them. */
  kind?: 'entity' | 'person'
  entity_id: string | null
  person_id?: string | null
  depth_reached: number
  sources_run: string[]
  /** What each instant source wrote, by catalogue name (zero kept — "ran and
   *  found nothing" is an answer). Absent from older backends. */
  source_totals?: Record<string, number>
  profile: FullProfile | PersonProfile | null
}

/** Narrow an ensure result to the person case — `kind` decides, and the profile
 *  shape follows from it. */
export function isPersonResult(
  r: EnsureResult,
): r is EnsureResult & { person_id: string; profile: PersonProfile } {
  return r.kind === 'person' && !!r.person_id && !!r.profile
}

// Scraper types
export interface ScraperSource {
  name: string
  description: string
  enabled: boolean
  /** "instant" = queried per company on demand; "bulk" = whole-dataset import. */
  kind?: 'instant' | 'bulk'
  label?: string          // display name, e.g. "SEC EDGAR"
  url?: string | null     // the source's own site
  /** 0-100 tie-breaker used to rank conflicting claims (see backend app/claims.py). */
  credibility?: number | null
  /** Band the credibility belongs to — what the UI shows alongside the number. */
  quality?: 'statutory' | 'official' | 'aggregated' | 'community' | null
  /** Short jurisdiction tag ("Global", "US", "GB", …) for the coverage page. */
  region?: string | null
  /** One sentence: what this source is authoritative for. */
  coverage?: string | null
  /** 'full' draws edges; 'claims_only' records claims/enrichment only. */
  data_mode?: 'full' | 'claims_only' | null
}

export interface ScraperStatus {
  enabled: boolean
  wikidata_enabled?: boolean
  sec_edgar_enabled: boolean
  open_corporates_enabled: boolean
  geocoding_enabled?: boolean
  autodedup_enabled?: boolean
}

interface DuplicateMember {
  id: string
  full_name: string
  wikidata_id?: string | null
  connected?: number
}

export interface DuplicateGroup {
  confidence: 'high' | 'medium' | 'low'
  likely_distinct?: boolean
  reason: string
  suggested_keep_id: string
  members: DuplicateMember[]
}

export interface DuplicateScan {
  count: number
  groups: DuplicateGroup[]
}

export interface DedupResult {
  applied: boolean
  merged_count: number
  review_count: number
  merged: Array<{ keep_id: string; keep_name: string; merged: string[] }>
  needs_review: DuplicateGroup[]
}

export interface KeptSeparatePair {
  a_id: string
  a_name: string
  b_id: string
  b_name: string
  at?: string | null
}

export interface KeptSeparateList {
  count: number
  pairs: KeptSeparatePair[]
}

export interface MergeLogEntry {
  id: string
  keep_id: string
  keep_name: string
  dup_name: string
  at?: string | null
  count?: number
}

/** One merge a person is made of, as the server shows it before a removal. */
interface StandingMerge {
  snapshot_id: string
  keep_id: string
  keep_name: string | null
  dup_id: string
  dup_name: string | null
  at: string | null
  reason: string | null
  /** Per field named in the request: whose value it was. */
  fields: Record<string, 'kept' | 'duplicate' | 'both' | null>
  /** Who brought the seat or holding being suppressed into the merge. */
  link?: 'kept' | 'duplicate' | 'both' | null
}

/** The 409 a removal on a merged person gets: is the merge wrong, or the value? */
export interface MergedPersonQuestion {
  code: 'merged_person'
  message: string
  fields: string[]
  merges: StandingMerge[]
}

/** What an undo of a person merge did. */
export interface MergeUndoReport {
  snapshot_id: string
  kept_id: string
  restored_id: string
  written_since: string[]
  held_back: string[]
  not_restored: string[]
}

export interface MergeLogList {
  count: number
  entries: MergeLogEntry[]
}

export interface FederationStatus {
  enabled: boolean
  entities: number
  persons: number
  ownerships: number
}

export interface FederationPeer {
  id: string
  name: string
  base_url: string
  credibility_score?: number
  enabled?: boolean
  has_token?: boolean
  has_public_key?: boolean
  created_at?: string
}

export interface FederationPublicKey {
  signing_enabled: boolean
  algorithm?: string
  public_key?: string
  key_id?: string
}

export interface PeerPullResult {
  peer: string
  verified: boolean
  imported: { entities: number; persons: number; ownerships: number; skipped: number }
  deduplication: { merged_count: number; review_count: number }
}

export interface ScrapeResult {
  status: string
  query?: string
  company?: string
  total: number
  scraped: Array<{ name: string; type: string }>
}

export interface SourceHealthEntry {
  name: string
  label: string
  kind?: 'instant' | 'bulk' | null
  quality?: string | null
  enabled?: boolean | null
  last_run_at?: string | null
  last_status?: 'ok' | 'failed' | 'running' | 'stale' | string | null
  last_total?: number | null
  last_ok_at?: string | null
  failure_streak: number
  runs_24h: number
  last_error?: string           // present only for contributor+
}

export interface DatasetHealth {
  name: string
  label: string
  scope?: 'full' | 'subset' | string | null
  loaded_at?: string | null
  last_publish_date?: string | null
  snapshot_date?: string | null
  record_count?: number | null
  behind_days?: number | null
}

export interface WeeklyReport {
  week: string
  label: string
  from: string
  to: string
  generated_at: string
  searches: {
    total: number; distinct_queries: number; zero_results: number; selected: number
    top: { query: string; country: string | null; searches: number; zero_results: number }[]
    usage: Record<string, number>
  }
  scrapes: {
    runs: number
    by_source: Record<string, Record<string, number>>
    records_written: number
    first_scrapes: { entity_id: string; target: string; records: number; name: string }[]
    refreshed: { entity_id: string; target: string; records: number; name: string }[]
    failures: { source: string; target: string; error: string }[]
    sec_enrichments: Record<string, { target: string; total: number }[]>
  }
  imports: Record<string, { runs: number; ok: number; failed: number; skipped: number; records: number }>
  graph: {
    /** Owners with more than `large_group_threshold` direct subsidiaries — the
     *  groups the profile cap cuts, and the ones to look at for a split. */
    large_groups?: { id: string | null; name: string | null; subsidiaries: number }[]
    large_group_threshold?: number
    totals: Record<string, number>
    new_relationships: Record<string, number>
    since: string | null
    delta: Record<string, number> | null
  }
}

export interface ScraperHealth {
  sources: SourceHealthEntry[]
  datasets: DatasetHealth[]
  import_lock: { held: boolean; holder?: string; age_seconds?: number; stale?: boolean }
}

export interface ScrapeRun {
  id: string
  source: string
  target: string
  /** `skipped` = the run correctly did nothing (already ingested, no filing) */
  status: 'running' | 'ok' | 'failed' | 'skipped'
  started_at: string
  finished_at?: string | null
  total: number
  error?: string
  stale?: boolean
}

// Country map types
export interface CountryEntityGroup {
  /** null is the "not recorded" group — companies with no country for the
   *  selected basis. They are counted rather than dropped, so the totals on the
   *  map add up; MapView skips them since they cannot be placed. */
  country: string | null
  count: number
  entities?: Entity[]  // loaded lazily when a country is selected
}

export interface ContextCountry {
  country: string        // alpha-2 or full name
  role: 'primary' | 'subsidiary'
  lat?: number           // coordinates for the SELECTED basis (hq_* or reg_*)
  lng?: number
  label: string          // entity name for tooltip
  city?: string          // hq_city, as the viewer reads it — shown in the location detail popup (HQ basis only)
  hqAddress?: string     // the address the pin actually stands on, for the selected basis
  hqAddressLatin?: string
  legalAddress?: string  // registered/legal address (shown as info when it differs)
  legalAddressLatin?: string
  basis?: 'jurisdiction' | 'hq'   // which place this pin is, so it can be styled and labelled
  precise?: boolean      // geo precision 'exact' → pin vs approximate circle
  /** Every company this marker stands for: there is one marker per role and
   *  country, so forty Cayman subsidiaries share one — the row of any of them
   *  in the map panel is about this marker (MapView's `focusedId`). */
  ids?: string[]
}

// ── Verification flags (report a wrong node/edge) ───────────────────────────
export type FlagTargetKind = 'owns' | 'role' | 'entity' | 'person'
export type FlagCategory =
  | 'wrong-owner'
  | 'wrong-percent'
  | 'wrong-role'
  | 'not-real'
  | 'outdated'
  | 'duplicate'
  | 'other'

export interface FlagCreatePayload {
  target_kind: FlagTargetKind
  category: FlagCategory
  note?: string
  node_id?: string
  from_id?: string
  to_id?: string
  role?: string
}

export interface FlagSummary { open: number }
export interface FlagCreateResult { id: string; status: 'open' | 'duplicate' }

type FlagStatus = 'open' | 'reviewing' | 'resolved' | 'rejected'

export interface Flag {
  id: string
  target_kind: FlagTargetKind
  category: FlagCategory
  note: string
  status: FlagStatus
  reporter_kind: 'user' | 'anon'
  from_id: string
  to_id: string
  role: string
  node_id: string
  created_at: string
  updated_at: string
}

export interface Suppression {
  id: string
  target_kind: FlagTargetKind
  from_id: string
  to_id: string
  role: string
  flag_id: string
  created_at: string
}

export interface Pin {
  id: string
  from_id: string
  to_id: string
  stake_percent: number | null
  ownership_type: string | null
  flag_id: string
  created_at: string
}

// A collapsed queue row: many reports of the same target+category as one entry.
export interface FlagGroup {
  target_kind: FlagTargetKind
  from_id: string
  to_id: string
  role: string
  node_id: string
  category: FlagCategory
  count: number
  flag_ids: string[]
  note: string
  created_at: string
}

/** Every company below one, all levels (GET /relationships/subsidiary-tree). */
export interface SubsidiaryTree {
  root_id: string
  /** Breadth-first; each company once, with the ONE parent a list indents it under. */
  nodes: { entity: Entity; parent_id: string; depth: number }[]
  /** Every holding between the tree's companies — co-holders included. */
  edges: { from_id: string; to_id: string; depth: number; relationship: OwnsRelationship }[]
  truncated: boolean
  /** The whole tree's size, counted on past the node cap; null if even the count gave up. */
  total?: number | null
}
