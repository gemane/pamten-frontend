import { describe, expect, it } from 'vitest'
import { AUTHOR_MAX, creditParts, shortAuthor } from './ImageCredit'

const credit = (over: Record<string, unknown> = {}) => ({
  url: '/media/entity/e1/file', author: 'Jane Doe', license: 'CC BY-SA 4.0',
  license_url: 'https://creativecommons.org/licenses/by-sa/4.0',
  file_page: 'https://commons.wikimedia.org/wiki/File:Acme.svg',
  attribution_required: true, source: 'Wikimedia Commons', ...over,
})

describe('creditParts', () => {
  it('names the author, the licence and the source, each linked where it is explained', () => {
    expect(creditParts(credit())).toEqual([
      { text: 'Jane Doe', href: 'https://commons.wikimedia.org/wiki/File:Acme.svg' },
      { text: 'CC BY-SA 4.0', href: 'https://creativecommons.org/licenses/by-sa/4.0' },
      { text: 'Wikimedia Commons', href: 'https://commons.wikimedia.org/wiki/File:Acme.svg' },
    ])
  })

  it('leaves out an author nobody named and links a licence without text to the file', () => {
    expect(creditParts(credit({ author: null, license: 'Public domain', license_url: null }))).toEqual([
      { text: 'Public domain', href: 'https://commons.wikimedia.org/wiki/File:Acme.svg' },
      { text: 'Wikimedia Commons', href: 'https://commons.wikimedia.org/wiki/File:Acme.svg' },
    ])
  })
})

describe('shortAuthor', () => {
  const investor = 'Vektordaten: https://www.investorab.com/media/lhtkz3zj/investor_logotype_blue_cmyk.eps Farbinfo: https://www.investorab.com/media/thmlbla3/investor_logotype_blue_rgb.jpg'

  it('leaves a name as it is', () => {
    expect(shortAuthor('Jane Doe')).toBe('Jane Doe')
    expect(creditParts(credit())[0]).not.toHaveProperty('title')
  })

  it('shows an address as its site', () => {
    expect(shortAuthor('https://www.example.com/a/very/long/path/logo.svg')).toBe('example.com')
    expect(shortAuthor('Acme (http://example.org/press?id=1)')).toBe('Acme (example.org)')
  })

  it('ends a line still too long in an ellipsis', () => {
    const short = shortAuthor(investor)
    expect(short).toBe('Vektordaten: investorab.com Farbinfo: investora…')
    expect(short.length).toBeLessThanOrEqual(AUTHOR_MAX)
    expect(shortAuthor('x'.repeat(AUTHOR_MAX))).toBe('x'.repeat(AUTHOR_MAX))
  })

  it('keeps the full text on the link, which still leads to the file page', () => {
    expect(creditParts(credit({ author: investor }))[0]).toEqual({
      text: 'Vektordaten: investorab.com Farbinfo: investora…',
      href: 'https://commons.wikimedia.org/wiki/File:Acme.svg',
      title: investor,
    })
  })
})
