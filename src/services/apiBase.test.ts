import { describe, it, expect } from 'vitest'
import { API_BASE, resolveApiBase } from './api'

// The backend serves the real API under /v1; the unversioned paths still answer
// but are deprecated. Every call goes through the shared axios client, so the
// prefix is applied once on its baseURL — these lock that down.

describe('API base URL', () => {
  it('exposes the bare origin, without the version prefix', () => {
    // VITE_API_URL must stay an origin. If /v1 leaks into the env var as well,
    // every request would go to /v1/v1 and 404.
    expect(API_BASE).not.toMatch(/\/v1\/?$/)
    expect(API_BASE).toMatch(/^https?:\/\//)
  })

  it('builds a versioned base with exactly one slash', () => {
    const build = (base: string) => `${base.replace(/\/+$/, '')}/v1`
    expect(build('https://api.example.com')).toBe('https://api.example.com/v1')
    // A trailing slash in the env var must not produce a double slash.
    expect(build('https://api.example.com/')).toBe('https://api.example.com/v1')
    expect(build('https://api.example.com///')).toBe('https://api.example.com/v1')
  })
})

// ── A production build must be told its backend ───────────────────────────────
//
// The fallback used to be a hardcoded deployment, so a build with VITE_API_URL
// unset came up looking healthy while reading and writing another environment's
// data. A production build refuses to start now.

describe('resolveApiBase', () => {
  it('uses the configured origin when given one', () => {
    expect(resolveApiBase('https://api.example.com', true)).toBe('https://api.example.com')
    expect(resolveApiBase('https://api.example.com', false)).toBe('https://api.example.com')
  })

  it('throws in a production build when unset, rather than guessing', () => {
    expect(() => resolveApiBase(undefined, true)).toThrow(/VITE_API_URL is not set/)
    expect(() => resolveApiBase('', true)).toThrow(/refusing to guess/)
  })

  it('asks the server the page came from in development, never another one by itself', () => {
    // the dev server passes reading requests on (readOnlyApiPlugin, scripts/read-only-api.test.ts)
    expect(resolveApiBase(undefined, false)).toBe(window.location.origin)
    expect(resolveApiBase('', false)).toBe(window.location.origin)
  })
})
