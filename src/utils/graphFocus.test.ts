import { describe, it, expect } from 'vitest'
import { FOCUS_ATTR, focusIdAt, focusRows, overscrollOffset, pickCenterRow, pickOffsetRow, wheelStep, type RowBox } from './graphFocus'

const rows: RowBox[] = [
  { id: 'a', top: 100, bottom: 130 },
  { id: 'b', top: 132, bottom: 162 },
  { id: 'c', top: 164, bottom: 194 },
]

describe('pickCenterRow', () => {
  it('picks the row the centre line runs through', () => {
    // viewport 0..290 → centre 145, inside b
    expect(pickCenterRow(rows, 0, 290)).toBe('b')
  })

  it('in the gap between two rows, takes the nearer one', () => {
    // centre 131 sits between a (ends 130) and b (starts 132): a is 1px away
    expect(pickCenterRow(rows, 0, 262)).toBe('a')
    expect(pickCenterRow(rows, 0, 263.8)).toBe('b')   // centre 131.9, b is 0.1px away
  })

  it('lets go once the centre is more than a row height away', () => {
    // centre 250: c ends at 194, 56px away, more than its 30px height
    expect(pickCenterRow(rows, 0, 500)).toBeNull()
  })

  it('never picks a row outside the viewport', () => {
    // viewport 200..400: all rows above it
    expect(pickCenterRow(rows, 200, 400)).toBeNull()
  })

  it('ignores a row just outside a small viewport even though it is near the centre', () => {
    // viewport 0..40 (centre 20); the only row starts at 41, 21px away — within
    // its own 30px height, but not on screen, so it must not light up
    expect(pickCenterRow([{ id: 'below', top: 41, bottom: 71 }], 0, 40)).toBeNull()
  })

  it('is null for no rows', () => {
    expect(pickCenterRow([], 0, 500)).toBeNull()
  })
})

describe('DOM helpers', () => {
  const scope = () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <button ${FOCUS_ATTR}="lei:1"><span class="name">Owner</span></button>
      <div class="rel-item">Executive, no focus</div>
      <div ${FOCUS_ATTR}="gb-coh:2">Subsidiary</div>`
    return root
  }

  it('reads the id of the focusable row an event hit, from any child', () => {
    const root = scope()
    expect(focusIdAt(root.querySelector('.name'))).toBe('lei:1')
    expect(focusIdAt(root.querySelector('.rel-item'))).toBeNull()
    expect(focusIdAt(null)).toBeNull()
  })

  it('lists only the focusable rows, in document order', () => {
    expect(focusRows(scope()).map(r => r.id)).toEqual(['lei:1', 'gb-coh:2'])
  })
})

describe('overscrollOffset', () => {
  it('a gesture the panel can follow leaves the line at the centre', () => {
    expect(overscrollOffset(0, 30, false, false)).toBe(0)
    expect(overscrollOffset(0, -30, false, false)).toBe(0)
    expect(overscrollOffset(0, 30, true, false)).toBe(0)     // at the top, scrolling down: the list moves
    expect(overscrollOffset(0, -30, false, true)).toBe(0)
  })

  it('what the panel cannot follow moves the line — past the end, and past the top', () => {
    expect(overscrollOffset(0, 30, false, true)).toBe(30)
    expect(overscrollOffset(30, 12, false, true)).toBe(42)
    expect(overscrollOffset(0, -30, true, false)).toBe(-30)
    expect(overscrollOffset(0, 30, true, true)).toBe(30)     // a list that fits: both ways
    expect(overscrollOffset(0, -30, true, true)).toBe(-30)
  })

  it('a gesture the other way brings the line back to the centre first, and stops there', () => {
    expect(overscrollOffset(42, -12, false, true)).toBe(30)
    expect(overscrollOffset(42, -100, false, true)).toBe(0)
    expect(overscrollOffset(-42, 100, true, false)).toBe(0)
  })

  it('no movement changes nothing', () => {
    expect(overscrollOffset(42, 0, true, true)).toBe(42)
  })
})

describe('pickOffsetRow', () => {
  // Inditex on a phone: a heading, then six rows of 40 px in a panel of 425 px
  const six: RowBox[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, top: 150 + i * 42, bottom: 190 + i * 42 }))

  it('at the centre it is the centre row, as before', () => {
    expect(pickOffsetRow(six, 0, 425, 0)).toEqual({ id: pickCenterRow(six, 0, 425), offset: 0 })
    expect(pickOffsetRow(six, 0, 425, 0).id).toBe('b')
  })

  it('the line goes on row by row, down to the last and up to the first', () => {
    expect(pickOffsetRow(six, 0, 425, 45).id).toBe('c')
    expect(pickOffsetRow(six, 0, 425, 130).id).toBe('e')
    expect(pickOffsetRow(six, 0, 425, 180).id).toBe('f')
    expect(pickOffsetRow(six, 0, 425, -50).id).toBe('a')
  })

  it('stays on the rows in view, so a long pull is not owed back', () => {
    expect(pickOffsetRow(six, 0, 425, 5000)).toEqual({ id: 'f', offset: 400 - 212.5 })
    expect(pickOffsetRow(six, 0, 425, -5000)).toEqual({ id: 'a', offset: 150 - 212.5 })
    // rows running out of the panel: the line ends at the panel's edge
    expect(pickOffsetRow(six, 0, 300, 5000)).toEqual({ id: 'd', offset: 150 })
  })

  it('has no row when none is in view', () => {
    expect(pickOffsetRow(six, 500, 900, 40)).toEqual({ id: null, offset: 0 })
    expect(pickOffsetRow([], 0, 425, 40)).toEqual({ id: null, offset: 0 })
  })
})

describe('wheelStep', () => {
  const rows: RowBox[] = [{ id: 'a', top: 150, bottom: 190 }, { id: 'b', top: 192, bottom: 232 }]

  it('a mouse wheel notch moves one row, not the 100 px it reports', () => {
    expect(wheelStep(100, 0, rows)).toBe(42)
    expect(wheelStep(-120, 0, rows)).toBe(-42)
  })

  it('a trackpad\'s small deltas pass as they are', () => {
    expect(wheelStep(7, 0, rows)).toBe(7)
    expect(wheelStep(-3, 0, rows)).toBe(-3)
  })

  it('a wheel counting lines moves one row a notch', () => {
    expect(wheelStep(3, 1, rows)).toBe(42)
    expect(wheelStep(-1, 2, rows)).toBe(-42)
  })

  it('one row alone gives its own height; no rows or no movement, nothing', () => {
    expect(wheelStep(100, 0, [rows[0]])).toBe(40)
    expect(wheelStep(100, 0, [])).toBe(0)
    expect(wheelStep(0, 1, rows)).toBe(0)
  })
})
