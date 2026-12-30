/**
 * The design tokens (custom properties at the top of the stylesheet).
 *
 * A `var(--name)` that nothing defines is not an error to the browser: the
 * declaration is simply dropped and the element falls back to an inherited or
 * initial colour, in one theme or both. No component test sees that, so the
 * stylesheet text is checked here.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { readStyles, styleFiles } from './readStyles'
import { token } from './tokens'
import { ENTITY_COLORS, NEUTRAL } from '../utils/entityColors'

/** The source files that are not tests, as one string. */
function sources(dir: string): string {
  return readdirSync(dir, { withFileTypes: true }).map(e => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return sources(path)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? readFileSync(path, 'utf-8') : ''
  }).join('\n')
}
const code = sources(join(__dirname, '..'))

const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, '')

/** The custom properties a rule with exactly this selector declares. */
function declared(selector: string): Map<string, string> {
  const out = new Map<string, string>()
  const rule = new RegExp(`(?:^|\\})\\s*${selector.replace(/[[\]"=]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g')
  for (const m of css.matchAll(rule))
    for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(d[1], d[2].trim())
  return out
}

const dark = declared(':root')
const light = declared('[data-theme="light"]')
// Set from the markup (--depth; --ownership: the colour of a holding's kind), or by a rule for the rules beside it (--badge).
const SET_ELSEWHERE = new Set(['--depth', '--badge', '--ownership'])

describe('design tokens', () => {
  it('defines the tokens', () => {
    expect(dark.size).toBeGreaterThan(40)
    expect(light.size).toBeGreaterThan(20)
  })

  it('every var() names a token that :root defines', () => {
    const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]))
    const missing = [...used].filter(n => !dark.has(n) && !SET_ELSEWHERE.has(n))
    expect(missing).toEqual([])
  })

  it('the light theme only overrides tokens the dark theme defines', () => {
    expect([...light.keys()].filter(n => !dark.has(n))).toEqual([])
  })

  it('no token is defined and never used', () => {
    // A rule uses it as var(--name), and so does a component's inline style (the
    // timeline's kinds); the graph's canvas reads it as token('name'),
    // and the node palette as the pair --entity-<type> / --entity-<type>-line.
    const palette = new Set([NEUTRAL, ...Object.values(ENTITY_COLORS)].flatMap(c => [c.fill, c.border]))
    const unused = [...dark.keys()].filter(n => !css.includes(`var(${n})`) && !code.includes(`var(${n})`)
      && !code.includes(`token('${n.slice(2)}'`)
      && !(n.startsWith('--entity-') && palette.has(dark.get(n)!)))
    expect(unused).toEqual([])
  })

  it('a light override differs from the dark value', () => {
    const same = [...light].filter(([n, v]) => dark.get(n)?.toLowerCase() === v.toLowerCase()).map(([n]) => n)
    expect(same).toEqual([])
  })
})

// On a phone the graph is shorter than its legend, and the open legend was cut off at the
// graph's lower edge. Its column ends at that edge and the panel scrolls inside it.
describe('graph legend', () => {
  const css = readFileSync(join(__dirname, 'graph.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
  const rule = (sel: string) => new RegExp(`${sel.replace(/[.>*]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''

  it('fits the graph and scrolls what does not fit', () => {
    expect(rule('.graph-legend')).toMatch(/bottom:\s*12px/)
    expect(rule('.graph-legend__panel')).toMatch(/min-height:\s*0/)
    expect(rule('.graph-legend__panel')).toMatch(/overflow-y:\s*auto/)
    // the button keeps its size; the panel under it gives way
    expect(css).toMatch(/\.graph-legend__toggle\s*\{[^}]*flex-shrink:\s*0/)
  })

  it('lets a tap through its empty column to the graph', () => {
    expect(rule('.graph-legend')).toMatch(/pointer-events:\s*none/)
    expect(rule('.graph-legend > *')).toMatch(/pointer-events:\s*auto/)
  })
})

// The cross that empties the search field was laid over the field's right end, and a
// long name ran under it. It is an item of the row, so the field ends where it begins.
describe('search field', () => {
  it('keeps its clear button beside the text, not over it', () => {
    const css = readFileSync(join(__dirname, 'search.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rule = /\.search-clear-btn\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toContain('flex-shrink: 0')
    expect(rule).not.toMatch(/position:\s*absolute/)
    expect(/\.search-input\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/min-width:\s*0/)
  })
})

// A component styles through a class. An inline style is for what only the data knows:
// a colour of a kind, a position, a depth. One written with a fixed value (a margin, a
// width, a cursor) is a rule the stylesheet's tests never see.
describe('inline styles', () => {
  it('hold only values that come from the data', () => {
    const dir = join(__dirname, '..')
    const fixed: string[] = []
    const walk = (d: string) => readdirSync(d, { withFileTypes: true }).forEach(e => {
      const p = join(d, e.name)
      if (e.isDirectory()) return walk(p)
      if (!e.name.endsWith('.tsx') || e.name.includes('.test.')) return
      for (const m of readFileSync(p, 'utf-8').matchAll(/style=\{\{([^{}]*)\}\}/g)) {
        // `key: 'text'` or `key: 12`, up to the comma or the end
        for (const v of m[1].matchAll(/([\w'-]+):\s*('[^'$]*'|\d[\d.]*)\s*(?=,|$)/g)) fixed.push(`${e.name} ${v[1]}: ${v[2]}`)
      }
    })
    walk(dir)
    expect(fixed).toEqual([])
  })
})

describe('tokens read from TypeScript', () => {
  it('gives the value of the theme, and the dark one where light does not override it', () => {
    expect(token('page', 'dark')).toBe(dark.get('--page'))
    expect(token('page', 'light')).toBe(light.get('--page'))
    expect(light.has('--edge-votes')).toBe(false)
    expect(token('edge-votes', 'light')).toBe(dark.get('--edge-votes'))
    expect(token('text')).toBe(dark.get('--text'))
  })

  it('agrees with the stylesheet on every token', () => {
    for (const [n, v] of dark) expect(token(n.slice(2), 'dark')).toBe(v)
    for (const [n, v] of light) expect(token(n.slice(2), 'light')).toBe(v)
  })

  it('throws on a name tokens.css does not define', () => {
    expect(() => token('no-such-colour')).toThrow('unknown design token --no-such-colour')
  })

  it('every token() in the code names a token', () => {
    const named = [...code.matchAll(/\btoken\('([\w-]+)'/g)].map(m => m[1])
    expect(named.length).toBeGreaterThan(20)
    expect(named.filter(n => !dark.has(`--${n}`))).toEqual([])
  })

  it('every var() in a component names a token', () => {
    const named = [...code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1])
    expect(named.length).toBeGreaterThan(5)
    expect(named.filter(n => !dark.has(n) && !SET_ELSEWHERE.has(n))).toEqual([])
  })

  it('the timelines and the ownership badge hold no colour of their own', () => {
    for (const f of ['components/TimelinePanel.tsx', 'components/PersonTimeline.tsx', 'components/OwnershipBadge.tsx']) {
      const text = readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      expect(text.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([])
    }
  })

  // The kind of a holding and a role: the graph's line, the overview's badge and the
  // timeline's row must name the same token, or the same thing has two colours.
  it('a relationship has one colour wherever it is shown', () => {
    const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf-8')
    for (const name of ['ownership-majority', 'ownership-minority', 'ownership-controlling']) {
      expect(read('components/Graph.tsx')).toContain(`token('${name}', theme)`)
      expect(read('utils/exportPng.ts')).toContain(`token('${name}', theme)`)
      expect(css).toMatch(new RegExp(`\\.graph-legend__edge--${name.replace('ownership-', '')}\\s*\\{ background: var\\(--${name}\\)`))
      expect(read('components/OwnershipBadge.tsx')).toContain(`var(--${name})`)
      expect(light.has(`--${name}`)).toBe(true)
    }
    expect(read('components/Graph.tsx')).toContain("token('role', theme)")
    expect(css).toMatch(/\.graph-legend__edge--role\s*\{ border-top-color: var\(--role\)/)
    expect(read('components/TimelinePanel.tsx')).toContain("'var(--role)'")
    expect(read('components/PersonTimeline.tsx')).toContain("'var(--role)'")
    expect(css).toMatch(/\.role-badge \{[^}]*color: color-mix\(in srgb, var\(--role\) /)
    // the other lines, whose samples the legend and the help on the Data page share
    for (const [line, name] of [['votes', 'edge-votes'], ['member', 'entity-group'], ['unstated', 'edge']]) {
      expect(read('components/Graph.tsx')).toMatch(new RegExp(`token\\('${name}'`))
      expect(css).toMatch(new RegExp(`\\.graph-legend__edge--${line}\\s*\\{[^}]*var\\(--${name}\\)`))
    }
  })

  it('no component holds a colour of its own', () => {
    // every .ts/.tsx that is not a test; tokens.ts reads them, MapView computes one rgb()
    expect(code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').match(/['"`]#[0-9a-fA-F]{3,8}['"`]|rgba\(/g) ?? []).toEqual([])
  })

  // The browser bar and the installed app's splash are painted before any stylesheet
  // loads, so index.html and the manifest spell the page colour out. Keep them equal.
  it('index.html and the manifest state the page colour of each theme', () => {
    const root = join(__dirname, '..', '..')
    const html = readFileSync(join(root, 'index.html'), 'utf-8')
    const stated = [...html.matchAll(/#[0-9a-fA-F]{6}\b/g)].map(m => m[0].toLowerCase())
    expect(stated.length).toBeGreaterThanOrEqual(4)
    expect(new Set(stated)).toEqual(new Set([token('page', 'dark'), token('page', 'light')]))
    const manifest = JSON.parse(readFileSync(join(root, 'public', 'manifest.json'), 'utf-8'))
    expect(manifest.theme_color).toBe(token('page', 'light'))
    expect(manifest.background_color).toBe(token('surface', 'light'))
  })

  // The legal pages are standalone (no app, no bundle), so legal.css repeats the
  // values of the tokens it stands for: light by default, dark under the system's scheme.
  it('the legal pages use the app\'s colours', () => {
    const legal = readFileSync(join(__dirname, '..', '..', 'public', 'legal', 'legal.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
    const MEANS: Record<string, string> = { bg: 'page', fg: 'text', muted: 'text-muted', rule: 'border', accent: 'text-link', 'code-bg': 'surface' }
    const [lightPart, darkPart] = legal.split('@media (prefers-color-scheme: dark)')
    const read = (text: string) => new Map([...text.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(m => [m[1], m[2].toLowerCase()]))
    const [lit, dim] = [read(lightPart), read(darkPart)]
    expect([...lit.keys()].sort()).toEqual(Object.keys(MEANS).sort())
    for (const [name, tok] of Object.entries(MEANS)) {
      expect([name, lit.get(name)]).toEqual([name, token(tok, 'light')])
      expect([name, dim.get(name)]).toEqual([name, token(tok, 'dark')])
    }
    // and nothing else in the file is a colour of its own
    expect(legal.replace(/:root\s*\{[^}]*\}/g, '').match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([])
  })

  it('the map holds no colour of its own', () => {
    // (the rgb() it writes is computed between two tokens, the scale by company count)
    for (const f of ['components/MapView.tsx', 'components/MapDetail.tsx', 'components/MapPanel.tsx', 'utils/mapBasis.ts']) {
      const text = readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      expect(text.match(/#[0-9a-fA-F]{3,8}\b|rgba\(/g) ?? []).toEqual([])
    }
  })

  it('the graph and its export hold no colour of their own', () => {
    const files = ['components/Graph.tsx', 'components/GraphLegend.tsx', 'utils/exportPng.ts', 'utils/entityColors.ts']
    for (const f of files) {
      const text = readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      expect(text.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [], f).toEqual([])
    }
  })
})

// Text has to be readable: WCAG AA asks 4.5 : 1 against what it stands on. Every token
// that colours text is held to it on the page and the two panel surfaces, in both themes.
// (Measured in a browser in December 2026: a fifth of the dark theme's texts and two
// fifths of the light theme's were under it, the faintest at 1.9 : 1.)
// Corners had eight sizes (2, 4, 6, 8, 10, 12, 14 px and the pill), 8 beside 10 on boxes of
// one kind. There are four steps and two shapes now, and a rule names one.
describe('corners', () => {
  it('every corner is a radius token', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const values = [...rules.matchAll(/border(?:-[a-z]+){0,2}-radius:\s*([^;}]+)/g)].flatMap(m => m[1].trim().split(/\s+/))
    expect(values.length).toBeGreaterThan(150)
    expect([...new Set(values.filter(v => v !== '0' && !/^var\(--radius-(xs|sm|md|lg|pill|round)\)$/.test(v)))]).toEqual([])
    const px = (n: string) => parseFloat(token(n))
    expect([px('radius-xs'), px('radius-sm'), px('radius-md'), px('radius-lg')]).toEqual([2, 4, 8, 12])
  })
})

describe('text contrast', () => {
  const lum = (hex: string) => {
    const f = (i: number) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(1) + 0.7152 * f(3) + 0.0722 * f(5)
  }
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  const mix = (a: string, b: string, p: number) => '#' + [1, 3, 5].map(i =>
    Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('')
  // A node type's badge: half the type's colour mixed into the text colour, on a fifth of
  // the type's colour over the panel. Every type, every surface, both themes.
  it('a node type\'s badge is readable in its own colour', () => {
    const panel = readFileSync(join(__dirname, 'panel.css'), 'utf-8')
    expect(panel).toMatch(/\.node-type-badge \{\s*background: color-mix\(in srgb, var\(--badge\) 20%, transparent\);\s*color: color-mix\(in srgb, var\(--badge\) 50%, var\(--text\)\);/)
    const types = [...panel.matchAll(/\.node-type-badge--(\w+)\s*\{ --badge: var\(--(entity-[\w-]+)\); \}/g)].map(m => [m[1], m[2]])
    expect(types.map(t => t[0]).sort()).toEqual(['brand', 'company', 'foundation', 'fund', 'government', 'holding', 'nonprofit', 'person', 'voting_group'])
    // the badge of a type is the colour of its node in the graph
    for (const [type, name] of types) expect(`var(--${name})`).toBe(ENTITY_COLORS[type].fillVar)
    const weak: [string, string, string, number][] = []
    for (const theme of ['dark', 'light'] as const) for (const on of ['page', 'surface', 'surface-raised']) for (const [type, name] of [...types, ['other', 'entity-neutral']]) {
      const c = token(name, theme)
      const r = ratio(mix(c, token('text', theme), 0.5), mix(c, token(on, theme), 0.2))
      if (r < 4.5) weak.push([type, theme, on, Math.round(r * 100) / 100])
    }
    expect(weak).toEqual([])
  })

  const TEXT = ['text', 'text-muted', 'text-soft', 'text-subtle', 'text-dim', 'text-faint', 'text-link', 'text-accent',
    'text-success', 'text-warning', 'text-danger', 'grey', 'steel', 'ash']
  // the page and every surface a panel, a row or a tinted box can have: a green word on the
  // green tint was 4.39 : 1 in the light theme while it passed on the three plain ones
  const ON = ['page', ...[...dark.keys()].filter(n => n.startsWith('--surface') && /^#[0-9a-f]{6}$/i.test(dark.get(n)!)).map(n => n.slice(2))]
  for (const theme of ['dark', 'light'] as const) {
    it(`every text colour reads on every surface (${theme})`, () => {
      const low = TEXT.flatMap(t => ON.map(b => [t, b, Math.round(ratio(token(t, theme), token(b, theme)) * 100) / 100] as const))
        .filter(([, , r]) => r < 4.5)
      expect(low).toEqual([])
    })
  }
  // Not only the tokens named text: whatever token a rule uses as `color` must read, in
  // both themes. (The first pass tested a list, and the admin page's role select, in a
  // token called --pale, was white on white in the light theme.) Left out: white, which
  // stands on a filled button; a node type's own colour on its badge; and a few marks
  // that are drawn, not read.
  it('whatever token colours text reads on every surface', () => {
    const NOT_READ = new Set(['white', 'on-letterbox', 'border', 'border-bold', 'letterbox-line', 'purple'])
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const used = new Set<string>()
    for (const m of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/\.logo(?![\w-])|graph-welcome__logo/.test(m[1])) continue   // the logo's orange
      for (const c of m[2].matchAll(/(?<![\w-])color\s*:\s*var\(--([\w-]+)\)/g)) used.add(c[1])
    }
    const low: unknown[] = []
    for (const name of [...used].sort()) {
      if (NOT_READ.has(name) || name.startsWith('entity-')) continue
      for (const theme of ['dark', 'light'] as const) {
        if (!/^#[0-9a-f]{6}$/i.test(token(name, theme))) continue
        const worst = Math.min(...ON.map(b => ratio(token(name, theme), token(b, theme))))
        if (worst < 4.5) low.push([name, theme, Math.round(worst * 100) / 100])
      }
    }
    expect(used.size).toBeGreaterThan(25)   // the parser finds them at all
    expect(low).toEqual([])
  })

  // A holding's badge and a role's: a quarter of the text's colour in the relationship's own.
  // The pure colour passes on the white panel and fails on the fill of a row (majority
  // 4.20 : 1), most of all on the picked one (majority 3.45, controlling 3.88, a role 3.85).
  // The bolt of an owner with more votes than shares stands in its own colour, on its tint:
  // the yellow of the dark theme was 1.17 : 1 there on the light one's picked row.
  it('the badge of a holding and of a role reads on every row, and the voting marker', () => {
    const panel = readFileSync(join(__dirname, 'panel.css'), 'utf-8')
    expect(panel).toMatch(/\.voting-badge \{[^}]*color: var\(--voting\);\s*background: color-mix\(in srgb, var\(--voting\) 12%, transparent\);/)
    expect(panel).toMatch(/\.ownership-badge \{\s*color: color-mix\(in srgb, var\(--ownership, var\(--text-muted\)\) 75%, var\(--text\)\);/)
    expect(panel).toMatch(/\.role-badge \{[^}]*color: color-mix\(in srgb, var\(--role\) 75%, var\(--text\)\);\s*background: color-mix\(in srgb, var\(--role\) 15%, transparent\);/)
    const weak: [string, string, string, number][] = []
    for (const theme of ['dark', 'light'] as const) for (const on of ON)
      for (const [name, tint, own] of [['ownership-majority', 0, 0.75], ['ownership-minority', 0, 0.75], ['ownership-controlling', 0, 0.75],
        ['text-muted', 0, 0.75], ['role', 0.15, 0.75], ['voting', 0.12, 1]] as const) {
        const c = token(name, theme)
        const r = ratio(mix(c, token('text', theme), own), mix(c, token(on, theme), tint))
        if (r < 4.5) weak.push([name, theme, on, Math.round(r * 100) / 100])
      }
    expect(weak).toEqual([])
  })

  it('white words read on a filled button', () => {
    expect(ratio(token('white'), token('accent-solid'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(token('white'), token('danger-solid'))).toBeGreaterThanOrEqual(4.5)
    // and no rule puts white words on any other fill (the lighter blues gave 3.9 : 1)
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const fills = [...rules.matchAll(/\{([^{}]*)\}/g)].map(m => m[1])
      .filter(b => /(?<![-\w])color:\s*var\(--white\)/.test(b))
      .map(b => /background(?:-color)?:\s*var\(--([\w-]+)\)/.exec(b)?.[1]).filter((n): n is string => !!n)
    expect(fills.length).toBeGreaterThan(4)
    for (const theme of ['dark', 'light'] as const) for (const n of new Set(fills)) {
      expect([n, theme, ratio(token('white', theme), token(n, theme)) >= 4.5]).toEqual([n, theme, true])
    }
  })
})

describe('the style files', () => {
  // Words are never faded by opacity, which no contrast check of a token can see: only a
  // disabled control is, and what is no text (a marker, an icon, the logo, a sample line).
  it('opacity fades no words but a disabled control\'s', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const faded = [...rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(m => /(?<![-\w])opacity:\s*(0?\.\d+|var\(--opacity-dimmed\))/.test(m[2]))
      .map(m => m[1].trim().replace(/\s+/g, ' '))
    expect(faded.sort()).toEqual([
      '.graph-filters__swatch',
      '.logo-group--clickable:hover .logo',
      '.graph-welcome__logo',
      '.panel-empty-icon',
      ':is(.rel-item.rel-item--stale, .rel-item.rel-item--unknown) :is(.rel-item__marker, svg, img)',
    ].sort())
  })

  // The dev site's strip has a stylesheet of its own, loaded with its component only, so
  // production carries none of it. It keeps to the same rules as the others.
  it('the dev banner\'s stylesheet is not in the bundle\'s list, and holds tokens', () => {
    expect(styleFiles().some(f => f.includes('dev-banner'))).toBe(false)
    const css = readFileSync(join(__dirname, 'dev-banner.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rules = css.replace(/:root\s*\{[^}]*\}/, '')                // its own two colours and its height
    expect(rules.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([])
    expect(rules).toMatch(/font-size: var\(--font-size-sm\)/)
    expect(rules).toMatch(/z-index: calc\(var\(--z-gate\) \+ 1\)/)
    const named = [...rules.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]).filter(n => !n.startsWith('--dev-banner'))
    expect(named.filter(n => !dark.has(n))).toEqual([])
    // dark words on the amber: readable
    const own = Object.fromEntries([...css.matchAll(/(--dev-banner[\w-]*):\s*(#[0-9a-f]{6})/gi)].map(m => [m[1], m[2]]))
    expect(Object.keys(own).sort()).toEqual(['--dev-banner', '--dev-banner-text'])
  })

  // A theme is a set of token values, not a second copy of the rules. 54 rules once
  // began with [data-theme="light"]; each is a token with a light value now. What may
  // stay: the theme's own block (color-scheme) and a native control's color-scheme.
  it('no rule is written a second time for the light theme', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const own = [...rules.matchAll(/\[data-theme="light"\]([^{}]*)\{([^{}]*)\}/g)]
      .filter(m => !/^\s*color-scheme:\s*light;\s*$/.test(m[2]))
      .map(m => m[1].trim())
    expect(own).toEqual([])
    // and a neutral tint is mixed from --tint, which is white or black with the theme
    expect(rules.match(/var\(--white\) (?:[1-9]|[12]\d|30)%/g) ?? []).toEqual([])
  })

  // Under a finger a small control answers on 44 px (base.css, pointer: coarse). Every
  // control named there gets both halves: a position to hold the area, and the area.
  it('a control with a touch area has both its halves', () => {
    const base = readFileSync(join(__dirname, 'base.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
    const block = base.slice(base.indexOf('@media (pointer: coarse)'))
    const held = [...(/:where\(([^)]*)\)/.exec(block)?.[1] ?? '').matchAll(/\.([\w-]+)/g)].map(m => m[1]).sort()
    const areas = [...block.matchAll(/\.([\w-]+)::after/g)].map(m => m[1]).sort()
    expect(held.length).toBeGreaterThan(30)
    expect(areas).toEqual(held)
    expect(block).toMatch(/height: max\(100%, var\(--touch-target\)\)/)
    // each names a class some rule styles: a renamed control must not drop out unnoticed
    const all = styleFiles().map(f => readFileSync(join(__dirname, '..', f), 'utf-8')).join('\n').replace(block, '')
    expect(held.filter(c => !new RegExp('\\.' + c + '(?![\\w-])').test(all))).toEqual([])
  })

  // Motion has two speeds and a disabled control one dimming; and the system's
  // "reduce motion" is honoured for every transition, in one place.
  it('a transition takes a duration token, a disabled control the one dimming', () => {
    const files = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, ''))
    const rules = files.join('\n')
    const timed = [...rules.matchAll(/(?<![\w-])transition\s*:\s*([^;}]+)/g)].map(m => m[1])
    expect(timed.length).toBeGreaterThan(40)
    expect(timed.filter(v => /(?<![\w.])\d*\.?\d+m?s\b/.test(v))).toEqual([])
    const disabled = [...rules.matchAll(/:disabled\s*\{[^}]*?opacity\s*:\s*([^;}]+)/g)].map(m => m[1].trim())
    expect(disabled.length).toBeGreaterThan(15)
    expect(disabled.filter(v => v !== 'var(--opacity-disabled)')).toEqual([])
    expect(rules).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\*, \*::before, \*::after \{ transition-duration/)
  })

  // Spacing has one scale: 2, 4, 6, 8, 10, 12, 14, 16 and larger even steps (1 and 3 px
  // only inside a badge). 5, 7, 9, 11 and 13 px were the same intentions, a pixel off.
  it('padding, margin and gap keep to the spacing scale', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const off = [...rules.matchAll(/(?<![\w-])(?:padding|margin|gap)(?:-[a-z]+)?\s*:\s*([^;}]+)/g)]
      .flatMap(m => m[1].trim().split(/\s+/)).filter(v => /^-?(5|7|9|11|13)px$/.test(v))
    expect(off).toEqual([])
  })

  // What lies over what is one ladder in tokens.css; a rule names its layer.
  it('a layer is a named token, and the ladder ascends', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const layers = [...rules.matchAll(/z-index\s*:\s*([^;}]+)/g)].map(m => m[1].trim())
    expect(layers.length).toBeGreaterThan(20)
    expect(layers.filter(v => !/^var\(--z-[\w-]+\)$/.test(v))).toEqual([])
    const ladder = [...dark].filter(([n]) => n.startsWith('--z-')).map(([, v]) => Number(v))
    expect(ladder).toEqual([...new Set(ladder)].sort((a, b) => a - b))
  })

  // A floating thing casts one of four shadows; a glow or a ring is not a shadow token.
  it('a drop shadow is a token', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const own = [...rules.matchAll(/box-shadow\s*:\s*([^;}]+)/g)].map(m => m[1].trim())
      .filter(v => !v.startsWith('var(--') && v !== 'none' && !v.includes('inset') && !v.startsWith('0 0 0 '))
    expect(own).toEqual([])
  })

  // Keyboard focus: one ring for everything (base.css), and a rule that removes the
  // outline draws the halo in its place, so nothing the Tab key reaches is unmarked.
  it('nothing loses its focus mark', () => {
    const files = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, ''))
    const rules = files.join('\n')
    expect(rules).toMatch(/(^|\n):focus-visible\s*\{\s*outline:\s*2px solid var\(--focus-ring\)/)
    // but for a dialog, which has the focus when it opens and is no stop of the Tab key
    const dialog = '[role="dialog"]:focus-visible, [role="alertdialog"]:focus-visible { outline: none; }'
    expect(rules).toContain(dialog)
    const removed = (rules.replace(dialog, '').match(/outline\s*:\s*(none|0)\b/g) ?? []).length
    const halos = (rules.match(/box-shadow:\s*var\(--focus-halo\)/g) ?? []).length
    expect(removed).toBeGreaterThan(0)
    expect(halos).toBeGreaterThanOrEqual(removed)
    // a timeline's box fills its panel, which would cut off a ring round it
    expect(rules).toMatch(/\.node-panel__scroll:focus-visible \{ outline-offset: -2px; \}/)
  })

  // Type has a scale of tokens (tokens.css). A size or weight the scale holds is written
  // as its token; only a heading larger than the scale states its own size.
  it('a font size or weight on the scale is written as its token', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const onScale = (prefix: string) => new Set([...dark].filter(([n]) => n.startsWith(prefix)).map(([, v]) => v))
    const sizes = [...rules.matchAll(/(?<![\w-])font-size\s*:\s*([^;}!]+)/g)].map(m => m[1].trim())
    expect(sizes.filter(v => onScale('--font-size-').has(v))).toEqual([])
    const weights = [...rules.matchAll(/(?<![\w-])font-weight\s*:\s*([^;}!]+)/g)].map(m => m[1].trim())
    expect(weights.filter(v => onScale('--font-weight-').has(v))).toEqual([])
    expect(sizes.filter(v => v.startsWith('var(')).length).toBeGreaterThan(200)
    // line height and letter spacing: a token, or nothing of its own (1, 0, a heading's
    // negative tracking, the one fixed 17px row)
    const lines = [...rules.matchAll(/(?<![\w-])line-height\s*:\s*([^;}!]+)/g)].map(m => m[1].trim())
    expect(lines.filter(v => !v.startsWith('var(--line-') && v !== '1' && v !== '17px')).toEqual([])
    const tracking = [...rules.matchAll(/(?<![\w-])letter-spacing\s*:\s*([^;}!]+)/g)].map(m => m[1].trim())
    expect(tracking.filter(v => !v.startsWith('var(--tracking-') && v !== '0' && !v.startsWith('-'))).toEqual([])
    // one way to say monospace
    expect(rules.match(/font-family\s*:\s*[^;}]*monospace/g) ?? []).toEqual([])
    // and the sizes still written out are the headings, 20 px and up
    expect(sizes.filter(v => !v.startsWith('var(') && parseInt(v) < 20)).toEqual([])
  })

  // A colour is a token. The last twelve written into rules went in December 2026.
  it('no rule holds a colour of its own', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const literals = rules.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? []
    expect(literals).toEqual([])
  })

  it('index.css lists every file of src/styles, tokens first', () => {
    const listed = styleFiles()
    // all but the dev banner's, which its component loads (see the test above)
    const onDisk = readdirSync(__dirname).filter(f => f.endsWith('.css') && f !== 'dev-banner.css').map(f => `styles/${f}`).sort()
    expect([...listed].sort()).toEqual(onDisk)
    expect(listed[0]).toBe('styles/tokens.css')
  })

  it('index.css holds nothing but the list', () => {
    const manifest = readFileSync(join(__dirname, '..', 'index.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(manifest.replace(/@import\s+'\.\/styles\/[\w-]+\.css';/g, '').trim()).toBe('')
  })
})
