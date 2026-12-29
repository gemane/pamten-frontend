/** cspPlugin (vite.config.ts): what the built page's policy lets run. The hosts it names are
 *  pinned in src/csp.test.ts. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { cspPlugin } from '../vite.config'

describe('cspPlugin', () => {
  it('lets every script through that stands in the page itself, and no other', () => {
    const { handler } = cspPlugin('https://api.example.com').transformIndexHtml as { handler: (html: string) => string }
    const built = handler(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'))
    const page = new DOMParser().parseFromString(built, 'text/html')
    const inline = [...page.querySelectorAll('script:not([src])')].map(s => s.textContent ?? '')
    expect(inline).toHaveLength(1)
    const policy = page.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')!
    expect(policy.match(/script-src ([^;]+)/)![1].split(' ')).toEqual(
      ["'self'", ...inline.map(text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`)])
    // a policy in the page rules what comes after it
    expect(built.indexOf('Content-Security-Policy')).toBeLessThan(built.indexOf('<script'))
  })
})
