/**
 * readOnlyApiPlugin (vite.config.ts): what `npm run dev` does without VITE_API_URL. A real dev
 * server, and a stand-in for the public API that notes down what reaches it.
 */
import { createServer as createHttpServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { createLogger, createServer, type ConfigEnv, type Plugin, type UserConfig, type ViteDevServer } from 'vite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import config, { PUBLIC_DEV_API, READING_ONLY, readOnlyApiPlugin } from '../vite.config'

let api: Server
let dev: ViteDevServer
let root: string
let page: string
let reached: IncomingMessage[] = []
const said: string[] = []

beforeAll(async () => {
  api = createHttpServer((request, answer) => {
    reached.push(request)
    answer.setHeader('Set-Cookie', 'refresh=theirs')
    answer.setHeader('Content-Type', 'application/json')
    answer.end('{"companies":7}')
  })
  await new Promise<void>(done => api.listen(0, '127.0.0.1', done))
  const logger = createLogger('silent')
  logger.info = message => { said.push(message) }
  root = mkdtempSync(join(tmpdir(), 'read-only-api-'))
  dev = await createServer({
    root, configFile: false, customLogger: logger, server: { host: '127.0.0.1', port: 0 },
    plugins: [readOnlyApiPlugin(`http://127.0.0.1:${(api.address() as AddressInfo).port}`)],
  })
  await dev.listen()
  page = `http://127.0.0.1:${(dev.httpServer!.address() as AddressInfo).port}`
})

afterAll(async () => {
  await dev.close()
  await new Promise(done => api.close(done))
  rmSync(root, { recursive: true })
})

beforeEach(() => { reached = [] })

describe('the dev server without an API of its own', () => {
  it('passes a reading request on, and the answer back', async () => {
    const answer = await fetch(`${page}/v1/search/?q=a%20b&country=DE`)
    expect(await answer.json()).toEqual({ companies: 7 })
    expect(reached.map(r => `${r.method} ${r.url}`)).toEqual(['GET /v1/search/?q=a%20b&country=DE'])
    expect(reached[0].headers.host).toBe(`127.0.0.1:${(api.address() as AddressInfo).port}`)
  })

  it('sends no cookie and no token along, and brings none back', async () => {
    const answer = await fetch(`${page}/v1/stats`, { headers: { Cookie: 'refresh=mine', Authorization: 'Bearer mine' } })
    expect(reached[0].headers.cookie).toBeUndefined()
    expect(reached[0].headers.authorization).toBeUndefined()
    expect(answer.headers.get('set-cookie')).toBeNull()
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('answers a %s itself, and nobody else hears of it', async method => {
    const answer = await fetch(`${page}/v1/scraper/ensure`, { method })
    expect(answer.status).toBe(403)
    expect(await answer.json()).toEqual({ detail: READING_ONLY })          // the sign-in dialog shows `detail`
    expect(reached).toEqual([])
  })

  it('leaves everything that is not the API alone', async () => {
    await fetch(`${page}/version`)
    const answer = await fetch(`${page}/health`, { method: 'POST' })
    expect(await answer.text()).not.toContain(READING_ONLY.slice(0, 20))
    expect(reached).toEqual([])
  })

  it('says in the terminal whose data that is', () => {
    dev.printUrls()
    const lines = stripVTControlCharacters(said.join('\n'))                 // CI's terminal has colours
    expect(lines).toMatch(/Local:[^\n]*\n[\s\S]*Data:\s+http:\/\/127\.0\.0\.1:\d+, for reading only/)
  })
})

describe('when it is used', () => {
  const applies = (env: Partial<ConfigEnv>) =>
    (readOnlyApiPlugin(PUBLIC_DEV_API).apply as (c: UserConfig, e: ConfigEnv) => boolean)({}, { mode: 'x', command: 'serve', ...env })
  const inConfig = () => {
    const { plugins } = (config as (env: ConfigEnv) => UserConfig)({ mode: 'development', command: 'serve' })
    return (plugins!.flat() as (Plugin | null)[]).some(p => p?.name === 'owlgraph-read-only-api')
  }
  afterEach(() => { vi.unstubAllEnvs() })

  it('is for the dev server alone, neither for a build nor for its preview', () => {
    expect(applies({})).toBe(true)
    expect(applies({ command: 'build' })).toBe(false)
    expect(applies({ isPreview: true })).toBe(false)
  })

  it('steps back for an API of one\'s own', () => {
    vi.stubEnv('VITE_API_URL', '')
    expect(inConfig()).toBe(true)
    vi.stubEnv('VITE_API_URL', 'http://localhost:8000')
    expect(inConfig()).toBe(false)
  })
})
