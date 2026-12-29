import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '../i18n'
import SettingsPanel from './SettingsPanel'
import type { AuthUser } from '../types'

vi.mock('../services/api', () => ({
  getUsers: vi.fn().mockResolvedValue({ data: [] }),
  updateUserRole: vi.fn(),
  deleteUser: vi.fn(),
}))
import { deleteUser, getUsers, updateUserRole } from '../services/api'
vi.mock('./MfaSection', () => ({ default: () => null }))
vi.mock('./ModeratorQueue', () => ({
  default: ({ relatedTo }: { relatedTo?: string }) =>
    <div data-testid="queue" data-related-to={relatedTo ?? ''} />,
}))

const verifiedUser: AuthUser = { id: 'u1', email: 'me@example.com', role: 'viewer', email_verified: true } as AuthUser
const as = (role: string) => ({ ...verifiedUser, role } as AuthUser)
const queueButton = () => screen.queryByRole('button', { name: /Open the queue/i })

beforeEach(() => localStorage.clear())
afterEach(() => { localStorage.clear(); i18n.changeLanguage('en') })

function renderPanel(overrides: Partial<React.ComponentProps<typeof SettingsPanel>> = {}) {
  const props = {
    themeMode: 'system' as const, onSetThemeMode: vi.fn(),
    user: null, onLogin: vi.fn(), onLogout: vi.fn(), ...overrides,
  }
  return { props, ...render(<SettingsPanel {...props} />) }
}

describe('SettingsPanel (render)', () => {
  it('defaults the language to System and highlights the chosen one on click', async () => {
    renderPanel()
    // Both the language and the theme rows have a "System" button — the language one is first.
    expect(screen.getAllByRole('button', { name: 'System' })[0]).toHaveClass('lang-btn--active')

    await userEvent.click(screen.getByRole('button', { name: 'DE' }))
    expect(screen.getByRole('button', { name: 'DE' })).toHaveClass('lang-btn--active')
    expect(localStorage.getItem('lang')).toBe('de')
  })

  it('calls onSetThemeMode when a theme is picked', async () => {
    const { props } = renderPanel({ themeMode: 'light' })
    // The active theme reflects the prop.
    expect(screen.getByRole('button', { name: 'Light' })).toHaveClass('lang-btn--active')
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(props.onSetThemeMode).toHaveBeenCalledWith('dark')
  })

  it('shows the build version, the one the build was made from', async () => {
    renderPanel()
    // __APP_VERSION__ is injected by vite from scripts/app-version.mjs; in tests
    // that is a development version (no release tag)
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+/)
    expect(await screen.findByText(`Version ${__APP_VERSION__}`)).toBeInTheDocument()
  })

  it('shows a login button when signed out', async () => {
    const { props } = renderPanel({ user: null })
    const login = screen.getByRole('button', { name: /Login/ })
    await userEvent.click(login)
    expect(props.onLogin).toHaveBeenCalledTimes(1)
  })

  it('shows the account + logout when signed in', async () => {
    const { props } = renderPanel({ user: verifiedUser })
    expect(screen.getByText('me@example.com')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Logout/ }))
    expect(props.onLogout).toHaveBeenCalledTimes(1)
  })
})

/**
 * The full moderation queue lives here, because the button under a company's
 * name only appears when that company has something waiting. Unlike that one,
 * this shows whether or not anything is queued — Settings is where you go
 * looking, so an empty queue should say so rather than vanish.
 */
describe('the moderation queue section', () => {
  it('is offered to a moderator', () => {
    renderPanel({ user: as('moderator') })
    expect(queueButton()).toBeInTheDocument()
  })

  it('is offered to an admin', () => {
    renderPanel({ user: as('admin') })
    expect(queueButton()).toBeInTheDocument()
  })

  it('is NOT offered to an ordinary user', () => {
    renderPanel({ user: verifiedUser })
    expect(screen.getByText('me@example.com')).toBeInTheDocument()   // panel did render
    expect(queueButton()).toBeNull()
  })

  it('is NOT offered to a logged-out visitor', () => {
    renderPanel({ user: null })
    expect(queueButton()).toBeNull()
  })

  it('opens the queue in a modal, unscoped — every company, not one', async () => {
    renderPanel({ user: as('moderator') })
    expect(screen.queryByTestId('queue')).toBeNull()
    await userEvent.click(queueButton()!)
    expect(screen.getByTestId('queue')).toHaveAttribute('data-related-to', '')
  })
})


describe('Feedback & legal', () => {
  it('the glossary no longer lives here — it moved to the Data page', () => {
    renderPanel({ user: null })
    expect(screen.queryByText('Help — what the marks mean')).toBeNull()
    expect(document.querySelector('.help-glossary')).toBeNull()
  })

  it('the legal links sit inside the Feedback & legal group', () => {
    renderPanel({ user: null })
    const group = document.querySelector('.settings-legal')!.closest('.settings-group')!
    expect(group.querySelector('.settings-group__label')!.textContent).toBe('Feedback & legal')
  })

  it('the feedback button is a mailto built from the env address', () => {
    // vitest loads .env, whose reserved-domain example address feeds the test —
    // the REAL address lives only in the Render build env, not in git.
    renderPanel({ user: null })
    const a = screen.getByText(/Send feedback/).closest('a')!
    expect(a.getAttribute('href')).toContain('mailto:feedback@example.com')
    expect(a.getAttribute('href')).toContain('subject=Owlgraph%20feedback')
    expect(a.getAttribute('href')).not.toContain('gmail')
  })
})


describe('page organisation', () => {
  it('reads as five labelled groups, in order, for an admin — moderation first', () => {
    renderPanel({ user: as('admin') })
    const labels = [...document.querySelectorAll('.settings-group__label')].map(e => e.textContent)
    expect(labels).toEqual(['Moderation', 'Appearance', 'Account', 'Feedback & legal', 'Administration'])
  })

  it('a moderator gets the queue on top, and no Administration group', () => {
    renderPanel({ user: as('moderator') })
    const labels = [...document.querySelectorAll('.settings-group__label')].map(e => e.textContent)
    expect(labels).toEqual(['Moderation', 'Appearance', 'Account', 'Feedback & legal'])
    // the queue button precedes everything else on the page
    const btn = queueButton()!
    const lang = screen.getByRole('button', { name: 'DE' })
    expect(btn.compareDocumentPosition(lang) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('hides the Administration group from ordinary users', () => {
    renderPanel({ user: verifiedUser })
    const labels = [...document.querySelectorAll('.settings-group__label')].map(e => e.textContent)
    expect(labels).toEqual(['Appearance', 'Account', 'Feedback & legal'])
  })

  it('delete account stays last, after administration and the legal links', () => {
    renderPanel({ user: as('admin') })
    const del = screen.getAllByText(/Delete account/i)[0]
    const adminLabel = [...document.querySelectorAll('.settings-group__label')].pop()!
    expect(adminLabel.compareDocumentPosition(del) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Legal used to dangle after the delete button; now it is grouped above it.
    const legal = document.querySelector('.settings-legal')!
    expect(legal.compareDocumentPosition(del) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('the user list', () => {
  // By the type, so a role added there does not compile until it is offered here.
  const NAMES: Record<AuthUser['role'], string> = {
    admin: 'Admin', moderator: 'Moderator', contributor: 'Contributor', viewer: 'Viewer',
  }

  it('offers every role there is, and shows a moderator as one', async () => {
    // It knew three of the four: nobody could be made a moderator, and who was
    // one stood there as "admin" (backend findings item 450).
    vi.mocked(getUsers).mockResolvedValueOnce({ data: [{ id: 'u2', email: 'mod@example.com', role: 'moderator' }] } as never)
    vi.mocked(updateUserRole).mockResolvedValue({ data: { message: 'ok' } } as never)
    renderPanel({ user: as('admin') })
    const select = await screen.findByRole('combobox', { name: 'Role of mod@example.com' })
    const offered = within(select).getAllByRole('option') as HTMLOptionElement[]
    expect(Object.fromEntries(offered.map(o => [o.value, o.textContent]))).toEqual(NAMES)
    expect(select).toHaveDisplayValue('Moderator')
    await userEvent.selectOptions(select, 'Contributor')
    expect(updateUserRole).toHaveBeenCalledWith('u2', 'contributor')
  })

  it('says why an account cannot be deleted, and keeps it in the list', async () => {
    // The bootstrap account is refused: the server creates it again when it starts.
    vi.mocked(getUsers).mockResolvedValueOnce({ data: [{ id: 'u2', email: 'boss@example.com', role: 'admin' }] } as never)
    vi.mocked(deleteUser).mockRejectedValueOnce({ response: { status: 400, data: { detail: 'Unset ADMIN_EMAIL first, then delete it.' } } })
      .mockRejectedValueOnce(new Error('down'))
    renderPanel({ user: as('admin') })
    const button = await screen.findByRole('button', { name: 'Delete user' })
    await userEvent.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unset ADMIN_EMAIL first')
    await userEvent.click(button)
    expect(await screen.findByText('Could not delete user.')).toBeInTheDocument()      // no answer: the app's own words
    expect(screen.getByText('boss@example.com')).toBeInTheDocument()
  })

  it('names them in the reader\'s language', async () => {
    vi.mocked(getUsers).mockResolvedValue({ data: [{ id: 'u2', email: 'mod@example.com', role: 'viewer' }] } as never)
    await i18n.changeLanguage('de')
    renderPanel({ user: as('moderator') })
    expect(document.querySelector('.user-badge__role')).toHaveTextContent('Moderation')
    cleanup()
    renderPanel({ user: as('admin') })
    expect(await screen.findByRole('option', { name: 'Nur lesen' })).toBeInTheDocument()
  })
})
