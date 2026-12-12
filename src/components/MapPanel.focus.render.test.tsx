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

describe('on a phone the highlight goes on where the list cannot scroll', () => {
  // jsdom lays nothing out: the rows and the panel are given their boxes —
  // three rows under a heading in a panel that fits them, so nothing scrolls
  const setUp = (onFocus: (id: string | null) => void, mode: 'overscroll' | 'center' = 'overscroll') => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 0 })   // 0: the hook reads the id as "no frame pending"
    const panel = document.createElement('div')
    panel.className = 'mobile-panel'
    document.body.appendChild(panel)
    Object.defineProperties(panel, {
      scrollTop: { value: 0, configurable: true },
      scrollHeight: { value: 400, configurable: true },
      clientHeight: { value: 400, configurable: true },
    })
    panel.getBoundingClientRect = () => ({ top: 0, bottom: 400 }) as DOMRect
    const view = render(<MapPanel countryData={[]} selectedCountry={null} onSelectCountry={() => {}} onLoadEntity={() => {}}
                                  loading={false} contextNode={parent} contextSubsidiaries={subs}
                                  focusMode={mode} onFocus={onFocus} />, { container: panel })
    subs.forEach((s, i) => {
      const top = 140 + i * 42                      // s2 (182–222) holds the centre line at 200
      row(s.label).getBoundingClientRect = () => ({ top, bottom: top + 40 }) as DOMRect
    })
    fireEvent.scroll(panel)
    return { panel, view }
  }
  const drag = (panel: HTMLElement, from: number, to: number) => {
    fireEvent.touchStart(panel, { touches: [{ clientY: from }] })
    fireEvent.touchMove(panel, { touches: [{ clientY: to }] })
  }
  afterEach(() => { vi.restoreAllMocks(); document.querySelectorAll('.mobile-panel').forEach(p => p.remove()) })

  it('starts on the centre row; a finger moving up goes to the last, moving down to the first', () => {
    const onFocus = vi.fn()
    const { panel } = setUp(onFocus)
    expect(onFocus).toHaveBeenLastCalledWith('s2')
    drag(panel, 300, 260)                           // 40 px up: the list would scroll down, and cannot
    expect(onFocus).toHaveBeenLastCalledWith('s3')
    drag(panel, 260, 300)                           // back: the line returns to the centre
    expect(onFocus).toHaveBeenLastCalledWith('s2')
    drag(panel, 300, 350)
    expect(onFocus).toHaveBeenLastCalledWith('s1')
  })

  it('a wheel notch does not jump over a row', () => {
    // Inditex in the browser: one notch went from the second row past the two Spanish companies
    const onFocus = vi.fn()
    const { panel } = setUp(onFocus)
    panel.getBoundingClientRect = () => ({ top: 0, bottom: 320 }) as DOMRect      // the centre line on the first row
    fireEvent.scroll(panel)
    expect(onFocus).toHaveBeenLastCalledWith('s1')
    fireEvent.wheel(panel, { deltaY: 100 })
    expect(onFocus).toHaveBeenLastCalledWith('s2')
    fireEvent.wheel(panel, { deltaY: 100 })
    expect(onFocus).toHaveBeenLastCalledWith('s3')
  })

  it('a long pull is not owed back: a short move the other way already returns', () => {
    const onFocus = vi.fn()
    const { panel } = setUp(onFocus)
    drag(panel, 900, 100)                           // 800 px: far past the last row
    expect(onFocus).toHaveBeenLastCalledWith('s3')
    drag(panel, 100, 150)
    expect(onFocus).toHaveBeenLastCalledWith('s2')
  })

  it('a wheel does the same, for the phone layout on a desktop', () => {
    const onFocus = vi.fn()
    const { panel } = setUp(onFocus)
    fireEvent.wheel(panel, { deltaY: -100 })        // a notch is ~100 px: one row, not two and a half
    expect(onFocus).toHaveBeenLastCalledWith('s1')
    fireEvent.wheel(panel, { deltaY: 100 })
    expect(onFocus).toHaveBeenLastCalledWith('s2')
    fireEvent.wheel(panel, { deltaY: 100 })
    expect(onFocus).toHaveBeenLastCalledWith('s3')
  })

  it('a panel that still has room scrolls, and the line stays at the centre', () => {
    const onFocus = vi.fn()
    const { panel } = setUp(onFocus)
    Object.defineProperty(panel, 'scrollHeight', { value: 900, configurable: true })
    drag(panel, 300, 260)
    expect(onFocus).toHaveBeenLastCalledWith('s2')
  })

  it('the pull past the top is kept from the page, and given back when the list goes', () => {
    const { panel, view } = setUp(vi.fn())
    expect(panel.style.overscrollBehaviorY).toBe('contain')
    view.unmount()
    expect(panel.style.overscrollBehaviorY).toBe('')
  })

  it('the node panel\'s centre mode does not follow a gesture', () => {
    const onFocus = vi.fn()
    const { panel } = setUp(onFocus, 'center')
    drag(panel, 300, 260)
    expect(onFocus).toHaveBeenLastCalledWith('s2')
    expect(panel.style.overscrollBehaviorY).toBe('')
  })
})
