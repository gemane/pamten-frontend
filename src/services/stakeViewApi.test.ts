/**
 * The API layer hands every profile over AS THE READING IN FORCE SEES IT
 * (utils/stakeView, findings item 176): the components read `stake_percent`
 * and get the share of the company or the voting power, by the switch.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { client, getFullProfile, getPersonProfile, getSubsidiaryTree } from './api'
import { setStakeView } from '../utils/stakeView'

const REL = {
  stake_percent: 32.4, ownership_type: 'controlling', voting_power_pct: 10,
  views: { ownership: { pct: 8.3523, basis: 'company', type: 'minority' }, voting: { pct: 10, basis: 'stated', type: 'minority' } },
}
const answers: Record<string, unknown> = {
  '/search/entity/sdh/full-profile': { entity: { id: 'sdh' }, owners: [{ owner: { id: 'b' }, relationship: REL }],
                                       subsidiaries: [], executives: [] },
  '/search/person/b/full-profile': { person: { id: 'b' }, positions: [], holdings: [{ entity: { id: 'sdh' }, relationship: REL }] },
  '/relationships/subsidiary-tree/top': { root_id: 'top', nodes: [], truncated: false,
                                          edges: [{ from_id: 'top', to_id: 'sdh', depth: 1, relationship: REL }] },
}

beforeEach(() => {
  vi.spyOn(client, 'get').mockImplementation(((url: string) =>
    Promise.resolve({ data: structuredClone(answers[url]), status: 200 })) as never)
})
afterEach(() => { vi.restoreAllMocks(); setStakeView('ownership'); localStorage.clear() })

describe('a profile, read in the reading in force', () => {
  it('ownership: the share of the whole company', async () => {
    const { data, status } = await getFullProfile('sdh')
    expect(data.owners[0].relationship.stake_percent).toBe(8.35)
    expect(data.owners[0].relationship.filed_percent).toBe(32.4)
    expect(status).toBe(200)                                   // the rest of the response is passed on
  })

  it('voting power, once the switch is turned', async () => {
    setStakeView('voting')
    expect((await getFullProfile('sdh')).data.owners[0].relationship.stake_percent).toBe(10)
    expect((await getPersonProfile('b')).data.holdings[0].relationship.stake_percent).toBe(10)
    expect((await getSubsidiaryTree('top')).data.edges[0].relationship.stake_percent).toBe(10)
  })

  it('a person\'s holdings and a tree\'s edges in the ownership reading', async () => {
    expect((await getPersonProfile('b')).data.holdings[0].relationship.ownership_type).toBe('minority')
    expect((await getSubsidiaryTree('top')).data.edges[0].relationship.stake_view).toBe('ownership')
  })

  it('the day asked for still reaches the server', async () => {
    await getFullProfile('sdh', '2024-12-31')
    expect(vi.mocked(client.get)).toHaveBeenCalledWith('/search/entity/sdh/full-profile', { params: { as_of: '2024-12-31' } })
  })
})
