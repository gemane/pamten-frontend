import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

// The map panel's subsidiary rows and the map's markers point at each other,
// as the node panel's rows and the graph's boxes do (the user, 2026-12-10).
vi.mock('../services/api', () => ({ getCompaniesAtAddress: vi.fn() }))
vi.mock('./ReportModal', () => ({ default: () => null }))

import MapPanel, { rowClass } from './MapPanel'
import { FOCUS_ATTR } from '../utils/graphFocus'
import type { Entity, NodeData } from '../types'

const node = (id: string, name: string, country?: string): NodeData => ({
  id, label: name, nodeType: 'entity',
  raw: { id, name, type: 'company', country, hq_country: country } as Entity,
})
const parent = node('p', 'Parent plc', 'GB')
const subs = [node('s1', 'Alpha GmbH', 'DE'), node('s2', 'Beta GmbH', 'DE'), node('s3', 'Gamma SA', 'FR')]

const mount = (props: Partial<React.ComponentProps<typeof MapPanel>> = {}) =>
  render(<MapPanel countryData={[]} selectedCountry={null} onSelectCountry={() => {}} onLoadEntity={() => {}}
                   loading={false} contextNode={parent} contextSubsidiaries={subs} {...props} />)
const row = (name: string) => screen.getByText(name).closest('button')!

afterEach(cleanup)

describe('the subsidiary rows point at the map', () => {
  it('each row carries the id of its company', () => {
    mount()
    expect(subs.map(s => row(s.label).getAttribute(FOCUS_ATTR))).toEqual(['s1', 's2', 's3'])
  })

  it('the row under the mouse is reported, and nothing once the mouse leaves the list', () => {
    const onFocus = vi.fn()
    mount({ focusMode: 'hover', onFocus })
    fireEvent.mouseOver(screen.getByText('Beta GmbH'))
    expect(onFocus).toHaveBeenLastCalledWith('s2')
    fireEvent.mouseOver(screen.getByText('Gamma SA'))
    expect(onFocus).toHaveBeenLastCalledWith('s3')
    fireEvent.mouseLeave(row('Gamma SA').parentElement!)
    expect(onFocus).toHaveBeenLastCalledWith(null)
  })

  it('reports nothing when the company goes away, so no marker stays enlarged', () => {
    const onFocus = vi.fn()
    const { rerender } = mount({ focusMode: 'hover', onFocus })
    fireEvent.mouseOver(screen.getByText('Beta GmbH'))
    rerender(<MapPanel countryData={[]} selectedCountry={null} onSelectCountry={() => {}} onLoadEntity={() => {}}
                       loading={false} contextNode={null} focusMode="hover" onFocus={onFocus} />)
    expect(onFocus).toHaveBeenLastCalledWith(null)
  })

  it('the row in focus is the darker one, and only that row', () => {
    mount({ focusedId: 's2' })
    expect(subs.map(s => row(s.label).classList.contains('map-entity-item--focus'))).toEqual([false, true, false])
  })
})

describe('…and the map points at the rows', () => {
  it('the rows of the marker under the mouse are lit — all of its country', () => {
    mount({ pinHoverIds: ['s1', 's2'] })
    expect(subs.map(s => row(s.label).classList.contains('map-entity-item--pin-hover'))).toEqual([true, true, false])
  })

  it('no marker under the mouse, no row lit', () => {
    mount({ pinHoverIds: null })
    expect(document.querySelectorAll('.map-entity-item--pin-hover')).toHaveLength(0)
  })

  it('a row is a map row first, whatever else it is', () => {
    expect(rowClass(false, false)).toBe('map-entity-item')
    expect(rowClass(true, true)).toBe('map-entity-item map-entity-item--focus map-entity-item--pin-hover')
  })
})
