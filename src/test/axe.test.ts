/** The questions asked beside axe (`unsaid` in axe.ts): each finds what it is for, and lets the right thing pass. */
import { beforeEach, describe, it, expect } from 'vitest'
import { accessibilityGaps } from './axe'

const page = (html: string) => { document.body.innerHTML = `<main><h1>A page</h1>${html}</main>` }
beforeEach(() => { document.title = 'A page'; document.documentElement.lang = 'en' })

describe('what axe does not ask', () => {
  it.each([
    ['the chosen one says so by its class only', '<button class="tab-btn tab-btn--active">Map</button>', ['chosen: button.tab-btn']],
    ['… or in a way that is heard', '<button class="tab-btn tab-btn--active" aria-current="page">Map</button><button class="depth-btn depth-btn--active" aria-pressed="true">2</button>', []],
    ['… or says that it is not', '<button class="depth-btn depth-btn--active" aria-pressed="false">2</button>', ['chosen: button.depth-btn']],
    ['words above a field that belong to none', '<label class="modal__label">Email</label><input placeholder="you@example.com">', ['label: label.modal__label']],
    ['… and that belong to it', '<label for="f">Email</label><input id="f">', []],
    ['a box that scrolls and holds only text', '<div class="dup-list"><p>one</p></div>', ['scrolls: div.dup-list']],
    ['… with a button, that can be used', '<div class="dup-list"><button>one</button></div><div class="dup-list"><button disabled>one</button></div>', ['scrolls: div.dup-list']],
    ['… that is a stop itself', '<div class="dup-list" tabindex="0"><p>one</p></div>', []],
    ['… that a later rule keeps from scrolling', '<div class="left-panel__detail"><p>one</p></div><div class="left-panel__detail left-panel__detail--panel"><p>one</p></div>', ['scrolls: div.left-panel__detail']],
    ['a label that swallows the rows on Android', '<div class="dup-list" tabindex="0" role="group" aria-label="Merged"><div><span>one</span></div></div>', ['swallowed: div.dup-list']],
    ['… and rows that are heard all the same', '<div class="dup-list" tabindex="0" role="group" aria-label="Merged"><p>one</p></div>', []],
  ])('%s', async (_, html, gaps) => {
    page(html)
    expect(await accessibilityGaps()).toEqual(gaps)
  })
})
