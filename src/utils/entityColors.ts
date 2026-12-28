/**
 * The one palette for node types.
 *
 * These colours were duplicated in five places — the cytoscape selectors in
 * Graph.tsx, the inline styles in GraphLegend.tsx, the `.node-type-badge--*`
 * rules in styles/panel.css, and partial three-entry copies in ScraperPanel.tsx and
 * MapPanel.tsx. The partial ones were already wrong: they knew about company,
 * brand and holding, so funds, foundations, governments and nonprofits rendered
 * neutral grey.
 *
 * The values are the `--entity-*` tokens of styles/tokens.css, read through
 * styles/tokens.ts because a canvas takes a colour as a string. The `border`
 * is the darker outline the graph draws around each node; the palette is the
 * same in both themes.
 *
 * Not covered here on purpose: the `.node-type-badge--*` CSS. Those sit on a
 * translucent background and one of them is deliberately off-palette —
 * `--fund` uses #8a7009 rather than #B7950B because the lighter gold does not
 * carry enough contrast as text. Colour-as-text is a different problem from
 * colour-as-fill; leave those in CSS.
 */

import { token } from '../styles/tokens'

interface NodeColor {
  fill: string
  border: string
  /** The same two as `var(--…)`, for the DOM: an element's inline style names the
   *  token, so it follows the stylesheet and reads as a token in the inspector. The
   *  canvas and the exported picture take `fill` and `border`, the values. */
  fillVar: string
  borderVar: string
}

/** A type's pair of tokens: `--entity-<name>` and `--entity-<name>-line`. */
const pair = (name: string): NodeColor =>
  ({ fill: token(`entity-${name}`), border: token(`entity-${name}-line`),
     fillVar: `var(--entity-${name})`, borderVar: `var(--entity-${name}-line)` })

/** Neutral for a type we do not recognise — matches the existing fallbacks. */
export const NEUTRAL: NodeColor = pair('neutral')

export const ENTITY_COLORS: Record<string, NodeColor> = {
  company:    pair('company'),
  brand:      pair('brand'),
  holding:    pair('holding'),
  government: pair('government'),
  foundation: pair('foundation'),
  fund:       pair('fund'),
  nonprofit:  pair('nonprofit'),
  // Not an organisation but an agreement between them: a set of parties
  // filing one SEC Schedule 13D. Amber, to read as a construct rather than
  // another firm.
  voting_group: pair('group'),
  person:     pair('person'),
}

/**
 * Entity subtypes that get their own style, i.e. everything except the two the
 * graph handles with dedicated rules: `company` is the base entity style that
 * an unrecognised subtype falls back to, and `person` is not an entity subtype
 * at all. A new entry of ENTITY_COLORS belongs here too: `voting_group` had its
 * amber from August 2026 and was not in this list, so until December the graph
 * drew it in a company's blue and no legend named it (backend findings item 438).
 */
export const ENTITY_SUBTYPES = [
  'brand', 'holding', 'government', 'foundation', 'fund', 'nonprofit', 'voting_group',
] as const

/** Every kind of box, in the order a key to the graph lists them: the ⓘ legend,
 *  the exported picture, the help on the Data page. */
export const BOX_KINDS = ['company', ...ENTITY_SUBTYPES, 'person'] as const

/**
 * The colour for a node, from the same two fields the graph styles on.
 *
 * `nodeType` is checked first: a person is a person regardless of what any
 * stray `entitySubtype` says, which mirrors the cytoscape rule order where the
 * person selector comes last and wins.
 */
export function colorFor(nodeType?: string | null, entitySubtype?: string | null): NodeColor {
  if (nodeType === 'person') return ENTITY_COLORS.person
  if (entitySubtype && ENTITY_COLORS[entitySubtype]) return ENTITY_COLORS[entitySubtype]
  if (nodeType === 'entity') return ENTITY_COLORS.company   // the graph's default entity style
  return NEUTRAL
}

/**
 * The i18n key naming a type, for a tooltip or screen-reader label.
 *
 * Shares the `legend.*` namespace with GraphLegend, so the marker and the
 * legend always call a fund the same thing.
 */
export function typeLabelKey(nodeType?: string | null, entitySubtype?: string | null,
                             kind?: string | null): string {
  if (nodeType === 'person') return 'legend.person'
  // a 13D group of one holder with its affiliates is no voting group (item 103)
  if (entitySubtype === 'voting_group' && kind === 'joint_filing') return 'legend.joint_filing'
  if (entitySubtype && ENTITY_COLORS[entitySubtype]) return `legend.${entitySubtype}`
  return 'legend.company'
}

/** What a diamond can be: an agreement over the votes, or one holder that files jointly
 *  with its affiliates (281 of 300 in December 2026). */
const GROUP_LABELS = ['legend.voting_group', 'legend.joint_filing'] as const

/**
 * What a key to the graph calls a kind of box. A key to every graph names both
 * things a diamond can be; the key to one picture only those that are in it
 * (`groups`: their `typeLabelKey`).
 */
export function boxLabel(t: (key: string) => string, kind: string, groups: readonly string[] = GROUP_LABELS): string {
  if (kind !== 'voting_group') return t(`legend.${kind}`)
  return GROUP_LABELS.filter(key => groups.includes(key)).map(key => t(key)).join(' / ')
}
