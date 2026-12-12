import { useEffect, useRef, type RefObject } from 'react'
import { focusIdAt, focusRows, overscrollOffset, pickCenterRow, pickOffsetRow, scrollingPanel, wheelStep } from '../utils/graphFocus'

export type GraphFocusMode = 'hover' | 'center' | 'overscroll'

/**
 * Reports which panel row is "in focus" so the graph can emphasise its node.
 *
 * - `hover` (desktop): the row under the mouse; leaving the rows clears it.
 * - `center` (phone): the row at the panel's vertical centre, re-read on every
 *   scroll frame — there is no hover on a touch screen, and the middle of the
 *   list is where the eye is while flicking through it.
 * - `overscroll` (phone, a list that is the whole panel — the map's): as
 *   `center`, and where the list cannot scroll any further — or not at all —
 *   the gesture moves the line itself, so the first and the last row can be
 *   reached too.
 *
 * `onFocus` is called only when the id changes, and with `null` when the scope
 * goes away (another node selected, the timeline view opened, unmount) so the
 * graph never keeps a node enlarged that the panel no longer shows. `deps` are
 * whatever re-renders the rows (the profile, the active view) — the scope
 * element may not exist until they have loaded.
 */
export function useGraphFocus(
  scopeRef: RefObject<HTMLElement | null>,
  mode: GraphFocusMode,
  onFocus: ((id: string | null) => void) | undefined,
  deps: readonly unknown[],
): void {
  const lastRef = useRef<string | null>(null)
  const onFocusRef = useRef(onFocus)
  onFocusRef.current = onFocus

  useEffect(() => {
    const scope = scopeRef.current
    if (!scope || !onFocusRef.current) return

    const emit = (id: string | null) => {
      if (id === lastRef.current) return
      lastRef.current = id
      onFocusRef.current?.(id)
    }

    if (mode === 'hover') {
      const over = (e: Event) => emit(focusIdAt(e.target))
      const leave = () => emit(null)
      scope.addEventListener('mouseover', over)
      scope.addEventListener('mouseleave', leave)
      return () => {
        scope.removeEventListener('mouseover', over)
        scope.removeEventListener('mouseleave', leave)
        emit(null)
      }
    }

    // center: measure against the scrolling panel, or the window when the panel
    // is not a scroll container of its own.
    const panel = scrollingPanel(scope)
    let frame = 0
    let offset = 0          // overscroll: how far the line stands off the centre
    const measure = () => {
      frame = 0
      const view = panel
        ? panel.getBoundingClientRect()
        : { top: 0, bottom: window.innerHeight }
      if (mode !== 'overscroll') {
        emit(pickCenterRow(focusRows(scope), view.top, view.bottom))
        return
      }
      const picked = pickOffsetRow(focusRows(scope), view.top, view.bottom, offset)
      offset = picked.offset
      emit(picked.id)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const target: HTMLElement | Window = panel ?? window
    target.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    // overscroll: what the panel cannot scroll moves the line. A finger and a
    // wheel both — the wheel is how the phone layout is tried on a desktop.
    let touchY: number | null = null
    const gesture = (delta: number) => {
      if (!panel) return
      const end = panel.scrollHeight - panel.clientHeight
      const next = overscrollOffset(offset, delta, panel.scrollTop <= 0, panel.scrollTop >= end - 1)
      if (next === offset) return
      offset = next
      schedule()
    }
    const touchStart = (e: TouchEvent) => { touchY = e.touches[0]?.clientY ?? null }
    const touchMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY
      if (y == null || touchY == null) return
      gesture(touchY - y)
      touchY = y
    }
    const wheel = (e: WheelEvent) => gesture(wheelStep(e.deltaY, e.deltaMode, focusRows(scope)))
    const before = panel?.style.overscrollBehaviorY
    if (mode === 'overscroll' && panel) {
      panel.addEventListener('touchstart', touchStart, { passive: true })
      panel.addEventListener('touchmove', touchMove, { passive: true })
      panel.addEventListener('wheel', wheel, { passive: true })
      // the pull past the top is ours: no page reload, no bounce of the page behind
      panel.style.overscrollBehaviorY = 'contain'
    }
    schedule()
    return () => {
      if (mode === 'overscroll' && panel) {
        panel.removeEventListener('touchstart', touchStart)
        panel.removeEventListener('touchmove', touchMove)
        panel.removeEventListener('wheel', wheel)
        panel.style.overscrollBehaviorY = before ?? ''
      }
      target.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) cancelAnimationFrame(frame)
      emit(null)
    }
  }, [mode, ...deps]) // eslint-disable-line react-hooks/exhaustive-deps
}
