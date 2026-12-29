import { useEffect, useRef, type ReactNode } from 'react'
import { FiAlertCircle } from 'react-icons/fi'

/** What went wrong, where it went wrong. A screen reader reads it out as it appears:
 *  without the role, who cannot see it presses the button again and hears nothing. */
export function ErrorNote({ className = 'modal__error', children }: { className?: string; children: ReactNode }) {
  return <div className={className} role="alert"><FiAlertCircle aria-hidden="true" /> {children}</div>
}

/** What was done, in place of the form that did it. The focus was in that form and went
 *  with it; it goes here, so the words are read out and the next Tab goes on from them. */
export function DoneNote({ className, children }: { className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [])
  return <div ref={box} className={className} tabIndex={-1}>{children}</div>
}
