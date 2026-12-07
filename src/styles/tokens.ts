/**
 * The design tokens, for code that cannot use `var(--name)`.
 *
 * A canvas does not see the stylesheet: Cytoscape takes its colours as strings
 * and so does the PNG export. Both read them here, and this reads them from
 * `tokens.css` itself (its text, bundled at build time), so a colour has one
 * definition whether a CSS rule or the graph draws it.
 *
 * The theme is an argument rather than read from the document: the export
 * draws for a theme it is told, and a test has no document to ask.
 */
import css from './tokens.css?raw'

export type Theme = 'dark' | 'light'

/** The custom properties the rule with exactly this selector declares. */
function declared(selector: string): Map<string, string> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const start = text.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`tokens.css has no rule for ${selector}`)
  const body = text.slice(text.indexOf('{', start) + 1, text.indexOf('}', start))
  const out = new Map<string, string>()
  for (const m of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim())
  return out
}

const DARK = declared(':root')
const LIGHT = declared('[data-theme="light"]')

/**
 * The value of a token in a theme; the dark value when the light theme does
 * not override it, as in the cascade. An unknown name throws: on a canvas a
 * missing colour is drawn black without a word, so it must fail in a test.
 */
export function token(name: string, theme: Theme = 'dark'): string {
  const value = (theme === 'light' ? LIGHT.get(name) : undefined) ?? DARK.get(name)
  if (value === undefined) throw new Error(`unknown design token --${name}`)
  return value
}
