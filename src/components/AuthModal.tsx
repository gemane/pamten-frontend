import { useState } from 'react'
import { FiLogIn, FiUserPlus, FiLoader, FiCheckCircle, FiMail, FiShield } from 'react-icons/fi'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../context/AuthContext'
import Modal from './Modal'
import { DoneNote, ErrorNote } from './Notes'
import { authResendVerification, authForgotPassword, authResetPassword, authVerifyEmail } from '../services/api'

type Mode = 'login' | 'register' | 'forgot' | 'reset' | 'verify' | 'mfa'

interface AuthModalProps {
  onClose: () => void
  initialMode?: Mode
  /** What the link of a mail carries, for the modes `verify` and `reset`. */
  linkToken?: string
}

// `detail` is a string for most errors but an object ({code, message}) for the
// "email not verified" 403 — normalise both to a message (+ optional code).
export function extractError(err: unknown, fallback: string): { text: string; code?: string } {
  const detail = (err as { response?: { data?: { detail?: unknown } } }).response?.data?.detail
  if (typeof detail === 'string') return { text: detail }
  if (detail && typeof detail === 'object') {
    const d = detail as { code?: string; message?: string }
    return { text: d.message || fallback, code: d.code }
  }
  return { text: fallback }
}

export default function AuthModal({ onClose, initialMode = 'login', linkToken = '' }: AuthModalProps) {
  const { t } = useTranslation()
  const { login, verifyMfa, register } = useAuth()
  const [mode,       setMode]       = useState<Mode>(initialMode)
  const [email,      setEmail]      = useState<string>('')
  const [password,   setPassword]   = useState<string>('')
  const [code,       setCode]       = useState<string>('')            // 2FA code
  const [mfaToken,   setMfaToken]   = useState<string>('')            // login-issued pending token
  const [error,      setError]      = useState<string | null>(null)
  const [info,       setInfo]       = useState<string | null>(null)   // success panel
  const [unverified, setUnverified] = useState<boolean>(false)        // show resend action
  const [loading,    setLoading]    = useState<boolean>(false)

  const switchMode = (m: Mode) => {
    setMode(m); setError(null); setInfo(null); setUnverified(false); setCode('')
  }

  const handleResend = async () => {
    setLoading(true); setError(null)
    try {
      await authResendVerification(email)
      setUnverified(false)
      setInfo(t('auth.resendSent'))
    } catch (err) {
      setError(extractError(err, t('auth.genericError')).text)
    } finally { setLoading(false) }
  }

  const signIn = async (address: string) => {
    const { mfaRequired, mfaToken: tok } = await login(address, password)
    if (mfaRequired) { setMfaToken(tok || ''); setMode('mfa') }
    else onClose()
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null); setInfo(null); setUnverified(false); setLoading(true)
    try {
      if (mode === 'login') {
        await signIn(email)
      } else if (mode === 'verify') {
        const { data } = await authVerifyEmail(linkToken, password)
        await signIn(data.email)
      } else if (mode === 'mfa') {
        await verifyMfa(mfaToken, code); onClose()
      } else if (mode === 'register') {
        const { verificationRequired } = await register(email, password)
        if (verificationRequired) setInfo(t('auth.verifyEmailSent', { email }))
        else onClose()
      } else if (mode === 'forgot') {
        await authForgotPassword(email); setInfo(t('auth.resetSent'))
      } else if (mode === 'reset') {
        await authResetPassword(linkToken, password); setInfo(t('auth.resetDone'))
      }
    } catch (err) {
      const { text, code } = extractError(err, t('auth.genericError'))
      const status = (err as { response?: { status?: number } }).response?.status
      if (code === 'email_not_verified') { setUnverified(true); setError(t('auth.unverified')) }
      else if (mode === 'verify' && status === 400) setError(t('auth.verifyFail'))
      else if (mode === 'verify' && status === 401) setError(t('auth.wrongPassword'))
      else setError(text)
    } finally { setLoading(false) }
  }

  const showTabs   = mode === 'login' || mode === 'register'
  const needsEmail = mode === 'login' || mode === 'register' || mode === 'forgot'
  const needsPw    = mode === 'login' || mode === 'register' || mode === 'reset' || mode === 'verify'
  const needsCode  = mode === 'mfa'

  const title =
    mode === 'forgot' ? t('auth.forgotTitle')
    : mode === 'reset' ? t('auth.resetTitle')
    : mode === 'verify' ? t('auth.verifyTitle')
    : mode === 'mfa'   ? t('auth.mfaTitle')
    : mode === 'login' ? t('auth.signIn') : t('auth.createAccount')

  return (
    <Modal label={title} onClose={onClose}>
      {showTabs && (
        <div className="modal__tabs">
          <button
            className={`modal__tab ${mode === 'login' ? 'modal__tab--active' : ''}`} aria-pressed={mode === 'login'}
            onClick={() => switchMode('login')}
          >
            <FiLogIn /> {t('auth.signIn')}
          </button>
          <button
            className={`modal__tab ${mode === 'register' ? 'modal__tab--active' : ''}`} aria-pressed={mode === 'register'}
            onClick={() => switchMode('register')}
          >
            <FiUserPlus /> {t('auth.register')}
          </button>
        </div>
      )}

      {!showTabs && (
        <h2 className="modal__title">
          {mode === 'mfa' && <FiShield className="heading-icon" />}
          {title}
        </h2>
      )}

      {info ? (
        <DoneNote className="modal__success">
          <FiCheckCircle className="modal__success-icon" />
          <p>{info}</p>
          <button className="modal__linkbtn" onClick={() => switchMode('login')}>
            {t('auth.backToLogin')}
          </button>
        </DoneNote>
      ) : (
        <form className="modal__form" onSubmit={handleSubmit}>
          {needsEmail && (
            <>
              <label className="modal__label" htmlFor="auth-email">{t('auth.email')}</label>
              <input
                key={mode === 'forgot' ? 'forgot' : 'sign-in'}   // a new one takes the focus (autoFocus): the button pressed is gone
                id="auth-email"
                className="modal__input"
                type="email"
                placeholder={t('auth.emailPlaceholder')}
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoFocus
              />
            </>
          )}

          {needsPw && (
            <>
              {mode === 'verify' && <p className="modal__note">{t('auth.verifyPrompt')}</p>}
              <label className="modal__label" htmlFor="auth-password">
                {mode === 'reset' ? t('auth.newPassword') : t('auth.password')}
              </label>
              <input
                id="auth-password"
                className="modal__input"
                type="password"
                placeholder={mode === 'login' || mode === 'verify' ? '••••••••' : t('auth.passwordPlaceholderRegister')}
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                autoFocus={mode === 'reset' || mode === 'verify'}
              />
            </>
          )}

          {needsCode && (
            <>
              <p className="modal__note">{t('auth.mfaPrompt')}</p>
              <label className="modal__label" htmlFor="auth-code">{t('auth.mfaCode')}</label>
              <input
                id="auth-code"
                className="modal__input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder={t('auth.mfaCodePlaceholder')}
                value={code}
                onChange={e => setCode(e.target.value)}
                required
                autoFocus
              />
            </>
          )}

          {error && <ErrorNote>{error}</ErrorNote>}

          {unverified && (
            <button type="button" className="modal__linkbtn" onClick={handleResend} disabled={loading}>
              <FiMail /> {t('auth.resend')}
            </button>
          )}

          {(mode === 'login' || mode === 'verify') && (
            <button type="button" className="modal__linkbtn modal__linkbtn--muted"
                    onClick={() => switchMode('forgot')}>
              {t('auth.forgotPassword')}
            </button>
          )}

          {mode === 'register' && (
            <p className="modal__note">{t('auth.firstAdminNote')}</p>
          )}

          <button className="modal__submit" type="submit" disabled={loading}>
            {loading
              ? <><FiLoader className="spin" /> {t('auth.working')}</>
              : mode === 'login'   ? t('auth.signIn')
              : mode === 'register'? t('auth.createAccount')
              : mode === 'forgot'  ? t('auth.forgotSubmit')
              : mode === 'verify'  ? t('auth.verifySubmit')
              : mode === 'mfa'     ? t('auth.mfaSubmit')
              : t('auth.resetSubmit')}
          </button>

          {(mode === 'forgot' || mode === 'reset' || mode === 'verify' || mode === 'mfa') && (
            <button type="button" className="modal__linkbtn modal__linkbtn--muted"
                    onClick={() => switchMode('login')}>
              {t('auth.backToLogin')}
            </button>
          )}
        </form>
      )}
    </Modal>
  )
}
