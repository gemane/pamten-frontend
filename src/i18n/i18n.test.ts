import { describe, it, expect, afterEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import i18n from './index'

const load = (locale: string) =>
  JSON.parse(readFileSync(join(__dirname, `locales/${locale}.json`), 'utf-8')) as Record<string, unknown>

// Returns every dot-separated key path in a nested object
function leafPaths(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const full = prefix ? `${prefix}.${k}` : k
    return v !== null && typeof v === 'object' ? leafPaths(v as Record<string, unknown>, full) : [full]
  })
}

const en = load('en')
const de = load('de')
const es = load('es')

const enPaths = leafPaths(en)

// A screen reader takes the sounds from it: German words under lang="en" are read as English.
describe('the page says which language its words are in', () => {
  afterEach(async () => { await i18n.changeLanguage('en') })

  it('from the start', () => {
    expect(i18n.isInitialized).toBe(true)
    expect(document.documentElement.lang).toBe('en')
  })

  it.each([['de', 'de'], ['es', 'es'], ['en', 'en'], ['de-AT', 'de'], ['fr', 'en']])('%s: %s', async (chosen, lang) => {
    await i18n.changeLanguage(chosen === 'en' ? 'de' : 'en')
    await i18n.changeLanguage(chosen)
    expect(document.documentElement.lang).toBe(lang)
  })
})

describe('i18n locale completeness', () => {
  it('de.json contains every key that en.json has', () => {
    const dePaths = new Set(leafPaths(de))
    const missing = enPaths.filter(p => !dePaths.has(p))
    expect(missing, `Missing in de.json: ${missing.join(', ')}`).toHaveLength(0)
  })

  it('es.json contains every key that en.json has', () => {
    const esPaths = new Set(leafPaths(es))
    const missing = enPaths.filter(p => !esPaths.has(p))
    expect(missing, `Missing in es.json: ${missing.join(', ')}`).toHaveLength(0)
  })

  it('de.json has no empty string values', () => {
    const empty = leafPaths(de).filter(p => {
      const val = p.split('.').reduce((o: unknown, k) => (o as Record<string, unknown>)[k], de)
      return val === ''
    })
    expect(empty, `Empty strings in de.json: ${empty.join(', ')}`).toHaveLength(0)
  })

  it('es.json has no empty string values', () => {
    const empty = leafPaths(es).filter(p => {
      const val = p.split('.').reduce((o: unknown, k) => (o as Record<string, unknown>)[k], es)
      return val === ''
    })
    expect(empty, `Empty strings in es.json: ${empty.join(', ')}`).toHaveLength(0)
  })

  it('de.json has no keys that en.json does not have (no orphans)', () => {
    const enSet  = new Set(enPaths)
    const orphan = leafPaths(de).filter(p => !enSet.has(p))
    expect(orphan, `Orphan keys in de.json: ${orphan.join(', ')}`).toHaveLength(0)
  })

  it('es.json has no keys that en.json does not have (no orphans)', () => {
    const enSet  = new Set(enPaths)
    const orphan = leafPaths(es).filter(p => !enSet.has(p))
    expect(orphan, `Orphan keys in es.json: ${orphan.join(', ')}`).toHaveLength(0)
  })
})

// The Spanish texts say "tú". Seven of them said "usted" until December 2026 (backend findings item 438).
describe('the reader is spoken to in one way', () => {
  it('es.json says "tú"', () => {
    const say = (p: string) => p.split('.').reduce((o: unknown, k) => (o as Record<string, unknown>)[k], es) as string
    const formal = /\b(ustedes|usted|haga clic|deshaga|compruebe|inténtelo|introduzca|seleccione|pulse|verifique|vuelva a (abrir|cargar|intentar|iniciar))\b/i
    expect(leafPaths(es).filter(p => formal.test(say(p)))).toEqual([])
  })
})

// "Forms 3, 4 and 5", "Exhibits 21 and 8.1": a form added to one language is easily forgotten in another
// (backend findings item 439). The server's own sentence is held to the readers' list of forms by a test there.
describe('the sentence of a source names the same filings in every language', () => {
  const sentences = (locale: Record<string, unknown>) => (locale.coverage as { what: Record<string, string> }).what
  const filings = (sentence: string) => sentence.match(/\bForm D\b|\d+(\.\d+)?[A-Z]?(\/[A-Z])?/g) ?? []

  it.each(Object.keys(sentences(en)))('%s', source => {
    expect(filings(sentences(de)[source])).toEqual(filings(sentences(en)[source]))
    expect(filings(sentences(es)[source])).toEqual(filings(sentences(en)[source]))
  })

  it('sec_edgar', () => {
    expect(filings(sentences(en).sec_edgar)).toEqual(['5', '13D/G', '13F', '3', '4', '5', '21', '8.1', 'Form D'])
  })
})
