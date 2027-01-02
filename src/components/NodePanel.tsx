import { createContext, useState, useContext, useEffect, useMemo, useRef, useCallback } from 'react'
import { safeHref } from '../utils/safeHref'
import { isEarlierReport, staleReasonKey } from '../utils/staleReason'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { FiMoreVertical, FiShare2, FiMapPin, FiCalendar, FiBarChart2, FiUsers, FiExternalLink, FiList, FiClock, FiDownload, FiChevronRight, FiChevronDown, FiFlag, FiTag, FiBriefcase, FiHash, FiGlobe, FiSearch, FiBookOpen, FiTrendingUp, FiActivity } from 'react-icons/fi'
import { getFullProfile, getEntitySources, getPersonProfile, getPersonSources, getSubsidiaryTree, getStakeHistory, type MediaImage } from '../services/api'
import ImageCredit, { useMediaImage } from './ImageCredit'
import ImageZoom from './ImageZoom'
import { countryName } from '../utils/isoCountries'
import { ageFrom } from '../utils/age'
import { isSubdivision, subdivisionName } from '../utils/isoSubdivisions'
import { colorFor, typeLabelKey } from '../utils/entityColors'
import CorroborationBadge from './CorroborationBadge'
import ReadingBadge from './ReadingBadge'
import OwnershipBadge from './OwnershipBadge'
import TimelinePanel  from './TimelinePanel'
import NodeFlags      from './NodeFlags'
import PersonTimeline, { hasDatedRows } from './PersonTimeline'
import PersonIdentitySection from './PersonIdentity'
import ActionMenu, { type MenuDetail } from './ActionMenu'
import AddressText    from './AddressText'
import ReportModal    from './ReportModal'
import ViewTitle      from './ViewTitle'
import { NotLoaded }   from './Notes'
import { SITE } from '../utils/pageTitle'
import { useAnswer } from '../hooks/useAnswer'
import { useLongPress } from '../hooks/useLongPress'
import { FOCUS_ATTR, useGraphFocusHighlight, useGraphHoverHighlight, useGraphPickHighlight } from '../utils/graphFocus'
import { byStakeDesc } from '../utils/ordering'
import { formatDate } from '../utils/dates'
import { employeesText, revenueText } from '../utils/figures'
import { coFilersOf, coFilersText, lineFigure, othersInReport } from '../utils/coFilers'
import { deathMark, dissolutionMark } from '../utils/deathMark'
import { currentState } from '../utils/legalEvents'
import { displayName, entityLabel, languageOf } from '../utils/displayName'
import { displayAddress, type DisplayAddress } from '../utils/displayAddress'
import { namesakeCountries } from '../utils/namesakes'
import { listedExecutives } from '../utils/executives'
import { useGraphFocus, type GraphFocusMode } from '../hooks/useGraphFocus'
import type { CoFiler, NodeData, FullProfile, Person, Entity, Source, SubsidiaryEntry, OwnsRelationship, RoleRelationship, SubsidiaryTree, ReadFrom, StakeHistoryRow, Industry, IndustryLevel, IndustryStatement, VotingGroupEntry, RegisteredAddress, HeldShares, MergerEstimate, ClassHeld, OwnerEntry, HoldingEntry } from '../types'
import { keepsEdge, effectiveStakePct, stakeFacts, stakePctAmong, ANY_STAKE, type StakeFilter } from './GraphStakeFilter'
import type { StakeView } from '../utils/stakeView'
import { asStated, classPart, classPartOnRow, filedPct, heldPctLabel, isUpperBound, percentText, roundedPct, votesOf } from '../utils/stakeView'
import { announcedEnd, asOfYear, edgePresence, endedBy, rowPresence, startedAfter, type Tenure } from '../utils/asOf'

// Ordering helpers for the related-node lists (owners, subsidiaries, …), which
// otherwise render in arbitrary backend order.
// - byStakeDesc (utils/ordering, shared with the graph's tree): largest ownership stake first (the most meaningful order for an
//   ownership map); rows with no known stake sort last, ties alphabetical.
// - byName: plain A→Z, for people/relationships without a stake.
function byName<T>(getName: (x: T) => string) {
  return (a: T, b: T) => getName(a).localeCompare(getName(b))
}

/** A finished role's years, e.g. "1977 – 1985". Years only, matching the
 *  timeline and the panel's own rule on dates about people: an age rather than
 *  a birthday, a year rather than a day. Where the start was never recorded —
 *  common in reverse lookups — the end alone is stated rather than invented. */
export function tenure(role: { since?: string | null; until?: string | null } | null | undefined,
                       t: (k: string, o?: Record<string, unknown>) => string): string {
  const from = role?.since?.slice(0, 4)
  const to = role?.until?.slice(0, 4)
  if (!to) return ''
  return from ? `${from} \u2013 ${to}` : t('timeline.until', { year: to })
}

/** Beside a seat still held: the year its announced end falls in ("until 2027").
 *  Not in a past view, which says nothing about what came after its day. */
function AnnouncedEnd({ role, asOf }: { role: RoleRelationship | null | undefined; asOf: string | null }) {
  const { t } = useTranslation()
  const end = asOf ? null : announcedEnd(role)
  return end && <>
    <span className="rel-item__year" title={t('timeline.announcedHint')}>
      {t('timeline.until', { year: end.slice(0, 4) })}
    </span>
    <EndReadBadge role={role} />
  </>
}

/** Beside a seat's end: that a language model read it. The chip next to the
 *  name (`ReadingBadge rel={role}`) speaks of the seat, which a form stated. */
function EndReadBadge({ role }: { role: RoleRelationship | null | undefined }) {
  return <ReadingBadge rel={{ read_by_model: role?.until_read_by_model }} />
}

/** Most recent first: a career reads backwards from what someone last did.
 *  Undated starts sort last, as they do everywhere else. */
export function byTenureDesc<T extends { role?: { since?: string | null; until?: string | null } | null }>(
  a: T, b: T,
): number {
  const ka = a.role?.until || a.role?.since || ''
  const kb = b.role?.until || b.role?.since || ''
  if (!ka && !kb) return 0
  if (!ka) return 1
  if (!kb) return -1
  return kb.localeCompare(ka)
}

// Executive seniority: rank a role string by importance (CEO first, board/other
// last); the final tiebreak is always alphabetical by name. Matched on keywords
// so scraped variants ("Chief Executive Officer", "CEO", "Chairman"…) all land.
const ROLE_RANK: [RegExp, number][] = [
  [/chief exec|\bceo\b/i, 0],
  [/chair/i, 1],
  [/president/i, 2],
  [/chief financ|\bcfo\b/i, 3],
  [/chief operat|\bcoo\b/i, 4],
  [/chief|\bc[tio]o\b|\bcmo\b|officer/i, 5],
  [/managing director/i, 6],
  [/board|director|member/i, 7],
]
export function roleRank(role?: string | null): number {
  const r = role ?? ''
  for (const [re, rank] of ROLE_RANK) if (re.test(r)) return rank
  return ROLE_RANK.length + 1
}
export function byRoleImportance<T>(getRole: (x: T) => string | null | undefined, getName: (x: T) => string) {
  return (a: T, b: T) => {
    const ra = roleRank(getRole(a)), rb = roleRank(getRole(b))
    if (ra !== rb) return ra - rb
    // Same rank → group identical titles together (so all "Board Member"s sit
    // together, then all "Director"s, rather than interleaving by name)…
    const roleA = getRole(a) ?? '', roleB = getRole(b) ?? ''
    if (roleA !== roleB) return roleA.localeCompare(roleB)
    // …and alphabetical by name within each title.
    return getName(a).localeCompare(getName(b))
  }
}

// Build a NodeData (as the graph uses) from a related entity/person so the
// panel rows can navigate the same way clicking a graph node does.
export function entityToNode(e: Entity): NodeData {
  return { id: e.id, label: entityLabel(e), nodeType: 'entity', entitySubtype: e.type, raw: e }
}
/** A company's name in a row: the one the viewer reads (utils/displayName),
 *  the other on hover. */
/** ``place``: the country that tells this company apart from a namesake in
 *  the same list (``namesakeCountries``) — shown only then. */
function CompanyName({ e, place }: { e: Entity; place?: string }) {
  const d = displayName(e)
  return (
    <span className="rel-item__name" title={d.secondary ?? undefined}>
      {d.primary}{place && <span className="rel-item__place"> ({place})</span>}
    </span>
  )
}
const ownerName = (o: Entity | Person) => 'name' in o ? entityLabel(o) : o.full_name

/** "† 2018" after a person's name, on every row that names one (utils/deathMark),
 *  with the full date on hover. Nothing for the living. */
function DiedMark({ person }: { person: Person | null | undefined }) {
  const { t, i18n } = useTranslation()
  const mark = deathMark(person)
  if (!mark) return null
  return (
    <span className="rel-item__died" data-testid="died-mark"
          title={`${t('panel.died')}: ${formatDate(person!.death_date, i18n.language)}`}> {mark}</span>
  )
}

/** The word for a company's end: "Dissolved", or "Merged" / "Split up" when
 *  the source said how it ended (`end_kind`, findings item 85c). */
function endLabelKey(entity: { end_kind?: string | null } | null | undefined): string {
  return entity?.end_kind === 'merged' ? 'panel.merged'
       : entity?.end_kind === 'split' ? 'panel.split'
       : 'panel.dissolved'
}

/** "† 2023" after a dissolved company's name, the same way (utils/deathMark),
 *  with the full date on hover. Nothing for a company still in existence. */
function DissolvedMark({ entity }: { entity: Entity | null | undefined }) {
  const { t, i18n } = useTranslation()
  const mark = dissolutionMark(entity)
  if (!mark) return null
  return (
    <span className="rel-item__died" data-testid="dissolved-mark"
          title={`${t(endLabelKey(entity))}: ${formatDate(entity!.dissolved_on, i18n.language)}`}> {mark}</span>
  )
}

/** "Votes in": the filing groups a person or a company is a party to, each
 *  with what its bloc controls ("DaVita Inc. · 45 % of the votes"). The
 *  company panel had no such section until 2026-10-26, so a company in a bloc
 *  (Berkshire in DaVita's 13D group) showed it in the graph and nowhere here. */
function VotesInSection({ groups, onNavigate }: {
  groups: VotingGroupEntry[]; onNavigate?: (node: NodeData) => void
}) {
  // a voting pact is where the votes are; a joint filing is one holding the
  // company reports together with its affiliates (findings item 103)
  const pacts = groups.filter(g => g.group.kind !== 'joint_filing')
  const joint = groups.filter(g => g.group.kind === 'joint_filing')
  return (
    <>
      <GroupSection groups={pacts} title="panel.votesIn" line="panel.votesInControls" onNavigate={onNavigate} />
      <GroupSection groups={joint} title="panel.filesJointlyIn" line="panel.filesJointlyInReports"
                    onNavigate={onNavigate} />
    </>
  )
}

function GroupSection({ groups, title, line, onNavigate }: {
  groups: VotingGroupEntry[]; title: string; line: string; onNavigate?: (node: NodeData) => void
}) {
  const { t } = useTranslation()
  if (!groups.length) return null
  /** "controls DaVita Inc., 45 % of the votes" — of the votes only where they
   *  are votes: at a company with several share classes a group reports its part
   *  of one, and what it votes is the company's to state (utils/stakeView). */
  const groupHolds = (h: NonNullable<VotingGroupEntry['holds']>[number], key: string) => {
    const company = entityLabel(h.entity), part = classPart(h.relationship), votes = votesOf(h.relationship)
    if (part && (votes == null || key === 'panel.filesJointlyInReports')) {
      return t(`${key}Class`, { company, pct: part.pct, cls: part.cls ?? t('panel.oneClass') })
    }
    return t(key, { company, pct: votes ?? '?' })
  }
  return (
    <Section title={t(title)}>
      {groups.map((g, i) => (
        <RelRow key={i} node={entityToNode(g.group)} onNavigate={onNavigate}>
          {/* one name cell: the group, and on its own line below what its
              bloc controls — beside the name, the row squeezed it to a word
              per line */}
          <span className="rel-item__name" title={displayName(g.group).secondary ?? undefined}>
            {displayName(g.group).primary}
            {(g.holds ?? []).map((h, j) => (
              <span key={j} className="rel-item__place rel-item__controls" data-testid="votes-in-controls">
                {groupHolds(h, line)}
              </span>
            ))}
          </span>
        </RelRow>
      ))}
    </Section>
  )
}

export function personToNode(p: Person): NodeData {
  return { id: p.id, label: p.full_name, nodeType: 'person', raw: p }
}
export function ownerToNode(owner: Entity | Person): NodeData {
  return 'name' in owner ? entityToNode(owner) : personToNode(owner)
}

// Derive the display detail shown for a person (birth/death formatted, the
// nationality list resolved to localized names, and aliases). Kept pure and
// exported so it can be unit-tested without rendering.
export function personDisplayDetails(p: Person, lang: string) {
  const nationalities = (p.nationalities ?? [])
    .map(c => countryName(c, lang))
    .filter(Boolean)
  return {
    // A living person gets an age, not a birth date: it answers the question a
    // reader of an ownership graph actually has, and it is the smaller
    // disclosure about someone who never contacted us — the same fact, minus the
    // part that helps identify them. The date is still stored, and is still what
    // the age is computed from.
    //
    // Someone who has died keeps their dates. Those bound the period in which
    // they could have held or exercised control, which is what an ownership
    // record is read for; an age that changes every year cannot answer "who was
    // responsible for this company in 1985".
    age:  p.death_date ? null : ageFrom(p.birth_date),
    born: p.death_date ? formatDate(p.birth_date, lang) : null,
    died: formatDate(p.death_date, lang),
    nationalities,
    // "Rio de Janeiro, Brazil": the place as stored, its country named in the
    // reader's language (the MapDetail pattern). The country only ever stands
    // beside a place — the backend writes it with one (birth_country).
    birthPlace: p.birth_place
      ? [p.birth_place, p.birth_country ? countryName(p.birth_country, lang) : null]
          .filter(Boolean).join(', ')
      : null,
    aka: (p.aliases ?? []).filter(Boolean),
  }
}


/** The ⋮ beside a name: share this view, or report this company or person.
 *
 *  Sharing reads the URL rather than the node, because the hash already encodes
 *  which node is open — the same link the reader has in their address bar. */
function NodeActions({ label, nodeId, targetKind, onShare }: {
  label: string
  nodeId: string
  targetKind: 'entity' | 'person'
  onShare?: () => void
}) {
  const { t } = useTranslation()
  const [reporting, setReporting] = useState(false)
  const items = [
    ...(onShare ? [{ key: 'share', label: t('menu.share'), icon: <FiShare2 size={13} />,
                     onSelect: onShare }] : []),
    { key: 'report', label: t('menu.report'), icon: <FiFlag size={13} />,
      onSelect: () => setReporting(true) },
  ]
  return (
    <>
      <ActionMenu items={items} triggerLabel={t('menu.actions')} trigger={<FiMoreVertical />} />
      {reporting && (
        <ReportModal targetKind={targetKind} targetLabel={label} nodeId={nodeId}
                     onClose={() => setReporting(false)} />
      )}
    </>
  )
}

interface NodePanelProps {
  node: NodeData | null
  onExportPng?: () => void
  /** The company's spreadsheet, built server-side; given the entity's id. */
  onExportSpreadsheet?: (entityId: string) => void
  onViewOnMap?: () => void
  onShare?: () => void
  onNavigate?: (node: NodeData) => void
  // Force a fresh scrape of this company (verified users only — App passes undefined otherwise).
  onReScrape?: (node: NodeData) => void
  /** Whether this reader may refresh (signed in, verified). The button is shown
   *  either way; without it the button is muted and says to sign in. */
  canReScrape?: boolean
  // The node whose "Refresh from sources" is in flight — its button shows the
  // running state instead of inviting a second click.
  refreshingId?: string | null
  // Bumped by App when an on-demand scrape appends data → refetch this node's profile in
  // place (the effect is keyed on node.id, which doesn't change when the same node is enriched).
  refreshKey?: number
  // Shared with the graph's stake filter, so one control hides small holdings
  // in both views. Defaults to "any" when a caller does not pass it.
  stakeFilter?: StakeFilter
  /** "All levels": the subsidiary list shows the whole tree, indented by level. */
  allLevels?: boolean
  /** Ownership or voting power (utils/stakeView): the profile is read in it,
   *  so the panel fetches again when it changes. */
  stakeView?: StakeView
  /** Time travel: the day the graph shows; the profile is fetched as of it and
   *  the lists hide what was absent and dim what is undocumented for it. */
  asOf?: string | null
  /** A year clicked in the timeline (null = back to the present). */
  onYearSelect?: (asOf: string | null) => void
  /**
   * Called with the graph id of the owner/subsidiary row in focus (the hovered
   * row on desktop, the row at the panel's centre while scrolling on a phone),
   * and with null when none is. App hands it to the graph, which grows the node.
   */
  onGraphFocus?: (id: string | null) => void
  graphFocusMode?: GraphFocusMode
  /**
   * The other direction: the graph node under the mouse (desktop). Its owner or
   * subsidiary row lights up, so the list shows which line a box stands for.
   */
  graphHoverId?: string | null
  /** The graph node in focus (the row under the mouse, or at the phone's
   *  centre) — its row is shown a shade darker, as the graph shows its box. */
  graphFocusId?: string | null
  /** The graph node last tapped: its row is scrolled into view and lit like
   *  the hovered one, and stays lit until the next tap. The panel itself stays
   *  on its node — the tap is a way to find the edge, not to leave. */
  graphPickId?: string | null
  /** The picked box has no row here (the hub itself, a company loaded from
   *  elsewhere, a person's panel): the app then opens the box's own panel. */
  onPickMiss?: (id: string) => void
}



interface MetaRowProps {
  icon: React.ElementType
  label: string
  value?: React.ReactNode
  href?: string
}

function MetaRow({ icon: Icon, label, value, href }: MetaRowProps) {
  if (!value) return null
  return (
    <div className="meta-row">
      <Icon className="meta-icon" />
      <span className="meta-label">{label}</span>
      {href
        ? <a className="meta-value meta-value--link" href={href}
             target="_blank" rel="noreferrer">
            {value} <FiExternalLink size={11} />
          </a>
        : <span className="meta-value">{value}</span>}
    </div>
  )
}

/** The level of a section's title: 2 under the panel's name (its h1), 3 for a section
 *  inside another one, as Indirect holdings in Subsidiaries. It comes from where the
 *  section stands, so no caller has to say it and none can skip a level. */
const TitleLevel = createContext<2 | 3>(2)

function Section({ title, count, shown, children }: {
  title: string
  /** True total from the server. Not the child count: sections are capped, so what
   *  is rendered can be fewer than what exists. */
  count?: number | null
  /** How many rows the server actually sent. When fewer than `count`, the list was
   *  cut by the profile's section cap and the panel says so — News Corp showed 200
   *  of 300 subsidiaries with nothing to tell a reader the rest existed. */
  shown?: number
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  const Title = `h${useContext(TitleLevel)}` as const
  const cut = count != null && shown != null && shown < count
  return (
    <div className="panel-section">
      <Title className="panel-section__title">
        {title}{count != null && <Count n={count} />}
      </Title>
      <TitleLevel.Provider value={3}>{children}</TitleLevel.Provider>
      {cut && (
        <div className="panel-section__cut" role="note">
          {t('panel.capped', { shown, total: count })}
        </div>
      )}
    </div>
  )
}

/** The number after a title. The space keeps "Subsidiaries 15" from being heard as "Subsidiaries15". */
const Count = ({ n }: { n: number }) => <>{' '}<span className="panel-section__count">{n}</span></>

/** The holders or holdings whose last report is too old to stand for today, folded away
 *  at the end of their list: one click shows them with their last percentage and its date
 *  (backend findings item 283, the user's choice of 2026-12-31). */
function EarlierReports({ count, openFor, onOpenChange, children }: {
  count: number
  openFor?: boolean
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  if (!count) return null
  return (
    <CollapsibleSection title={t('panel.earlierReports')} count={count} openFor={openFor} onOpenChange={onOpenChange}>
      <div className="ownership-note" role="note">{t('panel.earlierReportsNote')}</div>
      {children}
    </CollapsibleSection>
  )
}

/** Below this, grouping costs more than it gives — three subsidiaries do not need
 *  three headings. Barclays (118) and Unilever (112) are the cases it exists for. */
const GROUPING_THRESHOLD = 12

function CollapsibleSection({ title, count, defaultOpen = false, openFor = false, onOpenChange, children }: {
  title: string
  count?: number
  defaultOpen?: boolean
  /** true opens the section from outside — a row inside it was picked in the graph. */
  openFor?: boolean
  /** The rows inside appear and vanish with the section: whoever marks rows needs to know. */
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => { if (openFor) setOpen(true) }, [openFor])
  useEffect(() => { onOpenChange?.(open) }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const Title = `h${useContext(TitleLevel)}` as const
  return (
    <div className="panel-section">
      <Title>
        <button
          type="button"
          className="panel-section__toggle"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
        >
          {open ? <FiChevronDown size={12} /> : <FiChevronRight size={12} />}
          <span className="panel-section__title panel-section__title--inline">{title}</span>
          {count != null && <Count n={count} />}
        </button>
      </Title>
      {open && <TitleLevel.Provider value={3}>{children}</TitleLevel.Provider>}
    </div>
  )
}

// The extra factual rows shown in the collapsible "Details" section, in display
// order, skipping any the entity doesn't have. Pure (no i18n/React) so it's unit
// tested directly; `labelKey` maps to a `panel.*` translation. Easy to extend with
// more detail fields later — add an entry here.
interface DetailRow {
  icon: React.ElementType
  labelKey: string
  value: string
  /** When present, the value is worded by the renderer from this key and these
   *  params (the row stays i18n-free here); `value` is then the bare fact. */
  valueKey?: string
  valueParams?: Record<string, string>
  /** An address, with its version in Latin letters where it has one; `value` is
   *  then the one shown first. */
  address?: DisplayAddress
  /** When present, the value renders as an external link. Always pass a
   *  safeHref()-gated URL — the property is scraped data and gets no scheme
   *  trust, however plausible it looks. */
  href?: string
}
export function entityDetailRows(entity: Entity, lang: string): DetailRow[] {
  const registeredAt = [entity.registration_authority, entity.registration_number]
    .filter(Boolean).join(' · ')
  // The register's own status wording (Companies House) wins; else a proceeding
  // GLEIF records as in progress — "In liquidation since …" (utils/legalEvents, item 85d)
  const state = entity.company_status ? null : currentState(entity.gleif_events)
  const registered = displayAddress(entity.address, entity.address_latin)
  const candidates: { icon: React.ElementType; labelKey: string; value?: string | null;
                      href?: string; valueKey?: string; valueParams?: Record<string, string>; address?: DisplayAddress }[] = [
    { icon: FiBriefcase, labelKey: 'panel.legalForm',    value: entity.legal_form },
    { icon: FiHash,      labelKey: 'panel.registeredAt', value: registeredAt || null },
    { icon: FiCalendar,  labelKey: 'panel.incorporated', value: formatDate(entity.incorporated_on, lang) },
    { icon: FiCalendar,  labelKey: endLabelKey(entity),  value: formatDate(entity.dissolved_on, lang) },
    { icon: FiActivity,  labelKey: 'panel.companyStatus', value: entity.company_status
                                                          ?? (state ? (formatDate(state.since, lang) || state.event) : null),
      ...(state ? { valueKey: `panel.state.${state.event}`, valueParams: { date: formatDate(state.since, lang) || '?' } } : {}) },
    { icon: FiMapPin,    labelKey: 'panel.regAddress',   value: registered?.primary,
      ...(registered ? { address: registered } : {}) },
  ]
  return candidates.filter((r): r is DetailRow => !!r.value)
}

/**
 * Why a company reports no parent — GLEIF's *reporting exceptions*.
 *
 * An LEI holder must name its parent company or file a reason why not; silence is
 * not an allowed answer. So "no parent" splits into two very different facts, and
 * this is the second: asked, and declined, in public, with a reason attached.
 *
 * The trap this is written around: GLEIF asks who **consolidates the accounts**,
 * not who holds the shares. 53 of the 63 companies carrying a reason on the dev
 * graph also have owners — Apple lists 37 from SEC filings *and* reports
 * NATURAL_PERSONS. So this cannot be shown as "no owners", and it cannot be
 * gated on the owners list being empty, which would hide it in 84% of cases.
 *
 * Pure and i18n-free like `entityDetailRows`, so the awkward parts — collapsing a
 * duplicated pair, a multi-reason field, an unsafe reference — are unit tested
 * without rendering anything.
 */
interface ParentExceptionReason {
  /** GLEIF's wire token, upper-cased: the `parentReason.*` translation key. */
  key: string
  /** The token humanised, for a code GLEIF adds that we have no copy for yet. */
  fallback: string
}
interface ParentExceptionLine {
  scope: 'direct' | 'ultimate' | 'both'
  reasons: ParentExceptionReason[]
  /** The filer's pointer at the parent it would not name, exactly as published. */
  reference: string | null
  /** Set only when `reference` is a safe http(s) URL — see `_safeHref`. */
  href: string | null
}

/** Reasons from one comma-joined field: trimmed, uppercased, de-duplicated, in order. */
function parseReasons(raw?: string | null): ParentExceptionReason[] {
  const seen = new Set<string>()
  const out: ParentExceptionReason[] = []
  for (const part of (raw ?? '').split(',')) {
    const key = part.trim().toUpperCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push({ key, fallback: key.toLowerCase().replace(/_/g, ' ') })
  }
  return out
}

/** A search we offer, not a fact we assert. Constant prefix + encoded query,
 *  so it cannot be a `javascript:` URI and needs no safeHref gate; persons get
 *  the name quoted so Google treats it as a phrase, not four loose words. */
export function googleSearchHref(name?: string | null, opts?: { quote?: boolean }): string | null {
  const n = name?.trim()
  if (!n) return null
  return 'https://www.google.com/search?q=' + encodeURIComponent(opts?.quote ? `"${n}"` : n)
}

/** The panel's web rows: the entity's own site when a source stated one
 *  (host as text, full URL as the link), and a Google search for the name
 *  always — a site answers one question, a search the rest, so the search
 *  is not withdrawn when a site is known. An unusable stored URL counts as
 *  absent: a dead row says less than none. */
export function webLinkRows(entity: Entity): DetailRow[] {
  const rows: DetailRow[] = []
  const websiteHref = safeHref(entity.website ?? null)
  if (websiteHref) {
    rows.push({ icon: FiGlobe, labelKey: 'panel.website',
                value: linkHost(entity.website) ?? websiteHref, href: websiteHref })
  }
  const search = googleSearchHref(entity.name)
  if (search) rows.push({ icon: FiSearch, labelKey: 'panel.webSearch', value: 'Google', href: search })
  return rows
}

const trimmed = (v?: string | null): string | null => v?.trim() || null

type SectorRow = { code: string; label: string; depth: number; title?: string; leaf?: boolean }
type SectorNode = { code: string; label: string; children: SectorNode[]; leaves: { code: string; label: string; title: string }[] }

/** The sector tree the panel draws: every statement's NACE path — the section
 *  first, labelled in the viewer's language where the bundle has it (EN and
 *  DE) and in English otherwise — merged into one tree, a shared ancestor drawn
 *  once, the principal branch first; under the deepest node a path reaches,
 *  what the source itself filed when that says more (see `sectorLeaf`).
 *  Wienerberger's bricks and wholesale are two branches from the root; a
 *  second class under the same group shares the three rows above it. Empty
 *  when no source placed the company. */
export function sectorLines(industry: Industry | null | undefined, lang: string): SectorRow[] {
  if (!industry) return []
  const lg = (lang || 'en').slice(0, 2).toLowerCase()
  const roots: SectorNode[] = []
  const byCode = new Map<string, SectorNode>()
  const place = (path: IndustryLevel[]): SectorNode | null => {
    let siblings = roots, node: SectorNode | null = null
    for (const t of path) {
      let next = byCode.get(t.code)
      if (!next) {
        next = { code: t.code, label: t.label?.[lg] ?? t.label?.en ?? t.code, children: [], leaves: [] }
        siblings.push(next)
        byCode.set(t.code, next)
      }
      node = next
      siblings = next.children
    }
    return node
  }
  for (const s of industry.statements ?? []) {
    const end = place(sectorPath(industry, s))
    const leaf = end && sectorLeaf(s)
    if (leaf) end.leaves.push(leaf)
  }
  if (!roots.length && industry.tree?.length) place(industry.tree)   // the stamped code alone, statements unreadable
  const rows: SectorRow[] = []
  const walk = (n: SectorNode, depth: number) => {
    rows.push({ code: n.code, label: n.label, depth })
    n.children.forEach(c => walk(c, depth + 1))
    n.leaves.forEach(l => rows.push({ ...l, depth: depth + 1, leaf: true }))
  }
  roots.forEach(r => walk(r, 0))
  return rows
}

/** A statement's own path down the NACE tree — served per statement; a
 *  profile from before that carries the principal's alone. */
function sectorPath(industry: Industry, s: IndustryStatement): IndustryLevel[] {
  if (s.tree) return s.tree
  return s.nace_code && s.nace_code === industry.nace_code ? industry.tree ?? [] : []
}

/** The source's own entry under its branch, by its name, when it says more
 *  than the deepest NACE row. The SEC's "Services-Computer Programming, Data
 *  Processing, Etc." under section J does; a UK code ending in 0 IS the NACE
 *  class and adds nothing. The scheme stands where a code would, the code
 *  itself in the row's title. */
function sectorLeaf(s: IndustryStatement): { code: string; label: string; title: string } | null {
  if (!s.label) return null
  if (s.scheme === 'uk-sic' && s.code.endsWith('0')) return null
  return { code: (s.scheme_name ?? s.scheme).replace(/\s*\(.*\)$/, ''), label: s.label, title: s.code }
}

/** What each source filed, one line per source, in the shape of the Sources
 *  rows: the source and the scheme as the (linked) name — "Companies House
 *  Register · UK SIC 2007" — and the codes in the register's order on the
 *  right, "23320, 46730". The names are in the tree, so the line carries them
 *  on hover only; a code the tree cannot place (a dormant company's 99999) is
 *  spelled out. A UK company files up to four codes on one register page, so
 *  one line per code read as four sources saying four different things. */
export function sectorStatements(industry: Industry | null | undefined): { name: string; codes: string; title: string | null; href: string | null }[] {
  type Group = { name: string; codes: string[]; names: string[]; href: string | null }
  const groups = new Map<string, Group>()
  for (const s of industry?.statements ?? []) {
    const scheme = s.scheme_name ?? s.scheme
    const key = `${s.source_name ?? ''}|${scheme}`
    const placed = industry ? sectorPath(industry, s).length > 0 : false
    const code = s.label && !placed ? `${s.code} · ${s.label}` : s.code
    const g = groups.get(key)
    if (g) { g.codes.push(code); if (s.label) g.names.push(`${s.code} · ${s.label}`) }
    else groups.set(key, { name: [s.source_name, scheme.replace(/\s*\(.*\)$/, '')].filter(Boolean).join(' · '), codes: [code],
                           names: s.label ? [`${s.code} · ${s.label}`] : [], href: safeHref(s.source_url ?? null) })
  }
  return [...groups.values()].map(g => ({
    name: g.name, codes: g.codes.join(', '),
    title: g.names.length ? g.names.join('\n') : null,
    href: g.href,
  }))
}

export function parentExceptionLines(entity: Entity): ParentExceptionLine[] {
  const line = (scope: 'direct' | 'ultimate' | 'both',
                reasons: ParentExceptionReason[], reference: string | null): ParentExceptionLine =>
    ({ scope, reasons, reference, href: safeHref(reference) })

  const direct = parseReasons(entity.no_direct_parent_reason)
  const ultimate = parseReasons(entity.no_ultimate_parent_reason)
  const directRef = trimmed(entity.no_direct_parent_reason_reference)
  const ultimateRef = trimmed(entity.no_ultimate_parent_reason_reference)

  if (!direct.length && !ultimate.length) return []
  if (!ultimate.length) return [line('direct', direct, directRef)]
  if (!direct.length) return [line('ultimate', ultimate, ultimateRef)]

  // Most filers answer both questions the same way (14 of the 14 that answer both,
  // on the dev graph), and saying it twice reads as a bug. Collapse only on a true
  // match: the reason *sets* — order is not meaning — and the references, because
  // two different pointers are two different statements however alike the reasons.
  const same = (a: ParentExceptionReason[], b: ParentExceptionReason[]) =>
    a.length === b.length &&
    a.map(r => r.key).sort().join(',') === b.map(r => r.key).sort().join(',')
  if (same(direct, ultimate) && directRef === ultimateRef) {
    return [line('both', direct, directRef)]
  }
  return [line('direct', direct, directRef), line('ultimate', ultimate, ultimateRef)]
}

/**
 * The block itself, rendered inside "Details" beside the other GLEIF-derived
 * facts — legal form, registration, address.
 *
 * It keeps a heading of its own even there, because Details is otherwise a
 * label/value table and this is prose: the heading marks where the format
 * changes and names what the sentence is about. And it is deliberately *not* a
 * `MetaRow` — a reason runs to a line and a half and would be squeezed into the
 * value column, beside a 70px label, with a reference link after it.
 *
 * `hasOwners` only chooses which hint to show.
 */
function ParentExceptionSection({ entity, hasOwners }: { entity: Entity; hasOwners: boolean }) {
  const { t } = useTranslation()
  const lines = parentExceptionLines(entity)
  if (!lines.length) return null

  const SENTENCE = { direct: 'panel.parentNoneDirect', ultimate: 'panel.parentNoneUltimate',
                     both: 'panel.parentNoneBoth' } as const

  return (
    <Section title={t('panel.parentCompany')}>
      {lines.map((line, i) => (
        <p className="panel-desc" key={i}>
          {t(SENTENCE[line.scope], {
            reasons: line.reasons
              .map(r => t(`parentReason.${r.key}`, { defaultValue: r.fallback }))
              .join('; '),
          })}
          {line.href
            ? <> <a className="panel-link" href={line.href} target="_blank" rel="noreferrer"
                   title={line.reference ?? undefined}>{t('panel.parentReference')}</a></>
            : line.reference && <span className="rel-item__name--muted"> {line.reference}</span>}
        </p>
      ))}
      <p className="panel-desc">
        {hasOwners ? t('panel.parentNoneHintOwners') : t('panel.parentNoneHint')}
      </p>
    </Section>
  )
}

// The sector, as a tree like a classification site shows it: the NACE Rev. 2
// section down to the class, indented a step per level, each line with its code.
// Folded by default to its sections — "Manufacturing", and "Wholesale and
// retail trade" beside it when the company is in two — so the panel keeps one
// row per kind of company this is; opened, the whole tree
// and under it what each source filed in its own scheme (the SEC's SIC code, the
// UK register's), so the reader sees where the tree came from. Nothing when no
// source placed the company.
function SectorSection({ industry }: { industry?: Industry | null }) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const lines = sectorLines(industry, i18n.language)
  const stated = sectorStatements(industry)
  if (!lines.length && !stated.length) return null
  const shownLines = open ? lines : lines.filter(l => l.depth === 0)   // folded: every section the company is in
  // Without a tree the one folded line is what the register filed.
  const shownStated = open ? stated : (lines.length ? [] : stated.slice(0, 1))
  return (
    <div className="panel-section">
      <h2>
        <button type="button" className="panel-section__toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          {open ? <FiChevronDown size={12} /> : <FiChevronRight size={12} />}
          <span className="panel-section__title panel-section__title--inline">{t('panel.sector')}</span>
        </button>
      </h2>
      {shownLines.length > 0 && (
        <ol className="sector-tree">
          {shownLines.map(l => (
            <li key={`${l.code}|${l.title ?? ''}`} className={`sector-tree__row ${l.depth ? 'sector-tree__row--child' : 'sector-tree__row--root'}${l.leaf ? ' sector-tree__row--leaf' : ''}`}
                style={{ '--depth': l.depth } as React.CSSProperties} title={l.title}>
              <span className="sector-tree__label">{l.label}</span>
              <span className="sector-tree__code">{l.code}</span>
            </li>
          ))}
        </ol>
      )}
      {open && !lines.length && <p className="panel-desc">{t('panel.sectorNoTree')}</p>}
      {shownStated.length > 0 && (
        <div className="sector-stated">
          {shownStated.map((s, i) => (
            <div key={i} className="source-item__header">
              {s.href
                ? <a className="source-item__name" href={s.href} target="_blank" rel="noreferrer">
                    <FiExternalLink size={11} /> {s.name}
                  </a>
                : <span className="source-item__name">{s.name}</span>}
              <span className="sector-stated__codes" title={s.title ?? undefined}>{s.codes}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function DetailsSection({ entity, hasOwners }: { entity: Entity; hasOwners: boolean }) {
  const { t, i18n } = useTranslation()
  const rows = entityDetailRows(entity, i18n.language)
  // The parent statement counts towards "does this section have anything to say".
  // `entityDetailRows` only knows about legal form, registration, founding date and
  // address, so a company that filed a reason and has none of those would otherwise
  // render no Details section — and lose the statement with it.
  const hasParentStatement = parentExceptionLines(entity).length > 0
  if (!rows.length && !hasParentStatement) return null
  return (
    <CollapsibleSection title={t('panel.details')}>
      {rows.length > 0 && (
        <div className="panel-meta">
          {rows.map((r, i) => <MetaRow key={i} icon={r.icon} label={t(r.labelKey)}
                                        value={r.address ? <AddressText address={r.address} />
                                          : r.valueKey ? t(r.valueKey, r.valueParams) : r.value} href={r.href} />)}
        </div>
      )}
      {/* A sibling of `.panel-meta`, not a row inside it: that is what gives it the
          full panel width instead of the value column. */}
      <ParentExceptionSection entity={entity} hasOwners={hasOwners} />
    </CollapsibleSection>
  )
}

/** "Refresh from sources", shared by the person and the company panel. While
 *  the refresh runs — minutes, once the SEC enrichments start — the button
 *  says so and refuses a second click; the summary toast announces the end. */
function ReScrapeButton({ node, onReScrape, refreshing, allowed }: {
  node: NodeData
  onReScrape: (node: NodeData) => void
  refreshing: boolean
  /** false: the reader is not signed in with a verified account. The button
   *  stays, muted, with the reason under it; a click hands over to the app,
   *  which opens the sign-in. Hiding it left readers unaware the data could
   *  be refreshed at all. */
  allowed: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="panel-rescrape">
      <button type="button" className={`panel-rescrape__btn${allowed ? '' : ' panel-rescrape__btn--locked'}`}
              title={allowed ? t('panel.reScrapeTitle') : t('panel.reScrapeLocked')}
              disabled={refreshing} aria-busy={refreshing} aria-disabled={!allowed || undefined}
              onClick={() => onReScrape(node)}>
        {refreshing ? t('panel.refreshing') : t('panel.reScrape')}
      </button>
      {!allowed && <p className="panel-rescrape__note">{t('panel.reScrapeLocked')}</p>}
    </div>
  )
}

function PersonView({ node, onNavigate, onShare, onReScrape, canReScrape = true, refreshingId, refreshKey, stakeFilter = ANY_STAKE, asOf = null, stakeView = 'ownership' }: {
  /** Ownership or voting power: the profile is read in it (services/api), so a change fetches again. */
  stakeView?: StakeView
  node: NodeData
  onNavigate?: (n: NodeData) => void
  onShare?: () => void
  onReScrape?: (node: NodeData) => void
  /** Whether this reader may refresh (signed in, verified). The button is shown
   *  either way; without it the button is muted and says to sign in. */
  canReScrape?: boolean
  refreshingId?: string | null
  refreshKey?: number
  stakeFilter?: StakeFilter
  asOf?: string | null
}) {
  const { t, i18n } = useTranslation()
  const image = useMediaImage('person', node.id)

  // A person's positions (HAS_ROLE) and ownerships (OWNS) already exist in the
  // graph — fetch them so the panel shows what they hold, not just their bio.
  // Asked again when their sources were refreshed (refreshKey); what is shown
  // stays until the answer is there. The next person has a view of their own.
  const { answer: profile, failed, retry } = useAnswer(node.id, stakeView, String(refreshKey),
                                                       () => getPersonProfile(node.id).then(r => r.data))
  const [sources, setSources] = useState<Source[]>([])
  useEffect(() => {
    let active = true
    getPersonSources(node.id).then(({ data }) => { if (active) setSources(data) }).catch(() => {})
    return () => { active = false }
  }, [node.id, refreshKey])
  // the record the graph was drawn with, until the person's own is there
  const raw = profile?.person ?? node.raw as Person
  const { age, born, died, nationalities, birthPlace, aka } = personDisplayDetails(raw, i18n.language)
  // The profile carries a person's whole history now, ended roles included, so
  // the timeline can draw a career. The overview splits it: what they do *now*,
  // then what they used to do, each ended role carrying its years.
  //
  // The split is what makes the history readable at all. Steve Jobs sat on
  // Apple's board twice; listed together and undated, those two rows look like
  // the duplicate bug we just fixed. Dated and set apart, they read as a career.
  // Filtering happens here rather than on the server so the timeline — and any
  // other caller — still gets everything.
  // Which source asserted each relationship, for the row menu's header. Built
  // once per render rather than per row: the list is short but the lookup is not
  // free, and every position and holding wants it.
  const sourceName = sourceNames(sources)
  const allPositions = profile?.positions ?? []
  const allHoldings  = profile?.holdings  ?? []
  // Current = not ended (by the chosen day, in the as-of view) and not started
  // after it; "former" is a present-tense notion and has no place in a past view.
  const positions = allPositions.filter(p => !endedBy(p.role, asOf) && !startedAfter(p.role, asOf))
  const formerPositions = asOf ? [] : allPositions.filter(p => endedBy(p.role, null))
  const holdings  = allHoldings.filter(h => !endedBy(h.relationship, asOf) && !startedAfter(h.relationship, asOf))
    .filter(h => keepsEdge(effectiveStakePct(h.relationship?.stake_percent, h.relationship?.shares, h.relationship?.shares_outstanding), stakeFilter))

  // The blocs this person votes in. Three of AB InBev's nine parties are
  // people, and their pages showed no sign of the agreement.
  const votingGroups = profile?.voting_groups ?? []
  const [activeView, setActiveView] = useState<string>('overview')
  // Only offer the timeline when something is dated. Roughly half the people in
  // the graph have no dated position at all — their roles come from a reverse
  // lookup that carries none — and an empty tab on every one of them is worse
  // than no tab.
  const showTimeline = hasDatedRows(profile)

  // Tabs OUTSIDE the padded body, exactly as the company panel nests them: the
  // bar then spans the full width and the body's own padding is the gap beneath
  // it. Inside, it was inset by that padding and sat flush against the avatar.
  if (showTimeline && activeView === 'timeline' && profile) {
    return (
      <div className="node-panel">
        <PanelTabs active={activeView} onChange={setActiveView} />
        <div className="node-panel__scroll" {...TIMELINE_BOX}>
          <div className="panel-body">
            <ViewTitle>{raw.full_name}</ViewTitle>
            <PersonTimeline profile={profile} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="node-panel">
      {showTimeline && <PanelTabs active={activeView} onChange={setActiveView} />}
      <div className="node-panel__scroll">
      <div className="panel-body">
      {image && (<>
        <ImageZoom image={image} alt={raw.full_name} />
        <ImageCredit credit={image.credit} kind="person" />
      </>)}
      <span className="node-type-badge node-type-badge--person">{t('legend.person')}</span>
      <div className="panel-header-row">
        <h1 className="panel-name">{raw.full_name}</h1>
        {/* Share and report live here now: one ⋮ beside the name, rather than a
          share button in the header, another floating on mobile, and a Report
          button of its own. */}
        <NodeActions label={raw.full_name} nodeId={node.id} targetKind="person" onShare={onShare} />
      </div>
      <NodeFlags nodeId={node.id} />
      {raw.description && <p className="panel-desc">{raw.description}</p>}
      <div className="panel-meta">
        <MetaRow icon={FiCalendar} label={t('panel.age')}
                 value={age !== null ? t('panel.years', { count: age }) : null} />
        <MetaRow icon={FiCalendar} label={t('panel.born')} value={born} />
        <MetaRow icon={FiMapPin} label={t('panel.birthPlace')} value={birthPlace} />
        <MetaRow icon={FiCalendar} label={t('panel.died')} value={died} />
        <MetaRow
          icon={FiFlag}
          label={nationalities.length > 1 ? t('panel.nationalities') : t('panel.nationality')}
          value={nationalities.join(', ') || null}
        />
        <MetaRow icon={FiTag} label={t('panel.alsoKnownAs')} value={aka.length ? aka.join(', ') : null} />
        {/* The article, up here with the facts like a company's Website row —
            it used to sit as a bare link at the foot of the panel. Gated like
            every stored URL: an unusable value shows nothing. */}
        <MetaRow icon={FiBookOpen} label={t('panel.wikipedia')}
                 value={safeHref(raw.wikipedia_url ?? null) ? (linkHost(raw.wikipedia_url) ?? 'Wikipedia') : null}
                 href={safeHref(raw.wikipedia_url ?? null) ?? undefined} />
        <MetaRow icon={FiSearch} label={t('panel.webSearch')}
                 value={googleSearchHref(raw.full_name, { quote: true }) ? 'Google' : null}
                 href={googleSearchHref(raw.full_name, { quote: true }) ?? undefined} />
      </div>

      {failed && <NotLoaded onRetry={retry} />}

      <VotesInSection groups={votingGroups} onNavigate={onNavigate} />

      {positions.length > 0 && (
        <Section title={t('panel.positions')}>
          {[...positions].sort(byName(p => p.entity?.name ?? '')).map((p, i) => (
            <RelRow key={i} node={entityToNode(p.entity)} onNavigate={onNavigate}
              rel={relFromRole(p.role, {
                     fromId: node.id, toId: p.entity.id,
                     role: p.role?.role ?? '', label: p.entity.name,
                     sourceName: sourceName.get(p.role?.source_id ?? '') })}>
              <CompanyName e={p.entity} />
              <CorroborationBadge rel={p.role} />
              <ReadingBadge rel={p.role} />
              <span className="role-badge">{p.role?.role}</span>
              <AnnouncedEnd role={p.role} asOf={asOf} />
            </RelRow>
          ))}
        </Section>
      )}

      {formerPositions.length > 0 && (
        <Section title={t('panel.formerPositions')}>
          {[...formerPositions].sort(byTenureDesc).map((p, i) => (
            <RelRow key={i} node={entityToNode(p.entity)} onNavigate={onNavigate}
              rel={relFromRole(p.role, {
                     fromId: node.id, toId: p.entity.id,
                     role: p.role?.role ?? '', label: p.entity.name,
                     sourceName: sourceName.get(p.role?.source_id ?? '') })}>
              <CompanyName e={p.entity} />
              <CorroborationBadge rel={p.role} />
              <ReadingBadge rel={p.role} />
              <span className="role-badge role-badge--former">{p.role?.role}</span>
              <span className="rel-item__year">{tenure(p.role, t)}</span>
              <EndReadBadge role={p.role} />
            </RelRow>
          ))}
        </Section>
      )}

      {holdings.length > 0 && (
        <Section title={t('panel.ownerships')}>
          {(() => {
            const row = (h: HoldingEntry, i: number) => (
            <RelRow key={i} node={entityToNode(h.entity)} onNavigate={onNavigate}
              rel={relFromOwns(h.relationship, {
                     fromId: node.id, toId: h.entity.id, label: h.entity.name,
                     sourceName: sourceName.get(h.relationship?.source_id ?? '') })}>
              <CompanyName e={h.entity} />
              <CorroborationBadge rel={h.relationship} />
              <ReadingBadge rel={h.relationship} />
              <SecurityKindBadge rel={h.relationship} />
              <ClassPartBadge rel={h.relationship} />
              <ClassesBadge rel={h.relationship} />
              <OthersInReport rel={h.relationship} badge />
              <ContradictionBadge rel={h.relationship} />
              <AsOfBadge rel={h.relationship} earlier={isEarlierReport(h.relationship, asOf)} />
              <OwnershipBadge
                type={h.relationship?.ownership_type}
                percent={h.relationship?.stake_percent}
                upperBound={isUpperBound(h.relationship)}
                atLeast={h.relationship?.partial}
                votingPct={h.relationship?.voting_power_pct}
                shares={h.relationship?.shares}
              />
            </RelRow>
            )
            const sorted = [...holdings].sort(byStakeDesc(h => h.relationship?.stake_percent, h => h.entity ? entityLabel(h.entity) : '', h => h.relationship?.shares))
            const before = sorted.filter(h => isEarlierReport(h.relationship, asOf))
            return (
              <>
                {sorted.filter(h => !before.includes(h)).map(row)}
                <EarlierReports count={before.length}>{before.map(row)}</EarlierReports>
              </>
            )
          })()}
        </Section>
      )}

      {/* Which records this person was made of, how sure each merge is, and
          who else carries the name and birth month (backend findings item 124). */}
      <PersonIdentitySection
        identity={profile?.identity}
        onOpenPerson={onNavigate && (n => onNavigate(personToNode(
          { id: n.id, full_name: n.full_name, birth_date: n.birth_date ?? undefined } as Person)))} />

      {/* People can be scraped now, so they can be refreshed — the same control
          the company panel has, and it was missing here purely because until
          recently there was nothing behind it for a person. */}
      {onReScrape && (
        <ReScrapeButton node={node} onReScrape={onReScrape} refreshing={refreshingId === node.id} allowed={canReScrape} />
      )}

      <SourcesSection sources={sources} image={image?.credit ?? null} imageKind="person" />
      </div>
      </div>
    </div>
  )
}

// A relationship row. Clickable (navigates like a graph node) when onNavigate
// and a resolvable target node are provided; otherwise a plain row. An optional
// `action` (e.g. the edge report button) is rendered beside the row — a sibling,
// not nested inside the clickable <button>, so the markup stays valid.
/** The coloured type marker shown before a related node's name.
 *
 *  Same palette as the graph, so a fund is the same gold in both. Round for a
 *  person, rounded-square for an entity, mirroring the graph's ellipse vs
 *  roundrectangle — the shape matters because person-green against
 *  government-red is the classic red/green confusion pair, and colour alone
 *  would leave those readers with no distinction at all. The title gives the
 *  same information as text. */
function TypeMarker({ node }: { node: NodeData }) {
  const { t } = useTranslation()
  const { fillVar: fill, borderVar: border } = colorFor(node.nodeType, node.entitySubtype)
  const label = t(typeLabelKey(node.nodeType, node.entitySubtype, (node.raw as Entity | undefined)?.kind))
  return (
    <span
      className={`rel-item__marker${node.nodeType === 'person' ? ' rel-item__marker--person' : ''}`}
      style={{ background: fill, borderColor: border }}
      title={label}
      aria-label={label}
      data-testid="type-marker"
    />
  )
}

/** What a relationship row can be asked about: report it, or go to the record
 *  that asserted it. Identified by the natural key the flag system uses
 *  (from → to [+ role]) rather than any generated id, so a report survives a
 *  re-scrape. */
interface RelTarget {
  targetKind: 'owns' | 'role'
  fromId: string
  toId: string
  /** A source changed its number for this holding at least once (5 % and
   *  above): the row gets a toggle that opens the series beneath it. */
  stakeHistory?: boolean
  /** Time travel: the stake shown is the one stated on this day, from the
   *  history rather than the edge — said in the menu. */
  stakeAsOf?: string | null
  role?: string
  label?: string
  sourceUrl?: string | null
  /** The source that asserted THIS relationship — the edge's own `source_id`
   *  resolved to a name, not the node's list. An edge is attributed to whoever
   *  created it even when several sources agree, so naming the wrong one would
   *  be worse than naming none. */
  sourceName?: string | null
  /** Every source asserting it, from the claims table — shown in the menu
   *  header when there is more than one, because "SEC EDGAR + Wikidata" answers
   *  the trust question better than either name alone. */
  assertedBy?: string[]
  /** The day the row's figure is of, from the holder's own quarterly list, whose
   *  count is in `shares` then, and what its last report had said (`listed_day`,
   *  `reported`; backend findings item 283). `listConfirms`: the day of a list that
   *  only bears the report out. */
  listedDay?: string | null
  reported?: OwnsRelationship['reported']
  listConfirms?: string | null
  /** the lists and further statements the figures stand on, to open */
  ownSources?: { url: string; cls?: string }[]
  /** `stake` is the least the holder has */
  atLeast?: boolean
  /** what the holder has of each of the company's classes */
  classes?: ClassHeld[] | null
  /** The staleness mark: a community assertion nothing has confirmed for
   *  months. Dims the row — kept, never hidden. */
  stale?: boolean | null
  /** Why it is dimmed and the day that evidence is dated (see
   *  OwnsRelationship.stale_reason) — the row says it on hover and in its
   *  menu. Absent on roles and on edges marked before reasons existed. */
  staleReason?: string | null
  staleSince?: string | null
  /** Companies below the owned company at any level; `descendantsBound` when
   *  the walk behind it was capped and the figure is a floor, not a count. */
  descendants?: number | null
  descendantsBound?: boolean
  /** Facts belonging to this one filing, shown in its menu rather than on the
   *  row: which security the percentage measures (a 13D/G percent is always a
   *  percent of a class), the stake and any voting bloc, and when it was
   *  filed. Too long and too rare for a row; essential once you ask. */
  shareClass?: string | null
  stake?: number | null
  votingPct?: number | null
  /** a filing group's part of its class, where that is not its votes */
  classPart?: number | null
  /** the share class `stake` is of, where it is not of the company */
  ofClass?: { name: string | null } | null
  /** The reading the row is in, what its number stands on, the percentage
   *  the source filed and the other reading's (utils/stakeView). */
  stakeView?: 'ownership' | 'voting'
  stakeBasis?: string | null
  /** the stake is a ceiling the filing states, "Less than 5%" (item 291) */
  stakeUpperBound?: boolean
  /** the filing's share count and its percentage cannot both be true (item 289) */
  contradicts?: boolean
  /** Of the count, the shares the holder holds (ownership reading). */
  held?: HeldShares | null
  /** What an estimate across a share merger stands on (ownership reading). */
  merger?: MergerEstimate | null
  filedPct?: number | null
  /** what the statement says, where our percentage is its count over a newer total */
  stated?: { pct: number; another: boolean } | null
  otherPct?: number | null
  /** … and it is the least the holder has */
  otherAtLeast?: boolean
  filedDate?: string | null
  shares?: number | null
  sharesOutstanding?: number | null
  /** when that total is from, if newer than the filing (see OwnsRelationship) */
  denominatorDate?: string | null
  /** the day the filing's numbers are as of (13D/G date of event) */
  eventDate?: string | null
  votingShares?: number | null
  /** a joint 13G's other reporting persons, and what its filer states for
   *  itself where the holding's figure is not its own (utils/coFilers) */
  coFilers?: CoFiler[]
  ownLine?: string | null
  /** How surely the parser read this relationship (see types.ReadFrom). Every
   *  grade is listed in the menu — the row itself badges only layout/prose. */
  readFrom?: ReadFrom | null
  /** A language model found the row in the issuer's ownership table (see
   *  OwnsRelationship.read_by_model). */
  readByModel?: boolean
  /** The record that says when a seat ends, and whether a language model read
   *  the day there (see RoleRelationship.until_read_by_model). */
  endSourceUrl?: string | null
  endReadByModel?: boolean
  /** These shares are counted in another owner's stake (see
   *  OwnsRelationship.counted_in): that owner's name, whether the total left
   *  this stake out for it (the backend's call), and what the mark rests on. */
  countedIn?: CountedIn | null
}

/** What a row says about shares counted in another owner's stake. */
interface CountedIn {
  name: string
  leftOut: boolean
  basis?: 'stated' | 'inferred' | null
  quote?: string | null
  via?: string | null
  readFrom?: 'table' | 'statement' | null
  sourceUrl?: string | null
  /** read off a filing by a language model — not so a party of a voting group,
   *  whose statement gives one count for all of them */
  marked: boolean
}

/** Whose stake an owner's shares are counted in, for its row: the one the total
 *  left it out for, as the backend lists it — a party of a listed voting group
 *  too, which has no mark on its edge (backend findings item 394) — else the one
 *  the mark on its edge names. Null when there is neither or the owner named is
 *  not in the list (nothing to point at, and the total does not act on such a
 *  mark either). */
function countedInOf(rel: OwnsRelationship | undefined, ownerId: string | undefined,
                            names: Map<string, string>,
                            leftOut: { owner: string; in: string }[] | undefined): CountedIn | null {
  const notAdded = leftOut?.find(c => c.owner === ownerId)?.in
  const inside = notAdded ?? rel?.counted_in
  const name = inside ? names.get(inside) : undefined
  if (!name) return null
  const beside = { name, leftOut: !!notAdded }
  return rel?.counted_in !== inside ? { ...beside, marked: false } : {
    ...beside, marked: true,
    basis: rel?.counted_in_basis, quote: rel?.counted_in_quote, via: rel?.counted_in_via,
    readFrom: rel?.counted_in_read_from, sourceUrl: rel?.counted_in_source_url,
  }
}


/** Where a link goes, in as few characters as will still tell you. Menus are
 *  narrow and a filing URL is not, so the host stands in for the whole thing;
 *  an unparseable value falls back to the generic label. */
export function linkHost(url?: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).host.replace(/^www\./, '') || null
  } catch {
    return null
  }
}


/** A lookup from source id to name, for `sourceName` above. */
export function sourceNames(sources: { id: string; name: string }[]): Map<string, string> {
  return new Map(sources.map(s => [s.id, s.name]))
}

/** RelTarget from an OWNS relationship — ONE camelCase mapping instead of the
 *  seven hand-copied field lists this replaces. The holdings copy had drifted
 *  (no `assertedBy`, so a person's rows never showed the multi-source header),
 *  and two other copies still carried the indentation of the block they were
 *  pasted from. A field added to OwnsRelationship now reaches every row by
 *  being added here, once. */
function relFromOwns(rel: OwnsRelationship | undefined, ids: {
  fromId: string; toId: string; label?: string; sourceName?: string | null; descendantsBound?: boolean
  countedIn?: CountedIn | null
}): RelTarget {
  return {
    targetKind: 'owns',
    fromId: ids.fromId, toId: ids.toId, label: ids.label,
    descendants: rel?.descendants, descendantsBound: ids.descendantsBound,
    sourceUrl: rel?.source_url,
    sourceName: ids.sourceName ?? undefined,
    assertedBy: rel?.asserted_by,
    stale: rel?.stale,
    staleReason: rel?.stale_reason,
    staleSince: rel?.stale_since,
    shareClass: rel?.share_class,
    stake: rel?.stake_percent,
    votingPct: rel?.voting_power_pct,
    classPart: classPart(rel)?.pct,
    ofClass: rel?.of_class,
    stakeView: rel?.stake_view,
    stakeBasis: rel?.stake_basis,
    stakeUpperBound: isUpperBound(rel),
    contradicts: !!rel?.count_contradicts_percent,
    held: rel?.held,
    listedDay: rel?.listed_day,
    reported: rel?.reported,
    listConfirms: rel?.own_list_shares == null ? rel?.own_list_day : null,
    ownSources: ownSources(rel),
    atLeast: !!rel?.partial,
    classes: rel?.classes,
    merger: rel?.merger,
    filedPct: rel?.filed_percent,
    stated: asStated(rel),
    otherPct: rel?.other_percent,
    otherAtLeast: !!rel?.other_partial,
    filedDate: rel?.source_date,
    shares: rel?.shares,
    sharesOutstanding: rel?.shares_outstanding,
    denominatorDate: rel?.denominator_date,
    eventDate: rel?.event_date,
    votingShares: rel?.voting_shares,
    coFilers: coFilersOf(rel?.co_filers),
    ownLine: lineFigure(rel?.own_line),
    readFrom: rel?.read_from,
    readByModel: !!rel?.read_by_model,
    stakeHistory: rel?.stake_history,
    stakeAsOf: rel?.stake_as_of,
    countedIn: ids.countedIn,
  }
}

/** What a row's figures stand on beside its own record: the holder's quarterly lists,
 *  each once, and its other statements, named by the class they are about. */
function ownSources(rel: OwnsRelationship | undefined): { url: string; cls?: string }[] {
  const others = rel?.classes ?? []
  const lists = [rel?.own_list_url, rel?.held?.url, ...others.filter(c => !c.form).map(c => c.url)]
  return [...[...new Set(lists)].map(url => ({ url })), ...others.filter(c => c.form).map(c => ({ url: c.url, cls: c.name ?? undefined }))]
    .flatMap(s => { const url = safeHref(s.url); return url ? [{ ...s, url }] : [] })
}

/** "13% of Class A (5,379,613 shares), 7.23% of Class C (12,853,905 shares) by its
 *  own quarterly list of Sep 30, 2026": what a holder has of each class. */
function classesText(classes: ClassHeld[], t: TFunction, lang: string): string {
  return classes.map(c => {
    const cls = c.name ?? t('panel.oneClass')
    const pct = c.pct == null ? null : c.shares == null ? roundedPct(c.pct) : heldPctLabel({ pct: c.pct, shares: c.shares })
    const part = pct == null ? cls : t('panel.classPart', { pct, cls })
    const what = c.shares == null ? part : t('menu.classShares', { part, shares: c.shares.toLocaleString(lang) })
    if (!c.day) return what
    const date = formatDate(c.day, lang)
    return (c.form ? t('menu.classByReport', { what, form: c.form, date }) : t('menu.classByList', { what, date }))
      + (c.counted ? ` ${t('menu.classCounted')}` : '')
  }).join('; ')
}

/** "5.1%, 6,345,000 shares, as of Dec 31, 2023, filed Feb 14, 2024": the last report of a
 *  holding whose row shows the figure of the holder's own list. */
function reportedText(rel: RelTarget, t: TFunction, lang: string): string {
  const { stake_percent: pct, stake_is_upper_bound: ceiling, shares } = rel.reported ?? {}
  const asOf = formatDate(rel.eventDate, lang), filed = formatDate(rel.filedDate, lang)
  return [pct == null ? null : ceiling ? t('menu.lessThan', { pct }) : `${pct}%`,
          shares == null ? null : t('menu.sharesCount', { shares: shares.toLocaleString(lang) }),
          asOf && asOf !== filed ? t('menu.reportDay', { date: asOf }) : null,
          filed ? t('menu.reportFiled', { date: filed }) : null].filter(Boolean).join(', ')
}

/** The series behind a holding's row: every number a source stated for it,
 *  5 % and above, newest first — fetched when the row is opened, never with
 *  the profile. The timeline shows only the 5 % crossings of this. */
function StakeHistoryList({ fromId, toId }: { fromId: string; toId: string }) {
  const { t, i18n } = useTranslation()
  const [rows, setRows] = useState<StakeHistoryRow[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    setRows(null); setError(false)
    getStakeHistory(fromId, toId)
      .then(({ data }) => { if (live) setRows(data) })
      .catch(() => { if (live) setError(true) })
    return () => { live = false }
  }, [fromId, toId])
  const pct = (v: number | null | undefined) => v == null ? t('stakeHistory.notStated') : `${v} %`
  return (
    <div className="stake-history" data-testid="stake-history" title={t('stakeHistory.hint')}>
      <div className="stake-history__title">{t('stakeHistory.title')}</div>
      {error ? <div className="stake-history__note">{t('stakeHistory.error')}</div>
        : rows === null ? <div className="stake-history__note">{t('stakeHistory.loading')}</div>
        : rows.length === 0 ? <div className="stake-history__note">{t('stakeHistory.empty')}</div>
        : (
          <ul className="stake-history__rows">
            {rows.map((r, i) => (
              <li key={i} className="stake-history__row">
                <span className="stake-history__date">{formatDate(r.as_of, i18n.language) ?? '—'}</span>
                <span className="stake-history__stake">
                  {r.stake_is_upper_bound && r.stake_percent != null ? `< ${pct(r.stake_percent)}` : pct(r.stake_percent)}
                  {r.of_class && ` ${t('panel.ofClass', { cls: r.of_class })}`}
                </span>
                {r.previous_percent != null && (
                  <span className="stake-history__prev">{t('stakeHistory.was', { pct: pct(r.previous_percent) })}</span>
                )}
                {r.restated && (
                  <span className="stake-history__restated" data-testid="stake-history-restated"
                        title={t('stakeHistory.restatedHint')}>
                    {r.shares_outstanding != null
                      ? t('stakeHistory.restatedOf', { shares: r.shares_outstanding.toLocaleString(i18n.language) })
                      : t('stakeHistory.restated')}
                  </span>
                )}
                <span className="stake-history__source">
                  {[r.source_name || r.source_id, r.filing_type].filter(Boolean).join(' · ')}
                  {r.source_url && (
                    <>
                      {' '}
                      <a href={r.source_url} target="_blank" rel="noreferrer" aria-label={t('menu.viewSource')}>
                        <FiExternalLink size={11} />
                      </a>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

/** RelTarget from a HAS_ROLE relationship. Role rows previously omitted
 *  `stale` and `assertedBy` although RoleRelationship carries both — so a
 *  stale or corroborated role could never dim or show its sources. */
function relFromRole(rel: RoleRelationship | undefined, ids: {
  fromId: string; toId: string; role: string; label?: string
  sourceName?: string | null
}): RelTarget {
  return {
    targetKind: 'role',
    fromId: ids.fromId, toId: ids.toId, role: ids.role, label: ids.label,
    sourceUrl: rel?.source_url,
    sourceName: ids.sourceName ?? undefined,
    assertedBy: rel?.asserted_by,
    stale: rel?.stale,
    filedDate: rel?.source_date,
    readFrom: rel?.read_from,
    endSourceUrl: safeHref(rel?.until_source_url),
    endReadByModel: !!rel?.until_read_by_model,
  }
}

/** "12", or "≥ 12" when the walk behind the figure was capped and the
 *  figure is a lower bound. The chip and the menu pluralise on the number
 *  itself (`count`) and print this (`n`). */
function belowText(n: number, bound?: boolean): string {
  return (bound && n > 0 ? '≥ ' : '') + n.toLocaleString()
}

/** "12 subsidiaries": the companies under a subsidiary at any level — what tells a
 *  holding company from a shell in a flat Exhibit 21 list, where no stake is
 *  stated. Nothing below, nothing said; the row's order is not changed by it. */
function BelowBadge({ n, bound }: { n: number | null | undefined; bound?: boolean }) {
  const { t } = useTranslation()
  if (n == null || n <= 0) return null
  return (
    <span className="rel-item__below" title={t('panel.companiesBelowHint')}>
      {t('panel.companiesBelow', { count: n, n: belowText(n, bound) })}
    </span>
  )
}

/** The ownership badge with the subsidiaries chip beneath it, as one column
 *  at the row's end; just the badge where there is nothing to say. */
function WithBelow({ n, bound, children }: { n: number | null | undefined; bound?: boolean; children: React.ReactNode }) {
  if (n == null || n <= 0) return <>{children}</>
  return <span className="rel-item__stack">{children}<BelowBadge n={n} bound={bound} /></span>
}

/** What a holding's percentage is a percentage OF, where it is not the
 *  company's own shares — one fund of an umbrella trust, preferred shares, a
 *  note series (`security_kind`, findings item 239). Without the word the
 *  number reads as a stake in the company, and the total as a mistake. */
const SECURITY_KINDS = ['fund_series', 'preferred', 'debt'] as const
/** A filing whose share count and percentage cannot both be true — 1 share
 *  filed as 10 % of Kraft Heinz (`count_contradicts_percent`, findings item
 *  289). The row shows what was filed; the word says why it is dimmed and
 *  why the total leaves it out. */
function ContradictionBadge({ rel }: { rel?: OwnsRelationship | null }) {
  const { t } = useTranslation()
  if (!rel?.count_contradicts_percent) return null
  return (
    <span className="contradiction-badge" data-testid="contradiction-badge" title={contradictionHint(t, rel.shares, rel.stake_percent)}>
      {t('panel.contradiction')}
    </span>
  )
}

function contradictionHint(t: TFunction, shares?: number | null, pct?: number | null): string {
  return shares != null && pct != null
    ? t('panel.contradictionHint', { shares: shares.toLocaleString(), pct })
    : t('panel.contradictionHintPlain')
}

function SecurityKindBadge({ rel }: { rel?: OwnsRelationship | null }) {
  const { t } = useTranslation()
  const kind = SECURITY_KINDS.find(k => k === rel?.security_kind)
  if (!kind) return null
  return (
    <span className="security-kind-badge" data-testid="security-kind-badge"
          title={[t(`panel.securityKindHint.${kind}`), rel?.share_class].filter(Boolean).join(' — ')}>
      {t(`panel.securityKind.${kind}`)}
    </span>
  )
}

/** "54% of Class A": what a filing group reports, where that is no share of the
 *  votes (backend findings item 378) — beside the votes the company's own table
 *  states for it, or beside none. And "of Class B" beside the percentage of the
 *  row, a holder's own or a group's, where the server cannot say what part of
 *  the company it is (`of_class`, item 330). Never both (`classPartOnRow`). */
function ClassPartBadge({ rel }: { rel?: OwnsRelationship | null }) {
  const { t } = useTranslation()
  const part = classPartOnRow(rel)
  if (!part && !rel?.of_class) return null
  const cls = (part ? part.cls : rel?.of_class?.name) ?? t('panel.oneClass')
  return (
    <span className="security-kind-badge" data-testid="class-part-badge"
          title={[t(part ? 'panel.classPartHint' : 'panel.ofClassHint'), rel?.share_class].filter(Boolean).join(' — ')}>
      {part ? t('panel.classPart', { pct: part.pct, cls }) : t('panel.ofClass', { cls })}
    </span>
  )
}

/** "as of Sep 2026": the month a figure is of, where a reader has to know it. That of the
 *  holder's own quarterly list, where it stands for a report too old for today; and in an
 *  earlier report's row that of the report (backend findings item 283). Not that of a list
 *  beside a report in force, which is newer than the figures around it (item 493). */
function AsOfBadge({ rel, earlier = false }: { rel?: OwnsRelationship | null; earlier?: boolean }) {
  const { t, i18n } = useTranslation()
  const list = rel?.own_list_why ? rel.listed_day : null
  const day = list ?? (earlier ? rel?.event_date ?? rel?.source_date : null)
  const month = formatDate(day?.slice(0, 7), i18n.language)
  if (!month) return null
  const was = rel?.reported?.stake_percent
  return (
    <span className="rel-item__asof" data-testid="as-of-badge"
          title={list == null ? undefined
            : t('panel.listedHint', { date: formatDate(list, i18n.language) })
              + (was == null ? '' : ` ${t('panel.listedReported', { pct: percentText(was, rel?.reported?.stake_is_upper_bound) })}`)}>
      {t('panel.asOfMonth', { month })}
    </span>
  )
}

/** "Class A + C" on the one line of a holder with shares of both (backend findings items
 *  474 and 375), the word they share once: how much of each, and by which source, on
 *  hover and in the row's menu. */
function ClassesBadge({ rel }: { rel?: OwnsRelationship | null }) {
  const { t, i18n } = useTranslation()
  if (!rel?.classes?.length) return null
  const names = rel.classes.map(c => c.name ?? t('panel.oneClass'))
  const word = names[0].slice(0, names[0].indexOf(' ') + 1)
  const shared = word && names.every(n => n.startsWith(word))
  return (
    <span className="security-kind-badge" data-testid="classes-badge" title={classesText(rel.classes, t, i18n.language)}>
      {names.map((n, i) => shared && i ? n.slice(word.length) : n).join(' + ')}
    </span>
  )
}

/** "and 23 others" after the filer of a joint report that states more than the
 *  filer's own line (utils/coFilers, backend findings item 385): the percentage
 *  beside it is the report's. In the holder's own list the row bears the name of
 *  the company held, so the words stand in a badge of their own, "with 23 others". */
function OthersInReport({ rel, badge = false }: { rel?: OwnsRelationship | null; badge?: boolean }) {
  const { t } = useTranslation()
  const count = othersInReport(rel)
  if (!count) return null
  const own = lineFigure(rel?.own_line)
  const title = t('panel.othersHint') + (own ? ` ${t('menu.ownLine')}: ${own}` : '')
  return badge
    ? <span className="security-kind-badge" data-testid="others-badge" title={title}>{t('panel.withOthers', { count })}</span>
    : <span className="rel-item__place" data-testid="and-others" title={title}> {t('panel.andOthers', { count })}</span>
}

function RelRow({ node, onNavigate, rel, focusId, unknownFor, children }: {
  node: NodeData | null
  onNavigate?: (n: NodeData) => void
  rel?: RelTarget
  /** Graph node this row stands for — the graph grows it while the row is in focus. */
  focusId?: string
  /** As-of view: the year the sources do not document this relationship for —
   *  the row is dimmed like the edge on the canvas, with the reason on hover. */
  unknownFor?: string | null
  children: React.ReactNode
}) {
  const { t, i18n } = useTranslation()
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const [reporting, setReporting] = useState(false)
  // The stake series beneath the row, opened by its toggle or the menu.
  const [historyOpen, setHistoryOpen] = useState(false)
  // Unconditional: a hook cannot be called behind an `if`, and a row with
  // nothing to offer simply never opens the menu.
  const press = useLongPress(at => { if (rel) setMenuAt(at) })

  // No node means there is no entity to describe (free float, a missing owner),
  // so no marker rather than a meaningless grey one.
  const body = <>{node ? <TypeMarker node={node} /> : null}{children}</>
  // Dimmed when the staleness pass has marked the assertion, with the reason on
  // hover. Still clickable, still reportable: dimming is a statement about
  // confidence, not a removal.
  // … and when the filing's own numbers contradict each other (item 289).
  const staleCls = (rel?.stale || rel?.contradicts ? ' rel-item--stale' : '') + (unknownFor ? ' rel-item--unknown' : '')
  // The reason the backend recorded, in the Timeline's words — a holder's
  // last report at 5 % or less is dimmed the day it is filed, and "not
  // confirmed for over six months" on a three-week-old filing was wrong
  // (Barclays on Mercer International). Without a reason, the general hint.
  const staleWhy = !rel?.stale ? undefined
    : rel.staleReason && rel.staleSince
      ? t(staleReasonKey(rel.staleReason), { date: formatDate(rel.staleSince, i18n.language) })
      : t('trust.staleHint')
  const contradictWhy = rel?.contradicts ? contradictionHint(t, rel.shares, rel.stake) : undefined
  const staleTitle = unknownFor ? t('asOf.rowHint', { year: unknownFor }) : (staleWhy ?? contradictWhy)
  const focusAttr = focusId ? { [FOCUS_ATTR]: focusId } : {}
  const row = (node && node.id && onNavigate)
    ? <button type="button" className={`rel-item rel-item--clickable${staleCls}`}
              title={staleTitle} onClick={() => onNavigate(node)} {...focusAttr}>{body}</button>
    : <div className={`rel-item${staleCls}`} title={staleTitle} {...focusAttr}>{body}</div>
  if (!rel) return row

  // What this particular filing says. Each line appears only if the filing
  // stated it, so a Wikidata edge shows none of them and its menu is unchanged.
  const details: MenuDetail[] = []
  if (rel.shareClass) details.push({ label: t('menu.class'), value: rel.shareClass })
  // what a filing group reports of that class, where it is no share of the votes
  // and not the number the next line gives
  if (rel.classPart != null && rel.classPart !== rel.stake) details.push({ label: t('menu.classPart'), value: `${rel.classPart}%` })
  // The number the row shows, named for the reading it is in (the Ownership /
  // Voting power switch, utils/stakeView) and for what it stands on: a share
  // of the whole company is not the percentage the filing states.
  if (rel.stake != null) {
    details.push(rel.stakeView === 'voting'
      ? { label: t('menu.votingPower'),
          value: rel.stakeBasis === 'ownership' ? t('menu.votesAsOwned', { pct: rel.stake }) : `${rel.stake}%` }
      : { label: t(rel.stakeView ? 'menu.ownership' : 'menu.stake'),
          value: rel.stakeBasis === 'company' ? t(rel.atLeast ? 'menu.ofWholeCompanyAtLeast' : 'menu.ofWholeCompany', { pct: rel.stake })
            : rel.atLeast ? t('ownershipType.atLeast', { pct: rel.stake })
            : rel.stakeBasis === 'merger' ? t('menu.estimated', { pct: rel.stake })
            : rel.stakeUpperBound ? t('menu.lessThan', { pct: rel.stake })
            : rel.ofClass ? t('panel.classPart', { pct: rel.stake, cls: rel.ofClass.name ?? t('panel.oneClass') }) : `${rel.stake}%` })
  }
  // … and what is owned, where the votes are another number or nobody states them:
  // what follows is of these shares ("The percentage above is of these").
  if (rel.stakeView === 'voting' && rel.otherPct != null && rel.otherPct !== rel.stake) {
    details.push({ label: t('menu.ownership'), value: rel.otherAtLeast ? t('ownershipType.atLeast', { pct: rel.otherPct }) : `${rel.otherPct}%` })
  }
  // Of the filed percentage, what the holder holds today: the rest are shares
  // it may still receive, which the filing counts and the total does not.
  if (rel.held) {
    details.push({ label: t('menu.held'), wide: true,
                   value: t(rel.held.day ? 'menu.heldValueList' : 'menu.heldValue',
                            { pct: heldPctLabel(rel.held), shares: rel.held.shares.toLocaleString(),
                              date: formatDate(rel.held.day, i18n.language) }) })
  }
  if (rel.classes?.length) details.push({ label: t('menu.classes'), wide: true, value: classesText(rel.classes, t, i18n.language) })
  // The figure of the holder's own quarterly list, and what its last report had said:
  // two counts of two days, each in a sentence of its own.
  if (rel.listedDay && rel.shares != null) {
    details.push({ label: t('menu.ownList'), wide: true,
                   value: t('menu.ownListValue', { shares: rel.shares.toLocaleString(), date: formatDate(rel.listedDay, i18n.language) }) })
    details.push({ label: t('menu.lastReport'), wide: true, value: reportedText(rel, t, i18n.language) })
  }
  if (rel.listConfirms) {
    details.push({ label: t('menu.ownList'), wide: true, value: t('menu.ownListConfirms', { date: formatDate(rel.listConfirms, i18n.language) }) })
  }
  // An estimate says what it is made of: the number from the holder's own
  // statement, and what it held of the company that merged in (item 309).
  if (rel.merger) {
    details.push({ label: t('menu.merger'), wide: true,
                   value: t('menu.mergerValue', { recalculated: roundedPct(rel.merger.recalculated),
                                                  target: roundedPct(rel.merger.target_pct),
                                                  name: rel.merger.target_name ?? '?',
                                                  date: formatDate(rel.merger.day, i18n.language) }) })
  }
  // … and what the source filed, where neither reading is that number:
  // "81.2 % of Class A" beside the 75.17 % of the company it comes to, "35.9 %"
  // beside the 27.58 its count is of the shares there are now.
  if (!rel.listedDay && (rel.stated?.another || (rel.stakeView && rel.filedPct != null && rel.filedPct !== rel.stake
      && !(rel.stakeView === 'voting' && rel.filedPct === rel.otherPct)))) {
    details.push({ label: t('menu.asFiled'), value: `${rel.stated?.pct ?? rel.filedPct}%` })
  }
  // Only when it differs from the stake: on a lone filer the two are the same
  // number and repeating it would imply a distinction that isn't there. When it
  // exceeds the stake the row shows a ⚡ marker and nothing else, so this line
  // carries the comparison the marker stands for — Altria votes 51.9% of AB
  // InBev while holding 8.1% of it.
  // (In the voting-power reading the row's number IS the vote, so this never fires there.)
  if (rel.votingPct != null && rel.votingPct !== rel.stake) {
    const exceeds = rel.stake != null && rel.votingPct > rel.stake
    details.push({
      label: t('menu.voting'),
      value: exceeds ? t('menu.votingExceeds', { pct: rel.votingPct, stake: rel.stake })
                     : `${rel.votingPct}%`,
    })
  }
  // What hangs below it, at any level. Zero is said here, where the question
  // was asked, though the row stays silent about it.
  if (rel.descendants != null) {
    details.push({ label: t('menu.below'), value: belowText(rel.descendants, rel.descendantsBound) })
  }
  // The count, and the total it is a fraction of. Shown under the stake so the
  // percentage above can be checked rather than taken on trust.
  // A total newer than the filing says so: the count is the filing's,
  // the total (and with it the stake above) the issuer's latest.
  const ofTotal = (count: number) => rel.sharesOutstanding == null ? count.toLocaleString()
    : t(rel.denominatorDate ? 'menu.sharesOfAsOf' : 'menu.sharesOf',
        { shares: count.toLocaleString(), total: rel.sharesOutstanding.toLocaleString(),
          date: formatDate(rel.denominatorDate, i18n.language) })
  if (rel.shares != null && !rel.listedDay) details.push({ label: t('menu.shares'), value: ofTotal(rel.shares) })
  // The bloc's own count, under the percentage it produces. Its own line
  // rather than folded into the Voting one, which already carries a
  // comparison and would become unreadable. Only where it is another number
  // than the one above: who reports jointly votes what they hold together,
  // the parties of a pact the shares of others as well (backend findings
  // item 394). The total stands beside it where no count of their own does.
  if (rel.votingShares != null && rel.votingShares !== rel.shares) {
    details.push({ label: t('menu.votingShares'),
                   value: rel.shares == null ? ofTotal(rel.votingShares) : rel.votingShares.toLocaleString() })
  }
  // Who else filed the statement — a fund family, a parent with its parts —
  // each with its own figure where it states another. Under the counts they
  // belong to, across the menu: ten names beside a label wrap a word a line.
  if (rel.coFilers?.length) {
    details.push({ label: t('menu.coFilers'), wide: true,
                   value: coFilersText(rel.coFilers, count => t('menu.coFilersMore', { count })) })
  }
  if (rel.ownLine) details.push({ label: t('menu.ownLine'), value: rel.ownLine })
  // The day the numbers were true, above the day they were said — only when
  // the filing states one and it differs (a 13G/A of a quarter-end, filed weeks on).
  // Not beside a list's figure, whose day is another: there the last report has its own line.
  const asOf = formatDate(rel.eventDate, i18n.language), filed = formatDate(rel.filedDate, i18n.language)
  if (asOf && asOf !== filed && !rel.listedDay) details.push({ label: t('menu.asOf'), value: asOf })
  if (filed && !rel.listedDay) details.push({ label: t('menu.filed'), value: filed })
  // Time travel: the percentage on the row is a past statement, not the
  // edge's current number — say which day it was stated on.
  const stakeAsOf = formatDate(rel.stakeAsOf, i18n.language)
  if (stakeAsOf) details.push({ label: t('menu.stakeAsOf'), value: stakeAsOf })
  // How surely it was read. The row badges only the two weak grades; the menu
  // names every one, so a reader can see that a silent row is a structured
  // field and not merely ungraded.
  if (rel.readFrom) {
    details.push({ label: t('menu.readFrom'),
                   value: t(`trust.readFrom.${rel.readFrom}`) + (rel.readByModel ? ` · ${t('trust.readFrom.model')}` : '') })
  }
  // … and the same of the seat's end, which another record states.
  if (rel.endReadByModel) details.push({ label: t('menu.end'), value: t('trust.readFrom.model') })
  // Why the row is dimmed — in the menu too: a touch screen has no hover.
  if (staleWhy) details.push({ label: t('menu.dimmed'), value: staleWhy, wide: true })
  if (contradictWhy) details.push({ label: t('menu.dimmed'), value: contradictWhy, wide: true })
  // Shares counted in another owner's stake: whose, whether the total left
  // this one out for it, the filing's own words, and that a model read them —
  // the reader must be able to check a reading no parser made.
  const counted = rel.countedIn
  if (counted) {
    // the sentences go under their labels, across the menu: beside a label they
    // wrapped to a word a line on a phone
    details.push({ label: t('menu.countedIn'),
                   value: counted.leftOut ? t('menu.countedInNotAdded', { name: counted.name }) : counted.name,
                   wide: counted.leftOut })
    if (counted.via) details.push({ label: t('menu.countedInVia'), value: counted.via })
    if (counted.quote) details.push({ label: t('menu.countedInQuote'), value: `“${counted.quote}”`, wide: true })
    if (counted.marked) details.push({
      wide: true,
      label: t('menu.countedInRead'),
      value: t(`trust.countedInRead.${counted.readFrom ?? 'unknown'}`)
             + (counted.basis ? ` · ${t(`trust.countedInBasis.${counted.basis}`)}` : ''),
    })
  }

  // Provenance first, then the record, then the complaint — the order you would
  // read it in: where did this come from, let me see it, this is wrong.
  const items = [
    // Omitted rather than disabled when the relationship has no record to open:
    // a dead menu item invites a click that does nothing.
    ...(rel.sourceUrl ? [{
      key: 'source',
      label: linkHost(rel.sourceUrl) ?? t('menu.viewSource'),
      icon: <FiExternalLink size={12} />,
      onSelect: () => window.open(rel.sourceUrl as string, '_blank', 'noopener,noreferrer'),
    }] : []),
    // The record that says when a seat ends, where it is not the one that says
    // who holds it: an 8-K beside a Form 4.
    ...(rel.endSourceUrl && rel.endSourceUrl !== rel.sourceUrl ? [{
      key: 'end-source',
      label: t('menu.endSource'),
      icon: <FiExternalLink size={12} />,
      onSelect: () => window.open(rel.endSourceUrl as string, '_blank', 'noopener,noreferrer'),
    }] : []),
    // The holder's own quarterly list, and its report on another class of shares,
    // where a figure of the row is theirs.
    ...(rel.ownSources ?? []).filter(s => s.url !== rel.sourceUrl).map(s => ({
      key: `own-${s.url}`,
      label: s.cls ? t('menu.reportOn', { cls: s.cls }) : t('menu.ownListSource'),
      icon: <FiExternalLink size={12} />,
      onSelect: () => window.open(s.url, '_blank', 'noopener,noreferrer'),
    })),
    // The filing the "counted in" mark was read from — the issuer's table or
    // the other holder's statement, which need not be this row's own source.
    ...(counted?.sourceUrl && counted.sourceUrl !== rel.sourceUrl ? [{
      key: 'counted-source',
      label: t('menu.countedInSource'),
      icon: <FiExternalLink size={12} />,
      onSelect: () => window.open(counted.sourceUrl as string, '_blank', 'noopener,noreferrer'),
    }] : []),
    // The series behind the stake — only where a source changed its number
    // (the backend marks those rows), so the item never opens an empty list.
    ...(rel.stakeHistory ? [{
      key: 'history', label: t('menu.stakeHistory'), icon: <FiTrendingUp size={12} />,
      onSelect: () => setHistoryOpen(true),
    }] : []),
    { key: 'report', label: t('menu.reportRelationship'), icon: <FiFlag size={12} />,
      onSelect: () => setReporting(true) },
  ]

  return (
    <>
      <div className="rel-row" {...press}>
        {row}
        {rel.stakeHistory && (
          <button type="button" className="rel-row__history" aria-expanded={historyOpen}
                  title={t('menu.stakeHistory')} aria-label={t('menu.stakeHistory')}
                  onClick={e => { e.stopPropagation(); setHistoryOpen(o => !o) }}>
            <FiTrendingUp size={13} />
          </button>
        )}
        <ActionMenu items={items} details={details}
                    header={(rel.assertedBy && rel.assertedBy.length > 1
                              ? rel.assertedBy.join(' + ')
                              : rel.sourceName) || undefined}
                    position={menuAt} onClose={() => setMenuAt(null)} />
      </div>
      {/* beside the row, not in it: the row takes a right click and a long press for its
          menu, and the note's field needs them to paste */}
      {reporting && (
        <ReportModal targetKind={rel.targetKind} targetLabel={rel.label ?? ''}
                     fromId={rel.fromId} toId={rel.toId} role={rel.role}
                     onClose={() => setReporting(false)} />
      )}
      {historyOpen && <StakeHistoryList fromId={rel.fromId} toId={rel.toId} />}
    </>
  )
}

/** The subsidiary list in "all levels" mode: the whole tree, depth-first, each
 *  company indented under its parent. Siblings in the panel's usual order
 *  (largest stake first, then by name). The count is the WHOLE tree's size,
 *  which the backend counts on past its node cap; a capped tree says so at the
 *  top, before the rows, where a reader sees it before scrolling 2,000 lines. */
function SubsidiaryTreeList({ tree, onNavigate, sourceName, asOf = null }: {
  tree: SubsidiaryTree
  onNavigate?: (node: NodeData) => void
  sourceName: Map<string, string>
  /** Time travel: rows the sources do not document for the day are dimmed. */
  asOf?: string | null
}) {
  const { t, i18n } = useTranslation()
  const places = useMemo(() => namesakeCountries(tree.nodes.map(n => n.entity), i18n.language),
                         [tree, i18n.language])
  const rows = useMemo(() => {
    const relOf = new Map(tree.edges.map(e => [`${e.from_id}\u0000${e.to_id}`, e.relationship]))
    const kids = new Map<string, SubsidiaryTree['nodes']>()
    for (const n of tree.nodes) {
      if (!kids.has(n.parent_id)) kids.set(n.parent_id, [])
      kids.get(n.parent_id)!.push(n)
    }
    const rel = (n: SubsidiaryTree['nodes'][number]) => relOf.get(`${n.parent_id}\u0000${n.entity.id}`)
    const order = byStakeDesc<SubsidiaryTree['nodes'][number]>(
      n => rel(n)?.stake_percent, n => entityLabel(n.entity), n => rel(n)?.shares)
    const out: { node: SubsidiaryTree['nodes'][number]; rel: OwnsRelationship | undefined }[] = []
    const walk = (parentId: string) => {
      for (const n of [...(kids.get(parentId) ?? [])].sort(order)) {
        out.push({ node: n, rel: rel(n) })
        walk(n.entity.id)
      }
    }
    walk(tree.root_id)
    return out
  }, [tree])

  const total = tree.total ?? tree.nodes.length
  return (
    <Section title={t('panel.subsidiariesAllLevels')} count={total}>
      {tree.truncated && (
        <div className="panel-section__cut" role="note">
          {tree.total != null
            ? t('toast.treeTruncatedOf', { count: tree.nodes.length, total: tree.total.toLocaleString(i18n.language) })
            : t('toast.treeTruncated', { count: tree.nodes.length })}
        </div>
      )}
      {rows.map(({ node: n, rel }) => (
        <div key={n.entity.id} className="rel-tree__row" data-depth={n.depth}
             style={{ paddingLeft: `${(n.depth - 1) * 14}px` }}>
          <RelRow node={entityToNode(n.entity)} onNavigate={onNavigate} focusId={n.entity.id}
            unknownFor={asOf && rowPresence(n.entity, rel, asOf) === 'unknown' ? asOfYear(asOf) : null}
            rel={relFromOwns(rel, { fromId: n.parent_id, toId: n.entity.id, label: n.entity.name,
                                    sourceName: sourceName.get(rel?.source_id ?? ''),
                                    descendantsBound: tree.truncated })}>
            <CompanyName e={n.entity} place={places.get(n.entity.id)} />
            <SecurityKindBadge rel={rel} />
            <ClassPartBadge rel={rel} />
            <ClassesBadge rel={rel} />
            <OthersInReport rel={rel} badge />
            <ContradictionBadge rel={rel} />
            {/* no fold in the tree: what hangs below such a holding would go with it */}
            <AsOfBadge rel={rel} earlier={isEarlierReport(rel, asOf)} />
            <WithBelow n={rel?.descendants} bound={tree.truncated}>
              <OwnershipBadge type={rel?.ownership_type} percent={rel?.stake_percent} shares={rel?.shares}
                              upperBound={isUpperBound(rel)} atLeast={rel?.partial} />
            </WithBelow>
          </RelRow>
        </div>
      ))}
    </Section>
  )
}

interface EntityOverviewProps {
  profile: FullProfile
  sources: Source[]
  stakeFilter?: StakeFilter
  /** The whole subsidiary tree ("all levels"); null = the flat list of direct holdings. */
  tree?: SubsidiaryTree | null
  asOf?: string | null
  onExportPng?: () => void
  /** The company's spreadsheet, built server-side; given the entity's id. */
  onExportSpreadsheet?: (entityId: string) => void
  onViewOnMap?: () => void
  onShare?: () => void
  onNavigate?: (node: NodeData) => void
  node: NodeData
  onReScrape?: (node: NodeData) => void
  /** Whether this reader may refresh (signed in, verified). The button is shown
   *  either way; without it the button is muted and says to sign in. */
  canReScrape?: boolean
  refreshingId?: string | null
  /** The box picked in the graph: a collapsed group holding its row opens. */
  graphPickId?: string | null
  /** Rows appeared or vanished (a group opened): the row markers re-run. */
  onRowsChange?: () => void
}

function credibilityColor(score: number): string {
  if (score >= 70) return 'var(--text-success)'
  if (score >= 40) return 'var(--text-warning)'
  return 'var(--text-danger)'
}

// Collapsible provenance list — the sources behind a node's facts. Shared by the
// entity and person panels. The image is provenance too: its row names the
// file, the licence and the author, so a reader finds the credit where
// every other source is explained, not only under the picture.
function SourcesSection({ sources, image = null, imageKind = 'entity' }: {
  sources: Source[]; image?: MediaImage | null; imageKind?: 'entity' | 'person'
}) {
  const { t, i18n } = useTranslation()
  if (!sources.length && !image) return null
  return (
    <CollapsibleSection title={t('panel.sources')} count={sources.length + (image ? 1 : 0)}>
      {image && (
        <div className="source-item" data-testid="image-source">
          <div className="source-item__header">
            <a className="source-item__name" href={image.file_page} target="_blank" rel="noreferrer">
              <FiExternalLink size={11} /> {image.source} · {t(imageKind === 'person' ? 'panel.photoCredit' : 'panel.logoCredit')}
            </a>
          </div>
          <div className="source-item__prov">
            <span>{image.license}</span>
            {image.author && <span>{image.author}</span>}
          </div>
        </div>
      )}
      {sources.map((s, i) => {
        const reported    = formatDate(s.source_date, i18n.language)
        const lastChecked = formatDate(s.last_scraped_at, i18n.language)
        // "SEC EDGAR · 13F" — a source can contribute several KINDS of record
        // (a 13G stake beside a 13F position), and the kind is what tells a
        // reader which register rules the fact lives under.
        const label = s.filing_type ? `${s.name} · ${s.filing_type}` : s.name
        return (
          <div key={`${s.id}-${s.url ?? ''}-${i}`} className="source-item">
            <div className="source-item__header">
              {s.url
                ? <a className="source-item__name" href={s.url} target="_blank" rel="noreferrer">
                    <FiExternalLink size={11} /> {label}
                  </a>
                : <span className="source-item__name">{label}</span>
              }
              <ReadingBadge rel={s} />
              <span className="source-type-badge">{s.type}</span>
            </div>
            <div className="credibility-bar" title={`${t('panel.credibility')}: ${s.credibility_score}/100`}>
              <div
                className="credibility-bar__fill"
                style={{ width: `${s.credibility_score}%`, background: credibilityColor(s.credibility_score) }}
              />
            </div>
            <span className="credibility-score" style={{ color: credibilityColor(s.credibility_score) }}>
              {s.credibility_score}/100
            </span>
            {(reported || lastChecked) && (
              <div className="source-item__prov">
                {reported    && <span>{t('panel.reported',    { date: reported })}</span>}
                {lastChecked && <span>{t('panel.lastChecked', { date: lastChecked })}</span>}
              </div>
            )}
          </div>
        )
      })}
    </CollapsibleSection>
  )
}

// Only surface source statements for entities collapsed from several filings — a
// single opaque statement id per node is noise. For a collapsed party (e.g. a
// government re-declared per controlled company) every declaring PSC statement is
// shown, so per-statement provenance stays visible after the merge.
export function showSourceStatements(ids?: string[]): boolean {
  return (ids?.length ?? 0) >= 2
}

function SourceStatements({ ids }: { ids?: string[] }) {
  const { t } = useTranslation()
  if (!ids || !showSourceStatements(ids)) return null
  return (
    <CollapsibleSection title={t('panel.sourceStatements')} count={ids.length}>
      <ul className="source-statements">
        {ids.map(id => <li key={id} className="source-statements__id">{id}</li>)}
      </ul>
    </CollapsibleSection>
  )
}

function EntityOverview({ profile, sources, onExportPng, onExportSpreadsheet, onViewOnMap, onShare, onNavigate, node, onReScrape, canReScrape = true, refreshingId, stakeFilter = ANY_STAKE, tree = null, asOf = null, graphPickId = null, onRowsChange }: EntityOverviewProps) {
  const { t, i18n } = useTranslation()
  const { entity, counts, industry = null, owners = [], subsidiaries = [], executives = [], dual_listed = [],
          succeeded_by = [], replaces = [], ownership, cross_holdings = [], registered_address: sameAddress = null,
          group_members: groupParties = [], former_members: formerParties = [],
          voting_groups: votingGroups = [] } = profile
  // Which source asserted each relationship, for the row menu's header — the
  // edge's own source_id, not the node's source list.
  const sourceName = sourceNames(sources)
  // the legal name and the register's Latin one, in the viewer's order
  const names = displayName(entity)

  // The stake filter shared with the graph hides small DISCLOSED holdings from
  // the list too (undisclosed stakes are kept — keepsEdge keeps null). The
  // section count stays the server total, as it already does for capped lists.
  // In the as-of view a row absent on the day (the server already drops those,
  // but a party founded later is decided here) goes; one the sources do not
  // document for the day stays, dimmed — the same answer the canvas gives.
  const unknownYear = asOf ? asOfYear(asOf) : null
  // An insider holding stated as a count alone is judged by the share total a
  // neighbour's filing states (borrowedTotal) — the owners are all holders of
  // this one company.
  const ownerFacts = owners.map(o => stakeFacts(o.relationship))
  const ownersShown = owners
    .filter((_, i) => keepsEdge(stakePctAmong(ownerFacts[i], ownerFacts), stakeFilter))
    .filter(o => rowPresence(o.owner, o.relationship, asOf) !== 'absent')
  // Owners whose shares are counted in another owner's stake: the other's
  // name for the row, and how many shown rows the total left out for it.
  const ownerNames = new Map(owners.flatMap(o => o.owner ? [[o.owner.id, ownerName(o.owner)] as [string, string]] : []))
  const countedShown = ownersShown.filter(o =>
    countedInOf(o.relationship, o.owner?.id, ownerNames, ownership?.counted_in)?.leftOut).length
  // A person owner is never a namesake company; only entities can carry a country
  const ownerPlaces = namesakeCountries(
    ownersShown.map(o => (o.owner && 'name' in o.owner ? o.owner : null)), i18n.language)
  const subsidiariesShown = subsidiaries
    .filter(s => keepsEdge(effectiveStakePct(s.relationship?.stake_percent, s.relationship?.shares, s.relationship?.shares_outstanding), stakeFilter))
    .filter(s => rowPresence(s.entity, s.relationship, asOf) !== 'absent')
  const unknownRow = (party: Entity | Person | null | undefined, rel: Tenure | null | undefined) =>
    unknownYear && rowPresence(party, rel, asOf) === 'unknown' ? unknownYear : null
  // The logo comes through our API with its licence credit (the stored
  // logo_url is what the server resolves; the browser never loads it).
  const image = useMediaImage('entity', entity.id)

  // Surface founders in their own section rather than buried among executives.
  const seenFounders = new Set<string>()
  const executivesShown = executives.filter(e => edgePresence(e.role, asOf) !== 'absent')
  const founders = executivesShown.filter(e => {
    if (e.role?.role !== 'Founder' || seenFounders.has(e.person.id)) return false
    seenFounders.add(e.person.id)
    return true
  })
  // Founders above come from every source; the officers are the register's
  // list where there is one (`listedExecutives`).
  const otherExecutives = listedExecutives(executivesShown)
  const wikidataLeftOut = executivesShown.filter(e => e.role?.role !== 'Founder').length - otherExecutives.length

  // The largest first, and the reports too old to stand for today behind them,
  // folded away (`EarlierReports`).
  const ownersSorted = [...ownersShown].sort(byStakeDesc(
    o => o.relationship?.stake_percent,
    o => o.owner ? ownerName(o.owner) : '',
    o => o.relationship?.shares,
  ))
  const ownersNow = ownersSorted.filter(o => !isEarlierReport(o.relationship, asOf))
  const ownersBefore = ownersSorted.filter(o => isEarlierReport(o.relationship, asOf))
  // The rows that read "at least": the total counts more of them where the stake
  // filter hides the small ones, and a sentence about those would name no row.
  const partialShown = ownership?.partial_owners ? ownersNow.filter(o => o.relationship?.partial).length : 0
  const ownerRow = (o: OwnerEntry, i: number) => {
    const counted = countedInOf(o.relationship, o.owner?.id, ownerNames, ownership?.counted_in)
    return (
    <RelRow key={i} node={o.owner ? ownerToNode(o.owner) : null} onNavigate={onNavigate}
      focusId={o.owner?.id} unknownFor={unknownRow(o.owner, o.relationship)}
      rel={o.owner
        ? relFromOwns(o.relationship, {
            fromId: o.owner.id, toId: entity.id,
            label: ownerName(o.owner),
            sourceName: sourceName.get(o.relationship?.source_id ?? ''),
            countedIn: counted })
        : undefined}>
      <span className="rel-item__name"
            title={o.owner && 'name' in o.owner ? displayName(o.owner).secondary ?? undefined : undefined}>
        {o.owner ? ownerName(o.owner) : '—'}
        {o.owner && !('name' in o.owner) && <DiedMark person={o.owner} />}
        {o.owner && 'name' in o.owner && <DissolvedMark entity={o.owner} />}
        {o.owner && ownerPlaces.has(o.owner.id) && (
          <span className="rel-item__place"> ({ownerPlaces.get(o.owner.id)})</span>
        )}
        <OthersInReport rel={o.relationship} />
        {o.owner && 'name' in o.owner && o.owner.is_nominee && (
          <span className="nominee-badge" title={t('panel.nomineeHint')}>{t('panel.nominee')}</span>
        )}
      </span>
      <CorroborationBadge rel={o.relationship} />
      <ReadingBadge rel={o.relationship} />
      {/* Listed with its own percent, but not added: without a word on
          the row the total reads as a mistake in the list. */}
      {counted?.leftOut && (
        <span className="counted-badge" title={t('panel.notAddedHint', { name: counted.name })}>
          {t('panel.notAdded')}
        </span>
      )}
      <SecurityKindBadge rel={o.relationship} />
      <ClassPartBadge rel={o.relationship} />
      <ClassesBadge rel={o.relationship} />
      <ContradictionBadge rel={o.relationship} />
      {/* Shown as filed, added as held: without a word on the row the
          total reads as a mistake in the list (findings item 253). An earlier
          report is in no total; its menu still has the number. */}
      {o.relationship?.held && !isEarlierReport(o.relationship, asOf) && (
        <span className="held-badge" data-testid="held-badge"
              title={t(o.relationship.held.day ? 'panel.heldHintList' : 'panel.heldHint', {
                filed: filedPct(o.relationship), pct: heldPctLabel(o.relationship.held),
                shares: o.relationship.held.shares.toLocaleString(i18n.language),
                date: formatDate(o.relationship.held.day, i18n.language) })}>
          {t('panel.held', { pct: heldPctLabel(o.relationship.held) })}
        </span>
      )}
      {/* An estimate, not a filed number: the row says so beside it
          (findings item 309). */}
      {o.relationship?.merger && (
        <span className="estimate-badge" data-testid="estimate-badge"
              title={t('panel.estimateHint', {
                recalculated: roundedPct(o.relationship.merger.recalculated),
                target: roundedPct(o.relationship.merger.target_pct),
                name: o.relationship.merger.target_name ?? '?',
                date: formatDate(o.relationship.merger.day, i18n.language),
                pct: o.relationship.stake_percent })}>
          {t('panel.estimate')}
        </span>
      )}
      <AsOfBadge rel={o.relationship} earlier={isEarlierReport(o.relationship, asOf)} />
      <OwnershipBadge
        type={o.relationship?.ownership_type}
        percent={o.relationship?.stake_percent}
        upperBound={isUpperBound(o.relationship)}
        atLeast={o.relationship?.partial}
        shares={o.relationship?.shares}
        // Not on a voting group's own row: "this voting group votes more
        // than it owns" is what a voting group is. The bloc figure is in
        // the row's menu, where it says something.
        votingPct={(o.owner as { type?: string })?.type === 'voting_group'
                     ? null : o.relationship?.voting_power_pct}
      />
    </RelRow>
    )
  }

  // The panel's only branch on entity type. A voting group's "owners" are the
  // parties to the agreement and its "subsidiaries" are the company the bloc
  // controls — the sections hold the right things, only their titles would lie.
  const isGroup = entity.type === 'voting_group'

  // HQ location comes from the entity itself. It used to prefer a linked
  // Location node and fall back to these; the node is gone, so the fallback is
  // now the only path — one place the address lives, one place to keep right.
  const hqCity    = displayAddress(entity.hq_city, entity.hq_city_latin)?.primary
  const hqCountry = entity.hq_country
  const hqText    = [hqCity, hqCountry && countryName(hqCountry, i18n.language)].filter(Boolean).join(', ')

  // Dual-listed companies have multiple domiciles / HQs.
  const countryList = (entity.countries?.length ? entity.countries : (entity.country ? [entity.country] : []))
    .map(c => countryName(c, i18n.language))

  // Where a company chose to be domiciled at a finer grain than the country —
  // Delaware, Ontario, Nevis. Shown only when there is more to say than the
  // country row already says, so a UK company does not get a redundant line.
  const subdivision = entity.jurisdiction_code && isSubdivision(entity.jurisdiction_code)
    ? subdivisionName(entity.jurisdiction_code)
    : null
  const hqList = (entity.hq_locations?.length
    ? entity.hq_locations.map(loc => {
        const [city, cc] = loc.split('|')
        return [city, cc && countryName(cc, i18n.language)].filter(Boolean).join(', ')
      })
    : (hqText ? [hqText] : []))

  // The full HQ address the map pin is geocoded from — previously assembled
  // from the Location node's street/city/state/zip/country.
  const address   = displayAddress(entity.hq_address, entity.hq_address_latin)
  const hasCoords = entity.hq_lat != null && entity.hq_lng != null
  const webRows   = webLinkRows(entity)

  return (
    <div className="panel-body">
      {image && (<>
        <img className="panel-logo" src={image.src} alt={entity.name} />
        <ImageCredit credit={image.credit} kind="entity" />
      </>)}
      <span className={`node-type-badge node-type-badge--${entity.type || 'company'}`}>
        {entity.kind === 'joint_filing'
          ? t('legend.joint_filing')
          : t(`legend.${entity.type || 'company'}`, { defaultValue: entity.type || 'company' })}
      </span>
      {entity.is_nominee && (
        <span className="nominee-badge" title={t('panel.nomineeHint')}>{t('panel.nominee')}</span>
      )}
      <div className="panel-header-row">
        <h1 className="panel-name" lang={languageOf(names.primary, entity.country)}>{names.primary}<DissolvedMark entity={entity} /></h1>
        <NodeActions label={names.primary} nodeId={entity.id} targetKind="entity" onShare={onShare} />
      </div>
      {names.secondary && (
        // The other name, and which it is: the legal name is what the
        // register files the company under; the Latin one is the register's
        // own, stated beside it — nothing here is translated.
        <p className="panel-name-alt">
          <span className="panel-name-alt__name" lang={languageOf(names.secondary, entity.country)}>{names.secondary}</span>
          <span className="panel-name-alt__kind">{t(names.secondaryKind === 'legal' ? 'panel.legalName' : 'panel.latinName')}</span>
        </p>
      )}
      <NodeFlags nodeId={entity.id} />
      {entity.description && <p className="panel-desc">{entity.description}</p>}

      <div className="panel-meta">
        <MetaRow icon={FiMapPin}     label={countryList.length > 1 ? t('panel.countries') : t('panel.country')} value={countryList.join(', ') || null} />
        {subdivision && (
          <MetaRow icon={FiMapPin} label={t('panel.registeredIn')} value={subdivision} />
        )}
        <MetaRow icon={FiCalendar}   label={t('panel.founded')}  value={entity.founded} />
        <MetaRow icon={FiBarChart2}  label={t('panel.revenue')}  value={revenueText(entity, i18n.language)} />
        <MetaRow icon={FiUsers}      label={t('panel.employees')} value={employeesText(entity, i18n.language)} />
        {hqList.length > 0 && <MetaRow icon={FiMapPin} label={hqList.length > 1 ? t('panel.headquarters') : t('panel.hq')} value={hqList.join(' · ')} />}
        {address && address.primary !== hqText && (
          <MetaRow icon={FiMapPin} label={t('panel.address')} value={<AddressText address={address} />} />
        )}
        {hasCoords && (
          <div className="meta-row">
            <FiMapPin className="meta-icon" />
            <span className="meta-label">{t('panel.coordinates')}</span>
            <span className="meta-value">
              {entity.hq_lat!.toFixed(4)}, {entity.hq_lng!.toFixed(4)}
              {onViewOnMap && (
                <button type="button" className="panel-map-link" onClick={onViewOnMap}>
                  {t('panel.viewOnMap')}
                </button>
              )}
            </span>
          </div>
        )}
        {webRows.map(row => (
          <MetaRow key={row.labelKey} icon={row.icon} label={t(row.labelKey)}
                   value={row.value} href={row.href} />
        ))}
      </div>

      {/* Right under the facts at the top: the rest of the facts (collapsed),
          what the company does (folded to its section), then who founded it —
          all about the company itself, before who holds what. */}
      <DetailsSection entity={entity} hasOwners={owners.length > 0} />
      {/* Beneath the details, where the registered address itself stands (the
          user, 2026-11-21): who else gives that address belongs to the facts
          about the company, not among its owners and subsidiaries. */}
      {sameAddress && sameAddress.count > 0 && (
        <SameAddressSection section={sameAddress} onViewOnMap={onViewOnMap} />
      )}
      <SectorSection industry={industry} />
      {founders.length > 0 && (
        <Section title={t('panel.foundedBy')} count={founders.length}>
          {[...founders].sort(byName(f => f.person?.full_name ?? '')).map((f, i) => (
            <RelRow key={i} node={personToNode(f.person)} onNavigate={onNavigate}
              rel={relFromRole(f.role, {
                     fromId: f.person.id, toId: entity.id,
                     role: f.role?.role || 'Founder', label: f.person.full_name,
                     sourceName: sourceName.get(f.role?.source_id ?? '') })}>
              <span className="rel-item__name">{f.person.full_name}<DiedMark person={f.person} /></span>
              <CorroborationBadge rel={f.role} />
              <ReadingBadge rel={f.role} />
            </RelRow>
          ))}
        </Section>
      )}

      {/* Parties to a filing group. Their own section because membership is not
          ownership — they arrive over RELATED_TO, and the owners query cannot
          see them, which is how this section first shipped empty. */}
      {isGroup && (groupParties?.length ?? 0) > 0 && (
        <Section title={t(entity.kind === 'joint_filing' ? 'panel.jointFilers' : 'panel.groupMembers')}>
          {groupParties!.map((m, i) => (
            <RelRow key={i}
                    node={m.kind === 'person'
                            ? personToNode(m.party as Person)
                            : entityToNode(m.party as Entity)}
                    onNavigate={onNavigate}>
              <span className="rel-item__name">{m.kind === 'person' ? (m.party as Person).full_name : entityLabel(m.party as Entity)}
                {m.kind === 'person' && <DiedMark person={m.party as Person} />}</span>
            </RelRow>
          ))}
        </Section>
      )}

      {/* The parties a newer statement of the group no longer names (findings
          item 339). The years are the filings': "until 2026" is the statement
          that stopped naming the party, and a start is shown only where an
          older statement proves the party joined — otherwise the first day
          known is a lower bound, and stating it would invent a start. */}
      {isGroup && (formerParties?.length ?? 0) > 0 && (
        <Section title={t(entity.kind === 'joint_filing' ? 'panel.formerJointFilers' : 'panel.formerGroupMembers')}>
          {formerParties!.map((m, i) => (
            <RelRow key={i}
                    node={m.kind === 'person'
                            ? personToNode(m.party as Person)
                            : entityToNode(m.party as Entity)}
                    onNavigate={onNavigate}>
              <span className="rel-item__name">{m.kind === 'person' ? (m.party as Person).full_name : entityLabel(m.party as Entity)}
                {m.kind === 'person' && <DiedMark person={m.party as Person} />}</span>
              <span className="rel-item__year" data-testid="former-member-years">{tenure({
                since: m.membership?.since_basis === 'newly_listed' ? m.membership?.since : null,
                until: m.membership?.until }, t)}</span>
            </RelRow>
          ))}
        </Section>
      )}

      {ownersShown.length > 0 && (
        <Section title={t('panel.ownedBy')} count={counts?.owners} shown={owners.length}>
          {ownersNow.map(ownerRow)}
          {ownership?.free_float_pct != null && (
            <div className="rel-item">
              <span className="rel-item__name rel-item__name--muted">{t('panel.freeFloat')}</span>
              <span className="ownership-badge ownership-badge--computed">{ownership.free_float_pct}%</span>
            </div>
          )}
          {ownership?.exceeds_100 && (
            <div className="ownership-warning">
              {/* With several securities there is no total; the sum that passed
                  100 % is one security's, named (findings item 110). And where
                  a holder's figure may count shares that are still to be issued,
                  that is a reason too (backend findings item 252). */}
              ⚠ {ownership.exceeds_class
                  ? t('panel.ownershipExceedsClass', { pct: ownership.exceeds_pct, security: ownership.exceeds_class })
                  : t('panel.ownershipExceeds', { pct: ownership.exceeds_pct ?? ownership.disclosed_pct })}
              {!!ownership.unissued_owners && t('panel.ownershipExceedsUnissued', { count: ownership.unissued_owners })}
            </div>
          )}
          {/* Several securities, several denominators — so there is no total to
              show. Say that in place of the total rather than listing per-class
              figures: the class titles are long, and normalisation deliberately
              over-splits them (Televisa names its CPOs four ways), which makes
              a list read as more classes than the company has. Which security a
              given percentage measures is on that relationship's own menu. */}
          {ownership?.multi_class && (
            <div className="ownership-note">{t('panel.multiClassHint')}</div>
          )}
          {/* One class alone, of a company with several: what is left of it is
              not what is left of the company. */}
          {ownership?.one_class && (
            <div className="ownership-note" data-testid="one-class-note">{t('panel.oneClassHint')}</div>
          )}
          {/* The voting-power reading: say that it is one, and how many of
              the holders nobody states a voting power for — they are listed
              without a number and there is no total. */}
          {ownership?.stake_view === 'voting' && (
            <div className="ownership-note" data-testid="voting-reading-note">
              {(ownership.unknown_owners ?? 0) > 0
                ? t('panel.votingReadingPartial', { count: ownership.unknown_owners })
                : t('panel.votingReading')}
            </div>
          )}
          {/* Why the total is lower than the rows add up to. */}
          {(ownership?.held_owners ?? 0) > 0 && (
            <div className="ownership-note" data-testid="held-note">
              {t('panel.heldNote', { count: ownership?.held_owners })}
            </div>
          )}
          {/* Why the total holds a number no filing states. */}
          {(ownership?.merger_owners ?? 0) > 0 && (
            <div className="ownership-note" data-testid="estimate-note">
              {t('panel.estimateNote', { count: ownership?.merger_owners })}
            </div>
          )}
          {/* Listed, and in no figure above: a percentage of another security. */}
          {(ownership?.other_security_owners ?? 0) > 0 && (
            <div className="ownership-note" data-testid="other-security-note">
              {t('panel.otherSecurityNote', { count: ownership?.other_security_owners })}
            </div>
          )}
          {/* Listed, and in no figure above: a filing that states only a ceiling. */}
          {(ownership?.upper_bound_owners ?? 0) > 0 && (
            <div className="ownership-note" data-testid="upper-bound-note">
              {t('panel.upperBoundNote', { count: ownership?.upper_bound_owners })}
            </div>
          )}
          {/* Listed, and in no figure above: a filing whose own numbers disagree. */}
          {(ownership?.contradicted_owners ?? 0) > 0 && (
            <div className="ownership-note" data-testid="contradiction-note">
              {t('panel.contradictionNote', { count: ownership?.contradicted_owners })}
            </div>
          )}
          {countedShown > 0 && (
            <div className="ownership-note" data-testid="counted-in-note">
              {t('panel.countedInNote', { count: countedShown })}
            </div>
          )}
          {/* In the total, where there is one, with the least they have. */}
          {partialShown > 0 && ownership?.disclosed_pct != null && (
            <div className="ownership-note" data-testid="partial-note">
              {t('panel.partialNote', { count: partialShown })}
            </div>
          )}
          <EarlierReports count={ownersBefore.length} onOpenChange={onRowsChange}
                          openFor={!!graphPickId && ownersBefore.some(o => o.owner?.id === graphPickId)}>
            {ownersBefore.map(ownerRow)}
          </EarlierReports>
        </Section>
      )}

      {/* the blocs this company votes in, after who owns it (2026-10-26) */}
      <VotesInSection groups={votingGroups} onNavigate={onNavigate} />

      {cross_holdings.length > 0 && (
        <Section title={t('panel.crossHoldings')}>
          <div className="ownership-warning">↻ {t('panel.crossHoldingsHint')}</div>
          {[...cross_holdings].sort(byName(c => c.name ?? '')).map((c, i) => (
            <RelRow key={i} node={entityToNode(c)} onNavigate={onNavigate}>
              <CompanyName e={c} />
            </RelRow>
          ))}
        </Section>
      )}

      {dual_listed.length > 0 && (
        <Section title={t('panel.dualListedWith')}>
          {[...dual_listed].sort(byName(d => d.name ?? '')).map((d, i) => (
            <RelRow key={i} node={entityToNode(d)} onNavigate={onNavigate}>
              <CompanyName e={d} />
            </RelRow>
          ))}
        </Section>
      )}

      {succeeded_by.length > 0 && (
        <Section title={t('panel.succeededBy')}>
          {[...succeeded_by].sort(byName(s => s.name ?? '')).map((s, i) => (
            <RelRow key={i} node={entityToNode(s)} onNavigate={onNavigate}>
              <CompanyName e={s} />
              {s.since && <span className="rel-item__year">{s.since.slice(0, 4)}</span>}
            </RelRow>
          ))}
        </Section>
      )}

      {replaces.length > 0 && (
        <Section title={t('panel.replaces')}>
          {[...replaces].sort(byName(p => p.name ?? '')).map((p, i) => (
            <RelRow key={i} node={entityToNode(p)} onNavigate={onNavigate}>
              <CompanyName e={p} />
              {p.since && <span className="rel-item__year">{p.since.slice(0, 4)}</span>}
            </RelRow>
          ))}
        </Section>
      )}

      {tree && tree.nodes.length > 0 && (
        <SubsidiaryTreeList tree={tree} onNavigate={onNavigate} sourceName={sourceName} asOf={asOf} />
      )}
      {!(tree && tree.nodes.length > 0) && subsidiariesShown.length > 0 && (
        <Section title={isGroup ? t('panel.groupControls') : t('panel.subsidiaries')}
                 count={counts?.subsidiaries} shown={subsidiaries.length}>
          {(() => {
            const sorted = [...subsidiariesShown].sort(
              byStakeDesc(s => s.relationship?.stake_percent, s => s.entity ? entityLabel(s.entity) : '',
                          s => s.relationship?.shares))
            const places = namesakeCountries(sorted.map(s => s.entity), i18n.language)
            const row = (s: SubsidiaryEntry, i: number) => (
              <RelRow key={i} node={entityToNode(s.entity)} onNavigate={onNavigate}
                focusId={s.entity.id} unknownFor={unknownRow(s.entity, s.relationship)}
                rel={relFromOwns(s.relationship, {
                       fromId: entity.id, toId: s.entity.id, label: s.entity.name,
                       sourceName: sourceName.get(s.relationship?.source_id ?? ''),
                       descendantsBound: profile.descendants_truncated })}>
                <CompanyName e={s.entity} place={places.get(s.entity.id)} />
                <CorroborationBadge rel={s.relationship} />
                <ReadingBadge rel={s.relationship} />
                {/* The marker belongs on this side too. Altria's panel lists AB
                    InBev as something it holds 8.1% of — while voting 51.9% —
                    and without this the disproportion is visible only from AB
                    InBev's side. Suppressed on a voting group's own panel for
                    the same reason it is suppressed on its row: "this voting
                    group's control is voting" says nothing. */}
                <SecurityKindBadge rel={s.relationship} />
                <ClassPartBadge rel={s.relationship} />
                <ClassesBadge rel={s.relationship} />
                <OthersInReport rel={s.relationship} badge />
                <ContradictionBadge rel={s.relationship} />
                <AsOfBadge rel={s.relationship} earlier={isEarlierReport(s.relationship, asOf)} />
                <WithBelow n={s.relationship?.descendants} bound={profile.descendants_truncated}>
                  <OwnershipBadge type={s.relationship?.ownership_type}
                                  percent={s.relationship?.stake_percent}
                                  upperBound={isUpperBound(s.relationship)}
                                  atLeast={s.relationship?.partial}
                                  shares={s.relationship?.shares}
                                  votingPct={isGroup ? null : s.relationship?.voting_power_pct} />
                </WithBelow>
              </RelRow>
            )

            // Only the indirect holdings are set apart. A subsidiary listed under a
            // company is a holding of that company — that needs no heading to say so,
            // and labelling the ordinary case made the panel look like it was drawing
            // a distinction where there is none. "Held indirectly" is the one that
            // genuinely means something else: the company sits further down the tree.
            //
            // Relationships whose source never states the distinction (Wikidata, SEC)
            // stay in the main list rather than getting a group of their own. That
            // does not claim they are direct — the list makes no claim either way —
            // where a "Direct holdings" heading above them would have.
            const now = sorted.filter(s => !isEarlierReport(s.relationship, asOf))
            const before = sorted.filter(s => isEarlierReport(s.relationship, asOf))
            const indirect = now.filter(s => s.relationship?.direct_or_indirect === 'indirect')
            const rest = now.filter(s => s.relationship?.direct_or_indirect !== 'indirect')

            // Splitting earns its keep only on a long list that actually splits: with
            // nothing left in the main list, the heading would just retitle the section.
            const worthGrouping =
              now.length > GROUPING_THRESHOLD && indirect.length > 0 && rest.length > 0

            return (
              <>
                {(worthGrouping ? rest : now).map(row)}
                {worthGrouping && (
                  <CollapsibleSection title={t('panel.indirectHoldings')} count={indirect.length}
                                      openFor={!!graphPickId && indirect.some(s => s.entity.id === graphPickId)}
                                      onOpenChange={onRowsChange}>
                    {indirect.map(row)}
                  </CollapsibleSection>
                )}
                <EarlierReports count={before.length} onOpenChange={onRowsChange}
                                openFor={!!graphPickId && before.some(s => s.entity.id === graphPickId)}>
                  {before.map(row)}
                </EarlierReports>
              </>
            )
          })()}
        </Section>
      )}

      {otherExecutives.length > 0 && (
        // counts.executives counts every current HAS_ROLE person, founders
        // included — but this list renders otherExecutives, so the raw count
        // over-stated it whenever founders existed. Nor does it know the
        // Wikidata-only seats a register's list leaves out.
        <Section title={t('panel.executives')}
                 count={counts?.executives != null
                          ? Math.max(counts.executives - founders.length - wikidataLeftOut, otherExecutives.length)
                          : undefined}>
          {[...otherExecutives].sort(byRoleImportance(e => e.role?.role, e => e.person?.full_name ?? '')).map((e, i) => (
            <RelRow key={i} node={personToNode(e.person)} onNavigate={onNavigate}
              unknownFor={unknownRow(e.person, e.role)}
              rel={relFromRole(e.role, {
                     fromId: e.person.id, toId: entity.id,
                     role: e.role?.role ?? '', label: e.person.full_name,
                     sourceName: sourceName.get(e.role?.source_id ?? '') })}>
              <span className="rel-item__name">{e.person.full_name}<DiedMark person={e.person} /></span>
              <CorroborationBadge rel={e.role} />
              <ReadingBadge rel={e.role} />
              <span className="role-badge">{e.role?.role}</span>
              <AnnouncedEnd role={e.role} asOf={asOf} />
            </RelRow>
          ))}
        </Section>
      )}

      {/* not for a voting group: the sources are asked by name, and a group's
          name finds some other company (it comes from the filings about the
          company it holds, which that company's refresh reads) */}
      {onReScrape && !isGroup && (
        <ReScrapeButton node={node} onReScrape={onReScrape} refreshing={refreshingId === node.id} allowed={canReScrape} />
      )}
      <SourcesSection sources={sources} image={image?.credit ?? null} imageKind="entity" />
      <SourceStatements ids={entity.source_statement_ids} />

      {(onExportPng || onExportSpreadsheet) && (
        <div className="panel-export">
          {onExportPng && (
            <button className="panel-export__btn" onClick={onExportPng}>
              <FiDownload /> {t('graph.exportPng')}
            </button>
          )}
          {onExportSpreadsheet && (
            <button className="panel-export__btn" onClick={() => onExportSpreadsheet(profile.entity.id)}>
              <FiDownload /> {t('graph.exportOds')}
            </button>
          )}
        </div>
      )}

    </div>
  )
}

/** How many companies are registered at the same office as this one — the
 *  letterbox view's pointer. The title and the number only (the user,
 *  2026-11-22): the list of them is the map panel's, where the address is
 *  drawn; here it was one more long list in a profile, and the title links
 *  to the map. The address is not drawn in the graph either (removed the
 *  same day). */
function SameAddressSection({ section, onViewOnMap }: {
  section: RegisteredAddress
  /** Open the map on this company: its panel lists the companies at the address. */
  onViewOnMap?: () => void
}) {
  const { t } = useTranslation()
  const heading = (
    <>
      <FiMapPin size={12} />
      <span className="panel-section__title panel-section__title--inline">{t('panel.sameAddress')}</span>
      <Count n={section.count} />
    </>
  )
  return (
    <div className="panel-section" data-testid="same-address">
      {/* The title is the way to the list: it opens the map, whose panel names
          them (the user, 2026-11-22). Without a map to open it is a plain title. */}
      {onViewOnMap ? (
        <h2>
          <button type="button" className="panel-section__toggle panel-section__toggle--link"
                  onClick={onViewOnMap} title={t('panel.viewOnMap')}>
            {heading}
          </button>
        </h2>
      ) : (
        <h2 className="panel-section__toggle panel-section__toggle--static">{heading}</h2>
      )}
    </div>
  )
}

/** A timeline can be long and hold nothing to press: the box it scrolls in is a stop of the Tab
 *  key itself, and from there the arrow keys move it. Its tab names it. */
const TIMELINE_BOX = { tabIndex: 0, role: 'group', 'aria-labelledby': 'panel-timeline' }

function PanelTabs({ active, onChange }: { active: string; onChange: (tab: string) => void }) {
  const { t } = useTranslation()
  // Switching views deep in a long list left the reader mid-way down the
  // other view; a tab click starts the new view at its top. The bar sits
  // above the scrolling body, not inside it, so the body is a sibling.
  const pick = (tab: string) => (e: { currentTarget: HTMLElement }) => {
    onChange(tab)
    const body = e.currentTarget.closest('.node-panel')?.querySelector<HTMLElement>('.node-panel__scroll')
    if (typeof body?.scrollTo === 'function') body.scrollTo({ top: 0 })   // jsdom has no scrollTo
  }
  return (
    <div className="panel-tabs">
      <button
        className={`panel-tab ${active === 'overview' ? 'panel-tab--active' : ''}`} aria-pressed={active === 'overview'}
        onClick={pick('overview')}
      >
        <FiList /> {t('panel.overview')}
      </button>
      <button
        id="panel-timeline"
        className={`panel-tab ${active === 'timeline' ? 'panel-tab--active' : ''}`} aria-pressed={active === 'timeline'}
        onClick={pick('timeline')}
      >
        <FiClock /> {t('panel.timeline')}
      </button>
    </div>
  )
}

const NO_ANSWER: { profile: FullProfile | null; sources: Source[]; tree: SubsidiaryTree | null } = { profile: null, sources: [], tree: null }

export default function NodePanel({ node, onExportPng, onExportSpreadsheet, onViewOnMap, onShare, onNavigate, onReScrape, canReScrape = true, refreshingId, refreshKey, stakeFilter = ANY_STAKE, allLevels = false, stakeView = 'ownership', asOf = null, onYearSelect, onGraphFocus, graphFocusMode = 'hover', graphHoverId = null, graphFocusId = null, graphPickId = null, onPickMiss }: NodePanelProps) {
  const { t } = useTranslation()
  // A refreshKey bump for the SAME node is a silent in-place refetch (keeps the current
  // data visible, no spinner flash); a different node starts anew, on its overview.
  const companyId = node?.nodeType === 'entity' ? node.id : null
  const { answer, loading, failed, retry } = useAnswer(companyId, `${asOf}|${stakeView}`, `${refreshKey}|${allLevels}`, async () => {
    const [{ data: profile }, { data: sources }, tree] = await Promise.all([
      getFullProfile(companyId!, asOf),
      getEntitySources(companyId!).catch(() => ({ data: [] as Source[] })),
      // The tree only in "all levels" mode; its failure leaves the flat list.
      allLevels ? getSubsidiaryTree(companyId!, asOf).then(r => r.data).catch(() => null) : Promise.resolve(null),
    ])
    return { profile, sources, tree }
  })
  const { profile, sources, tree } = answer ?? NO_ANSWER
  const [activeView, setActiveView] = useState<string>('overview')
  useEffect(() => { setActiveView('overview') }, [companyId])
  const focusScopeRef = useRef<HTMLDivElement>(null)
  // Bumped when rows appear or vanish inside the overview (a collapsed group
  // opening for a pick): the markers below re-run over the new rows.
  const [rowsRev, setRowsRev] = useState(0)
  const bumpRows = useCallback(() => setRowsRev(r => r + 1), [])
  useGraphFocus(focusScopeRef, graphFocusMode, onGraphFocus, [node?.id, profile, activeView, loading, rowsRev])
  useGraphHoverHighlight(focusScopeRef, graphHoverId, [node?.id, profile, activeView, loading, rowsRev])
  useGraphFocusHighlight(focusScopeRef, graphFocusId, [node?.id, profile, activeView, loading, rowsRev])
  useGraphPickHighlight(focusScopeRef, graphPickId, [node?.id, profile, activeView, loading, rowsRev])
  // What the overview can list for this node: owners, subsidiaries (the
  // indirect ones in their collapsed group included), executives, the tree.
  // Decided from the data, not the DOM — a row inside a closed group is
  // listed although it is not on screen yet.
  const listedIds = useMemo(() => new Set<string>([
    ...(profile?.owners ?? []).map(o => o.owner?.id).filter((x): x is string => !!x),
    ...(profile?.subsidiaries ?? []).map(s => s.entity?.id).filter((x): x is string => !!x),
    ...(profile?.executives ?? []).map(e => e.person?.id).filter((x): x is string => !!x),
    ...(tree?.nodes ?? []).map(n => n.entity.id),
  ]), [profile, tree])
  // A pick finds its row in the Overview, so a Timeline view gives way to it —
  // the year chosen there stays in force, the rows are as of that year.
  useEffect(() => {
    if (graphPickId && activeView !== 'overview') setActiveView('overview')
  }, [graphPickId]) // eslint-disable-line react-hooks/exhaustive-deps
  // …and a box the panel does not list is reported back once the rows are
  // there to be looked at (the Overview rendered, nothing loading).
  useEffect(() => {
    if (!graphPickId || !onPickMiss) return
    if (node && node.nodeType !== 'entity') { onPickMiss(graphPickId); return }   // a person's or an address's panel: no rows to pick here
    if (loading) return
    if (!listedIds.has(graphPickId)) onPickMiss(graphPickId)   // a panel without an answer lists nobody
  }, [graphPickId, loading, profile, listedIds, node?.nodeType]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!node) {
    return (
      <div className="panel-empty">
        <ViewTitle>{SITE}</ViewTitle>
        <div className="panel-empty-icon">◈</div>
        <p>{t('panel.empty').split('\n').map((line, i) => <span key={i}>{line}{i === 0 && <br />}</span>)}</p>
      </div>
    )
  }


  if (node.nodeType === 'person') {
    // the key: the next person starts with a page of their own, not on the
    // timeline and under the "Disputed" badge of the one before
    return <PersonView key={node.id} refreshingId={refreshingId} node={node} onNavigate={onNavigate} onShare={onShare} asOf={asOf} stakeView={stakeView}
                       onReScrape={onReScrape} canReScrape={canReScrape} refreshKey={refreshKey} stakeFilter={stakeFilter} />
  }

  if (loading) {
    return (
      <div className="panel-empty">
        <ViewTitle>{node.label}</ViewTitle>
        <span className="panel-spinner" />
      </div>
    )
  }

  // The tab bar above a body that scrolls on its own, so the bar is never
  // part of what scrolls: the scrollbar starts under it, and a row never
  // slides up into it. Same shape in PersonView.
  return (
    <div className="node-panel">
      <PanelTabs active={activeView} onChange={setActiveView} />
      <div className="node-panel__scroll" {...(activeView === 'timeline' && TIMELINE_BOX)}>
      {activeView === 'overview' && failed && (
        <div className="panel-body">
          <h1 className="panel-name">{node.label}</h1>
          <NotLoaded onRetry={retry} />
        </div>
      )}
      {activeView === 'overview'
        ? profile && <div ref={focusScopeRef}>
            <EntityOverview refreshingId={refreshingId} profile={profile} sources={sources} node={node} onReScrape={onReScrape} canReScrape={canReScrape} graphPickId={graphPickId} onRowsChange={bumpRows} onExportPng={onExportPng} onExportSpreadsheet={onExportSpreadsheet} onViewOnMap={onViewOnMap} onShare={onShare} onNavigate={onNavigate} stakeFilter={stakeFilter} tree={tree} asOf={asOf} />
          </div>
        : <>
            <ViewTitle>{profile ? displayName(profile.entity).primary : node.label}</ViewTitle>
            <TimelinePanel entityId={profile?.entity.id ?? node.id} asOf={asOf} onYearSelect={onYearSelect} />
          </>}
      </div>
    </div>
  )
}
