import { readFileSync, readdirSync } from 'fs'
import { createRequire } from 'module'
import { join } from 'path'
import type TS from 'typescript'
import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import GraphHelp from './GraphHelp'
import { buildStylesheet } from './Graph'
import { ENTITY_COLORS } from '../utils/entityColors'
import { pinFill } from '../utils/mapBasis'

// loaded by Node itself: as an import Vite would transform the whole compiler first
const ts: typeof TS = createRequire(import.meta.url)('typescript')

const help = () => render(<GraphHelp />).container
/** The text beside a sample, found by the sample's class or by its words. */
const meaning = (sample: Element | null) => sample?.closest('.help-item')?.querySelector('.help-text')?.textContent

describe('GraphHelp: what the marks mean', () => {
  it('is always open: titled groups, not a disclosure to find and click', () => {
    const page = help()
    expect(page.querySelector('details')).toBeNull()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Help — what the marks mean')
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent))
      .toEqual(['The graph', 'Holdings and positions', 'The timeline', 'The map'])
    // a mark is a term, and beside it stands what it means
    const items = [...page.querySelectorAll('.help-item')]
    expect(items.length).toBeGreaterThan(35)
    for (const item of items) {
      expect(item.parentElement?.tagName).toBe('DL')
      expect(item.querySelector('dt')?.childElementCount).toBeGreaterThan(0)
      expect(item.querySelector('dd')?.textContent?.length).toBeGreaterThan(12)
    }
  })

  it('names every kind of box beside its colour', () => {
    const kinds = Object.keys(ENTITY_COLORS)
    const page = help()
    for (const kind of kinds) {
      const box = page.querySelector<HTMLElement>(`.graph-legend__node--${kind}`)
      expect(box?.style.background, kind).toBe(ENTITY_COLORS[kind].fillVar)
      expect(box?.parentElement?.textContent?.length, kind).toBeGreaterThan(3)
    }
    expect(page.querySelectorAll('.help-kind .graph-legend__node')).toHaveLength(kinds.length)
  })

  it('says how large each kind of holding is', () => {
    help()
    const says = (word: string) => meaning(screen.getByText(word, { selector: '.ownership-badge' }))
    expect(says('Majority')).toMatch(/more than half.*“Full” from 99\s%/i)
    expect(says('Controlling')).toMatch(/20 to 50\s%/)
    expect(says('Minority')).toMatch(/less than 20\s%/i)
    expect(says('Owned')).toMatch(/percentage is not/)
    expect(says('Minority · < 5%')).toMatch(/only a ceiling/)
  })

  it('shows all the grades of a reading and of a merged person', () => {
    const page = help()
    const words = (sel: string) => [...page.querySelectorAll(sel)].map(e => e.textContent)
    expect(words('.reading-badge')).toEqual(['inferred', 'from text', 'from narrative'])
    expect(words('.identity__tier')).toEqual(['Certain', 'Checked by an editor', 'Well supported', 'Likely'])
  })

  it('shows the pins of the map in the map’s own colours, and a ring beside a pin', () => {
    const page = help()
    const colour = (hex: string) => { const e = document.createElement('i'); e.style.background = hex; return e.style.background }
    for (const [basis, word] of [['jurisdiction', 'Registered'], ['hq', 'Headquarters']] as const) {
      const pins = [...screen.getByText(word).querySelectorAll<HTMLElement>('.map-entity-dot')]
      expect(pins.map(p => p.style.background)).toEqual([colour(pinFill('primary', basis)), colour(pinFill('subsidiary', basis))])
    }
    expect(meaning(page.querySelector('.help-pin--ring'))).toMatch(/ring, only the country/)
    expect(meaning(page.querySelector('.help-shade'))).toMatch(/brighter the blue, the more/)
  })
})

// ── nothing the app marks is left out ──────────────────────────────────────────────
// The help was a list kept by hand. By December 2026 it explained eleven marks and the app
// drew three times as many (backend findings item 437), so the list is read from the code.

/** Hints on hover that need no entry, by the element's first class, and why. */
const HINTS_WITHOUT_ENTRY: Record<string, string> = {
  'rel-item__marker': 'the kinds of box in the first entry, small',
  'rel-item': 'the dimmed row: the entry "dimmed entry"',
  'stake-history': 'the list the chart icon opens: the entry of the icon',
  'credibility-bar': 'the number stands under the bar',
  'rel-item__name': "the company's other name, which its own page shows",
  'search-item__name': 'the same, in the search',
  'map-panel__address': 'the address in full, where the line is cut off',
  'sector-tree__row': "the industry's name in full",
  'sector-stated__codes': "the industry's name in the source's words",
  'dup-compare__company--shared': 'a tool of the moderators',
  'mod-flag__target': 'a tool of the moderators',
  'logo-group': 'the way home, a control',
}

/** Every element with a `title` that is no control and no component: where it is, and its classes. */
function hintsOnHover() {
  const files = readdirSync(__dirname).filter(f => f.endsWith('.tsx') && !f.includes('.test.') && f !== 'GraphHelp.tsx')
  const found: { where: string; classes: string[] }[] = []
  for (const file of [...files, '../App.tsx']) {
    const source = ts.createSourceFile(file, readFileSync(join(__dirname, file), 'utf-8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const words = (node: TS.Node): string[] => ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)
      ? node.text.split(/\s+/).filter(Boolean) : node.getChildren(source).flatMap(words)
    const walk = (node: TS.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const attributes = new Map(node.attributes.properties.filter(ts.isJsxAttribute).map(a => [a.name.getText(source), a.initializer]))
        if (attributes.has('title') && /^[a-z]/.test(node.tagName.getText(source)) && !/^(button|a|input|select|textarea|img|iframe)$/.test(node.tagName.getText(source))) {
          const classes = attributes.get('className')
          found.push({ where: `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`, classes: classes ? words(classes) : [] })
        }
      }
      ts.forEachChild(node, walk)
    }
    walk(source)
  }
  return found
}

/** What GraphHelp shows for each rule of the graph's stylesheet: a sample (a class), or why it needs none. */
const GRAPH_STYLES: Record<string, string> = {
  'node': 'what every box has',
  'node[nodeType = "entity"]': '.graph-legend__node--company',
  'node[nodeType = "person"]': '.graph-legend__node--person',
  'node[entitySubtype = "brand"]': '.graph-legend__node--brand',
  'node[entitySubtype = "holding"]': '.graph-legend__node--holding',
  'node[entitySubtype = "government"]': '.graph-legend__node--government',
  'node[entitySubtype = "foundation"]': '.graph-legend__node--foundation',
  'node[entitySubtype = "fund"]': '.graph-legend__node--fund',
  'node[entitySubtype = "nonprofit"]': '.graph-legend__node--nonprofit',
  'node[entitySubtype = "voting_group"]': '.graph-legend__node--voting_group',
  'node[importance > 0]': '.help-box--large',
  'node.center': 'what was asked for, large and in the middle',
  'node:selected': 'the answer to a click',
  'node.expanding': 'while it loads',
  'node.movable': 'the answer to holding a box: the entry on moving one',
  'node.stale, node.unknown': '.help-stale',
  'edge': '.graph-legend__edge--unstated',
  'edge[ownershipType = "full"], edge[ownershipType = "majority"]': '.graph-legend__edge--majority',
  'edge[ownershipType = "controlling"]': '.graph-legend__edge--controlling',
  'edge[ownershipType = "minority"]': '.graph-legend__edge--minority',
  'edge[directOrIndirect = "indirect"]': '.graph-legend__edge--indirect',
  'edge[edgeType = "votes"]': '.graph-legend__edge--votes',
  'edge[edgeType = "role"]': '.graph-legend__edge--role',
  'edge[edgeType = "member"]': '.graph-legend__edge--member',
  'edge.dual': '.graph-legend__edge--dual',
  'edge.stale': '.graph-legend__edge--stale',
  'edge.unknown': '.graph-legend__edge--unknown',
  'edge.coholder': '.graph-legend__edge--coholder',
  'edge.implied': 'not drawn',
  'edge[edgeDir = "in"]': 'where the number stands',
  'edge[edgeDir = "out"]': 'where the number stands',
}

describe('GraphHelp: a new mark needs an entry', () => {
  it('explains every mark that says what it means on hover only (a phone has no hover)', () => {
    const page = help()
    const shown = new Set([...page.querySelectorAll('*')].flatMap(e => [...e.classList]))
    const hints = hintsOnHover()
    expect(hints.length).toBeGreaterThan(30)      // the reading of the code still finds them
    // a class with a part from the data (`reading-badge--${grade}`) stands for any that begins so
    const explained = (c: string) => shown.has(c) || (c.endsWith('--') && [...shown].some(s => s.startsWith(c)))
    const missing = hints.filter(h => !HINTS_WITHOUT_ENTRY[h.classes[0]] && !(h.classes.length && h.classes.every(explained)))
    expect(missing, 'explain it in GraphHelp.tsx, or name it in HINTS_WITHOUT_ENTRY with the reason').toEqual([])
    // … and the list of exceptions holds no more than there are
    expect(Object.keys(HINTS_WITHOUT_ENTRY).filter(c => !hints.some(h => h.classes[0] === c))).toEqual([])
  })

  it('explains every look a box or a line of the graph can have', () => {
    const page = help()
    const drawn = [...new Set(buildStylesheet('dark').map(rule => rule.selector))]
    expect(drawn.filter(s => !GRAPH_STYLES[s]), 'a new look: explain it in GraphHelp.tsx, or say in GRAPH_STYLES why not').toEqual([])
    expect(Object.keys(GRAPH_STYLES).filter(s => !drawn.includes(s))).toEqual([])
    for (const sample of Object.values(GRAPH_STYLES).filter(s => s.startsWith('.'))) {
      expect(meaning(page.querySelector(sample)), sample).toBeTruthy()
    }
  })
})
