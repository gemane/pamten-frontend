/**
 * The pins on a selected company's map, and the fact that the switch moves them.
 *
 * Reported symptom: with a company selected, switching Registered/Headquarters
 * changed nothing on the map. It was true — `contextCountries` read
 * `hq_country || hq_lat` and did not list `mapBasis` as a dependency, so the
 * switch could not affect it. These tests render the real MapView with both
 * bases and compare what comes out.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { readFileSync } from 'fs'
import { join } from 'path'
import MapView, { countryFill, markClass, PIN_FOCUS_SCALE } from './MapView'
import { primaryPin, pinDetail } from '../utils/mapPins'
import { pinFill } from '../utils/mapBasis'
import type { ContextCountry } from '../types'

vi.mock('react-simple-maps', () => ({
  ComposableMap: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ZoomableGroup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Geographies: () => null,
  Geography: () => null,
  Marker: ({ coordinates, children, className, onMouseEnter, onMouseLeave }: {
    coordinates: [number, number]; children?: React.ReactNode; className?: string
    onMouseEnter?: () => void; onMouseLeave?: () => void }) => (
    <div data-testid={className === 'map-country-ring' ? 'ring' : 'pin'} data-at={coordinates.join(',')}
         onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>{children}</div>
  ),
}))

// The same company under each basis, as App now builds it.
const london: ContextCountry = {
  country: 'GB', role: 'primary', lat: 51.5074, lng: -0.0757,
  label: 'BARCLAYS CAPITAL (CAYMAN) LIMITED', basis: 'hq', precise: true,
}
const grandCayman: ContextCountry = {
  country: 'KY', role: 'primary', lat: 19.29, lng: -81.38,
  label: 'BARCLAYS CAPITAL (CAYMAN) LIMITED', basis: 'jurisdiction', precise: false,
}

const markersFor = (kind: 'pin' | 'ring', contextCountries: ContextCountry[], basis: 'hq' | 'jurisdiction') => {
  const { container, unmount } = render(
    <MapView countryData={[]} contextCountries={contextCountries}
             basis={basis} onCountryClick={vi.fn()} />,
  )
  const pins = Array.from(container.querySelectorAll(`[data-testid="${kind}"]`))
    .map(p => ({ at: p.getAttribute('data-at'),
                 fill: p.querySelector('circle[fill]:not([fill="transparent"])')?.getAttribute('fill'),
                 stroke: p.querySelector('circle[stroke]')?.getAttribute('stroke') }))
  unmount()
  return pins
}
const pinsFor = (contextCountries: ContextCountry[], basis: 'hq' | 'jurisdiction') => markersFor('pin', contextCountries, basis)
const ringsFor = (contextCountries: ContextCountry[], basis: 'hq' | 'jurisdiction') => markersFor('ring', contextCountries, basis)

describe('the pin follows the basis', () => {
  it('stands in London under Headquarters', () => {
    expect(pinsFor([london], 'hq')[0].at).toBe('-0.0757,51.5074')
  })

  it('stands on Grand Cayman under Registered', () => {
    expect(pinsFor([grandCayman], 'jurisdiction')[0].at).toBe('-81.38,19.29')
  })

  it('moves between the two — the reported bug', () => {
    expect(pinsFor([london], 'hq')[0].at).not.toBe(pinsFor([grandCayman], 'jurisdiction')[0].at)
  })

  it('is a different colour, so you can tell which place you are looking at', () => {
    expect(pinsFor([london], 'hq')[0].fill).toBe(pinFill('primary', 'hq'))
    expect(pinsFor([grandCayman], 'jurisdiction')[0].fill).toBe(pinFill('primary', 'jurisdiction'))
    expect(pinFill('primary', 'hq')).not.toBe(pinFill('primary', 'jurisdiction'))
  })

  it('drops the pin rather than guessing when that basis has no coordinates', () => {
    // A company registered somewhere we could not geocode: the country still
    // shades, but there is no pin claiming a location the register never gave.
    const unplaced: ContextCountry = { country: 'KY', role: 'primary',
                                       label: 'Somewhere Ltd', basis: 'jurisdiction' }
    expect(pinsFor([unplaced], 'jurisdiction')).toEqual([])
  })
})

describe('a ring marks a highlighted country that has no pin', () => {
  // Shading alone left Switzerland a ten-pixel speck on the world and the
  // Cayman Islands nothing at all: the coarse geometry does not carry them.
  const unplaced: ContextCountry = { country: 'KY', role: 'primary',
                                     label: 'Somewhere Ltd', basis: 'jurisdiction' }

  it('stands at the centre of the country, in the role\'s colour, hollow', () => {
    const rings = ringsFor([unplaced], 'jurisdiction')
    expect(rings).toHaveLength(1)
    expect(rings[0].at).toBe('-81.3,19.3')                       // Grand Cayman
    expect(rings[0].stroke).toBe(pinFill('primary', 'jurisdiction'))
  })

  it('does not double a pin: a company with coordinates gets the pin only', () => {
    expect(ringsFor([grandCayman], 'jurisdiction')).toEqual([])
    expect(pinsFor([grandCayman], 'jurisdiction')).toHaveLength(1)
  })

  it('needs a country the table knows; a company without one gets nothing', () => {
    const nowhere: ContextCountry = { country: '', role: 'subsidiary', label: 'Nowhere Ltd' }
    expect(ringsFor([nowhere], 'jurisdiction')).toEqual([])
    expect(pinsFor([nowhere], 'jurisdiction')).toEqual([])
  })

  it('fans a parent and its subsidiary in the same unplaced country apart', () => {
    const sub: ContextCountry = { country: 'KY', role: 'subsidiary', label: 'Sub Ltd', basis: 'jurisdiction' }
    const rings = ringsFor([unplaced, sub], 'jurisdiction')
    expect(rings).toHaveLength(2)
    expect(rings[0].stroke).not.toBe(rings[1].stroke)
  })
})

describe('pin colours', () => {
  it('separates the selected company from its subsidiaries in both bases', () => {
    expect(pinFill('primary', 'hq')).not.toBe(pinFill('subsidiary', 'hq'))
    expect(pinFill('primary', 'jurisdiction')).not.toBe(pinFill('subsidiary', 'jurisdiction'))
  })

  it('gives all four combinations a distinct colour', () => {
    const all = [pinFill('primary', 'hq'), pinFill('subsidiary', 'hq'),
                 pinFill('primary', 'jurisdiction'), pinFill('subsidiary', 'jurisdiction')]
    expect(new Set(all).size).toBe(4)
  })
})

describe('the shaded country agrees with the pin on it', () => {
  it('shades in the basis colour family', () => {
    const hq = countryFill(undefined, 'primary', false, 'dark', true, 20, 'hq')
    const reg = countryFill(undefined, 'primary', false, 'dark', true, 20, 'jurisdiction')
    expect(hq).not.toBe(reg)
  })

  it('still defaults to the headquarters colours', () => {
    // The parameter is last and optional; existing callers must keep their behaviour.
    expect(countryFill(undefined, 'primary', false, 'dark', true))
      .toBe(countryFill(undefined, 'primary', false, 'dark', true, 20, 'hq'))
  })

  it('leaves countries with no context alone', () => {
    const plain = { country: 'DE', count: 5 }
    expect(countryFill(plain, undefined, false, 'dark', false, 20, 'jurisdiction'))
      .toBe(countryFill(plain, undefined, false, 'dark', false, 20, 'hq'))
  })
})

describe('the empty state', () => {
  it('says nothing is on the map when there is nothing', () => {
    render(<MapView countryData={[]} contextCountries={[]} onCountryClick={vi.fn()} />)
    expect(screen.getByText(/no geographic data/i)).toBeInTheDocument()
  })

  it('does not say so while nobody knows: on the way, or not loaded', () => {
    render(<MapView countryData={[]} counted={false} contextCountries={[]} onCountryClick={vi.fn()} />)
    expect(screen.queryByText(/no geographic data/i)).toBeNull()
  })
})

describe('pin size follows the zoom', () => {
  // Pins are drawn at radius / zoom so they stay the same size on screen at every
  // zoom level. The regression: `zoom` was seeded only at mount, which was correct
  // only while the caller set flyTo *before* the map first rendered. When that
  // ordering changed — the fly-to moved into an effect so it could follow a
  // selected subsidiary — pins were drawn at zoom 1 on a map showing zoom 4, i.e.
  // four times too big.
  const radius = (container: HTMLElement) =>
    container.querySelector('circle[fill]:not([fill="transparent"])')?.getAttribute('r')

  const view = (flyTo: { center: [number, number]; zoom: number } | null) =>
    render(<MapView countryData={[]} contextCountries={[london]} basis="hq"
                    flyTo={flyTo} onCountryClick={vi.fn()} />)

  it('scales down when the map is already flown in at mount', () => {
    const { container } = view({ center: [-0.0757, 51.5074], zoom: 4 })
    expect(radius(container)).toBe(String(8 / 4))
  })

  it('scales down when the fly arrives after mount — the reported bug', () => {
    const { container, rerender } = view(null)
    expect(radius(container)).toBe('8')            // world view, full size

    rerender(<MapView countryData={[]} contextCountries={[london]} basis="hq"
                      flyTo={{ center: [-0.0757, 51.5074], zoom: 4 }} onCountryClick={vi.fn()} />)

    expect(radius(container)).toBe(String(8 / 4))  // not still 8
  })

  it('rescales when a later fly uses a different zoom', () => {
    const { container, rerender } = view({ center: [-0.0757, 51.5074], zoom: 4 })
    rerender(<MapView countryData={[]} contextCountries={[london]} basis="hq"
                      flyTo={{ center: [-6.26, 53.34], zoom: 8 }} onCountryClick={vi.fn()} />)
    expect(radius(container)).toBe(String(8 / 8))
  })
})


// The address under the company's name in the map panel opens the street map
// of the company's own pin (the user, 2026-11-22).
vi.mock('./MapDetail', () => ({
  default: ({ data }: { data: { label: string; lat: number } }) => <div data-testid="street-map">{data.label}@{data.lat}</div>,
}))

describe('opening the selected company\'s pin on request', () => {
  const sub: ContextCountry = { country: 'IE', role: 'subsidiary', lat: 53.3, lng: -6.2, label: 'Sub Ltd', basis: 'hq' }
  const view = (n: number, pins: ContextCountry[]) =>
    <MapView countryData={[]} contextCountries={pins} basis="hq" onCountryClick={vi.fn()} openPrimaryPin={n} />

  it('finds the primary pin with a coordinate, never a subsidiary', () => {
    expect(primaryPin([sub, london])).toBe(london)
    expect(primaryPin([sub])).toBeNull()
    expect(primaryPin([{ ...london, lat: undefined }])).toBeNull()
    expect(pinDetail(london)).toMatchObject({ label: london.label, lat: 51.5074, lng: -0.0757, precise: true })
  })

  it('tells the street map both addresses, each with its version in Latin letters (backend findings item 494)', () => {
    const both = { hqAddress: '海珠区鼎新路128号, CN', hqAddressLatin: 'No.128 Dingxin Road, CN',
                   legalAddress: 'Harbour Place, 乔治敦, KY', legalAddressLatin: 'Harbour Place, George Town, KY' }
    expect(pinDetail({ ...london, ...both })).toMatchObject(both)
  })

  it('opens nothing by itself, and the street map on a request', async () => {
    const { rerender } = render(view(0, [sub, london]))
    expect(screen.queryByTestId('street-map')).toBeNull()
    rerender(view(1, [sub, london]))
    expect(await screen.findByTestId('street-map')).toHaveTextContent(`${london.label}@51.5074`)
    cleanup()
  })

  it('closes the street map on a second request, and opens it on a third (the user, 2026-11-29)', async () => {
    const { rerender } = render(view(0, [sub, london]))
    rerender(view(1, [sub, london]))
    await screen.findByTestId('street-map')
    rerender(view(2, [sub, london]))
    expect(screen.queryByTestId('street-map')).toBeNull()
    rerender(view(3, [sub, london]))
    expect(await screen.findByTestId('street-map')).toHaveTextContent(london.label)
    cleanup()
  })

  it('opens this company\'s street map while another one\'s is open', async () => {
    const { rerender } = render(view(0, [london]))
    rerender(view(1, [london]))
    await screen.findByTestId('street-map')
    rerender(view(2, [grandCayman]))
    expect(await screen.findByTestId('street-map')).toHaveTextContent(grandCayman.label)
    cleanup()
  })

  it('does not reopen for another company without a new request', async () => {
    const { rerender } = render(view(0, [london]))
    rerender(view(0, [grandCayman]))
    expect(screen.queryByTestId('street-map')).toBeNull()
    cleanup()
  })

  it('does not reopen when the reader comes back to the map (backend findings item 414)', () => {
    // the counter is the app's and stays at 1; the map is drawn anew with every visit of the tab
    const { rerender } = render(view(1, [london]))
    expect(screen.queryByTestId('street-map')).toBeNull()
    rerender(view(1, [grandCayman]))
    expect(screen.queryByTestId('street-map')).toBeNull()
    rerender(view(2, [grandCayman]))
    expect(screen.getByTestId('street-map')).toHaveTextContent(grandCayman.label)
    cleanup()
  })

  it('opens nothing when the company has no pin', () => {
    const { rerender } = render(view(0, [sub]))
    rerender(view(1, [sub]))
    expect(screen.queryByTestId('street-map')).toBeNull()
    cleanup()
  })
})

describe('the map panel points at the map: the marker of the row in focus', () => {
  const parent: ContextCountry = { ...london, ids: ['p'] }
  const german: ContextCountry = { country: 'DE', role: 'subsidiary', lat: 52.5, lng: 13.4,
                                   label: 'Sub One', basis: 'hq', ids: ['s1', 's2'] }
  const french: ContextCountry = { country: 'FR', role: 'subsidiary', label: 'Sub Trois', basis: 'hq', ids: ['s3'] }
  const marks = (focusedId: string | null) => {
    const { container, unmount } = render(
      <MapView countryData={[]} contextCountries={[parent, german, french]} basis="hq"
               onCountryClick={vi.fn()} focusedId={focusedId} />)
    const out = Array.from(container.querySelectorAll('[data-testid="pin"], [data-testid="ring"]'))
      .map(m => [m.getAttribute('data-testid'), !!m.querySelector('.map-pin__mark--focus')])
    unmount()
    return out
  }

  it('is drawn in focus, and only that one', () => {
    expect(marks(null)).toEqual([['ring', false], ['pin', false], ['pin', false]])
    expect(marks('s1')).toEqual([['ring', false], ['pin', false], ['pin', true]])
  })

  it('one marker stands for every subsidiary of its country: the second one focuses it too', () => {
    expect(marks('s2')).toEqual(marks('s1'))
  })

  it('a country ring — a subsidiary without coordinates — is focused like a pin', () => {
    expect(marks('s3')).toEqual([['ring', true], ['pin', false], ['pin', false]])
  })

  it("the selected company's own marker never is: it is the panel's header, not a row", () => {
    expect(marks('p')).toEqual(marks(null))
    expect(markClass(parent, 'p')).toBe('map-pin__mark')
    expect(markClass(german, 's2')).toBe('map-pin__mark map-pin__mark--focus')
    expect(markClass({ ...german, ids: undefined }, 's1')).toBe('map-pin__mark')
  })

  it('the stylesheet grows the focused mark by the stated scale, about its own centre, and darkens it', () => {
    const css = readFileSync(join(__dirname, '..', 'styles', 'map.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rule = (sel: string) => css.match(new RegExp(`\\${sel}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
    expect(rule('.map-pin__mark--focus')).toContain(`transform: scale(${PIN_FOCUS_SCALE})`)
    expect(rule('.map-pin__mark--focus')).toMatch(/filter:\s*brightness\(0\.\d+\)/)
    expect(css).toMatch(/\.map-pin__mark\s*\{[^}]*transform-box:\s*fill-box;[^}]*transform-origin:\s*center;/)
  })
})

describe('…and the map points at the panel: the marker under the mouse', () => {
  const parent: ContextCountry = { ...london, ids: ['p'] }
  const german: ContextCountry = { country: 'DE', role: 'subsidiary', lat: 52.5, lng: 13.4,
                                   label: 'Sub One', basis: 'hq', ids: ['s1', 's2'] }
  const french: ContextCountry = { country: 'FR', role: 'subsidiary', label: 'Sub Trois', basis: 'hq', ids: ['s3'] }

  it('reports the companies a subsidiary marker stands for, and nothing when the mouse leaves', () => {
    const onPinHover = vi.fn()
    render(<MapView countryData={[]} contextCountries={[parent, german, french]} basis="hq"
                    onCountryClick={vi.fn()} onPinHover={onPinHover} />)
    const pin = screen.getAllByTestId('pin').find(p => p.getAttribute('data-at') === '13.4,52.5')!
    fireEvent.mouseEnter(pin)
    expect(onPinHover).toHaveBeenLastCalledWith(['s1', 's2'])
    fireEvent.mouseLeave(pin)
    expect(onPinHover).toHaveBeenLastCalledWith(null)
    fireEvent.mouseEnter(screen.getByTestId('ring'))
    expect(onPinHover).toHaveBeenLastCalledWith(['s3'])
    cleanup()
  })

  it("the selected company's own marker reports nothing: it has no row", () => {
    const onPinHover = vi.fn()
    render(<MapView countryData={[]} contextCountries={[parent, german]} basis="hq"
                    onCountryClick={vi.fn()} onPinHover={onPinHover} />)
    fireEvent.mouseEnter(screen.getAllByTestId('pin').find(p => p.getAttribute('data-at') === '-0.0757,51.5074')!)
    expect(onPinHover).toHaveBeenLastCalledWith(null)
    cleanup()
  })
})
