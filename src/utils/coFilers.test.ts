import { describe, expect, it } from 'vitest'
import { CO_FILERS_SHOWN, coFilerLabel, coFilersOf, coFilersText } from './coFilers'

const more = (n: number) => `and ${n} more`

describe('coFilersOf', () => {
  it('takes the list the API serves', () => {
    const rows = [{ name: 'First Trust Advisors L.P.', type: 'IA' }, { name: 'The Charger Corporation', type: 'HC' }]
    expect(coFilersOf(rows)).toEqual(rows)
  })

  it.each([undefined, null, '', '[{"name":"The Charger Corporation"}]', 7, {}])(
    'reads %j as nobody', value => { expect(coFilersOf(value)).toEqual([]) })

  it('drops what is not a named party', () => {
    expect(coFilersOf([null, 'x', {}, { name: '' }, { name: 7 }, { name: 'GEICO Corporation' }]))
      .toEqual([{ name: 'GEICO Corporation' }])
  })
})

describe('coFilerLabel', () => {
  it('is the name alone when the co-filer states the filer\'s figure', () => {
    expect(coFilerLabel({ name: 'Warren E. Buffett', type: 'IN' })).toBe('Warren E. Buffett')
  })

  it('adds its own percentage', () => {
    expect(coFilerLabel({ name: 'National Indemnity Company', type: 'IC', shares: 107497736, percent: 31.9 }))
      .toBe('National Indemnity Company (31.9%)')
  })

  it('shows a percentage of nothing as stated', () => {
    expect(coFilerLabel({ name: 'Citadel GP LLC', shares: 570, percent: 0 })).toBe('Citadel GP LLC (0%)')
  })

  it('falls back to the count when the cover gave no percentage', () => {
    expect(coFilerLabel({ name: 'Some Fund', shares: 1234567 })).toBe(`Some Fund (${(1234567).toLocaleString()})`)
  })
})

describe('coFilersText', () => {
  it('is empty for a statement filed alone', () => {
    expect(coFilersText([], more)).toBe('')
  })

  it('lists the names in the filing\'s order', () => {
    expect(coFilersText([{ name: 'First Trust Advisors L.P.' }, { name: 'The Charger Corporation' }], more))
      .toBe('First Trust Advisors L.P. · The Charger Corporation')
  })

  it('lists exactly the limit without a remainder', () => {
    const rows = Array.from({ length: CO_FILERS_SHOWN }, (_, i) => ({ name: `Fund ${i + 1}` }))
    expect(coFilersText(rows, more)).toBe(rows.map(r => r.name).join(' · '))
  })

  it('counts the rest past the limit', () => {
    const rows = Array.from({ length: CO_FILERS_SHOWN + 3 }, (_, i) => ({ name: `Fund ${i + 1}` }))
    const text = coFilersText(rows, more)
    expect(text.endsWith(`Fund ${CO_FILERS_SHOWN} · and 3 more`)).toBe(true)
    expect(text).not.toContain(`Fund ${CO_FILERS_SHOWN + 1}`)
  })
})
