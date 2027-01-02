/**
 * The two readings of a holding — ownership and voting power — as the client
 * applies them (utils/stakeView, findings item 176). Smith Douglas Homes: the
 * founders' filings say 81.2 % and 32.4 % of the Class A stock; they own
 * 75.17 % and 8.35 % of the company and control 88 % and 10 % of the vote.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { STAKE_VIEW_KEY, asStated, classPart, classPartOnRow, currentStakeView, filedPct, heldPctLabel, isUpperBound, percentText, personAsRead, profileAsRead, readStakeView, relAsRead, roundedPct, setStakeView,
         treeAsRead, votesOf } from './stakeView'
import type { FullProfile, OwnsRelationship, PersonProfile, SubsidiaryTree } from '../types'

const BENNETT: OwnsRelationship = {
  stake_percent: 32.4, ownership_type: 'controlling', share_class: 'Class A Common Stock', voting_power_pct: 10,
  company_percent: 8.3523,
  views: { ownership: { pct: 8.3523, basis: 'company', type: 'minority' },
           voting: { pct: 10, basis: 'stated', type: 'minority' } },
}
const CONIFER: OwnsRelationship = {
  stake_percent: 15, ownership_type: 'minority', company_percent: 2.6562,
  views: { ownership: { pct: 2.6562, basis: 'company', type: 'minority' },
           voting: { pct: null, basis: null, type: 'minority' } },
}
const ONE_CLASS: OwnsRelationship = {
  stake_percent: 7.3, ownership_type: 'minority',
  views: { ownership: { pct: 7.3, basis: 'filed', type: 'minority' }, voting: { pct: 7.3, basis: 'ownership', type: 'minority' } },
}

beforeEach(() => { localStorage.clear(); setStakeView('ownership'); localStorage.clear() })

describe('one holding, as a reading sees it', () => {
  it('ownership: the share of the whole company, its type, and what was filed kept beside it', () => {
    const r = relAsRead(BENNETT, 'ownership')
    expect(r.stake_percent).toBe(8.35)                       // two decimals of a derived number
    expect(r.ownership_type).toBe('minority')                // "controlling" on the filed 32.4
    expect([r.filed_percent, r.filed_type, r.stake_basis, r.stake_view]).toEqual([32.4, 'controlling', 'company', 'ownership'])
    expect([r.other_percent, r.other_basis]).toEqual([10, 'stated'])
    expect(r.voting_power_pct).toBe(10)                      // the voting line still has its number
  })

  it('voting: the stated voting power is the number shown, and nothing votes "more" beside it', () => {
    const r = relAsRead(BENNETT, 'voting')
    expect([r.stake_percent, r.stake_basis, r.ownership_type]).toEqual([10, 'stated', 'minority'])
    expect(r.voting_power_pct).toBe(10)
    expect([r.other_percent, r.other_basis, r.filed_percent]).toEqual([8.35, 'company', 32.4])
  })

  it('voting, several classes and nothing stated: no number — and what is owned stays known', () => {
    const r = relAsRead(CONIFER, 'voting')
    expect([r.stake_percent, r.stake_basis, r.voting_power_pct]).toEqual([null, null, null])
    expect(r.other_percent).toBe(2.66)
  })

  // Backend findings item 330: Brandes' 24.3 % is of Grifols' Class B, and nobody can say of what part of the company
  it('a percentage of one of several classes says which, in the reading that shows it', () => {
    const brandes = (name: string | null): OwnsRelationship => ({ stake_percent: 24.3, share_class: 'Class B shares',
      views: { ownership: { pct: 24.3, basis: 'filed', type: 'controlling', of_class: { name } }, voting: { pct: null, basis: null, type: 'controlling' } } })
    expect(relAsRead(brandes('Class B'), 'ownership')).toMatchObject({ stake_percent: 24.3, stake_basis: 'filed', of_class: { name: 'Class B' } })
    expect(relAsRead(brandes(null), 'ownership').of_class).toEqual({ name: null })
    expect(relAsRead(brandes('Class B'), 'voting').of_class).toBeNull()
    expect(relAsRead(BENNETT, 'ownership').of_class).toBeNull()
  })

  it('one share class: the same number in both readings', () => {
    expect(relAsRead(ONE_CLASS, 'voting').stake_percent).toBe(7.3)
    expect(relAsRead(ONE_CLASS, 'voting').stake_basis).toBe('ownership')
    expect(relAsRead(ONE_CLASS, 'ownership').other_percent).toBe(7.3)
  })

  it('a filed percentage keeps every decimal it was filed with', () => {
    const rel: OwnsRelationship = { stake_percent: 10.9568,
      views: { ownership: { pct: 10.9568, basis: 'filed', type: 'minority' }, voting: { pct: null, basis: null, type: 'minority' } } }
    expect(relAsRead(rel, 'ownership').stake_percent).toBe(10.9568)
  })

  it('a share of the company too small for two decimals is not rounded away', () => {
    const rel: OwnsRelationship = { stake_percent: 0.02, company_percent: 0.0034,
      views: { ownership: { pct: 0.0034, basis: 'company', type: 'minority' }, voting: { pct: null, basis: null, type: 'minority' } } }
    expect(relAsRead(rel, 'ownership').stake_percent).toBe(0.0034)
  })

  it('a relationship the server sent without readings is itself in the ownership reading', () => {
    const old: OwnsRelationship = { stake_percent: 8.1, voting_power_pct: 51.9, ownership_type: 'minority' }
    const r = relAsRead(old, 'ownership')
    expect([r.stake_percent, r.ownership_type, r.voting_power_pct, r.stake_basis]).toEqual([8.1, 'minority', 51.9, 'filed'])
  })

  it('… and in the voting reading shows its stated voting power, or nothing — no number is made up', () => {
    const old: OwnsRelationship = { stake_percent: 8.1, voting_power_pct: 51.9 }
    expect(relAsRead(old, 'voting').stake_percent).toBe(51.9)
    const none = relAsRead({ stake_percent: 8.1 } as OwnsRelationship, 'voting')
    expect([none.stake_percent, none.other_percent]).toEqual([null, 8.1])
  })

  it('is applied once: a relationship already read is returned as it is', () => {
    const once = relAsRead(BENNETT, 'voting')
    expect(relAsRead(once, 'ownership')).toBe(once)
  })

  it('passes nothing through', () => {
    expect(relAsRead(undefined, 'voting')).toBeUndefined()
    expect(relAsRead(null, 'voting')).toBeNull()
  })
})

describe('a whole answer of the server', () => {
  const profile = {
    entity: { id: 'sdh', name: 'Smith Douglas Homes' },
    owners: [{ owner: { id: 'bennett' }, relationship: BENNETT }],
    subsidiaries: [{ entity: { id: 'sub' }, relationship: ONE_CLASS }],
    executives: [],
    ownership: {
      disclosed_pct: 128.6, exceeds_100: true, free_float_pct: null, unknown_owners: 0,
      views: { ownership: { disclosed_pct: 86.18, exceeds_100: false, free_float_pct: 13.82, unknown_owners: 0 },
               voting: { disclosed_pct: 98, exceeds_100: false, free_float_pct: null, unknown_owners: 1 } },
    },
  } as unknown as FullProfile

  it('a company profile: every owner and subsidiary, and the summary of the reading', () => {
    const p = profileAsRead(profile, 'ownership')
    expect(p.owners[0].relationship.stake_percent).toBe(8.35)
    expect(p.subsidiaries[0].relationship.stake_view).toBe('ownership')
    expect([p.ownership?.exceeds_100, p.ownership?.free_float_pct, p.ownership?.stake_view]).toEqual([false, 13.82, 'ownership'])
    expect(p.ownership?.filed?.disclosed_pct).toBe(128.6)                    // the filed sum is kept
    expect(profile.owners[0].relationship.stake_percent).toBe(32.4)          // the answer itself is not changed
  })

  it('the voting reading of the same profile', () => {
    const p = profileAsRead(profile, 'voting')
    expect(p.owners[0].relationship.stake_percent).toBe(10)
    expect([p.ownership?.unknown_owners, p.ownership?.disclosed_pct, p.ownership?.stake_view]).toEqual([1, 98, 'voting'])
  })

  it('a profile from a server without readings keeps its filed summary', () => {
    const old = { ...profile, ownership: { disclosed_pct: 128.6, exceeds_100: true } } as unknown as FullProfile
    expect(profileAsRead(old, 'voting').ownership).toEqual({ disclosed_pct: 128.6, exceeds_100: true })
  })

  it('a person\'s holdings and a subsidiary tree\'s edges', () => {
    const person = { person: { id: 'p' }, positions: [], holdings: [{ entity: { id: 'sdh' }, relationship: BENNETT }] } as unknown as PersonProfile
    expect(personAsRead(person, 'voting').holdings[0].relationship.stake_percent).toBe(10)
    const tree = { root_id: 'r', nodes: [], truncated: false,
                   edges: [{ from_id: 'r', to_id: 'sdh', depth: 1, relationship: BENNETT }] } as unknown as SubsidiaryTree
    expect(treeAsRead(tree, 'ownership').edges[0].relationship.stake_percent).toBe(8.35)
  })
})

describe('the reading in force', () => {
  it('is ownership until somebody chooses otherwise', () => {
    expect(readStakeView()).toBe('ownership')
    expect(currentStakeView()).toBe('ownership')
  })

  it('is kept for the next visit', () => {
    setStakeView('voting')
    expect(currentStakeView()).toBe('voting')
    expect(localStorage.getItem(STAKE_VIEW_KEY)).toBe('voting')
    expect(readStakeView()).toBe('voting')
  })

  it('anything else in storage is ownership', () => {
    localStorage.setItem(STAKE_VIEW_KEY, 'both')
    expect(readStakeView()).toBe('ownership')
  })
})

describe('an estimate across a share merger (findings item 309)', () => {
  // BlackRock on MasterBrand: 9.5105 % recalculated, about 15.0812 % with its American Woodmark shares
  const PARTS = { recalculated: 9.5105, target_pct: 15.0, target_name: 'AMERICAN WOODMARK CORP', day: '2026-05-28',
                  source_url: 'https://www.sec.gov/amwd-index.htm' }
  const BLACKROCK: OwnsRelationship = {
    stake_percent: 9.5105, ownership_type: 'minority',
    views: { ownership: { pct: 15.0812, basis: 'merger', type: 'minority', merger: PARTS },
             voting: { pct: 15.0812, basis: 'ownership', type: 'minority', merger: PARTS } },
  }

  it('ownership: the row shows the estimate, rounded, with its parts and the stored number', () => {
    const r = relAsRead(BLACKROCK, 'ownership')
    expect(r.stake_percent).toBe(15.08)
    expect(r.stake_basis).toBe('merger')
    expect(r.merger).toEqual(PARTS)
    expect(r.filed_percent).toBe(9.5105)
  })

  it('voting: the same number stands for the votes, and is no less an estimate', () => {
    const r = relAsRead(BLACKROCK, 'voting')
    expect(r.stake_percent).toBe(15.08)
    expect(r.stake_basis).toBe('ownership')
    expect(r.merger).toEqual(PARTS)
  })

  it('a holding without one has none, nor one whose votes a source states', () => {
    expect(relAsRead(ONE_CLASS, 'ownership').merger).toBeNull()
    const stated = { ...BLACKROCK, views: { ...BLACKROCK.views!, voting: { pct: 14.2, basis: 'stated', type: 'minority' as const } } }
    expect(relAsRead(stated, 'voting').merger).toBeNull()
  })

  it('the parts are printed with two decimals', () => {
    expect(roundedPct(9.5105)).toBe('9.51')
    expect(roundedPct(15)).toBe('15')
    expect(roundedPct(null)).toBe('?')
  })
})

describe('the shares a holder holds of its filed count (findings item 253)', () => {
  // Renesas on Wolfspeed: 39.9 % filed, 16,852,372 of the 18,745,855 held — 31.45 % of the class
  const RENESAS: OwnsRelationship = {
    stake_percent: 39.9, ownership_type: 'controlling', shares: 18745855,
    views: { ownership: { pct: 39.9, basis: 'filed', type: 'controlling', held: { pct: 31.4516, shares: 16852372 } },
             voting: { pct: 39.9, basis: 'ownership', type: 'controlling', held: { pct: 31.4516, shares: 16852372 } } },
  }

  it('ownership: the row keeps the filed percentage, the held shares ride along', () => {
    const r = relAsRead(RENESAS, 'ownership')
    expect(r.stake_percent).toBe(39.9)
    expect(r.held).toEqual({ pct: 31.4516, shares: 16852372 })
  })

  // findings item 398: a share nobody has issued casts no vote
  it('voting: the same where the filed percentage stands for the votes', () => {
    const r = relAsRead(RENESAS, 'voting')
    expect([r.stake_percent, r.held]).toEqual([39.9, { pct: 31.4516, shares: 16852372 }])
    const stated = { ...RENESAS, views: { ...RENESAS.views!, voting: { pct: 33, basis: 'stated', type: 'controlling' as const } } }
    expect(relAsRead(stated, 'voting').held).toBeNull()
  })

  it('a holding without them has none', () => {
    expect(relAsRead(ONE_CLASS, 'ownership').held).toBeNull()
  })

  it('the summary of the reading says how many holders it added so', () => {
    const profile = { entity: { id: 'w', name: 'Wolfspeed' }, owners: [{ owner: { id: 'r', name: 'Renesas' }, relationship: RENESAS }],
                      ownership: { disclosed_pct: 39.9,
                                   views: { ownership: { disclosed_pct: 31.4516, held_owners: 1 }, voting: { disclosed_pct: 33, held_owners: 0 } } },
                    } as unknown as FullProfile
    expect(profileAsRead(profile, 'ownership').ownership).toMatchObject({ disclosed_pct: 31.4516, held_owners: 1 })
    expect(profileAsRead(profile, 'voting').ownership).toMatchObject({ disclosed_pct: 33, held_owners: 0 })
  })

  it('is printed with two decimals, "0" for none and "<0.01" for next to nothing', () => {
    expect(heldPctLabel({ pct: 31.4516, shares: 16852372 })).toBe('31.45')
    expect(heldPctLabel({ pct: null, shares: 0 })).toBe('0')
    expect(heldPctLabel({ pct: 0.0001, shares: 50 })).toBe('<0.01')
    expect(heldPctLabel({ pct: null, shares: 2 })).toBe('<0.01')
  })
})

// backend findings item 283: a manager's last report of 2024, and its own quarterly list of September 2026
describe("a figure of the holder's own quarterly list", () => {
  const LISTED: OwnsRelationship = {
    stake_percent: 42.9, ownership_type: 'controlling', shares: 39_900_000, shares_outstanding: 93_000_000, denominator_date: '2024-02-28',
    filed_stake_percent: 43.1, voting_power_pct: 46, voting_shares: 42_000_000, bloc_percent: 44, stake_is_upper_bound: true,
    count_contradicts_percent: true,
    own_list_day: '2026-09-30', own_list_shares: 29_500_000, own_list_percent: 29.98765, own_list_url: 'https://www.sec.gov/a-list',
    own_list_why: 'not_restated',
    views: { ownership: { pct: 29.98765, basis: 'listed', type: 'controlling' }, voting: { pct: 29.98765, basis: 'ownership', type: 'controlling' } },
  }

  it.each(['ownership', 'voting'] as const)('is the number of the row, with its day and its count: %s', view => {
    const r = relAsRead(LISTED, view)
    expect([r.stake_percent, r.other_percent, r.ownership_type, r.listed_day]).toEqual([29.99, 29.99, 'controlling', '2026-09-30'])
    expect([r.shares, r.shares_outstanding, r.denominator_date]).toEqual([29_500_000, null, null])
  })

  it.each(['ownership', 'voting'] as const)('leaves nothing of the old report beside it: %s', view => {
    const r = relAsRead(LISTED, view)
    expect([r.voting_shares, r.bloc_percent, r.filed_stake_percent, r.stake_is_upper_bound, r.count_contradicts_percent]).toEqual(Array(5).fill(null))
    expect(isUpperBound(r)).toBe(false)
    // the votes it stated are of its day: no "votes 46 %" beside 29.99 (and no second line in the graph)
    expect(r.voting_power_pct).toBe(view === 'voting' ? 29.99 : null)
  })

  it.each(['ownership', 'voting'] as const)('what the report said stands behind it as it was filed: %s', view => {
    // 42.9 is its count over a newer total of shares; where nobody divided again there is the one figure
    expect(relAsRead(LISTED, view).reported).toEqual({ stake_percent: 43.1, stake_is_upper_bound: true, shares: 39_900_000 })
    expect(relAsRead({ ...LISTED, filed_stake_percent: null }, view).reported?.stake_percent).toBe(42.9)
  })

  // backend findings item 493: a company with several classes, whose own table states the votes of each holder
  it('the votes that are stated beside a report in force stay', () => {
    const inForce: OwnsRelationship = { ...LISTED, own_list_why: null,
      views: { ownership: { pct: 29.98765, basis: 'listed', type: 'controlling' }, voting: { pct: 46, basis: 'stated', type: 'controlling' } } }
    const owns = relAsRead(inForce, 'ownership'), votes = relAsRead(inForce, 'voting')
    expect([owns.stake_percent, owns.voting_power_pct, owns.listed_day]).toEqual([29.99, 46, '2026-09-30'])
    expect([votes.stake_percent, votes.voting_power_pct, votes.other_percent]).toEqual([46, 46, 29.99])
    // … and where each share has one vote, they are the list's as well
    expect(relAsRead({ ...LISTED, own_list_why: null }, 'ownership').voting_power_pct).toBeNull()
  })

  // SoftBank's joint filing on ESS Tech: a filing group's line has the percentage and the count of its statement in fields of their own
  it.each(['ownership', 'voting'] as const)('the line of a joint filing names what that one reported, in the %s reading', view => {
    const group: OwnsRelationship = { stake_percent: null, shares: null, bloc_percent: 20.2, voting_shares: 2_396_980, ownership_type: 'controlling',
      own_list_day: '2026-09-30', own_list_shares: 2_396_980, own_list_percent: 7.2702, own_list_why: null,
      views: { ownership: { pct: 7.2702, basis: 'listed', type: 'minority' }, voting: { pct: 7.2702, basis: 'ownership', type: 'minority' } } }
    const r = relAsRead(group, view)
    expect([r.stake_percent, r.ownership_type, r.bloc_percent]).toEqual([7.27, 'minority', null])
    expect(r.reported).toMatchObject({ stake_percent: 20.2, shares: 2_396_980 })
    expect(relAsRead({ ...group, filed_stake_percent: 21.1, shares: 2_300_000 }, view).reported).toMatchObject({ stake_percent: 21.1, shares: 2_300_000 })
  })

  it('a list that only bears the report out changes nothing', () => {
    const stands = { ...LISTED, own_list_shares: null, own_list_percent: null,
                     views: { ownership: { pct: 42.9, basis: 'filed', type: 'controlling' }, voting: { pct: 46, basis: 'stated', type: 'controlling' } } } as OwnsRelationship
    const r = relAsRead(stands, 'ownership')
    expect([r.stake_percent, r.shares, r.voting_power_pct, r.listed_day, r.reported]).toEqual([42.9, 39_900_000, 46, undefined, undefined])
  })
})

// backend findings items 474 and 375: Capital World at Zillow, whose list of September 2026 names both classes
describe('shares of more than one class', () => {
  const CLASSES = [{ name: 'Class A', pct: 13, shares: 5_379_613 },
                   { name: 'Class C', pct: 7.2252, shares: 12_853_905, day: '2026-09-30', url: 'https://www.sec.gov/a-list' }]
  const ZILLOW: OwnsRelationship = {
    stake_percent: 13, ownership_type: 'minority', share_class: 'Class A Common Stock', company_percent: 8.0851,
    views: { ownership: { pct: 8.0851, basis: 'company', type: 'minority', classes: CLASSES }, voting: { pct: null, basis: null, type: 'minority' } },
  }

  it('the row has what the holder has of each, in the reading of what it owns', () => {
    expect(relAsRead(ZILLOW, 'ownership').classes).toEqual(CLASSES)
    expect(relAsRead(ZILLOW, 'voting').classes).toBeNull()
  })

  it('"at least" goes with the number it is of', () => {
    const least = { ...ZILLOW, views: { ...ZILLOW.views!, ownership: { pct: 2.3854, basis: 'company', type: 'minority' as const, partial: true } } }
    expect([relAsRead(least, 'ownership').stake_percent, relAsRead(least, 'ownership').partial]).toEqual([2.39, true])
    expect([relAsRead(least, 'voting').partial, relAsRead(ZILLOW, 'ownership').partial]).toEqual([null, null])
    // … and beside the votes, which name what is owned
    expect([relAsRead(least, 'voting').other_percent, relAsRead(least, 'voting').other_partial]).toEqual([2.39, true])
    expect([relAsRead(least, 'ownership').other_partial, relAsRead(ZILLOW, 'voting').other_partial]).toEqual([null, null])
  })

  it('is printed with its sign', () => {
    expect([percentText(2.39, false, true), percentText(5, true, true), percentText(5, false, false), percentText(5)]).toEqual(['≥ 2.39%', '< 5%', '5%', '5%'])
  })
})

// findings item 291: "Less than 5%" on a closing 13G/A
describe('a percentage the filing states as a ceiling', () => {
  const UBS: OwnsRelationship = { stake_percent: 5, ownership_type: 'minority', stake_is_upper_bound: true }

  it('is one where the filed figure is on show', () => {
    expect(isUpperBound(UBS)).toBe(true)
    expect(isUpperBound(relAsRead(UBS, 'ownership'))).toBe(true)
    expect(isUpperBound(relAsRead({ ...UBS, views: { ownership: { pct: 5, basis: 'filed', type: 'minority' },
                                                    voting: { pct: 5, basis: 'ownership', type: 'minority' } } }, 'voting'))).toBe(true)
  })

  it('is none without the word, without a number, or for another number in its place', () => {
    expect(isUpperBound({ stake_percent: 5 })).toBe(false)
    expect(isUpperBound({ stake_percent: null, stake_is_upper_bound: true })).toBe(false)
    expect(isUpperBound(null)).toBe(false)
    // a stated voting power, a share of the whole company: figures of their own
    expect(isUpperBound(relAsRead({ ...UBS, voting_power_pct: 12 }, 'voting'))).toBe(false)
    expect(isUpperBound(relAsRead({ ...UBS, views: { ownership: { pct: 1.2, basis: 'company', type: 'minority' },
                                                    voting: { pct: null, basis: null, type: 'minority' } } }, 'ownership'))).toBe(false)
  })

  it('is written with its sign', () => {
    expect(percentText(5, true)).toBe('< 5%')
    expect(percentText(5, false)).toBe('5%')
    expect(percentText(0.1)).toBe('0.1%')
  })
})

describe('what a statement says beside a recalculated percentage (backend findings item 391)', () => {
  const held = (stake: number | null, filed: number | null, more = {}) =>
    ({ stake_percent: stake, filed_stake_percent: filed, ...more }) as unknown as OwnsRelationship

  it('is another number where the shares there are now make another one', () => {
    expect(asStated(held(5.2157, 5.9))).toEqual({ pct: 5.9, another: true })
    expect(asStated(held(null, 35.9, { bloc_percent: 27.5838 }))).toEqual({ pct: 35.9, another: true })
  })

  it('is what a sentence about the filing names, whatever the row shows', () => {
    expect(filedPct(held(5.2157, 5.9))).toBe(5.9)
    expect(filedPct(held(9.99, null))).toBe(9.99)                                                        // nothing was divided again
    expect(filedPct(held(3.72, null, { stake_view: 'ownership', filed_percent: 84.7 }))).toBe(84.7)      // the row: of the whole company
    expect(filedPct(held(35.9, null, { stake_view: 'ownership', filed_percent: null, bloc_percent: 35.9 }))).toBe(35.9)
    expect(filedPct(held(27.58, 35.9, { stake_view: 'ownership', filed_percent: null, bloc_percent: 27.5838 }))).toBe(35.9)
    expect(filedPct(held(null, null))).toBeNull()
    expect(filedPct(null)).toBeNull()
  })

  it('is the same to the decimals the statement has', () => {
    expect(asStated(held(7.3012, 7.3))).toEqual({ pct: 7.3, another: false })
    expect(asStated(held(7.3512, 7.3))!.another).toBe(true)
    expect(asStated(held(9.96, 10))!.another).toBe(false)
    expect(asStated(held(4.584, 4.58))!.another).toBe(false)
    expect(asStated(held(4.586, 4.58))!.another).toBe(true)
  })

  it('is compared with the holding’s own percentage, whatever reading is on show', () => {
    const westwood = held(10.171, 13.5, { company_percent: 3.2337, voting_power_pct: 10.171,
      views: { ownership: { pct: 3.2337, basis: 'company', type: 'minority' }, voting: { pct: 13.5, basis: 'stated', type: 'minority' } } })
    for (const view of ['ownership', 'voting'] as const) expect(asStated(relAsRead(westwood, view))).toEqual({ pct: 13.5, another: true })
    const group = held(null, 35.9, { bloc_percent: 35.88, views: { ownership: { pct: null, basis: null, type: null }, voting: { pct: 51, basis: 'stated', type: null } } })
    for (const view of ['ownership', 'voting'] as const) expect(asStated(relAsRead(group, view))!.another).toBe(false)
  })

  it('is nothing where nothing was divided again, and on a past date', () => {
    expect(asStated(held(5.9, null))).toBeNull()
    expect(asStated(held(6.4, 5.9, { stake_as_of: '2024-12-31' }))).toBeNull()
    expect(asStated(null)).toBeNull()
  })
})

describe('what a filing group reports of one share class (backend findings item 378)', () => {
  const views = (pct: number | null, basis: string | null) => ({ ownership: { pct: null, basis: null, type: null }, voting: { pct, basis, type: null } })
  const group = (v: ReturnType<typeof views>, more = {}) =>
    ({ stake_percent: null, bloc_percent: 54, share_class: 'CLASS A COMMON STOCK, PAR VALUE $0.001', views: v, ...more }) as unknown as OwnsRelationship

  it('is named with its class where it is no share of the votes', () => {
    expect(classPart(group(views(93.7, 'stated')))).toEqual({ pct: 54, cls: 'Class A' })
    expect(classPart(group(views(null, null)))).toEqual({ pct: 54, cls: 'Class A' })
    expect(classPart(group(views(null, null), { share_class: 'Series B Preferred' }))).toEqual({ pct: 54, cls: 'Series B' })
    expect(classPart(group(views(null, null), { share_class: 'Common Stock' }))).toEqual({ pct: 54, cls: null })
  })

  it('is nothing of its own where it is the votes, or not stated, or from a server without readings', () => {
    expect(classPart(group(views(54, 'bloc')))).toBeNull()
    expect(classPart(group(views(9, 'stated'), { bloc_percent: null }))).toBeNull()
    expect(classPart(group(views(9, 'stated'), { views: undefined }))).toBeNull()
    expect(classPart(null)).toBeNull()
  })

  it('… and the row does not say it twice: the group’s own figure is of that class, or of the company', () => {
    const rel = { ...group(views(93.7, 'stated')), stake_percent: 54 }
    expect(classPartOnRow({ ...rel, stake_view: 'ownership' })).toBeNull()
    expect(classPartOnRow({ ...rel, stake_view: 'ownership', stake_percent: null })).toEqual({ pct: 54, cls: 'Class A' })
    expect(classPartOnRow({ ...rel, stake_view: 'voting' })).toEqual({ pct: 54, cls: 'Class A' })
    expect(classPartOnRow(null)).toBeNull()
  })

  it('stays the group’s voting power in the ownership reading of a one-class company', () => {
    expect(relAsRead(group(views(54, 'bloc')), 'ownership').voting_power_pct).toBe(54)
    // … not at a company with several classes, and never over a stated figure
    expect(relAsRead(group(views(null, null)), 'ownership').voting_power_pct ?? null).toBeNull()
    expect(relAsRead(group(views(93.7, 'stated'), { voting_power_pct: 93.7 }), 'ownership').voting_power_pct).toBe(93.7)
  })

  it('the votes of a holding are the voting reading’s, whatever reading the app is in', () => {
    expect(votesOf(group(views(93.7, 'stated')))).toBe(93.7)
    expect(votesOf(group(views(null, null), { voting_power_pct: 54 }))).toBeNull()
    expect(votesOf({ voting_power_pct: 45 })).toBe(45)
    expect(votesOf(undefined)).toBeNull()
  })

  it('reaches what a member’s groups hold, on a company’s page and on a person’s', () => {
    const voting_groups = [{ group: { id: 'g' }, holds: [{ entity: { id: 'tpg' }, relationship: group(views(93.7, 'stated')) }] }]
    const company = profileAsRead({ voting_groups } as unknown as FullProfile, 'voting')
    const person = personAsRead({ voting_groups } as unknown as PersonProfile, 'voting')
    for (const p of [company, person]) expect(p.voting_groups![0].holds![0].relationship!.stake_percent).toBe(93.7)
  })
})
