import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { FiZap } from 'react-icons/fi'
import type { OwnershipType } from '../types'
import { percentText } from '../utils/stakeView'

interface OwnershipBadgeProps {
  type?: OwnershipType | string | null
  percent?: number | null
  votingPct?: number | null
  /** Share count, shown compactly when no percentage can be stated — a 13F
   *  position in a company with no known shares outstanding, or a real holding
   *  below the rounding floor. "Minority" alone reads as missing data when the
   *  edge in fact knows exactly how many shares are held. */
  shares?: number | null
  /** The filing states the percentage as a ceiling — "Less than 5%" (findings
   *  item 291): shown "< 5%", with the reason on hover. */
  upperBound?: boolean | null
  /** The holder has at least this much, and nobody says how much more (backend
   *  findings item 474): shown in words, with the reason on hover. */
  atLeast?: boolean | null
}

// The same tokens the graph draws the line with (styles/tokens.css).
const TYPE_COLORS: Record<string, string> = {
  full:        'var(--ownership-majority)',
  majority:    'var(--ownership-majority)',
  minority:    'var(--ownership-minority)',
  controlling: 'var(--ownership-controlling)',
}

// Voting control disproportionate to the economic stake. Three causes, all
// real: a golden share, a super-voting share class, or — the AB InBev case —
// a voting agreement under which the holder votes a bloc far larger than its
// own shareholding (Altria: 8% owned, 51.7% voted).
export function isSpecialVoting(percent?: number | null, votingPct?: number | null): boolean {
  if (votingPct == null) return false
  return (percent == null && votingPct >= 25) || (percent != null && votingPct - percent >= 25)
}

/** The mark of such an owner. A drawn bolt and not the character ⚡, which phones and most
 *  desktops show as a yellow picture of their own: no theme can darken that one, and on the
 *  light page it could hardly be seen. */
export function VotingMarker() {
  const { t } = useTranslation()
  return (
    <span className="voting-badge voting-badge--marker" role="img"
          title={t('ownershipType.specialVotingHint')} aria-label={t('ownershipType.specialVoting')}>
      <FiZap size={12} fill="currentColor" aria-hidden="true" />
    </span>
  )
}

// Below this, a percentage stops informing: "0.0001%" says less than the
// share count behind it. User's rule — the shares presentation starts under
// 0.001%. A tiny percent with NO share count still shows the percent, because
// a number beats nothing.
const PCT_DISPLAY_FLOOR = 0.001

export default function OwnershipBadge({ type, percent, votingPct, shares, upperBound, atLeast }: OwnershipBadgeProps) {
  const { t, i18n } = useTranslation()
  const pctShown = percent != null && (percent >= PCT_DISPLAY_FLOOR || shares == null)
  // 3,365,400 → "3.4M" — a badge is a glance, the exact figure is one press
  // away in the row's own menu. Locale-aware (German says "Mio.").
  const compactShares = !pctShown && shares != null
    ? new Intl.NumberFormat(i18n.language, { notation: 'compact',
                                             maximumFractionDigits: 1 }).format(shares)
    : null
  const resolved = (type && type !== 'unknown') ? type : null
  const color    = TYPE_COLORS[resolved ?? ''] || 'var(--text-muted)'
  const label    = resolved
    ? (t(`ownershipType.${resolved}`, { defaultValue: '' }) || resolved)
    : t('ownershipType.owned')
  return (
    <span className="ownership-badges">
      {/* Before the stake, not after. It qualifies the number that follows —
          "8.1%, but it votes far more than that" — and reading the figure first
          and the caveat second gets the emphasis backwards. A marker, not a
          reading: the figures and the reason are one press away in the
          relationship's own menu, which already lists Stake and Voting. */}
      {isSpecialVoting(percent, votingPct) && <VotingMarker />}
      {/* The kind's colour goes in as a property, not as the colour itself: the stylesheet
          then decides, and an out-of-date row can take the colour away. */}
      <span className="ownership-badge" style={{ '--ownership': color } as CSSProperties}
            title={!pctShown ? undefined : upperBound ? t('ownershipType.upperBoundHint', { pct: percent })
              : atLeast ? t('ownershipType.atLeastHint', { pct: percent }) : undefined}
            data-upper-bound={pctShown && upperBound ? 'true' : undefined}>
        {label}
        {pctShown ? ` · ${atLeast && !upperBound ? t('ownershipType.atLeast', { pct: percent }) : percentText(percent as number, upperBound)}`
          : compactShares != null ? ` · ${t('ownershipType.sharesCompact', { n: compactShares })}` : ''}
      </span>
    </span>
  )
}
