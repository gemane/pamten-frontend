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
// Two names are set from the markup or left to their fallback on purpose.
const SET_ELSEWHERE = new Set(['--depth', '--font-mono'])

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
    // A rule uses it as var(--name); the graph's canvas reads it as token('name'),
    // and the node palette as the pair --entity-<type> / --entity-<type>-line.
    const palette = new Set([NEUTRAL, ...Object.values(ENTITY_COLORS)].flatMap(c => [c.fill, c.border]))
    const unused = [...dark.keys()].filter(n => !css.includes(`var(${n})`) && !code.includes(`token('${n.slice(2)}'`)
      && !(n.startsWith('--entity-') && palette.has(dark.get(n)!)))
    expect(unused).toEqual([])
  })

  it('a light override differs from the dark value', () => {
    const same = [...light].filter(([n, v]) => dark.get(n)?.toLowerCase() === v.toLowerCase()).map(([n]) => n)
    expect(same).toEqual([])
  })
})

describe('tokens read from TypeScript', () => {
  it('gives the value of the theme, and the dark one where light does not override it', () => {
    expect(token('page', 'dark')).toBe(dark.get('--page'))
    expect(token('page', 'light')).toBe(light.get('--page'))
    expect(light.has('--edge-role')).toBe(false)
    expect(token('edge-role', 'light')).toBe(dark.get('--edge-role'))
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

  it('the graph and its export hold no colour of their own', () => {
    const files = ['components/Graph.tsx', 'components/GraphLegend.tsx', 'utils/exportPng.ts', 'utils/entityColors.ts']
    for (const f of files) {
      const text = readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      expect(text.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [], f).toEqual([])
    }
  })
})

describe('the style files', () => {
  // The near shades were merged into the tokens (December 2026). What is left is the
  // map's palette, the graded badges and the overlays. A new colour takes a token; when
  // a literal is removed, lower the number.
  it('the rules hold no more colours of their own than they did', () => {
    const rules = styleFiles().filter(f => !f.endsWith('tokens.css'))
      .map(f => readFileSync(join(__dirname, '..', f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n')
    const literals = rules.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? []
    expect(literals.length).toBeLessThanOrEqual(91)
  })

  it('index.css lists every file of src/styles, tokens first', () => {
    const listed = styleFiles()
    const onDisk = readdirSync(__dirname).filter(f => f.endsWith('.css')).map(f => `styles/${f}`).sort()
    expect([...listed].sort()).toEqual(onDisk)
    expect(listed[0]).toBe('styles/tokens.css')
  })

  it('index.css holds nothing but the list', () => {
    const manifest = readFileSync(join(__dirname, '..', 'index.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(manifest.replace(/@import\s+'\.\/styles\/[\w-]+\.css';/g, '').trim()).toBe('')
  })
})
