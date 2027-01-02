import { describe, it, expect } from 'vitest'
import { isEarlierReport, staleReasonKey } from './staleReason'

// backend findings item 283: the reports that stand folded away under "Earlier reports"
describe('a report of a holding that is too old to stand for today', () => {
  it.each(['final_report', 'not_restated', 'table_outdated', '13f_not_confirmed'])('%s', reason => {
    expect(isEarlierReport({ stale: true, stale_reason: reason })).toBe(true)
    expect(isEarlierReport({ stale: false, stale_reason: reason })).toBe(false)     // … once something newer stands for it
  })

  it.each(['lei_lapsed', 'ex21_not_listed', 'unconfirmed', 'a_reason_from_the_future', null, undefined])(
    'is not what is dimmed for another reason: %s', reason => {
      expect(isEarlierReport({ stale: true, stale_reason: reason })).toBe(false)
    })

  // FMR's last report on Baidu is of February 2013: no earlier report at the end of 2012
  it('in the view of a past year only where it had run out by then', () => {
    const rel = { stale: true, stale_reason: 'final_report', source_date: '2013-02-14' }
    expect(['2012-12-31', '2013-12-31'].map(day => isEarlierReport(rel, day))).toEqual([false, true])
    // the mark's own day decides, not the day of the filing
    const restated = { ...rel, stale_reason: 'not_restated', stale_since: '2014-06-30' }
    expect(['2013-12-31', '2014-12-31'].map(day => isEarlierReport(restated, day))).toEqual([false, true])
    expect(isEarlierReport({ ...rel, stale_reason: 'ex21_not_listed' }, '2013-12-31')).toBe(false)
  })

  it('needs a holding', () => {
    expect(isEarlierReport(null)).toBe(false)
    expect(isEarlierReport(undefined)).toBe(false)
  })
})

describe('the words for a reason', () => {
  it('are its own, or the general ones for one nobody has words for', () => {
    expect(staleReasonKey('final_report')).toBe('timeline.reason.final_report')
    expect([staleReasonKey('a_reason_from_the_future'), staleReasonKey(null)]).toEqual(['timeline.reason.unknown', 'timeline.reason.unknown'])
  })
})
