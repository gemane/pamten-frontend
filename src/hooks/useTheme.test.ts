import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { token } from '../styles/tokens'
import { resolveTheme, resolveInitialMode } from './useTheme'

describe('resolveInitialMode', () => {
  it('honours an explicit saved mode', () => {
    expect(resolveInitialMode('light')).toBe('light')
    expect(resolveInitialMode('dark')).toBe('dark')
    expect(resolveInitialMode('system')).toBe('system')
  })

  it('treats nothing-saved or a legacy/invalid value as "system"', () => {
    expect(resolveInitialMode(null)).toBe('system')
    expect(resolveInitialMode('')).toBe('system')
    expect(resolveInitialMode('purple')).toBe('system')
  })
})

describe('resolveTheme', () => {
  it('returns the explicit mode regardless of the OS preference', () => {
    expect(resolveTheme('light', false)).toBe('light')
    expect(resolveTheme('dark', true)).toBe('dark')
  })

  it('follows the OS preference in system mode (defaulting to dark)', () => {
    expect(resolveTheme('system', true)).toBe('light')
    expect(resolveTheme('system', false)).toBe('dark')
  })
})

// The page's own script decides before the app runs. It knew no "system", the word the app keeps
// for everybody who chose nothing: whoever came back with a light system saw a dark page first
// (backend findings item 432).
describe('the script in index.html', () => {
  const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html')
  const run = new Function(page.querySelector('script:not([src])')!.textContent!)
  const bars = () => [...document.querySelectorAll('meta[name="theme-color"]')].map(m => m.getAttribute('content'))

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.remove())
  })

  const firstPaint = (prefersLight: boolean) => {
    page.querySelectorAll('meta[name="theme-color"]').forEach(m => document.head.append(document.importNode(m)))
    vi.spyOn(window, 'matchMedia').mockImplementation(query =>
      ({ matches: query === '(prefers-color-scheme: light)' ? prefersLight : !prefersLight }) as MediaQueryList)
    run()
  }

  it.each([null, 'system', 'light', 'dark', 'purple'].flatMap(saved => [true, false].map(light => [saved, light] as const)))(
    'decides as the app does: %s chosen, a light system: %s', (saved, prefersLight) => {
      if (saved) localStorage.setItem('owlgraph-theme', saved)
      firstPaint(prefersLight)
      const theme = resolveTheme(resolveInitialMode(saved), prefersLight)
      expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
      expect(bars()).toEqual([token('page', theme), token('page', theme)])
    })

  it('follows the system where the browser refuses the storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('refused') })
    firstPaint(true)
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })
})

describe('browser-chrome sync (meta theme-color)', () => {
  it('follows the applied theme, so light mode gets a light top bar', async () => {
    const { renderHook, act } = await import('@testing-library/react')
    const { useTheme } = await import('./useTheme')
    // the page carries a media-qualified PAIR; the toggle must rewrite both
    const metas = ['light', 'dark'].map(scheme => {
      const m = document.createElement('meta')
      m.setAttribute('name', 'theme-color')
      m.setAttribute('media', `(prefers-color-scheme: ${scheme})`)
      m.setAttribute('content', scheme === 'light' ? '#f0f4f8' : '#1a1a2e')
      document.head.appendChild(m)
      return m
    })

    const { result } = renderHook(() => useTheme())
    act(() => { result.current[2]('dark') })
    expect(metas.map(m => m.getAttribute('content'))).toEqual(['#1a1a2e', '#1a1a2e'])
    act(() => { result.current[2]('light') })
    expect(metas.map(m => m.getAttribute('content'))).toEqual(['#f0f4f8', '#f0f4f8'])
    metas.forEach(m => m.remove())
  })
})
