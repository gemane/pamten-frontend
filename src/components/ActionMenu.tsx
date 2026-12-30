import { useState, useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { usePopup } from '../hooks/usePopup'

/**
 * A small menu, in two shapes.
 *
 * **Anchored** — pass a `trigger` and it hangs under it. That is the ⋮ beside a
 * company or person name.
 *
 * **At a point** — pass `position` and it opens there, with no trigger of its
 * own. That is the context menu on a relationship row, which appears where the
 * pointer was.
 *
 * A menu has the focus: it goes to the first item when it opens. ↓ and ↑ walk the items
 * round, Home and End go to the first and the last, and Tab goes on from where it was opened.
 * That is what role="menu" promises, and a screen reader hands the arrow keys to it.
 *
 * Closed by Escape, by Android's back or a choice, it gives the focus back to where it was
 * (hooks/usePopup): the item that had it is gone, and a dialog it opens (Report) returns the
 * focus to where it came from.
 */

/**
 * Where a free-positioned menu actually goes.
 *
 * The pointer is the preferred corner, but a menu opened near an edge would hang
 * off the screen — a right-click on a relationship row at the right of the panel
 * is the common case — so it is pulled back inside. A menu wider than the
 * viewport gives up and sits at the margin.
 */
export function clampToViewport(
  at: { x: number; y: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8,
): { left: number; top: number } {
  return {
    left: Math.max(margin, Math.min(at.x, viewport.width - size.width - margin)),
    top: Math.max(margin, Math.min(at.y, viewport.height - size.height - margin)),
  }
}

export interface MenuItem {
  key: string
  label: string
  icon?: ReactNode
  onSelect: () => void
}

interface ActionMenuProps {
  items: MenuItem[]
  /** Context shown above the items — not a menu item, so not focusable and not
   *  clickable. The relationship menu uses it to name where the fact came from
   *  before offering to open or dispute it. */
  header?: ReactNode
  /** Label/value facts under the header, for detail that belongs to the one
   *  thing you pressed rather than to every row. The relationship menu states
   *  which security a percentage measures here — a fact too long and too rare
   *  to sit on the row itself, and meaningless anywhere but on its own edge. */
  details?: MenuDetail[]
  /** The button that opens it. Omit when opening at a point. */
  trigger?: ReactNode
  triggerLabel?: string
  /** Viewport coordinates. Present ⇒ the menu is open and free-positioned. */
  position?: { x: number; y: number } | null
  onClose?: () => void
  className?: string
}

/** One label/value fact of a menu. `wide`: the value is prose (a filing's own
 *  words, a sentence) — it starts on the line under its label and takes the
 *  menu's full width, instead of a narrow column beside it that wraps it to a
 *  word a line on a phone. */
export interface MenuDetail { label: string; value: string; wide?: boolean }

export default function ActionMenu({
  items, header, details, trigger, triggerLabel, position, onClose, className = '',
}: ActionMenuProps) {
  const anchored = position === undefined
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const facts = useId()
  const [placed, setPlaced] = useState<{ left: number; top: number } | null>(null)

  const showing = anchored ? open : position !== null
  const leave = usePopup(ref, showing, () => { setOpen(false); onClose?.() })

  const itemButtons = () => [...(listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  useEffect(() => { if (showing) itemButtons()[0]?.focus({ preventScroll: true }) }, [showing])
  const walk = (e: KeyboardEvent) => {
    const all = itemButtons()
    if (!all.length) return
    if (e.key === 'Tab') { leave(); return }             // … and the browser moves on from there
    const at = all.indexOf(document.activeElement as HTMLElement)
    const to = { ArrowDown: at + 1, ArrowUp: Math.max(at, 0) - 1, Home: 0, End: -1 }[e.key]
    if (to === undefined) return
    e.preventDefault()                                   // the panel behind it stays where it is
    all.at(to % all.length)?.focus()
  }

  // Measured after the menu exists but before it is painted, so it never appears
  // at the pointer and then jumps.
  const px = position?.x
  const py = position?.y
  useLayoutEffect(() => {
    if (anchored || px == null || py == null || !listRef.current) { setPlaced(null); return }
    const box = listRef.current.getBoundingClientRect()
    setPlaced(clampToViewport(
      { x: px, y: py },
      { width: box.width, height: box.height },
      { width: window.innerWidth, height: window.innerHeight },
    ))
  }, [anchored, px, py])

  if (items.length === 0 && !header) return null

  const menu = showing && (
    <div className="action-menu__list" role="menu" ref={listRef}
         // what stands above the items is read out with the menu: the focus goes past it
         aria-describedby={[header && `${facts}h`, details?.length && `${facts}d`].filter(Boolean).join(' ') || undefined}
         // Free-positioned menus are fixed to the viewport: a row lives inside a
         // scrolling panel, and an absolutely-positioned menu would scroll away
         // from the pointer that opened it.
         //
         // `right: auto` is not decoration. The class anchors the menu under a ⋮
         // with `right: 0`; leaving that in place while setting `left` stretches
         // the box between the two, so the menu ran from the pointer all the way
         // to the right edge of the screen.
         style={anchored ? undefined : {
           position: 'fixed', right: 'auto',
           top: placed?.top ?? position!.y,
           left: placed?.left ?? position!.x,
         }}>
      {header && <div className="action-menu__header" id={`${facts}h`}>{header}</div>}
      {details && details.length > 0 && (
        <dl className="action-menu__details" id={`${facts}d`}>
          {details.map(d => (
            <div className={d.wide ? 'action-menu__detail action-menu__detail--wide' : 'action-menu__detail'}
                 key={d.label}>
              <dt>{d.label}</dt><dd>{d.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {items.map(item => (
        <button key={item.key} role="menuitem" onClick={() => { leave(); item.onSelect() }}>
          {item.icon}{item.label}
        </button>
      ))}
    </div>
  )

  if (!anchored) {
    return showing ? <div className={`action-menu ${className}`} ref={ref} onKeyDown={walk}>{menu}</div> : null
  }

  return (
    <div className={`action-menu ${className}`} ref={ref} onKeyDown={walk}>
      <button className="action-menu__btn" aria-label={triggerLabel} title={triggerLabel}
              aria-haspopup="menu" aria-expanded={open}
              onClick={() => setOpen(v => !v)}>
        {trigger}
      </button>
      {menu}
    </div>
  )
}
