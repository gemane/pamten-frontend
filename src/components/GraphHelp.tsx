import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FiFlag, FiMousePointer, FiTrendingUp } from 'react-icons/fi'
import { BOX_KINDS, ENTITY_COLORS, boxLabel } from '../utils/entityColors'
import { pinFill, type MapBasis } from '../utils/mapBasis'
import { formatDate } from '../utils/dates'
import CorroborationBadge from './CorroborationBadge'
import OwnershipBadge, { VotingMarker } from './OwnershipBadge'
import ReadingBadge from './ReadingBadge'

/** One mark as the app draws it, and what it means. `wide`: the sample above its text, for
 *  several of them or a long one (German: "12 Tochtergesellschaften"). */
export function HelpItem({ sample, wide, children }: { sample: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`help-item${wide ? ' help-item--wide' : ''}`}>
      <dt className="help-sample">{sample}</dt>
      <dd className="help-text">{children}</dd>
    </div>
  )
}

/** `id`: where the links at the top of the page lead to (CoveragePage). */
function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <>
      <h3 id={id} tabIndex={-1} className="graph-help__group">{title}</h3>
      <dl className="help-glossary">{children}</dl>
    </>
  )
}

/** A line of the graph, as the graph's own legend draws it. */
function Line({ kind }: { kind: string }) {
  return <span className={`graph-legend__edge graph-legend__edge--${kind}`} />
}

/** The two pins of the map in one reading: the company itself and a subsidiary. */
function Pins({ basis }: { basis: MapBasis }) {
  return (
    <>
      <span className="map-entity-dot help-pin--main" style={{ background: pinFill('primary', basis) }} />
      <span className="map-entity-dot" style={{ background: pinFill('subsidiary', basis) }} />
    </>
  )
}

/** The help on the Data page, next to the sources: every mark that does not say in words what
 *  it means. That is a colour, a shape, a line or a symbol, and a word that is explained on
 *  hover only, because a phone has no hover. **A new mark needs an entry here**:
 *  GraphHelp.test.tsx finds one without. A sample is the app's own (its component or its
 *  class), so it cannot look different from what it explains. Always open: a reader who came
 *  here wondering what a badge means should not have to find and click a toggle first. */
export default function GraphHelp() {
  const { t, i18n } = useTranslation()
  const nextYear = new Date().getFullYear() + 1
  return (
    <section className="graph-help">
      <h2 className="coverage__heading">{t('coverage.help.title')}</h2>

      <Group id="help-graph" title={t('coverage.help.inGraph')}>
        <HelpItem wide sample={BOX_KINDS.map(kind => (
          <span key={kind} className="help-kind">
            <span className={`graph-legend__node graph-legend__node--${kind}`}
                  style={{ background: ENTITY_COLORS[kind].fillVar, borderColor: ENTITY_COLORS[kind].borderVar }} />
            {boxLabel(t, kind)}
          </span>
        ))}>{t('coverage.help.shapes')}</HelpItem>
        <HelpItem sample={[1, 2].map(size => (
          <span key={size} className={`graph-legend__node${size > 1 ? ' help-box--large' : ''}`}
                style={{ background: ENTITY_COLORS.company.fillVar, borderColor: ENTITY_COLORS.company.borderVar }} />
        ))}>{t('coverage.help.size')}</HelpItem>

        <HelpItem sample={<><Line kind="majority" /><OwnershipBadge type="majority" /></>}>
          {t('coverage.help.majority', { full: t('ownershipType.full') })}
        </HelpItem>
        <HelpItem sample={<><Line kind="controlling" /><OwnershipBadge type="controlling" /></>}>{t('coverage.help.controlling')}</HelpItem>
        <HelpItem sample={<><Line kind="minority" /><OwnershipBadge type="minority" /></>}>{t('coverage.help.minority')}</HelpItem>
        <HelpItem sample={<><Line kind="unstated" /><OwnershipBadge /></>}>{t('coverage.help.owned')}</HelpItem>

        <HelpItem sample={<Line kind="indirect" />}>{t('coverage.help.indirect')}</HelpItem>
        <HelpItem sample={<Line kind="votes" />}>{t('coverage.help.votingEdge')}</HelpItem>
        <HelpItem sample={<Line kind="role" />}>{t('coverage.help.role')}</HelpItem>
        <HelpItem sample={<Line kind="dual" />}>{t('coverage.help.dual')}</HelpItem>
        <HelpItem sample={<Line kind="member" />}>{t('coverage.help.party')}</HelpItem>
        <HelpItem wide sample={<>
          <Line kind="stale" />
          <span className="help-stale">{t('coverage.help.dimmedSample')}</span>
          <span className="tl-event__badge tl-event__badge--dimmed">{t('timeline.dimmedBadge')}</span>
        </>}>{t('coverage.help.dimmed')}</HelpItem>
        <HelpItem sample={<Line kind="unknown" />}>{t('coverage.help.pastYear')}</HelpItem>
        <HelpItem sample={<Line kind="coholder" />}>{t('coverage.help.coHolder', { allLevels: t('graph.levelsAll') })}</HelpItem>

        <HelpItem sample={<span className="rel-item__died">† 2018</span>}>{t('coverage.help.ended')}</HelpItem>
        <HelpItem wide sample={<span className="rel-item__below">{t('panel.companiesBelow', { count: 12, n: 12 })}</span>}>
          {t('coverage.help.below')}
        </HelpItem>
        <HelpItem sample={<span className="help-marker">✋</span>}>{t('coverage.help.holdToMove')}</HelpItem>
      </Group>

      <Group id="help-rows" title={t('coverage.help.inRows')}>
        <HelpItem sample={<CorroborationBadge rel={{ corroborations: 2, asserted_by: ['SEC EDGAR', 'GLEIF'] }} />}>{t('coverage.help.corroborated')}</HelpItem>
        <HelpItem sample={<CorroborationBadge rel={{ corroborations: 1, asserted_by: ['Wikidata'] }} />}>{t('trust.communityHint')}</HelpItem>
        <HelpItem wide sample={(['layout', 'prose', 'narrative'] as const).map(grade => (
          <ReadingBadge key={grade} rel={{ read_from: grade }} />
        ))}>{t('coverage.help.readFrom')}</HelpItem>
        <HelpItem sample={<ReadingBadge rel={{ read_by_model: 'any' }} />}>{t('trust.readFromHint.model')}</HelpItem>
        <HelpItem sample={<VotingMarker />}>{t('ownershipType.specialVotingHint')}</HelpItem>
        <HelpItem sample={<span className="nominee-badge">{t('panel.nominee')}</span>}>{t('panel.nomineeHint')}</HelpItem>
        <HelpItem sample={<OwnershipBadge type="minority" percent={5} upperBound />}>{t('coverage.help.ceiling')}</HelpItem>
        <HelpItem wide sample={<OwnershipBadge type="minority" percent={2.39} atLeast />}>{t('coverage.help.atLeast')}</HelpItem>
        <HelpItem sample={<span className="rel-item__asof">{t('panel.asOfMonth', { month: formatDate(`${nextYear - 2}-09`, i18n.language) })}</span>}>
          {t('coverage.help.asOf', { earlier: t('panel.earlierReports') })}
        </HelpItem>
        <HelpItem sample={<span className="counted-badge">{t('panel.notAdded')}</span>}>{t('coverage.help.notAdded')}</HelpItem>
        <HelpItem sample={<span className="held-badge">{t('panel.held', { pct: 6.2 })}</span>}>{t('coverage.help.held')}</HelpItem>
        <HelpItem sample={<span className="estimate-badge">{t('panel.estimate')}</span>}>{t('coverage.help.estimate')}</HelpItem>
        <HelpItem sample={<span className="security-kind-badge">{t('panel.securityKind.fund_series')}</span>}>{t('coverage.help.otherSecurity')}</HelpItem>
        <HelpItem sample={<span className="security-kind-badge">{t('panel.classPart', { pct: 54, cls: 'Class A' })}</span>}>{t('panel.classPartHint')}</HelpItem>
        <HelpItem sample={<span className="security-kind-badge">{t('panel.ofClass', { cls: 'Class B' })}</span>}>{t('panel.ofClassHint')}</HelpItem>
        <HelpItem sample={<span className="security-kind-badge">Class A + C</span>}>{t('coverage.help.classes')}</HelpItem>
        <HelpItem wide sample={<>
          <span className="rel-item__place">{t('panel.andOthers', { count: 23 })}</span>
          <span className="security-kind-badge">{t('panel.withOthers', { count: 23 })}</span>
        </>}>{t('panel.othersHint')}</HelpItem>
        <HelpItem sample={<span className="contradiction-badge">{t('panel.contradiction')}</span>}>{t('panel.contradictionHintPlain')}</HelpItem>
        <HelpItem sample={<span className="ownership-badge ownership-badge--computed">38%</span>}>
          {t('coverage.help.computed', { freeFloat: t('panel.freeFloat') })}
        </HelpItem>
        <HelpItem sample={<>
          <span className="rel-item__year">{t('timeline.until', { year: nextYear })}</span>
          <span className="tl-event__badge tl-event__badge--bound">{t('timeline.announced')}</span>
        </>}>{t('timeline.announcedHint')}</HelpItem>
        <HelpItem sample={<span className="help-icon"><FiTrendingUp size={13} /></span>}>{t('coverage.help.history')}</HelpItem>
        <HelpItem sample={<span className="stake-history__restated">{t('stakeHistory.restated')}</span>}>{t('stakeHistory.restatedHint')}</HelpItem>
        <HelpItem sample={<span className="disputed-badge"><FiFlag size={11} /> {t('report.disputed', { count: 2 })}</span>}>{t('report.disputedTip')}</HelpItem>
        <HelpItem wide sample={(['proof', 'confirmed', 'strong', 'likely'] as const).map(tier => (
          <span key={tier} className={`identity__tier identity__tier--${tier}`}>{t(`identity.tier.${tier}`)}</span>
        ))}>{t('coverage.help.identity')}</HelpItem>
        <HelpItem sample={<span className="help-icon"><FiMousePointer size={13} /></span>}>{t('coverage.help.rowMenu')}</HelpItem>
      </Group>

      <Group id="help-timeline" title={t('coverage.help.inTimeline')}>
        <HelpItem wide sample={<span className="tl-event__badge tl-event__badge--bound">{t('timeline.sinceAtLeast', { year: 2019 })}</span>}>
          {t('coverage.help.since')}
        </HelpItem>
        <HelpItem wide sample={<span className="tl-event__badge tl-event__badge--bound">{t('timeline.firstListed', { year: 2021 })}</span>}>
          {t('coverage.help.firstListed')}
        </HelpItem>
      </Group>

      <Group id="help-map" title={t('coverage.help.onMap')}>
        <HelpItem wide sample={(['jurisdiction', 'hq'] as const).map(basis => (
          <span key={basis} className="help-kind">
            <Pins basis={basis} />{t(basis === 'hq' ? 'map.basisHq' : 'map.basisJurisdiction')}
          </span>
        ))}>{t('coverage.help.basis')}</HelpItem>
        <HelpItem sample={<>
          <span className="map-entity-dot help-pin--main" style={{ background: pinFill('primary', 'jurisdiction') }} />
          <span className="map-entity-dot help-pin--ring" style={{ color: pinFill('primary', 'jurisdiction') }} />
        </>}>{t('coverage.help.pins')}</HelpItem>
        <HelpItem sample={<span className="help-shade" />}>{t('coverage.help.shade')}</HelpItem>
      </Group>
    </section>
  )
}
