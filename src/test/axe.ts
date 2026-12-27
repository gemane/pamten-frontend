/**
 * axe-core over the page of a test: what a screen reader would stumble on.
 *
 * jsdom draws nothing. It has no `elementFromPoint`, and without it the two rules this
 * is most needed for (is there a main area, is there a top-level heading) stop half
 * way: axe reports them as "incomplete", its list of violations stays empty, and the
 * test is green over a page that has neither. So what axe asks for is supplied here,
 * and a rule that stops half way fails the test whatever the reason.
 */
import axe from 'axe-core'

document.elementFromPoint ??= () => null
document.elementsFromPoint ??= () => []
// Asked whether a word is an icon of an icon font: no, it is as wide as its letters.
const canvas = { canvas: {}, measureText: (text: string) => ({ width: 30 * text.length }), fillText() {}, clearRect() {},
                 getImageData: () => ({ data: new Uint8ClampedArray(4).fill(255) }) }
HTMLCanvasElement.prototype.getContext = (() => canvas) as never

const named = (e: Element) => e.tagName.toLowerCase() + (e.classList.length ? `.${e.classList[0]}` : '')

/** Every violation of the page as "rule: element", sorted. An empty list is a clean page.
 *  Contrast is left out, since nothing is drawn: styles/tokens.test.ts computes it. */
export async function accessibilityGaps(): Promise<string[]> {
  const { violations, incomplete } = await axe.run(document, { elementRef: true, rules: { 'color-contrast': { enabled: false } } })
  const stopped = incomplete.filter(r => r.nodes.some(n => n.none.some(check => check.id === 'error-occurred')))
  if (stopped.length) throw new Error(`axe could not finish: ${stopped.map(r => r.id).join(', ')}`)
  return violations.flatMap(r => r.nodes.map(n => `${r.id}: ${named(n.element!)}`)).sort()
}
