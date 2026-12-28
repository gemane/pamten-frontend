import { afterEach, describe, it, expect, vi } from 'vitest'

/** The chips of a page whose API is at this address, in the dev server or in a build. */
async function chips(api: string | undefined, dev = true) {
  vi.stubEnv('VITE_API_URL', api)
  vi.stubEnv('DEV', dev)
  vi.resetModules()
  return (await import('./startExamples')).START_EXAMPLES
}

afterEach(() => { vi.unstubAllEnvs() })

describe.each([
  ['the groups of the real data', 'https://api.example.com', 50],
  ['the companies of the sample data', 'http://localhost:8000', 3],
])('start-page suggestions: %s', (_, api, atLeast) => {
  it('each opens a node by a stable key, once', async () => {
    const ids = (await chips(api)).map(e => e.id)
    expect(ids.length).toBeGreaterThanOrEqual(atLeast)                        // the page shows three at a time
    expect(new Set(ids).size).toBe(ids.length)
    // a register's key or a QID — never a uuid, which a rebuild re-mints
    for (const id of ids) expect(id).toMatch(/^(lei|gb-coh|sec|wd):[A-Z0-9]+$/)
  })

  it('names each one once', async () => {
    const labels = (await chips(api)).map(e => e.label)
    expect(new Set(labels).size).toBe(labels.length)
  })
})

describe('start-page suggestions follow the API', () => {
  const invented = (examples: { id: string }[]) => examples.some(e => /SAMPLE|:ZZ/.test(e.id))

  it.each(['http://localhost:8000', 'http://127.0.0.1:8000/', 'http://[::1]:8000', 'http://localhost'])(
    'one on this computer has the sample data: %s', async api => {
      expect(invented(await chips(api))).toBe(true)
    })

  it.each([undefined, '', 'https://api.example.com', 'https://localhost.example.com'])(
    'any other has not: %s', async api => {
      expect(invented(await chips(api))).toBe(false)
    })

  it('a build never offers it', async () => {
    expect(invented(await chips('http://localhost:8000', false))).toBe(false)
  })
})
