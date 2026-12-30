import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { enter, opened } from '../utils/wayOut'

/**
 * What lies over the page: a dialog, a picture opened big, "update required".
 *
 * Only the topmost can be used. The page (`#root`) and the layers beneath it are `inert`,
 * so neither the mouse nor the Tab key nor a screen reader gets there, and the browser
 * keeps the focus where it belongs without a line of ours. The focus goes into the layer
 * when it opens and back to where it was when it closes; Escape and Android's back leave it
 * (utils/wayOut).
 *
 * Why not the browser's own <dialog>: it lies over everything, whatever its z-index, and
 * switches everything else off. "Your address is verified" comes together with the sign-in
 * dialog and has to be read over it (backend findings item 434). So whatever must stay
 * usable over a layer (Toast, UpdateGate) stands beside `#root` as well.
 */
/** The layers there are now, the topmost last. */
const layers = () => opened.flatMap(o => o.box ?? [])

function settle(focus: HTMLElement | null) {
  const all = [document.getElementById('root'), ...layers()]
  all.forEach((e, i) => e?.toggleAttribute('inert', i < all.length - 1))
  focus?.focus({ preventScroll: true })
  // … and if that goes with the same change (the row a dialog removes as it closes), the
  // focus stays on top at least. Asked once React is through with the change.
  queueMicrotask(() => {
    const top = layers().at(-1)
    if (top && !top.contains(document.activeElement)) top.focus({ preventScroll: true })
  })
}

/**
 * Makes the element with the returned ref a layer for as long as its component is mounted.
 * It needs tabIndex={-1}: it has the focus itself, unless something inside asked for it
 * (autoFocus). Without `onLeave` there is no way out, and nothing gets on top of it.
 */
export function useLayer<T extends HTMLElement>(onLeave?: () => void): RefObject<T> {
  const box = useRef<T>(null)
  const leave = useRef(onLeave)
  leave.current = onLeave
  const first = useRef<HTMLElement | null>(null)
  // asked while rendering: an autoFocus inside takes the focus before any effect runs
  const [opener] = useState(() => document.activeElement as HTMLElement | null)

  useLayoutEffect(() => {
    const own = box.current!
    first.current ??= own.contains(document.activeElement) ? document.activeElement as HTMLElement : own
    const gone = enter({ box: own, leave: leave.current && (() => leave.current?.()) })
    settle(first.current)
    return () => {
      gone()
      settle(opener)
    }
  }, [opener])
  return box
}
