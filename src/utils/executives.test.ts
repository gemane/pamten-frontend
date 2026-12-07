import { describe, it, expect } from 'vitest'
import { listedExecutives, wikidataOnly } from './executives'
import type { ExecutiveEntry } from '../types'

const seat = (name: string, role: string, source_id?: string, asserted_by?: string[]): ExecutiveEntry => ({
  person: { id: name, first_name: '', last_name: '', full_name: name },
  role: { role, source_id, asserted_by },
} as never)
const names = (rows: ExecutiveEntry[]) => rows.map(r => r.person.full_name)

describe('a seat known from Wikidata alone', () => {
  it('is one Wikidata wrote and nobody else asserts', () => {
    expect(wikidataOnly({ role: 'CEO', source_id: 'wikidata' } as never)).toBe(true)
    expect(wikidataOnly({ role: 'CEO', source_id: 'wikidata', asserted_by: ['Wikidata'] } as never)).toBe(true)
  })
  it('is not one a register confirms, nor one a register wrote', () => {
    expect(wikidataOnly({ role: 'CEO', source_id: 'wikidata', asserted_by: ['SEC EDGAR', 'Wikidata'] } as never)).toBe(false)
    expect(wikidataOnly({ role: 'CEO', source_id: 'sec-edgar', asserted_by: ['Wikidata'] } as never)).toBe(false)
    expect(wikidataOnly({ role: 'CEO' } as never)).toBe(false)
    expect(wikidataOnly(null)).toBe(false)
  })
})

describe('the officers a company lists', () => {
  it('leaves out the Wikidata-only seats once a register names one officer', () => {
    const rows = [seat('Ann', 'CEO', 'sec-edgar'), seat('Bob', 'Chairman', 'wikidata'),
                  seat('Cy', 'Director', 'wikidata', ['Companies House', 'Wikidata'])]
    expect(names(listedExecutives(rows))).toEqual(['Ann', 'Cy'])
  })
  it('keeps the whole list of a company only Wikidata describes', () => {
    const rows = [seat('Bob', 'Chairman', 'wikidata'), seat('Dee', 'CEO', 'wikidata')]
    expect(names(listedExecutives(rows))).toEqual(['Bob', 'Dee'])
  })
  it('a founder is no officer: a register founder does not hide Wikidata’s officers', () => {
    const rows = [seat('Fay', 'Founder', 'sec-edgar'), seat('Bob', 'Chairman', 'wikidata')]
    expect(names(listedExecutives(rows))).toEqual(['Bob'])
  })
  it('nothing in, nothing out', () => expect(listedExecutives([])).toEqual([]))
})
