import { useEffect } from 'react'
import { FiX, FiAlertCircle, FiCheckCircle, FiInfo } from 'react-icons/fi'
import type { IconType } from 'react-icons'

export interface ToastState {
  message: string
  type: string
  /** Stays until dismissed. For a result the reader must not miss because they
   *  looked away for four seconds — a refresh that ran for minutes, say. */
  sticky?: boolean
}

interface ToastProps {
  toast: ToastState | null
  onClose: () => void
}

const ICONS: Record<string, IconType>  = { error: FiAlertCircle, success: FiCheckCircle, info: FiInfo }
const COLORS: Record<string, string> = { error: 'var(--danger)', success: 'var(--success)', info: 'var(--accent)' }

export default function Toast({ toast, onClose }: ToastProps) {
  useEffect(() => {
    if (!toast || toast.sticky) return
    const t = setTimeout(onClose, 4000)
    return () => clearTimeout(t)
  }, [toast, onClose])

  if (!toast) return null

  const Icon  = ICONS[toast.type]  || FiInfo
  const color = COLORS[toast.type] || COLORS.info

  return (
    <div className={`toast toast--${toast.type}`} style={{ borderLeftColor: color }}
         role="status" aria-live="polite">
      <Icon className="toast__icon" style={{ color }} />
      <span className="toast__msg">{toast.message}</span>
      <button className="toast__close" onClick={onClose}><FiX /></button>
    </div>
  )
}
