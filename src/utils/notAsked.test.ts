import { describe, it, expect } from 'vitest'
import type { EnsureResult } from '../types'
import { whyNotAsked } from './notAsked'

const t = (key: string, opts?: Record<string, unknown>) => `${key} ${JSON.stringify(opts ?? {})}`
const answer = (reason: string, more: object = {}) =>
  ({ scraped: false, reason, entity_id: null, depth_reached: 0, sources_run: [], profile: null, ...more }) as EnsureResult
const why = (reason: string, more: object = {}, country?: string) => whyNotAsked(t, answer(reason, more), 'acme', country, 'en')
const known = { entity_id: 'e1', profile: { entity: { id: 'e1', name: 'Acme Example Inc.' } } }

describe('whyNotAsked', () => {
  it('names the company that was read the same day, as the graph calls it', () => {
    expect(why('cooldown', known)).toBe('toast.scrapeCooldown {"name":"Acme Example Inc."}')
  })

  it('says nothing of a company the server shows to nobody', () => {
    expect(why('cooldown', { entity_id: 'e1' })).toBeNull()
  })

  it.each([
    ['busy', 'toast.scrapeBusy {"query":"acme"}'],
    ['in_progress', 'toast.scrapeInProgress {"query":"acme"}'],
    ['disabled', 'toast.scrapeDisabled {"query":"acme"}'],
    ['recently_missed', 'toast.scrapeAlreadyMissed {"query":"acme"}'],
  ])('has a sentence for %s, with the words that were typed', (reason, says) => {
    expect(why(reason)).toBe(says)
    expect(why(reason, known)).toBe(says)
  })

  it('names the country a search was held to', () => {
    expect(why('recently_missed', {}, 'DE')).toBe('toast.scrapeAlreadyMissedIn {"query":"acme","country":"Germany"}')
  })

  it.each(['absent', 'forced', 'fresh', 'a reason of a newer server'])('knows no reason in %s', reason => {
    expect(why(reason)).toBeNull()
  })

  it('has nothing to explain where the sources were asked', () => {
    expect(why('cooldown', { ...known, scraped: true })).toBeNull()
  })
})
