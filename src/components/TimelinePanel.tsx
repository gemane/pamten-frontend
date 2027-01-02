import { staleReasonKey } from '../utils/staleReason'
import { safeHref } from '../utils/safeHref'
import { useTranslation } from 'react-i18next'
import { FiArrowDownRight, FiArrowUpLeft, FiUser, FiClock, FiInbox, FiEyeOff, FiLogOut, FiExternalLink, FiTag, FiTrendingUp, FiTrendingDown, FiGitBranch, FiGitMerge, FiActivity, FiXCircle, FiPieChart, FiFlag, FiFileText } from 'react-icons/fi'
import { getHistory } from '../services/api'
import { useAnswer } from '../hooks/useAnswer'
import OwnershipBadge from './OwnershipBadge'
import { NotLoaded } from './Notes'
import { announcedEnd, asOfFromYear, asOfYear, today } from '../utils/asOf'

interface TimelineEvent {
  kind?: string
  since?: string | null
  /** "first_listed": `since` is a LOWER bound — the oldest annual subsidiary
   *  list (Exhibit 21) naming it — not the start of the holding. */
  since_basis?: string | null
  until?: string | null
  active?: boolean
  /** 'ended', added here (withTransitionEvents): the end lies ahead */
  announced?: boolean
  role?: string
  stake_percent?: number | null
  /** a crossing whose statement says "Less than 5%" (findings item 291) */
  stake_is_upper_bound?: boolean | null
  ownership_type?: string | null
  party?: { name?: string; full_name?: string; id?: string } | null
  /** 'merged' / 'split': the companies GLEIF links as the successors
   *  (SUCCEEDED_BY) of a company that merged or was broken up (item 85c). */
  successors?: { id?: string; name?: string; type?: string }[] | null
  /** 'legal_event': a proceeding the register recorded of a company that
   *  exists — liquidation, bankruptcy, insolvency, voluntary arrangement —
   *  with its status; `dated_by` says whether `since` is the event's own day
   *  or the day the register recorded it (item 85d). */
  event?: string | null
  status?: string | null
  dated_by?: string | null
  /** Dimmed: no newer list or quarter confirms it. With the evidence behind
   *  the mark — why (`stale_reason`) and since when (`stale_since`) — the
   *  holding ALSO gets a dated "no longer confirmed" entry under that year. */
  stale?: boolean | null
  stale_since?: string | null
  stale_reason?: string | null
  stale_source_url?: string | null
  /** "acquired": the one start a source STATES as a purchase — the SEC
   *  acquisition reader's closing date, with the price paid and the filing.
   *  Every other start is a date the holding existed by. */
  start_kind?: string | null
  value_usd?: number | null
  since_source_url?: string | null
  /** How the source says the holding ended (`gleif_inactive`, `gleif_dropped`,
   *  `ceased`, `withdrawn`; a 13D/G amendment has none and is read off the
   *  filing type; `dissolution` when no source said so and a company's
   *  `dissolved_on` ended it) and the filing itself — for the end entry. */
  until_reason?: string | null
  /** The record that says so, where it is another than the holding's own: the
   *  amendment, the company's table, the holder's own list. */
  until_source_url?: string | null
  source_url?: string | null
  filing_type?: string | null
  /** On a derived entry ('dimmed', 'ended'): the kind of the row it came from. */
  origin?: string | null
  /** 'founded' / 'incorporated': the company's own beginning — no party.
   *  `since` is the YEAR the business began ("1976", four characters) or the
   *  day the register entered the legal entity ("1977-01-03"). */
  /** 'renamed': the company's own rename — no party; the old name and the
   *  one that followed it (the current name after the last), `since` = the
   *  last day the old name applied, as the register records it. */
  former_name?: string | null
  new_name?: string | null
  /** 'stake_reached' / 'stake_dropped': a holding crossed the 5 % line — the
   *  only stake movement the timeline tells (the drift between is in the
   *  holding's own history). `direction` says whose stake: 'in' = a holder
   *  of this company, 'out' = this company's holding in the party. */
  direction?: 'in' | 'out' | null
  previous_percent?: number | null
  source_id?: string | null
  /** 'share_total': a new total of the company's shares, against which its
   *  holders' 13D/G percentages were recalculated — told once, with no party;
   *  the percentages that follow from it are no events of their own. `since`
   *  is the day of the total, `holders` how many holdings it moved. */
  shares_outstanding?: number | null
  share_class?: string | null
  holders?: number | null
  /** … and, where the total stands a quarter or more above what those
   *  holders' statements divided by: by how much (the holder it moved most),
   *  the earliest of those statements' days, and what the company reported
   *  as completed in between — two dated facts beside each other, never
   *  worded as cause and effect. */
  rise_percent?: number | null
  statements_from?: string | null
  deals?: ShareDeal[] | null
}

/** A deal the company reported as completed (its 8-K Item 2.01):
 *  'share_merger' names the other company, which a Form 425 named and the
 *  8-K too — shares were issued for it; 'completion' says only that an
 *  acquisition or a sale closed. `source_url` is the 8-K. */
interface ShareDeal {
  day: string
  kind: 'share_merger' | 'completion'
  other_cik?: string | null
  other_name?: string | null
  source_url?: string | null
}

/** A deal price as the panel says it: "$29.5 bn", "$2.7 m", "$950,000". */
export function formatUsd(v: number): string {
  const abs = Math.abs(v)
  const [n, unit] = abs >= 1e9 ? [v / 1e9, 'bn'] : abs >= 1e6 ? [v / 1e6, 'm'] : [v, '']
  const s = n.toLocaleString('en-US', { maximumFractionDigits: unit && Math.abs(n) < 100 ? 1 : 0 })
  return unit ? `$${s} ${unit}` : `$${s}`
}

const reasonKey = staleReasonKey

/** The timeline tells transitions, never states. A row from the API is the
 *  start of a holding or a role; this adds the other transitions it implies,
 *  each filed under its own year: the day the holding ENDED (every row with an
 *  `until`; one that lies ahead is `announced`), and the day it stopped being
 *  CONFIRMED (a dimmed holding with a dated reason — one marked before the
 *  reason was recorded keeps only the badge on its own row). */
function withTransitionEvents(events: TimelineEvent[]): TimelineEvent[] {
  const out: TimelineEvent[] = []
  for (const ev of events) {
    out.push(ev)
    const ownership = ev.kind === 'ownership_in' || ev.kind === 'ownership_out'
    if (ev.stale && ev.stale_since && ownership) {
      out.push({ ...ev, kind: 'dimmed', origin: ev.kind, since: ev.stale_since, since_basis: null,
                 until: null, active: false })
    }
    if (ev.until && (ownership || ev.kind === 'role')) {
      out.push({ ...ev, kind: 'ended', origin: ev.kind, since: ev.until, since_basis: null,
                 until: null, active: false, announced: !!announcedEnd(ev) })
    }
  }
  return out
}

/** How the source says a holding ended, as a words key. */
const END_REASONS = new Set(['gleif_inactive', 'gleif_dropped', 'ceased', 'withdrawn', 'dissolution', 'merged', 'split',
                             'reported_by_parent', 'reported_by_co_filer', 'class_ended', 'not_in_issuer_table',
                             'holder_is_subsidiary', 'passed_to_estate', 'not_in_own_list'])
function endReasonKey(ev: TimelineEvent): string {
  if (ev.announced) return 'timeline.endReason.announced'
  if (ev.until_reason && END_REASONS.has(ev.until_reason)) return `timeline.endReason.${ev.until_reason}`
  if (/^13[DG]/.test(ev.filing_type ?? '')) return 'timeline.endReason.amendment'
  return 'timeline.endReason.unknown'
}

function partyName(party: TimelineEvent['party']): string {
  return party?.name || party?.full_name || party?.id || '?'
}

function groupByYear(events: TimelineEvent[]): [string, TimelineEvent[]][] {
  const groups: Record<string, TimelineEvent[]> = {}
  for (const ev of events) {
    const year = ev.since ? ev.since.slice(0, 4) : null
    const key  = year || '__undated'
    if (!groups[key]) groups[key] = []
    groups[key].push(ev)
  }
  return Object.entries(groups).sort(([a], [b]) => {
    if (a === '__undated') return 1
    if (b === '__undated') return -1
    return Number(b) - Number(a)
  })
}

// The colour of an event's dot and of its label, by kind. Each is a token with a dark and
// a light value (src/styles/tokens.css), so the label is readable on both panels: one
// fixed colour never was (the slate of "share total" stood at 2.1 : 1 on the dark panel).
const KIND_COLOR: Record<string, string> = {
  ownership_in:  'var(--timeline-in)',
  ownership_out: 'var(--text-link)',
  role:          'var(--role)',
  dimmed:        'var(--text-muted)',
  ended:         'var(--text-muted)',
  renamed:       'var(--text-warning)',
  stake_reached: 'var(--timeline-reached)',
  stake_dropped: 'var(--timeline-dropped)',
  share_total:   'var(--text-subtle)',
  founded:       'var(--text-success)',
  incorporated:  'var(--text-success)',
  dissolved:     'var(--text-muted)',
  merged:        'var(--text-muted)',
  split:         'var(--text-muted)',
  legal_event:   'var(--text-warning)',
}
const KIND_ICON: Record<string, React.ElementType> = {
  ownership_in:  FiArrowDownRight,
  ownership_out: FiArrowUpLeft,
  role:          FiUser,
  dimmed:        FiEyeOff,
  ended:         FiLogOut,
  renamed:       FiTag,
  stake_reached: FiTrendingUp,
  stake_dropped: FiTrendingDown,
  share_total:   FiPieChart,
  founded:       FiFlag,
  incorporated:  FiFileText,
  dissolved:     FiXCircle,
  merged:        FiGitMerge,
  split:         FiGitBranch,
  legal_event:   FiActivity,
}

/** A holding crossing the 5 % line, under the year the source stated the new
 *  number: "Holder reached 5 %" / "Holding fell below 5 %", the party, then
 *  the move itself with the filing. The timeline tells no other stake
 *  movement — a company with six quarterly filers would drown in it; the
 *  full series sits behind the holding's own row. */
function StakeCrossingRow({ ev }: { ev: TimelineEvent }) {
  const { t } = useTranslation()
  const reached = ev.kind === 'stake_reached'
  const color = reached ? KIND_COLOR.stake_reached : KIND_COLOR.stake_dropped
  const Icon = reached ? FiTrendingUp : FiTrendingDown
  const label = t(`timeline.${reached ? 'stakeReached' : 'stakeDropped'}${ev.direction === 'out' ? 'Out' : 'In'}`)
  const pct = (v: number | null | undefined) => v == null ? t('timeline.stakeNotStated') : `${v} %`
  return (
    <div className={`tl-event tl-event--${reached ? 'reached' : 'dropped'}`} data-testid="tl-crossing">
      <div className="tl-event__dot" style={{ background: color }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color }}>
            <Icon />
            {label}
          </span>
        </div>
        <div className="tl-event__name">{partyName(ev.party)}</div>
        <div className="tl-event__meta tl-event__reason" data-testid="tl-crossing-move">
          {t('timeline.stakeMove', { from: pct(ev.previous_percent), to: (ev.stake_is_upper_bound && ev.stake_percent != null ? '< ' : '') + pct(ev.stake_percent), date: ev.since ?? '' })}
          {ev.source_url && (
            <>
              {' '}
              <a href={ev.source_url} target="_blank" rel="noreferrer">
                {t('timeline.filing')} <FiExternalLink />
              </a>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** A new total of the company's shares, under the year it is of: "Share
 *  total", the count with its class, then what it did — the percentages of
 *  so many holdings were recalculated against it. One entry for the total:
 *  a holder whose 7.3 % became 7.45 % that day filed nothing, and a row per
 *  holder would tell a movement nobody made. A total far above the
 *  statements says so, and that a recalculated percentage is an estimate
 *  across it; then each deal the company reported as completed in between,
 *  with its filing (Skyworks + Qorvo: + 56 %). */
function ShareTotalRow({ ev }: { ev: TimelineEvent }) {
  const { t, i18n } = useTranslation()
  const color = KIND_COLOR.share_total
  const count = ev.shares_outstanding != null
    ? t('timeline.shareTotalCount', { count: ev.shares_outstanding, shares: ev.shares_outstanding.toLocaleString(i18n.language) })
    : null
  return (
    <div className="tl-event tl-event--share-total" data-testid="tl-share-total">
      <div className="tl-event__dot" style={{ background: color }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color }}>
            <FiPieChart />
            {t('timeline.shareTotal')}
          </span>
        </div>
        <div className="tl-event__name">
          {[count, ev.share_class].filter(Boolean).join(' · ')}
        </div>
        <div className="tl-event__meta tl-event__reason">
          {t('timeline.shareTotalMeta', { date: ev.since ?? '', count: ev.holders ?? 0 })}
        </div>
        {ev.rise_percent != null && (
          <div className="tl-event__meta tl-event__reason" data-testid="tl-share-total-rise">
            {ev.statements_from
              ? t('timeline.shareTotalRise', { percent: Math.round(ev.rise_percent), date: ev.statements_from })
              : t('timeline.shareTotalRiseUndated', { percent: Math.round(ev.rise_percent) })}
          </div>
        )}
        {(ev.deals ?? []).map(deal => (
          <div className="tl-event__meta tl-event__reason" data-testid="tl-share-total-deal" key={`${deal.day}|${deal.other_cik ?? ''}|${deal.source_url ?? ''}`}>
            {deal.kind === 'share_merger' && deal.other_name
              ? t('timeline.shareTotalMerger', { date: deal.day, name: deal.other_name })
              : t('timeline.shareTotalCompletion', { date: deal.day })}
            {deal.source_url && (
              <>
                {' '}
                <a href={deal.source_url} target="_blank" rel="noreferrer">
                  {t('timeline.filing')} <FiExternalLink />
                </a>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The company's own rename, under the year the old name ended: "Renamed",
 *  then the old name and the one that followed it. The one entry that is not
 *  a relationship — it comes off the register's list of previous names
 *  (Companies House, EDGAR), each with its change-of-name date. */
function RenamedRow({ ev }: { ev: TimelineEvent }) {
  const { t } = useTranslation()
  return (
    <div className="tl-event tl-event--renamed" data-testid="tl-renamed">
      <div className="tl-event__dot" style={{ background: KIND_COLOR.renamed }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color: KIND_COLOR.renamed }}>
            <FiTag />
            {t('timeline.renamed')}
          </span>
        </div>
        <div className="tl-event__name">
          {ev.former_name}
          {ev.new_name && (
            <>
              {' '}<span role="img" aria-label={t('timeline.became')}>→</span>{' '}
              {ev.new_name}
            </>
          )}
        </div>
        <div className="tl-event__meta tl-event__reason">
          {t('timeline.renamedOn', { date: ev.since ?? '' })}
        </div>
      </div>
    </div>
  )
}

/** The company's own end — no party; the last entry of its timeline, dated
 *  as the source states it (a year alone when that is all it says). How it
 *  ended is the event's kind (item 85c): "Dissolved", or "Merged" / "Split up"
 *  naming the successors the source links — a company that merged into its
 *  successor is not one that was wound up. */
/** A proceeding the register recorded while the company exists — "Liquidation
 *  — in progress since 2025-04-28" — no party. When the event itself is
 *  undated the row is dated by the register's recording and says so. */
function LegalEventRow({ ev }: { ev: TimelineEvent }) {
  const { t } = useTranslation()
  const date = ev.since ?? ''
  return (
    <div className="tl-event tl-event--legal-event" data-testid="tl-legal-event">
      <div className="tl-event__dot" style={{ background: KIND_COLOR.legal_event }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color: KIND_COLOR.legal_event }}>
            <FiActivity />
            {t(`timeline.legalEvent.${ev.event ?? 'liquidation'}`)}
          </span>
        </div>
        <div className="tl-event__meta tl-event__reason">
          {t(`timeline.legalEventStatus.${ev.status ?? 'in_progress'}`, { date })}
          {ev.dated_by === 'recorded' && <> {t('timeline.legalEventRecorded', { date })}</>}
        </div>
      </div>
    </div>
  )
}

/** The company's own beginning — the last lines of its timeline, as its end
 *  is the first. Two facts, and the panel shows both: the year the business
 *  began ("Founded", a year: Wikidata records no more) and the day the
 *  register entered the legal entity ("Incorporated"). Apple began in 1976
 *  and was incorporated on 1977-01-03; where both fall in one year both are
 *  told, since the register's day does not say when the business began. */
function BeginningRow({ ev }: { ev: TimelineEvent }) {
  const { t } = useTranslation()
  const kind = ev.kind === 'incorporated' ? 'incorporated' : 'founded'
  const Icon = KIND_ICON[kind]
  const date = ev.since ?? ''
  return (
    <div className={`tl-event tl-event--beginning tl-event--${kind}`} data-testid={`tl-${kind}`}>
      <div className="tl-event__dot" style={{ background: KIND_COLOR[kind] }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color: KIND_COLOR[kind] }}>
            <Icon />
            {t(`timeline.${kind}`)}
          </span>
        </div>
        <div className="tl-event__meta tl-event__reason">
          {kind === 'founded' ? t('timeline.foundedIn', { year: date.slice(0, 4) })
                              : t('timeline.incorporatedOn', { date })}
        </div>
      </div>
    </div>
  )
}

function EndRow({ ev }: { ev: TimelineEvent }) {
  const { t } = useTranslation()
  const kind = ev.kind === 'merged' || ev.kind === 'split' ? ev.kind : 'dissolved'
  const Icon = KIND_ICON[kind]
  const names = (ev.successors ?? []).map(s => s.name || s.id).filter(Boolean).join(', ')
  const date = ev.since ?? ''
  const meta = kind === 'dissolved' ? t('timeline.dissolvedOn', { date })
             : names ? t(`timeline.${kind}Into`, { successors: names, date })
             : t(`timeline.${kind}On`, { date })
  return (
    <div className={`tl-event tl-event--dissolved tl-event--${kind}`} data-testid={kind === 'dissolved' ? 'tl-dissolved' : 'tl-merged'}>
      <div className="tl-event__dot" style={{ background: KIND_COLOR[kind] }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color: KIND_COLOR[kind] }}>
            <Icon />
            {t(`timeline.${kind}`)}
          </span>
        </div>
        {names && <div className="tl-event__name">{names}</div>}
        <div className="tl-event__meta tl-event__reason">{meta}</div>
      </div>
    </div>
  )
}

/** The day a holding or a role ended: what changed, and how the source says
 *  so. Never "sold" — no source states a sale, only that the holding ended. */
function EndedRow({ ev }: { ev: TimelineEvent }) {
  const { t } = useTranslation()
  const name = partyName(ev.party)
  const date = ev.since ?? ''
  // A seat the holder's death ended is worded as the death, not as leaving;
  // one the company's dissolution ended, as the dissolution.
  const role = ev.role ?? t('timeline.executive')
  const label = ev.origin === 'ownership_in' ? t('timeline.endedOwnedBy')
              : ev.origin === 'ownership_out' ? t('timeline.endedOwns')
              : ev.until_reason === 'death' ? t('timeline.roleEndedDeath', { role })
              : ev.until_reason === 'dissolution' ? t('timeline.roleEndedDissolution', { role })
              : ev.until_reason === 'merged' ? t('timeline.roleEndedMerged', { role })
              : ev.until_reason === 'split' ? t('timeline.roleEndedSplit', { role })
              : t('timeline.roleEnded', { role })
  // the filing that says so: an amendment is the holding's own record, the list of the
  // holder's without the shares is another (backend findings item 283)
  const proof = safeHref(endReasonKey(ev) === 'timeline.endReason.amendment' ? ev.source_url
    : ev.until_reason === 'not_in_own_list' ? ev.until_source_url : null)
  return (
    <div className="tl-event tl-event--ended" data-testid="tl-ended">
      <div className="tl-event__dot" style={{ background: KIND_COLOR.ended }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color: KIND_COLOR.ended }}>
            <FiLogOut />
            {label}
          </span>
          {ev.announced && (
            <span className="tl-event__badge tl-event__badge--bound" title={t('timeline.announcedHint')}>
              {t('timeline.announced')}
            </span>
          )}
        </div>
        <div className="tl-event__name">{name}</div>
        {ev.origin !== 'role' && (
          <div className="tl-event__meta tl-event__reason">
            {t(endReasonKey(ev), { date })}
            {proof && (
              <>
                {' '}
                <a href={proof} target="_blank" rel="noreferrer">
                  {t('timeline.filing')} <FiExternalLink />
                </a>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** The dated entry for a holding that stopped being confirmed: why, in words,
 *  with the newer filing linked when there is one. */
function DimmedRow({ ev }: { ev: TimelineEvent }) {
  const { t } = useTranslation()
  const name = partyName(ev.party)
  const date = ev.since ?? ''
  return (
    <div className="tl-event tl-event--dimmed" data-testid="tl-dimmed">
      <div className="tl-event__dot" style={{ background: KIND_COLOR.dimmed }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color: KIND_COLOR.dimmed }}>
            <FiEyeOff />
            {t('timeline.dimmedLabel')}
          </span>
        </div>
        <div className="tl-event__name">{name}</div>
        <div className="tl-event__meta tl-event__reason">
          {t(reasonKey(ev.stale_reason), { date })}
          {ev.stale_source_url && (
            <>
              {' '}
              <a href={ev.stale_source_url} target="_blank" rel="noreferrer">
                {t(ev.stale_reason === 'ex21_not_listed' ? 'timeline.reasonSource' : 'timeline.filing')} <FiExternalLink />
              </a>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function EventRow({ ev }: { ev: TimelineEvent }) {
  const { t } = useTranslation()
  const kind      = ev.kind ?? ''
  if (kind === 'dimmed') return <DimmedRow ev={ev} />
  if (kind === 'ended') return <EndedRow ev={ev} />
  if (kind === 'renamed') return <RenamedRow ev={ev} />
  if (kind === 'founded' || kind === 'incorporated') return <BeginningRow ev={ev} />
  if (kind === 'dissolved' || kind === 'merged' || kind === 'split') return <EndRow ev={ev} />
  if (kind === 'legal_event') return <LegalEventRow ev={ev} />
  if (kind === 'stake_reached' || kind === 'stake_dropped') return <StakeCrossingRow ev={ev} />
  if (kind === 'share_total') return <ShareTotalRow ev={ev} />
  const color     = KIND_COLOR[kind] || KIND_COLOR.role
  const Icon      = KIND_ICON[kind]  || FiUser
  // "Owns" / "Owned by", not "Acquired": most sources say a holding existed at
  // a date, not that it was bought then (an Exhibit 21 is a year-end list), and
  // the year heading above already carries the date.
  // …except the one start a source states as a purchase: the SEC acquisition
  // reader's closing date, which may say "Acquired", with the price paid.
  const acquired  = ev.start_kind === 'acquired'
  const kindLabel = kind === 'ownership_in'  ? t(acquired ? 'timeline.acquiredBy' : 'timeline.ownedBy')
                  : kind === 'ownership_out' ? t(acquired ? 'timeline.acquired' : 'timeline.ownsLabel')
                  : t('timeline.executive')
  // A start date read off the annual subsidiary lists, not stated by a source:
  // "first_listed" — the oldest list naming it, the holding may be older;
  // "newly_listed" — the list for the year before does not name it, nor any
  // older one: it first appears that year.
  // Any other basis is a lower bound too (utils/asOf.isLowerBound) — a 13D/G
  // amendment, the UK PSC register's first day — with its own reason on hover.
  const listed = ev.since && ev.since_basis
    ? { year: ev.since.slice(0, 4), newly: ev.since_basis === 'newly_listed', basis: ev.since_basis } : null
  const boundHint = !listed ? '' : listed.newly ? 'timeline.firstListedHint'
    : listed.basis === 'first_listed' ? 'timeline.sinceAtLeastHint'
    : listed.basis === 'amendment' ? 'timeline.sinceAmendmentHint'
    : listed.basis === 'register_start' ? 'timeline.sinceRegisterHint'
    : 'timeline.sinceLowerBoundHint'
  const name  = partyName(ev.party)
  const ended = ev.until ? ev.until.slice(0, 4) : null

  return (
    <div className="tl-event">
      <div className="tl-event__dot" style={{ background: color }} />
      <div className="tl-event__body">
        <div className="tl-event__row">
          <span className="tl-event__kind" style={{ color }}>
            <Icon />
            {ev.kind === 'role' ? ev.role || kindLabel : kindLabel}
          </span>
          {listed && (
            <span className="tl-event__badge tl-event__badge--bound"
              title={t(boundHint, { year: listed.year })}>
              {t(listed.newly ? 'timeline.firstListed' : 'timeline.sinceAtLeast', { year: listed.year })}
            </span>
          )}
          {/* No state badge: a timeline tells transitions, and what holds
              today is the Overview's job. The two badges left point at the
              other transition of the same holding — its end, or the day it
              stopped being confirmed — each with its own dated entry. */}
          {ev.stale
            ? <span className="tl-event__badge tl-event__badge--dimmed"
                    title={t(reasonKey(ev.stale_reason), { date: ev.stale_since ?? '' })}>
                {t('timeline.dimmedBadge')}
              </span>
            : ended && <span className="tl-event__badge tl-event__badge--closed">
                {t(ev.until_reason === 'death' ? 'timeline.diedYear' : 'timeline.until', { year: ended })}
              </span>}
        </div>
        <div className="tl-event__name">{name}</div>
        {acquired && (ev.value_usd != null || ev.since_source_url) && (
          <div className="tl-event__meta tl-event__deal" data-testid="tl-deal">
            {ev.value_usd != null && t('timeline.forValue', { value: formatUsd(ev.value_usd) })}
            {ev.since_source_url && (
              <>
                {ev.value_usd != null && ' · '}
                <a href={ev.since_source_url} target="_blank" rel="noreferrer">
                  {t('timeline.filing')} <FiExternalLink />
                </a>
              </>
            )}
          </div>
        )}
        {ev.stake_percent != null && (
          <div className="tl-event__meta">
            <OwnershipBadge type={ev.ownership_type} percent={ev.stake_percent} />
          </div>
        )}
      </div>
    </div>
  )
}

interface TimelinePanelProps {
  entityId: string
  /** The day the graph currently shows (time travel); null = the present. */
  asOf?: string | null
  /** Clicking a year asks for the graph as of that year's end; clicking the
   *  selected year again asks for the present (null). Without this the
   *  headings are plain text, as before. */
  onYearSelect?: (asOf: string | null) => void
}

export default function TimelinePanel({ entityId, asOf = null, onYearSelect }: TimelinePanelProps) {
  const { t } = useTranslation()
  const { answer: events, loading, failed, retry } = useAnswer(
    entityId || null, '', '', () => getHistory(entityId).then(r => r.data as unknown as TimelineEvent[]))

  if (loading) return <div className="tl-placeholder">{t('timeline.loading')}</div>
  if (failed)  return <div className="tl-placeholder"><NotLoaded onRetry={retry}>{t('timeline.error')}</NotLoaded></div>
  if (!events) return null

  if (events.length === 0) {
    return (
      <div className="tl-empty">
        <FiInbox className="tl-empty__icon" />
        <p>{t('timeline.empty')}</p>
        <p className="tl-empty__hint">{t('timeline.emptyHint')}</p>
      </div>
    )
  }

  const groups = groupByYear(withTransitionEvents(events))

  return (
    <div className="timeline">
      {groups.map(([year, evs]) => (
        <div key={year} className="tl-group">
          {/* A dated year is a way into the past; "No date recorded" has no
              date to travel to and stays a heading, and so does a year that
              has not begun: only an announced end is filed there. */}
          {year !== '__undated' && year <= asOfYear(today()) && onYearSelect ? (() => {
            const selected = asOf != null && asOfYear(asOf) === year
            return (
              <h2>
                <button type="button" className="tl-group__label tl-group__label--btn"
                        aria-pressed={selected}
                        title={selected ? t('timeline.showPresent') : t('timeline.showAsOf', { year })}
                        onClick={() => onYearSelect(selected ? null : asOfFromYear(year))}>
                  <FiClock />
                  {year}
                </button>
              </h2>
            )
          })() : (
            <h2 className="tl-group__label">
              <FiClock />
              {year === '__undated' ? t('timeline.noDate') : year}
            </h2>
          )}
          <div className="tl-group__events">
            {evs.map((ev, i) => <EventRow key={i} ev={ev} />)}
          </div>
        </div>
      ))}
    </div>
  )
}
