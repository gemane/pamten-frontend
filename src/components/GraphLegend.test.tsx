import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect } from 'vitest'
import GraphLegend from './GraphLegend'
import { ENTITY_COLORS } from '../utils/entityColors'
import { GRAPH_STYLES } from '../test/graphStyles'

/** The key on the canvas, opened. */
const legend = async () => {
  const page = render(<GraphLegend />).container
  await userEvent.click(screen.getByRole('button', { name: 'Legend' }))
  return page
}
const row = (sample: Element | null) => sample?.closest('.graph-legend__row')?.textContent

/** What the key on the canvas leaves to the help on the Data page, and why. */
const LEFT_TO_THE_HELP: Record<string, string> = {
  '.help-box--large': 'how large a box is follows from the stake: no kind of its own',
  '.help-stale': 'a box of the key, faint',
  '.graph-legend__edge--stale': 'a line of the key, faint',
  '.graph-legend__edge--unknown': 'the same and dashed, in a past year',
  '.graph-legend__edge--coholder': 'the same, fainter still, under "All levels"',
  '.graph-legend__edge--dual': 'two lines of the key in one, a holding and a position',
  '.graph-legend__edge--unstated': 'a holding without a kind: none of the 17,141 in December 2026',
}

describe('GraphLegend: the key on the canvas', () => {
  it('names every kind of box beside its colour', async () => {
    const page = await legend()
    for (const [kind, colour] of Object.entries(ENTITY_COLORS)) {
      const box = page.querySelector<HTMLElement>(`.graph-legend__node--${kind}`)
      expect(box?.style.background, kind).toBe(colour.fillVar)
      expect(row(box)?.length, kind).toBeGreaterThan(3)
    }
    expect(page.querySelectorAll('.graph-legend__node')).toHaveLength(Object.keys(ENTITY_COLORS).length)
  })

  it('names both things a diamond can be, and the line of a member (backend findings item 438)', async () => {
    const page = await legend()
    expect(row(page.querySelector('.graph-legend__node--voting_group'))).toBe('Voting group / Joint filing')
    expect(row(page.querySelector('.graph-legend__edge--member'))).toBe('Member of a group')
  })

  it('has a row for every look of the graph, or leaves it to the help with a reason', async () => {
    const page = await legend()
    const missing = [...new Set(Object.values(GRAPH_STYLES).filter(s => s.startsWith('.')))].filter(s => !page.querySelector(s))
    expect(missing.filter(s => !LEFT_TO_THE_HELP[s]), 'a look without a row in GraphLegend.tsx').toEqual([])
    expect(Object.keys(LEFT_TO_THE_HELP).filter(s => !missing.includes(s)), 'the key has it: no exception').toEqual([])
  })

  it('closes on a click beside it', async () => {
    const page = await legend()
    await userEvent.click(page.querySelector('.graph-legend__panel')!)
    expect(page.querySelector('.graph-legend__panel')).not.toBeNull()
    await userEvent.click(document.body)
    expect(page.querySelector('.graph-legend__panel')).toBeNull()
  })

  it('closes on Escape as well, and its button has the focus (backend findings item 435)', async () => {
    const page = await legend()
    await userEvent.keyboard('{Escape}')
    expect(page.querySelector('.graph-legend__panel')).toBeNull()
    expect(screen.getByRole('button', { name: 'Legend' })).toHaveFocus()
  })
})
