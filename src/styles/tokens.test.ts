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
    const unused = [...dark.keys()].filter(n => !css.includes(`var(${n})`))
    expect(unused).toEqual([])
  })

  it('a light override differs from the dark value', () => {
    const same = [...light].filter(([n, v]) => dark.get(n)?.toLowerCase() === v.toLowerCase()).map(([n]) => n)
    expect(same).toEqual([])
  })
})

describe('the style files', () => {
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
