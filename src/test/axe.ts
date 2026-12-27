/**
 * axe-core over the page of a test: what a screen reader would stumble on.
 *
 * jsdom draws nothing. It has no `elementFromPoint`, and without it the two rules this
 * is most needed for (is there a main area, is there a top-level heading) stop half
 * way: axe reports them as "incomplete", its list of violations stays empty, and the
 * test is green over a page that has neither. So what axe asks for is supplied here,
 * and a rule that stops half way fails the test whatever the reason.
 *
 * What axe cannot tell without a layout, or does not ask, is looked for here (`unsaid`).
 */
import axe from 'axe-core'
import { readStyles } from '../styles/readStyles'

document.elementFromPoint ??= () => null
document.elementsFromPoint ??= () => []
// Asked whether a word is an icon of an icon font: no, it is as wide as its letters.
const canvas = { canvas: {}, measureText: (text: string) => ({ width: 30 * text.length }), fillText() {}, clearRect() {},
                 getImageData: () => ({ data: new Uint8ClampedArray(4).fill(255) }) }
HTMLCanvasElement.prototype.getContext = (() => canvas) as never

const named = (e: Element) => e.tagName.toLowerCase() + (e.classList.length ? `.${e.classList[0]}` : '')

// Does a box scroll? The rules that say so, in the order of the stylesheets: the last one that fits decides.
const OVERFLOW = [...readStyles().replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter(([, , body]) => /(?<![\w-])overflow(-[xy])?:/.test(body))
  .map(([, selector, body]) => ({ selector: selector.trim(), scrolls: /(?<![\w-])overflow(-[xy])?:\s*(auto|scroll)/.test(body) }))
const scrolls = (e: Element) => OVERFLOW.filter(r => e.matches(r.selector)).at(-1)?.scrolls ?? false
const REACHED = 'a[href], button:enabled, input:enabled, select:enabled, textarea:enabled, [tabindex="0"]'

function unsaid(): string[] {
  const gaps = (rule: string, selector: string, wrong: (e: Element) => boolean) =>
    [...document.querySelectorAll(selector)].filter(wrong).map(e => `${rule}: ${named(e)}`)
  return [
    // the chosen one of several has a class of its own, and nothing a screen reader hears
    ...gaps('chosen', '[class*="--active"]', e => !e.matches('[aria-current="page"], [aria-pressed="true"], [aria-checked="true"], [aria-selected="true"]')),
    // words above a field that are not its name (axe takes the placeholder for one)
    ...gaps('label', 'label', e => !(e as HTMLLabelElement).control),
    // a box that scrolls and holds nothing the Tab key stops at: whoever has no mouse reads
    // its top and no more. (In a listbox the arrow keys walk.)
    ...gaps('scrolls', 'body *', e => scrolls(e) && !e.matches(`${REACHED}, [role="listbox"]`) && !e.querySelector(REACHED)),
    // On Android such a box is handed over as its label alone, without the words in it, when
    // these stand in nothing but div and span (Chromium's ComputeIsLeaf). aria-labelledby is safe.
    ...gaps('swallowed', '[tabindex="0"][aria-label]', e => !e.querySelector(':not(div, span)')),
  ]
}

/** Every violation of the page as "rule: element", sorted. An empty list is a clean page.
 *  Contrast is left out, since nothing is drawn: styles/tokens.test.ts computes it. */
export async function accessibilityGaps(): Promise<string[]> {
  const { violations, incomplete } = await axe.run(document, { elementRef: true, rules: { 'color-contrast': { enabled: false } } })
  const stopped = incomplete.filter(r => r.nodes.some(n => n.none.some(check => check.id === 'error-occurred')))
  if (stopped.length) throw new Error(`axe could not finish: ${stopped.map(r => r.id).join(', ')}`)
  return [...violations.flatMap(r => r.nodes.map(n => `${r.id}: ${named(n.element!)}`)), ...unsaid()].sort()
}
