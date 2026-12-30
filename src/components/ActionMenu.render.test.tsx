/**
 * The menu behind the ⋮ and the relationship context menu.
 *
 * Nearly all of it is dismissal, which is where a menu goes wrong: one that
 * cannot be closed by tapping away is worse than no menu, and this one replaces
 * controls that were reachable on a phone — so the touch path matters as much as
 * the mouse one.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ActionMenu, { clampToViewport, type MenuItem } from './ActionMenu'

const items = (onSelect = vi.fn()): MenuItem[] => [
  { key: 'share', label: 'Share', onSelect },
  { key: 'report', label: 'Report', onSelect },
]

const anchored = (over: Partial<React.ComponentProps<typeof ActionMenu>> = {}) =>
  render(<ActionMenu items={items()} trigger={<span>⋮</span>} triggerLabel="Actions" {...over} />)

describe('anchored to a trigger', () => {
  it('starts closed', () => {
    anchored()
    expect(screen.queryByText('Share')).toBeNull()
  })

  it('opens on the trigger', async () => {
    anchored()
    await userEvent.click(screen.getByRole('button', { name: 'Actions' }))
    expect(screen.getByText('Share')).toBeInTheDocument()
    expect(screen.getByText('Report')).toBeInTheDocument()
  })

  it('runs the item and closes', async () => {
    const onSelect = vi.fn()
    render(<ActionMenu items={items(onSelect)} trigger={<span>⋮</span>} triggerLabel="Actions" />)
    await userEvent.click(screen.getByRole('button', { name: 'Actions' }))
    await userEvent.click(screen.getByText('Share'))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Share')).toBeNull()
  })

  it('closes again on the trigger', async () => {
    anchored()
    const trigger = screen.getByRole('button', { name: 'Actions' })
    await userEvent.click(trigger)
    await userEvent.click(trigger)
    expect(screen.queryByText('Share')).toBeNull()
  })

  it('says whether it is open, for a screen reader', async () => {
    anchored()
    const trigger = screen.getByRole('button', { name: 'Actions' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('dismissal', () => {
  const open = async () => {
    anchored()
    await userEvent.click(screen.getByRole('button', { name: 'Actions' }))
    expect(screen.getByText('Share')).toBeInTheDocument()
  }

  it('closes on a click elsewhere', async () => {
    await open()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByText('Share')).toBeNull()
  })

  it('closes on a TAP elsewhere — the one a phone needs', async () => {
    // The reason `touchstart` is registered alongside `mousedown`: on touch there
    // is no mousedown until after the tap completes, and on some browsers not at
    // all. This is the assertion that keeps that listener honest.
    await open()
    fireEvent.touchStart(document.body, { touches: [{ target: document.body }] })
    expect(screen.queryByText('Share')).toBeNull()
  })

  it('closes on Escape', async () => {
    await open()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('Share')).toBeNull()
  })

  it('gives the focus back to its button, on Escape and on a choice', async () => {
    await open()
    const trigger = screen.getByRole('button', { name: 'Actions' })
    screen.getByRole('menuitem', { name: 'Report' }).focus()
    await userEvent.keyboard('{Escape}')
    expect(trigger).toHaveFocus()
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Report' }))
    expect(trigger).toHaveFocus()
  })

  it('leaves the focus where a click elsewhere puts it', async () => {
    render(<input aria-label="elsewhere" />)
    await open()
    await userEvent.click(screen.getByLabelText('elsewhere'))
    expect(screen.queryByText('Share')).toBeNull()
    expect(screen.getByLabelText('elsewhere')).toHaveFocus()
  })

  it('stays open when the click is inside it', async () => {
    await open()
    fireEvent.mouseDown(screen.getByText('Share'))
    expect(screen.getByText('Share')).toBeInTheDocument()
  })

  it('closes in a browser that knows no TouchEvent, as Safari and Firefox on a computer', async () => {
    // It asked every press whether it was one, and there the question itself fails.
    await open()
    vi.stubGlobal('TouchEvent', undefined)
    try {
      fireEvent.mouseDown(document.body)
      expect(screen.queryByText('Share')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('with the keyboard: what role="menu" promises (backend findings item 435)', () => {
  const key = (k: string) => userEvent.keyboard(`{${k}}`)
  const open = async (over = {}) => {
    anchored(over)
    screen.getByRole('button', { name: 'Actions' }).focus()
    await key('Enter')
  }
  const item = (name: string) => screen.getByRole('menuitem', { name })

  it('has the focus on its first item, and the arrow keys walk the items round', async () => {
    await open({ items: [...items(), { key: 'edit', label: 'Edit', onSelect: vi.fn() }] })
    expect(item('Share')).toHaveFocus()
    for (const [k, name] of [['ArrowDown', 'Report'], ['ArrowDown', 'Edit'], ['ArrowDown', 'Share'], ['ArrowUp', 'Edit'],
      ['ArrowUp', 'Report'], ['ArrowUp', 'Share'], ['End', 'Edit'], ['End', 'Edit'], ['Home', 'Share'], ['Home', 'Share']]) {
      await key(k)
      expect(item(name), k).toHaveFocus()
    }
    await key('End')
    await key('Enter')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Actions' })).toHaveFocus()
  })

  it('keeps the arrow keys from the panel behind it, and no other key', async () => {
    await open()
    const taken = (k: string) => !fireEvent.keyDown(document.activeElement!, { key: k })
    expect(['ArrowDown', 'ArrowUp', 'Home', 'End'].map(taken)).toEqual([true, true, true, true])
    expect(['PageDown', 'a', 'Enter'].map(taken)).toEqual([false, false, false])
  })

  it('takes no key while it is closed', () => {
    anchored()
    expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Actions' }), { key: 'ArrowDown' })).toBe(true)
  })

  it('Tab closes it, and the browser goes on from its button', async () => {
    // user-event would go on from the item that is gone, so this is as far as it can be
    // followed here; that Chromium goes to what stands after the button was seen there.
    await open()
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Tab' })).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Actions' })).toHaveFocus()
  })

  it('has what stands above the items read out with it', async () => {
    await open({ header: 'SEC EDGAR', details: [{ label: 'Stake', value: '8.1%' }] })
    expect(screen.getByRole('menu')).toHaveAccessibleDescription('SEC EDGAR Stake 8.1%')
  })

  it('has no description when there is nothing above them', async () => {
    await open({ details: [] })
    expect(screen.getByRole('menu')).not.toHaveAttribute('aria-describedby')
  })
})

/**
 * Where a menu opened at a point ends up.
 *
 * Two ways this went wrong on screen while every other test passed. The class
 * that styles the menu anchors it under a ⋮ with `right: 0`; a fixed box with
 * both `left` and `right` set stretches between them, so the relationship menu
 * ran from the pointer to the right edge of the window. And once it stops
 * stretching, a menu opened near that edge hangs off it instead.
 */
describe('staying inside the window', () => {
  const MENU = { width: 180, height: 90 }
  const VIEW = { width: 1024, height: 768 }

  it('opens at the pointer when there is room', () => {
    expect(clampToViewport({ x: 300, y: 200 }, MENU, VIEW)).toEqual({ left: 300, top: 200 })
  })

  it('pulls back from the right edge instead of hanging off it', () => {
    expect(clampToViewport({ x: 1000, y: 200 }, MENU, VIEW).left).toBe(1024 - 180 - 8)
  })

  it('pulls up from the bottom edge', () => {
    expect(clampToViewport({ x: 300, y: 760 }, MENU, VIEW).top).toBe(768 - 90 - 8)
  })

  it('never goes off the top or left, whatever it is handed', () => {
    expect(clampToViewport({ x: -50, y: -50 }, MENU, VIEW)).toEqual({ left: 8, top: 8 })
  })

  it('sits at the margin when the menu is wider than the window', () => {
    expect(clampToViewport({ x: 10, y: 10 }, { width: 2000, height: 90 }, VIEW).left).toBe(8)
  })

  it('respects a different margin', () => {
    expect(clampToViewport({ x: 1000, y: 200 }, MENU, VIEW, 20).left).toBe(1024 - 180 - 20)
  })
})

describe('positioned at a point', () => {
  const at = (position: { x: number; y: number } | null) =>
    render(<ActionMenu items={items()} position={position} onClose={vi.fn()} />)

  it('renders nothing until it has a position', () => {
    at(null)
    expect(screen.queryByText('Share')).toBeNull()
  })

  it('opens where the pointer was', () => {
    at({ x: 120, y: 340 })
    const list = screen.getByRole('menu')
    // Fixed, not absolute: the row it belongs to sits in a scrolling panel, and
    // an absolutely-positioned menu would drift away from the pointer.
    expect(list).toHaveStyle({ position: 'fixed', top: '340px', left: '120px' })
  })

  it('tells the owner when it closes, since the position lives there', async () => {
    const onClose = vi.fn()
    render(<ActionMenu items={items()} position={{ x: 1, y: 2 }} onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('takes the focus, and gives it back to the row it was opened from', () => {
    render(<button>the row</button>)
    screen.getByText('the row').focus()
    at({ x: 1, y: 2 })
    expect(screen.getByRole('menuitem', { name: 'Share' })).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByText('the row')).toHaveFocus()
  })

  it('has no trigger button of its own', () => {
    at({ x: 1, y: 2 })
    expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull()
  })

  it('releases the right edge the anchored menu is glued to', () => {
    // `.action-menu__list` sets `right: 0` for the ⋮ menu. Left in place, a fixed
    // box with both edges set stretches across everything between them.
    // The INLINE declaration, deliberately: jsdom loads no stylesheet, so the
    // computed value is 'auto' whether or not we set it, and toHaveStyle would
    // pass against the very bug this guards.
    at({ x: 120, y: 340 })
    expect((screen.getByRole('menu') as HTMLElement).style.right).toBe('auto')
  })

  it('is pulled back inside the window near the right edge', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ width: 180, height: 90, top: 0, left: 0, right: 0,
                         bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
    try {
      at({ x: window.innerWidth - 10, y: 100 })
      expect(screen.getByRole('menu'))
        .toHaveStyle({ left: `${window.innerWidth - 180 - 8}px` })
    } finally {
      rect.mockRestore()
    }
  })
})

describe('nothing to offer', () => {
  it('renders nothing at all rather than an empty menu', () => {
    const { container } = render(
      <ActionMenu items={[]} trigger={<span>⋮</span>} triggerLabel="Actions" />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('the header', () => {
  it('shows context above the items', () => {
    render(<ActionMenu items={items()} header="SEC EDGAR" position={{ x: 10, y: 10 }}
                       onClose={vi.fn()} />)
    const list = document.querySelector('.action-menu__list') as HTMLElement
    expect(list.textContent?.indexOf('SEC EDGAR')).toBe(0)
  })

  it('is not a menu item', () => {
    // Context, not an action. A caption that looks clickable and is not is worse
    // than no caption.
    render(<ActionMenu items={items()} header="SEC EDGAR" position={{ x: 10, y: 10 }}
                       onClose={vi.fn()} />)
    expect(screen.queryByRole('menuitem', { name: 'SEC EDGAR' })).toBeNull()
  })

  it('renders on its own when there is nothing to offer', () => {
    // Naming the source is worth showing even with no link and no action —
    // otherwise the guard that skips an empty menu swallows it.
    render(<ActionMenu items={[]} header="SEC EDGAR" position={{ x: 10, y: 10 }}
                       onClose={vi.fn()} />)
    expect(screen.getByText('SEC EDGAR')).toBeInTheDocument()
  })

  it('still renders nothing when there is neither', () => {
    const { container } = render(<ActionMenu items={[]} position={{ x: 10, y: 10 }}
                                             onClose={vi.fn()} />)
    expect(container.querySelector('.action-menu__list')).toBeNull()
  })
})

describe('details', () => {
  it('puts a wide fact under its label and a short one beside it', async () => {
    anchored({ details: [{ label: 'Class', value: 'Class B' },
                         { label: 'Quote', value: '“Represents shares held by entities …”', wide: true }] })
    await userEvent.click(screen.getByRole('button', { name: 'Actions' }))
    const rows = document.querySelectorAll('.action-menu__detail')
    expect(rows[0].classList.contains('action-menu__detail--wide')).toBe(false)
    expect(rows[1].classList.contains('action-menu__detail--wide')).toBe(true)
    expect(rows[1].querySelector('dt')?.textContent).toBe('Quote')
  })
})
