/**
 * What is open over or on the page, and the way out of it: a dialog, a picture opened big, a
 * menu, the filters. Escape takes that way, and Android's back gesture (useAndroidBackButton):
 * out of the one opened last, and of no other.
 */
export interface Opened {
  /** What lies over the whole page says so: nothing beneath it can be used (hooks/useLayer). */
  box?: HTMLElement
  /** Without one there is no way out ("update required"), and nothing gets on top of it. */
  leave?: () => void
}

/** What is open now, the topmost at the end. */
export const opened: Opened[] = []

/** Leaves what is on top. 'locked': it cannot be left; null: nothing is open. */
export function leaveLast(): 'left' | 'locked' | null {
  const last = opened.at(-1)
  if (!last) return null
  last.leave?.()
  return last.leave ? 'left' : 'locked'
}

const onKey = (e: KeyboardEvent) => {
  // isComposing: this Escape belongs to the words being typed (Japanese, Chinese)
  if (e.key === 'Escape' && !e.isComposing) leaveLast()
}

/** Puts it on top, and returns what takes it away again. */
export function enter(it: Opened): () => void {
  const locked = opened.findIndex(o => !o.leave)
  opened.splice(locked < 0 ? opened.length : locked, 0, it)
  document.addEventListener('keydown', onKey)   // the same one again is still one
  return () => {
    opened.splice(opened.indexOf(it), 1)
    if (!opened.length) document.removeEventListener('keydown', onKey)
  }
}
