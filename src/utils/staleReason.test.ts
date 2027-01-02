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
