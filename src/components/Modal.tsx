import { useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { FiX } from 'react-icons/fi'
import { useLayer } from '../hooks/useLayer'

/**
 * A dialog over the page, the one way to make one: it says that it is one and what it is
 * called, its X has a name, and it keeps the focus (hooks/useLayer). A press beside it
 * closes it, not one that began inside: whoever marks the words of a field with the mouse
 * and lets go beside the dialog lost them. The field to start with takes `autoFocus`.
 */
export default function Modal({ label, onClose, className = '', children }: {
  /** Its name for a screen reader: the title it shows. */
  label: string
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const box = useLayer<HTMLDivElement>(onClose)
  const beganBeside = useRef(false)
  return createPortal(
    // React hands a press in here on to the components the dialog was opened from: not theirs
    <div className="modal-overlay" onMouseDown={e => { beganBeside.current = e.target === e.currentTarget }}
         onClick={e => { e.stopPropagation(); if (beganBeside.current && e.target === e.currentTarget) onClose() }}>
      <div ref={box} className={`modal ${className}`.trim()} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        <button type="button" className="modal__close" onClick={onClose} aria-label={t('nav.close')}><FiX /></button>
        {children}
      </div>
    </div>,
    document.body,
  )
}
