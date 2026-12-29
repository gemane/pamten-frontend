import { useState, useEffect, useCallback } from 'react'
import { FiLogIn, FiLogOut, FiUser, FiTrash2, FiChevronDown, FiFlag } from 'react-icons/fi'
import { useTranslation } from 'react-i18next'
import MfaSection from './MfaSection'
import ChangePasswordSection from './ChangePasswordSection'
import DeleteAccountSection from './DeleteAccountSection'
import ModeratorQueue from './ModeratorQueue'
import ViewTitle from './ViewTitle'
import type { ThemeMode } from '../hooks/useTheme'
import type { AuthUser } from '../types'
import { errText } from '../utils/apiError'
import { systemLanguage } from '../utils/systemLanguage'
import { getUsers, updateUserRole, deleteUser } from '../services/api'
import type { UserRecord } from '../services/api'

// 'system' follows the OS/browser setting; the rest are explicit choices.
const LANGS: { code: string; label?: string; labelKey?: string }[] = [
  { code: 'system', labelKey: 'settings.system' },
  { code: 'en', label: 'EN' },
  { code: 'de', label: 'DE' },
  { code: 'es', label: 'ES' },
]

const THEME_MODES: { mode: ThemeMode; labelKey: string }[] = [
  { mode: 'system', labelKey: 'settings.system' },
  { mode: 'light',  labelKey: 'settings.light' },
  { mode: 'dark',   labelKey: 'settings.dark' },
]

/** Every role the server knows, in its order (`PATCH /auth/users/{id}/role`). */
const ROLES: AuthUser['role'][] = ['admin', 'moderator', 'contributor', 'viewer']

interface SettingsPanelProps {
  themeMode: ThemeMode
  onSetThemeMode: (mode: ThemeMode) => void
  user: AuthUser | null
  onLogin: () => void
  onLogout: () => void
}

function UserRow({ u, currentId, onRoleChange, onDelete }: {
  u: UserRecord
  currentId: string
  onRoleChange: (id: string, role: string) => void
  onDelete: (id: string) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="user-row">
      <span className="user-row__email">{u.email}</span>
      <div className="user-row__actions">
        <div className="user-row__select-wrap">
          <select
            className="user-row__role-select" aria-label={t('settings.roleOf', { email: u.email })}
            value={u.role}
            onChange={e => onRoleChange(u.id, e.target.value)}
          >
            {ROLES.map(r => <option key={r} value={r}>{t(`settings.roles.${r}`)}</option>)}
          </select>
          <FiChevronDown className="user-row__select-icon" />
        </div>
        {u.id !== currentId && (
          <button className="user-row__delete" onClick={() => onDelete(u.id)} title={t('settings.deleteUser')}>
            <FiTrash2 />
          </button>
        )}
      </div>
    </div>
  )
}

const FEEDBACK_EMAIL = (import.meta.env.VITE_FEEDBACK_EMAIL as string | undefined) || null

export default function SettingsPanel({ themeMode, onSetThemeMode, user, onLogin, onLogout }: SettingsPanelProps) {
  const { t, i18n } = useTranslation()
  const [users,    setUsers]    = useState<UserRecord[]>([])
  const [usersErr, setUsersErr] = useState<string | null>(null)
  // The saved language PREFERENCE ('system' or a code) — distinct from the resolved
  // i18n.language, so "System" stays highlighted even though the UI shows e.g. German.
  const [langPref, setLangPref] = useState<string>(() => localStorage.getItem('lang') || 'system')
  const [showQueue, setShowQueue] = useState<boolean>(false)
  // Derived here rather than passed down: `user` is already a prop, and NodeFlags
  // decides the same way, so the two gates cannot drift.
  const canModerate = user?.role === 'moderator' || user?.role === 'admin'

  const applyLang = (code: string) => {
    setLangPref(code)
    localStorage.setItem('lang', code)
    i18n.changeLanguage(code === 'system' ? systemLanguage() : code)
  }

  const loadUsers = useCallback(() => {
    if (user?.role !== 'admin') return
    getUsers()
      .then(({ data }) => { setUsers(data); setUsersErr(null) })
      .catch(() => setUsersErr(t('settings.usersLoadError')))
  }, [user?.role, t])

  useEffect(() => { loadUsers() }, [loadUsers])

  const handleRoleChange = async (id: string, role: string) => {
    try {
      await updateUserRole(id, role)
      setUsers(prev => prev.map(u => u.id === id ? { ...u, role } : u))
      setUsersErr(null)
    } catch {
      setUsersErr(t('settings.roleUpdateError'))
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteUser(id)
      setUsers(prev => prev.filter(u => u.id !== id))
      setUsersErr(null)
    } catch (err) {
      setUsersErr(errText(err, t('settings.deleteUserError')))
    }
  }

  return (
    <div className="settings-panel">
      <ViewTitle>{t('settings.title')}</ViewTitle>
      {/* ── Moderation (moderators and admins) — first on purpose: the queue is
            the reason a moderator opens this page, so it must not sit below
            the language switcher. */}
      {canModerate && (
        <div className="settings-group">
          <h2 className="settings-group__label">{t('settings.groups.moderation')}</h2>
          <div className="settings-section">
            <h3 className="settings-section__title">{t('modQueue.title')}</h3>
            <button className="scraper-dup-link" onClick={() => setShowQueue(true)}>
              <FiFlag /> {t('modQueue.open')}
            </button>
          </div>
        </div>
      )}

      {/* ── Appearance ───────────────────────────────────────────────────────── */}
      <div className="settings-group">
        <h2 className="settings-group__label">{t('settings.groups.appearance')}</h2>
      <div className="settings-section">
        <h3 className="settings-section__title">{t('settings.language')}</h3>
        <div className="lang-switcher">
          {LANGS.map(l => (
            <button
              key={l.code}
              className={`lang-btn ${langPref === l.code ? 'lang-btn--active' : ''}`} aria-pressed={langPref === l.code}
              onClick={() => applyLang(l.code)}
            >
              {l.label ?? t(l.labelKey!)}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-section">
        <h3 className="settings-section__title">{t('settings.theme')}</h3>
        <div className="lang-switcher">
          {THEME_MODES.map(m => (
            <button
              key={m.mode}
              className={`lang-btn ${themeMode === m.mode ? 'lang-btn--active' : ''}`} aria-pressed={themeMode === m.mode}
              onClick={() => onSetThemeMode(m.mode)}
            >
              {t(m.labelKey)}
            </button>
          ))}
        </div>
      </div>
      </div>

      {/* ── Account: who you are, and its keys ───────────────────────────────── */}
      <div className="settings-group">
        <h2 className="settings-group__label">{t('settings.groups.account')}</h2>
      <div className="settings-section">
        <h3 className="settings-section__title">{t('settings.account')}</h3>
        {user ? (
          <div className="settings-account">
            <div className="settings-account__info">
              <FiUser />
              <span className="settings-account__email">{user.email}</span>
              <span className={`user-badge__role user-badge__role--${user.role}`}>{t(`settings.roles.${user.role}`)}</span>
            </div>
            <button className="settings-logout-btn" onClick={onLogout}>
              <FiLogOut /> {t('nav.logout')}
            </button>
          </div>
        ) : (
          <button className="login-btn" onClick={onLogin}>
            <FiLogIn /> {t('nav.login')}
          </button>
        )}
      </div>

        {user && <ChangePasswordSection />}
        {user && <MfaSection />}
      </div>

      {/* ── Feedback & legal ─────────────────────────────────────────────────── */}
      <div className="settings-group">
        <h2 className="settings-group__label">{t('settings.groups.feedbackLegal')}</h2>
        {/* Build-time address (VITE_FEEDBACK_EMAIL) so no personal address
            lives in the repo; without one the section says nothing rather
            than offering a dead mailto. */}
        {FEEDBACK_EMAIL && (
          <div className="settings-section">
            <h3 className="settings-section__title">{t('settings.feedback.title')}</h3>
            <p className="help-feedback-text">{t('settings.feedback.text')}</p>
            <a className="help-feedback-btn"
               href={`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Owlgraph feedback')}`}>
              ✉ {t('settings.feedback.button')}
            </a>
          </div>
        )}
        <LegalSection />
        {/* Which build this is — the first thing to ask in any bug report. */}
        <p className="settings-version">{t('settings.version', { version: __APP_VERSION__ })}</p>
      </div>

      {/* ── Administration (admins only) ─────────────────────────────────────── */}
      {user?.role === 'admin' && (
        <div className="settings-group">
          <h2 className="settings-group__label">{t('settings.groups.admin')}</h2>
        <div className="settings-section">
          <h3 className="settings-section__title">{t('settings.users')}</h3>
          {usersErr && <p className="settings-error" role="alert">{usersErr}</p>}
          <div className="user-list">
            {users.map(u => (
              <UserRow
                key={u.id}
                u={u}
                currentId={user.id}
                onRoleChange={handleRoleChange}
                onDelete={handleDelete}
              />
            ))}
          </div>
        </div>
      </div>
      )}

      {/* Last, deliberately: destructive and irreversible. */}
      {user && <DeleteAccountSection onDeleted={onLogout} />}

      {showQueue && <ModeratorQueue onClose={() => setShowQueue(false)} />}
    </div>
  )
}

/**
 * Links to the standalone legal pages.
 *
 * They are plain HTML under /legal/, not app views: an app-store reviewer, a
 * regulator or a text browser has to be able to read them without the SPA
 * booting, and the URLs given to the stores must not depend on our navigation.
 *
 * This lives in Settings rather than a footer or its own nav icon because
 * Settings is the one tab that is always present, signed in or out, on desktop
 * and mobile alike — so §5 ECG's "easily and directly accessible" is met in two
 * clicks from anywhere, without spending a pixel of graph space.
 */
function LegalSection() {
  const { t, i18n } = useTranslation()
  // Only German has its own translations; everything else reads the English set.
  const suffix = i18n.language?.toLowerCase().startsWith('de') ? '.de' : ''
  const page = (name: string) => `/legal/${name}${suffix}.html`

  return (
    <div className="settings-section">
      <h3 className="settings-section__title">{t('settings.legal')}</h3>
      <div className="settings-legal">
        <a href={page('privacy')} target="_blank" rel="noreferrer">{t('settings.legalPrivacy')}</a>
        <a href={page('imprint')} target="_blank" rel="noreferrer">{t('settings.legalImprint')}</a>
        <a href={page('terms')} target="_blank" rel="noreferrer">{t('settings.legalTerms')}</a>
        <a href={page('data-sources')} target="_blank" rel="noreferrer">{t('settings.legalSources')}</a>
      </div>
    </div>
  )
}
