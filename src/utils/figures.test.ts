import { describe, it, expect } from 'vitest'
import { employeesText, revenueText } from './figures'

/** The space `Intl` puts between an amount and its unit does not break a line. */
const plain = (s: string | null) => s && s.replace(/[\u00a0\u202f]/g, ' ')

describe('revenueText', () => {
  const samsung = { revenue: 333605900000000, revenue_currency: 'KRW', revenue_as_of: 2025 }

  it('names the currency and the year, in the words of the page’s language', () => {
    expect(plain(revenueText(samsung, 'en'))).toBe('₩333.6T (2025)')
    expect(plain(revenueText(samsung, 'de'))).toBe('333,6 Bio. ₩ (2025)')
    expect(plain(revenueText(samsung, 'es'))).toBe('333,6 B KRW (2025)')
  })

  it.each([
    [331839000000, 'USD', '$331.8B'], [89094000000, 'DKK', 'DKK 89.1B'], [120000000, 'GBP', '£120M'],
    [816012844000, 'MXN', 'MX$816B'], [9500, 'EUR', '€9.5K'],
  ])('%d %s reads %s', (revenue, revenue_currency, text) => {
    expect(plain(revenueText({ revenue, revenue_currency }, 'en'))).toBe(text)
  })

  it('leaves out an amount whose currency nobody states', () => {
    expect(revenueText({ revenue: 5e9, revenue_as_of: 2024 }, 'en')).toBeNull()
    expect(revenueText({ revenue_currency: 'USD' }, 'en')).toBeNull()
  })
})

describe('employeesText', () => {
  it('writes the count in the page’s language, with its year where one is stated', () => {
    expect(employeesText({ employees: 228000, employees_as_of: 2024 }, 'en')).toBe('228,000 (2024)')
    expect(employeesText({ employees: 228000 }, 'de')).toBe('228.000')
    expect(employeesText({}, 'en')).toBeNull()
  })
})
