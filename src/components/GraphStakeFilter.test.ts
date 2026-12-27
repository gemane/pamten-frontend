/**
 * The stake filter above the ⓘ.
 *
 * Two things it must not get wrong. **Undisclosed stays visible**: most
 * ownership links state no percentage, and hiding them would delete most of the
 * graph while presenting the remainder as the whole picture. And **the
 * boundaries mean what they say** — "≥25%" includes 25, ">50%" does not include
 * 50 — because those thresholds come from the rules the data is reported under,
 * and an off-by-one there is a silently wrong answer to a legal question.
 */
import { describe, it, expect } from 'vitest'
import {
  STAKE_FILTERS, ANY_STAKE, DEFAULT_STAKE, keepsEdge, effectiveStakePct, filterLabel,
  borrowedTotal, stakeFacts, stakePctAmong, type StakeFacts,
} from './GraphStakeFilter'

const byId = (id: string) => STAKE_FILTERS.find(f => f.id === id)!

describe('which relationships survive', () => {
  it('keeps an undisclosed stake under every band', () => {
    for (const f of STAKE_FILTERS) {
      expect(keepsEdge(null, f), f.id).toBe(true)
      expect(keepsEdge(undefined, f), f.id).toBe(true)
    }
  })

  it('keeps everything stated under Any', () => {
    expect(keepsEdge(0, ANY_STAKE)).toBe(true)
    expect(keepsEdge(0.5, ANY_STAKE)).toBe(true)
    expect(keepsEdge(100, ANY_STAKE)).toBe(true)
  })

  it('includes the boundary where the band says "≥"', () => {
    expect(keepsEdge(25, byId('gte25'))).toBe(true)
    expect(keepsEdge(24.9, byId('gte25'))).toBe(false)
    expect(keepsEdge(5, byId('gte5'))).toBe(true)
    expect(keepsEdge(4.9, byId('gte5'))).toBe(false)
  })

  it('excludes the boundary where the band says ">"', () => {
    // A holder of exactly half does not hold "more than 50%".
    expect(keepsEdge(50, byId('gt50'))).toBe(false)
    expect(keepsEdge(50.01, byId('gt50'))).toBe(true)
    expect(keepsEdge(75, byId('gt75'))).toBe(false)
    expect(keepsEdge(100, byId('gt75'))).toBe(true)
  })
})

describe('how a band is written', () => {
  it('names the open band rather than showing 0%', () => {
    expect(filterLabel(ANY_STAKE, 'Any')).toBe('Any')
  })

  it('writes the comparison the band actually uses', () => {
    expect(filterLabel(byId('gte5'), 'Any')).toBe('≥5%')
    expect(filterLabel(byId('gte25'), 'Any')).toBe('≥25%')
    expect(filterLabel(byId('gt50'), 'Any')).toBe('>50%')
    expect(filterLabel(byId('gt75'), 'Any')).toBe('>75%')
  })
})

describe('the bands',  () => {
  it('an effective stake is computed from shares when the stake is null', () => {
    // A below-precision-floor 13F holder: 5,000 of 12.23bn shares. Null stake,
    // but knowably tiny — must be computed so the ≥1% filter can hide it.
    expect(effectiveStakePct(null, 5000, 12_230_000_000)).toBeCloseTo(0.00004, 5)
    expect(keepsEdge(effectiveStakePct(null, 5000, 12_230_000_000), DEFAULT_STAKE)).toBe(false)
    // A genuine 4.7% holder stored with shares: computed, kept.
    expect(effectiveStakePct(null, 8_593_355, 182_981_979)).toBeCloseTo(4.7, 1)
    // A stored stake always wins; a truly undisclosed edge stays null (kept).
    expect(effectiveStakePct(2.5, 999, 1000)).toBe(2.5)
    expect(effectiveStakePct(null, null, null)).toBeNull()
    expect(keepsEdge(effectiveStakePct(null, null, null), DEFAULT_STAKE)).toBe(true)
  })

  it('the default band is ≥1% and trims only smaller DISCLOSED stakes', () => {
    expect(DEFAULT_STAKE.id).toBe('gte1')
    expect(keepsEdge(0.9, DEFAULT_STAKE)).toBe(false)   // Nvidia's 0.9% of SpaceX
    expect(keepsEdge(1, DEFAULT_STAKE)).toBe(true)
    expect(keepsEdge(null, DEFAULT_STAKE)).toBe(true)   // undisclosed always kept
  })
})

// Findings item 172. The numbers are the ones on dev for Dick's Sporting
// Goods, Liberty Live Holdings, Inter & Co and Grupo Televisa (2026-11-29).
describe('a count-only insider holding is judged by a neighbour\'s share total', () => {
  const form4 = (shares: number, shareClass: string): StakeFacts =>
    ({ stake: null, shares, sharesOutstanding: null, shareClass, filingType: 'Form 4' })
  const stated = (shareClass: string, sharesOutstanding: number, more: Partial<StakeFacts> = {}): StakeFacts =>
    ({ stake: 5, shares: 1, sharesOutstanding, shareClass, filingType: '13G', ...more })

  it('hides the officer whose count is under 1 % of the total a 13G states', () => {
    const officer = form4(321_763, 'Common Stock, par value $0.01 per share')
    const others = [officer, stated('Common Stock', 65_351_241)]
    expect(borrowedTotal(officer, others)).toBe(65_351_241)
    expect(stakePctAmong(officer, others)).toBeCloseTo(0.4924, 3)
    expect(keepsEdge(stakePctAmong(officer, others), DEFAULT_STAKE)).toBe(false)
    expect(keepsEdge(stakePctAmong(officer, others), ANY_STAKE)).toBe(true)
  })

  it('keeps the insider who is a large holder', () => {
    // Inter & Co: 17,004,716 Class A shares, 5.3 % of the 323.6m a 13G states
    const insider = form4(17_004_716, 'Class A Common Share')
    const others = [insider, stated('Class A Common Shares, par value of $0.0000025', 323_564_898)]
    expect(stakePctAmong(insider, others)).toBeCloseTo(5.255, 2)
    expect(keepsEdge(stakePctAmong(insider, others), DEFAULT_STAKE)).toBe(true)
    expect(keepsEdge(stakePctAmong(insider, others), byId('gte25'))).toBe(false)
  })

  it('takes the total of the same class letter where a neighbour names it', () => {
    const others = [stated('SERIES A LIBERTY LIVE COMMON STOCK', 25_572_246),
                    stated('Series C Liberty Live Group common stock', 63_820_707)]
    const c = form4(609_745, 'Series C Liberty Live Group Common Stock')
    expect(borrowedTotal(c, others)).toBe(63_820_707)                  // 0.96 %, not 2.4 % of Series A
    expect(keepsEdge(stakePctAmong(c, others), DEFAULT_STAKE)).toBe(false)
  })

  it('takes the smallest total stated when no neighbour names the class', () => {
    const others = [stated('Series A common stock', 25_572_246), stated('Series C common stock', 63_820_707)]
    expect(borrowedTotal(form4(100, 'Series B common stock'), others)).toBe(25_572_246)
    expect(borrowedTotal(form4(100, 'Common Stock'), others)).toBe(25_572_246)
  })

  it('leaves a count of receipts or another bundle unjudged', () => {
    // a Televisa CPO is 117 shares: its count over a total of shares is 117 times too small
    const others = [stated('Series A Shares', 350_305_393_404)]
    for (const title of ['CPOs', 'American Depositary Shares', 'ADS', 'Global Depositary Receipts',
                         'Ordinary Participation Certificates', 'Units']) {
      const row = form4(3_318_551, title)
      expect(borrowedTotal(row, others)).toBeNull()
      expect(keepsEdge(stakePctAmong(row, others), byId('gt75'))).toBe(true)
    }
  })

  it('borrows nothing from a closed or dimmed neighbour, or when nobody states a total', () => {
    const row = form4(1000, 'Common Stock')
    expect(borrowedTotal(row, [stated('Common Stock', 50_000, { past: true })])).toBeNull()
    expect(borrowedTotal(row, [row, { stake: 3, shares: 10, filingType: '13G' }])).toBeNull()
    expect(keepsEdge(stakePctAmong(row, []), DEFAULT_STAKE)).toBe(true)
  })

  it('is only for an insider report that states a count and nothing else', () => {
    const others = [stated('Common Stock', 1_000_000)]
    // another kind of filing keeps its unknown size
    expect(borrowedTotal({ ...form4(10, 'Common Stock'), filingType: '13F' }, others)).toBeNull()
    expect(borrowedTotal({ ...form4(10, 'Common Stock'), filingType: null }, others)).toBeNull()
    // its own percentage or its own total wins
    expect(stakePctAmong({ ...form4(10, 'Common Stock'), stake: 7 }, others)).toBe(7)
    expect(stakePctAmong({ ...form4(10, 'Common Stock'), sharesOutstanding: 100 }, others)).toBe(10)
    // no count: undisclosed, kept
    expect(stakePctAmong({ stake: null, filingType: 'Form 4' }, others)).toBeNull()
  })

  it('reads the facts off a relationship as the API returns it', () => {
    expect(stakeFacts({ stake_percent: null, shares: 5, shares_outstanding: 10, share_class: 'Common',
                        filing_type: 'Form 4', until: null, stale: null }))
      .toEqual({ stake: null, shares: 5, sharesOutstanding: 10, shareClass: 'Common', filingType: 'Form 4', past: false })
    expect(stakeFacts({ until: '2025-01-01' }).past).toBe(true)
    expect(stakeFacts({ until: '2099-01-01' }).past).toBe(false)      // announced: it still holds
    expect(stakeFacts({ stale: true }).past).toBe(true)
    expect(stakeFacts(null).past).toBe(false)
  })
})
