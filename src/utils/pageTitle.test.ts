import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME_TITLE, pageTitle } from './pageTitle'

describe('pageTitle', () => {
  it('names the company in the centre, before the site', () => {
    expect(pageTitle({ name: 'Investor Aktiebolag', tab: 'Graph' })).toBe('Investor Aktiebolag – Owlgraph')
  })

  it('names the country when the map shows one and no company is picked', () => {
    expect(pageTitle({ country: 'Sweden', tab: 'Map' })).toBe('Sweden – Owlgraph')
    expect(pageTitle({ name: 'Mölnlycke AB', country: 'Sweden', tab: 'Map' })).toBe('Mölnlycke AB – Owlgraph')
  })

  it('names the tab when nothing is open in it', () => {
    expect(pageTitle({ name: null, country: null, tab: 'Data' })).toBe('Data – Owlgraph')
    expect(pageTitle({ name: '  ', tab: 'Settings' })).toBe('Settings – Owlgraph')
  })

  it('is the page\'s own title on the empty graph', () => {
    expect(pageTitle({})).toBe(HOME_TITLE)
    // the same line index.html carries before the app has started
    expect(readFileSync(join(__dirname, '..', '..', 'index.html'), 'utf-8')).toContain(`<title>${HOME_TITLE}</title>`)
  })

  it('keeps a name on one line', () => {
    expect(pageTitle({ name: 'Acme\n  Holdings' })).toBe('Acme Holdings – Owlgraph')
  })
})
