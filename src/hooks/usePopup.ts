import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { enter } from '../utils/wayOut'

/**
 * Hears of a press that is not in the box, while `on`. With the mouse and with a finger: a tap
 * brings a `mousedown` only when it is over, and none at all on the graph, which keeps the touch
 * for itself, nor on an iPhone where nothing listens for a click.
 */
export function usePressBeside(box: RefObject<HTMLElement>, on: boolean, hear: () => void): void {
  const heard = useRef(hear)
  heard.current = hear
  useEffect(() => {
    if (!on) return
    const press = (e: Event) => {
      if (box.current && !box.current.contains(e.target as Node)) heard.current()
    }
    document.addEventListener('mousedown', press)
    document.addEventListener('touchstart', press)
    return () => {
      document.removeEventListener('mousedown', press)
      document.removeEventListener('touchstart', press)
    }
  }, [on, box])
}

/**
 * What opens on the page and is left again: a row's menu, the graph's filters and its key.
 * A press beside it closes it, and Escape and Android's back do (utils/wayOut).
 *
 * `box` holds it together with the button that opens it, whose press is its own affair.
 * Returned is the way out, for a choice in it as well: it closes, and the focus goes back to
 * where it came from, since what had it is gone. A focus that went elsewhere meanwhile stays
 * there, and a press beside it puts the focus somewhere itself.
 */
export function usePopup(box: RefObject<HTMLElement>, open: boolean, close: () => void): () => void {
  const closing = useRef(close)
  closing.current = close
  const before = useRef<HTMLElement | null>(null)

  const leave = useCallback(() => {
    const at = document.activeElement
    const elsewhere = at !== document.body && !box.current?.contains(at)
    closing.current()
    if (!elsewhere) before.current?.focus({ preventScroll: true })
  }, [box])

  usePressBeside(box, open, close)
  useEffect(() => {
    if (!open) return
    before.current = document.activeElement as HTMLElement | null
    return enter({ leave })
  }, [open, leave])
  return leave
}
