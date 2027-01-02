/**
 * Layout invariants that jsdom cannot catch.
 *
 * These are asserted against the stylesheet text rather than a rendered page,
 * because vitest has no layout engine — and the bug they guard against was
 * invisible in every component test while being obvious on a phone: the map
 * panel's company list was cut off mid-row, with a dead band of panel background
 * between the last visible row and the bottom nav.
 *
 * Two causes, both structural:
 *
 * 1. **A scroller inside a scroller.** `.map-panel` had `height: 100%` and its
 *    own `overflow-y: auto`, inside containers that already scroll. A percentage
 *    height resolves against the containing block's *content* box, so the inner
 *    scroller ended where the outer one's bottom padding began, and clipped the
 *    list there.
 * 2. **The bottom nav reserved twice.** `.right-panel` clears the fixed 58px nav
 *    with its own padding; `.mobile-panel` reserved it again, taking another
 *    58px out of every panel below the canvas.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { readStyles } from './readStyles'
import { token } from './tokens'

const css = readStyles()

/** Every rule body for a selector, comments stripped. Several selectors here are
 *  declared more than once — a base rule plus a media-query override — so taking
 *  only the first would test whichever happens to come first in the file. */
function rulesFor(selector: string): string[] {
  const bare = selector.trim()
  const out: string[] = []
  for (let at = css.indexOf(`${bare} {`); at !== -1; at = css.indexOf(`${bare} {`, at + 1)) {
    // `.map-panel {` must not also match `.map-panel__hint {`; the space before
    // the brace already guarantees that, but a preceding word character would
    // mean we matched the tail of a longer selector.
    if (/[\w-]/.test(css[at - 1] ?? '')) continue
    out.push(css.slice(at, css.indexOf('}', at)).replace(/\/\*[\s\S]*?\*\//g, ''))
  }
  expect(out.length, `no rule for ${bare}`).toBeGreaterThan(0)
  return out
}

/** The declarations of every rule for a selector, as one string. */
const ruleFor = (selector: string) => rulesFor(selector).join('\n')

const NAV_HEIGHT = 58   // .app-bottom-nav, fixed to the viewport bottom

const paddingBottom = (rule: string): number | null => {
  const shorthand = /padding:\s*([^;]+);/.exec(rule)
  const explicit = /padding-bottom:\s*(-?[\d.]+)px/.exec(rule)
  if (explicit) return Number(explicit[1])
  if (shorthand) {
    const parts = shorthand[1].trim().split(/\s+/)
    const bottom = parts.length >= 3 ? parts[2] : parts[0]
    return /px$/.test(bottom) ? parseFloat(bottom) : null
  }
  return null
}

describe('the map panel is not a scroller inside a scroller', () => {
  it('does not scroll on its own — its container does', () => {
    expect(ruleFor('.map-panel')).not.toMatch(/overflow-y:\s*auto/)
  })

  it('fills its container by min-height, not height', () => {
    // `height: 100%` is the trap: it measures the content box, so any bottom
    // padding on the container silently shortens this panel and clips the list.
    const rule = ruleFor('.map-panel')
    expect(rule).toMatch(/min-height:\s*100%/)
    expect(rule).not.toMatch(/[^-]height:\s*100%/)
  })

  it('still sits inside containers that do scroll', () => {
    expect(ruleFor('.left-panel__detail')).toMatch(/overflow-y:\s*auto/)
    expect(ruleFor('.mobile-panel')).toMatch(/overflow-y:\s*auto/)
  })
})

describe('the bottom nav is cleared exactly once', () => {
  /** Whether any rule for this selector reserves the nav's height. */
  const reservesTheNav = (selector: string) =>
    rulesFor(selector).some(r => (paddingBottom(r) ?? 0) >= NAV_HEIGHT)

  it('is cleared by the outer panel', () => {
    expect(reservesTheNav('.right-panel')).toBe(true)
  })

  it('is not cleared again by the panels inside it', () => {
    // A second reservation comes straight off the visible height of the list —
    // and where the child fills its container, off the bottom of the list itself.
    expect(reservesTheNav('.mobile-panel')).toBe(false)
    expect(reservesTheNav('.mobile-full-panel')).toBe(false)
  })
})

/**
 * The start screen wraps where we say, on a phone.
 *
 * Four statistics and three suggestions, in centred flex rows. Left to wrap on
 * their own they broke wherever the text ran out — which moves with the numbers
 * (six digits or seven) and with the language, so the shape of the first screen
 * a visitor sees changed between visits. Asked for: 2 + 2 and 2 + 1 on a small
 * screen, desktop untouched.
 *
 * Checked against the stylesheet and the markup rather than a rendered page,
 * because vitest has no layout engine and this is entirely a question of where
 * lines break. Both halves have to hold: a break element the CSS never widens
 * does nothing, and CSS with no element to apply it to does nothing either.
 */
const graphSource = readFileSync(
  join(__dirname, '..', 'components', 'Graph.tsx'), 'utf-8')

/** The rule body inside `@media (max-width: 640px)` for a selector.
 *
 *  The query's extent is found by counting braces, not by taking a fixed slice.
 *  A slice runs past the closing brace, and then a rule sitting just *after* the
 *  media query reads as though it were inside it — which is exactly the mistake
 *  this helper exists to detect. */
/** The rule body for a selector inside a named `@media` query. Same brace
 *  counting as `mobileRuleFor`, for queries keyed on something other than width. */
function ruleInQuery(query: string, selector: string): string {
  for (let from = css.indexOf(query); from !== -1; from = css.indexOf(query, from + 1)) {
    let depth = 0
    let end = from
    for (let i = css.indexOf('{', from); i < css.length; i++) {
      if (css[i] === '{') depth++
      else if (css[i] === '}' && --depth === 0) { end = i; break }
    }
    const block = css.slice(from, end)
    const found = block.indexOf(`${selector} {`)
    if (found !== -1) return block.slice(found, block.indexOf('}', found))
  }
  return ''
}

function mobileRuleFor(selector: string): string {
  for (let from = css.indexOf('@media (max-width: 640px)'); from !== -1;
       from = css.indexOf('@media (max-width: 640px)', from + 1)) {
    let depth = 0
    let end = from
    for (let i = css.indexOf('{', from); i < css.length; i++) {
      if (css[i] === '{') depth++
      else if (css[i] === '}' && --depth === 0) { end = i; break }
    }
    const block = css.slice(from, end)
    const found = block.indexOf(`${selector} {`)
    if (found !== -1) return block.slice(found, block.indexOf('}', found))
  }
  return ''
}

describe('where the start screen breaks its rows', () => {
  it('breaks after the second statistic', () => {
    // Between the second and third <span>, so the four read 2 + 2. Matched on
    // the element, not the class name: a comment naming the class sits right
    // beside it, and searching for the name alone passed with the element gone.
    const stats = graphSource.slice(
      graphSource.indexOf('graph-welcome__stats'),
      graphSource.indexOf('graph-welcome__chips'))
    const element = /<div className="graph-welcome__break" \/>/
    expect(stats).toMatch(element)
    const before = stats.slice(0, stats.search(element))
    expect((before.match(/<span>/g) ?? []).length).toBe(2)
    expect((stats.match(/<span>/g) ?? []).length).toBe(4)
  })

  it('breaks after the second suggestion', () => {
    // The chips are mapped, so the break is placed by index: before the third.
    const chips = graphSource.slice(graphSource.indexOf('graph-welcome__chips'))
    expect(chips).toMatch(/i === 2 && <div className="graph-welcome__break"/)
  })

  it('is invisible until the screen is small', () => {
    // Desktop keeps all four statistics on one line; a break element that was
    // ever full-width there would split them for everybody.
    expect(ruleFor('.graph-welcome__break')).toMatch(/display:\s*none/)
  })

  it('spans the row once it is', () => {
    // The flexbox line break: full basis, no height. Without the basis it is a
    // zero-width child and nothing moves.
    const rule = mobileRuleFor('.graph-welcome__break')
    expect(rule).toMatch(/display:\s*block/)
    expect(rule).toMatch(/flex-basis:\s*100%/)
    expect(rule).toMatch(/height:\s*0/)
  })

  it('does not leave a separator dangling at the start of the second row', () => {
    // The statistics are separated by "· " on a ::before. The third one now
    // begins a line, where a leading dot reads as a typo.
    expect(mobileRuleFor('.graph-welcome__stats > span:nth-of-type(3)::before'))
      .toMatch(/content:\s*none/)
  })

  it('leaves the desktop separators alone', () => {
    // Only the first is suppressed outside the media query; suppressing the
    // third there too would drop a divider from the single-line layout.
    const base = ruleFor('.graph-welcome__stats > span:nth-of-type(3)::before')
      .replace(mobileRuleFor('.graph-welcome__stats > span:nth-of-type(3)::before'), '')
    expect(base.trim()).toBe('')
  })

  it('lets the rows keep centring themselves', () => {
    // flex-basis: 50% on the items would break in the same places, but it
    // stretches a pill button to half the row and pins the pair left. The break
    // element exists precisely so the items keep their natural width.
    for (const selector of ['.graph-welcome__stats', '.graph-welcome__chips']) {
      expect(ruleFor(selector)).toMatch(/justify-content:\s*center/)
      expect(ruleFor(selector)).toMatch(/flex-wrap:\s*wrap/)
    }
  })
})

describe('a section nested inside another does not end in dead space', () => {
  it('drops the trailing margins that would otherwise stack', () => {
    // The GLEIF parent statement is a `.panel-section` inside the Details
    // collapsible. Left alone, its own 18px bottom margin and its last
    // paragraph's 16px stack into ~34px of empty panel below the text.
    expect(ruleFor('.panel-section .panel-section:last-child')).toMatch(/margin-bottom:\s*0/)
    expect(ruleFor('.panel-section .panel-section > .panel-desc:last-child'))
      .toMatch(/margin-bottom:\s*0/)
  })

  it('leaves the spacing between top-level sections alone', () => {
    // Scoped to the nested case on purpose: a blanket `.panel-section:last-child`
    // would close the gap under the last section of every panel.
    expect(ruleFor('.panel-section')).toMatch(/margin-bottom:\s*18px/)
  })
})

describe('holding a relationship on a touch screen', () => {
  // These assert the CSS rule is present and correctly scoped — nothing more.
  // Whether a long press *feels* right is not observable in jsdom; that needs a
  // phone. What can regress silently is the rule being dropped or escaping its
  // media query, and that is what these catch.

  it('does not let the press select the row text', () => {
    // A long press opens the relationship menu (useLongPress); without this the
    // browser also starts a selection, and the handles fight the menu.
    const rule = ruleInQuery('@media (pointer: coarse)', '.rel-row')
    expect(rule).toMatch(/user-select:\s*none/)
    expect(rule).toMatch(/-webkit-user-select:\s*none/)
  })

  it('leaves pointer devices able to select and copy a name', () => {
    // Keyed on the input device, not the viewport: a mouse opens the menu from
    // the context-menu event, so suppressing selection there would cost
    // copy-paste for nothing. A narrow desktop window must stay selectable.
    expect(mobileRuleFor('.rel-row')).not.toMatch(/user-select/)
    const outsideQueries = css
      .split('@media (pointer: coarse)')[0]
      .match(/\.rel-row\s*\{[^}]*\}/g) ?? []
    expect(outsideQueries.join(' ')).not.toMatch(/user-select:\s*none/)
  })
})

describe('the company panel scrolls under a fixed tab bar', () => {
  // The bar used to be pinned inside the scrolling box: the scrollbar ran up
  // behind it and a row slid into it. Now the box holding the panel does not
  // scroll; the panel's own body does, below the bar.
  it('the panel body is the scrolling box, on both layouts', () => {
    expect(rulesFor('.node-panel__scroll').some(r => /overflow-y:\s*auto/.test(r))).toBe(true)
    expect(rulesFor('.left-panel__detail--panel').some(r => /overflow:\s*hidden/.test(r))).toBe(true)
    // the phone's box keeps scrolling for the map tab; only the graph tab's variant stops
    expect(rulesFor('.mobile-panel').some(r => /overflow-y:\s*auto/.test(r))).toBe(true)
    expect(rulesFor('.mobile-panel--panel').some(r => /overflow:\s*hidden/.test(r))).toBe(true)
  })

  it('the tab bar is no longer pinned inside a scroller', () => {
    expect(rulesFor('.panel-tabs').some(r => /position:\s*sticky/.test(r))).toBe(false)
  })
})

describe('the pop-up map has a height of its own', () => {
  // MapLibre sizes its canvas from the box; `height: 100%` inside the pop-up's
  // flex column computed to 0 px and the map was simply not there.
  it('is a fixed height, never a percentage', () => {
    const rules = rulesFor('.map-detail__map')
    expect(rules.some(r => /height:\s*240px/.test(r))).toBe(true)
    expect(rules.some(r => /height:\s*100%/.test(r))).toBe(false)
  })
})


describe('the search pop-up opens over the graph icons', () => {
  // The ⓘ (.graph-legend, 999) and the Filters button (.graph-filters, 1000)
  // sat in the page's root stacking context beside the top bar (30, on a
  // phone 201), so they painted over the pop-up that drops out of it.
  // a rule names its layer (`var(--z-legend)`); the number is the token's
  const zIndex = (selector: string) => {
    const name = /z-index:\s*var\(--(z-[\w-]+)\)/.exec(ruleFor(selector))?.[1]
    return name ? Number(token(name)) : NaN
  }

  it('the graph area and the phone canvas each keep their icons to themselves', () => {
    expect(ruleFor('.graph-area')).toMatch(/isolation:\s*isolate/)
    expect(ruleFor('.mobile-canvas')).toMatch(/isolation:\s*isolate/)
  })

  it('the icons still rank above the canvas inside it', () => {
    expect(zIndex('.graph-legend')).toBeGreaterThan(0)
    expect(zIndex('.graph-filters')).toBeGreaterThan(0)
  })

  it('the top bar is a positioned layer the pop-up rises with', () => {
    const bar = ruleFor('.graph-topbar')
    expect(bar).toMatch(/position:\s*relative/)
    expect(zIndex('.graph-topbar')).toBeGreaterThan(0)
  })
})

describe('the open filters lie over the panel below a phone\'s graph', () => {
  // The Filters panel hangs out of the canvas over the company's panel. Under a finger
  // that panel's tabs and links are positioned, for their touch area, and come later in
  // the page: with the canvas on the page's own layer they were drawn through the filters,
  // and took the taps there.
  const layer = (selector: string) => Number(token(/z-index:\s*var\(--(z-[\w-]+)\)/.exec(ruleFor(selector))?.[1] ?? ''))

  it('the phone\'s canvas has a layer above the panel, below the top bar with its pop-up', () => {
    expect(layer('.mobile-canvas')).toBeGreaterThan(0)
    expect(layer('.mobile-canvas')).toBeLessThan(Number(token('z-phone-topbar')))
  })

  it('the panel has none, so that its rows\' menus still open over everything', () => {
    expect(ruleFor('.mobile-panel')).not.toMatch(/z-index|isolation|transform|position/)
  })
})

describe("a menu fact's value never shrinks to a sliver beside a long label", () => {
  // Vanguard → Becton Dickinson: beside "Tochtergesellschaften (alle Ebenen)"
  // the value "≥ 907" stood one character a line. It wraps under the label.
  const row = () => rulesFor('.action-menu__detail').join('')
  const dd = () => rulesFor('.action-menu__detail dd').join('')
  it('the row wraps', () => {
    expect(row()).toMatch(/flex-wrap:\s*wrap/)
  })
  it('the value keeps its own width as its basis and may not shrink', () => {
    expect(dd()).toMatch(/flex:\s*1 0 auto/)
    expect(dd()).toMatch(/max-width:\s*100%/)
  })
  it('a label longer than the menu wraps itself', () => {
    expect(rulesFor('.action-menu__detail dt').join('')).toMatch(/max-width:\s*100%/)
  })
})

describe('a title looks as its class says, never as its level', () => {
  // The level is for a screen reader and follows the page's structure. While a rule said
  // `.weekly__block h4`, putting the level right would have changed the look.
  it('only the reset names an element h1 to h6', () => {
    const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map(m => m[1].trim())
    expect(selectors.filter(s => /(^|[\s,>+~(])h[1-6]\b/.test(s))).toEqual([':is(h1, h2, h3, h4, h5, h6)'])
    expect(ruleFor(':is(h1, h2, h3, h4, h5, h6)')).toMatch(/font:\s*inherit/)
  })

  it('a title for a screen reader only is out of sight, and still there for it', () => {
    const rule = ruleFor('.visually-hidden')
    expect(rule).toMatch(/position:\s*absolute/)
    expect(rule).toMatch(/clip-path:\s*inset\(50%\)/)
    expect(rule).not.toMatch(/display:\s*none|visibility:\s*hidden/)
  })
})
