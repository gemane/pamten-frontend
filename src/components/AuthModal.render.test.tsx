import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AuthModal from './AuthModal'

const login = vi.fn()
const register = vi.fn()
const verifyMfa = vi.fn()
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ login, register, verifyMfa }) }))
vi.mock('../services/api', () => ({
  authResendVerification: vi.fn(),
  authForgotPassword: vi.fn(),
  authResetPassword: vi.fn(),
  authVerifyEmail: vi.fn(),
}))
import { authResetPassword, authVerifyEmail } from '../services/api'

const email = () => document.querySelector('input[type="email"]') as HTMLInputElement
const password = () => document.querySelector('input[type="password"]') as HTMLInputElement
const submit = () => document.querySelector('button[type="submit"]') as HTMLButtonElement

beforeEach(() => {
  login.mockReset(); register.mockReset(); verifyMfa.mockReset()
})

describe('AuthModal (render)', () => {
  it('submits login credentials and closes on success (no MFA)', async () => {
    login.mockResolvedValue({ mfaRequired: false })
    const onClose = vi.fn()
    render(<AuthModal onClose={onClose} />)

    await userEvent.type(email(), 'me@example.com')
    await userEvent.type(password(), 'hunter2')
    await userEvent.click(submit())

    await waitFor(() => expect(login).toHaveBeenCalledWith('me@example.com', 'hunter2'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('switches to the register tab', async () => {
    render(<AuthModal onClose={vi.fn()} />)
    expect(submit()).toHaveTextContent('Sign in')

    await userEvent.click(screen.getByRole('button', { name: /Register/ }))
    expect(submit()).toHaveTextContent('Create account')
  })

  it('shows the verify-email panel after a registration that needs verification', async () => {
    register.mockResolvedValue({ verificationRequired: true })
    render(<AuthModal onClose={vi.fn()} initialMode="register" />)

    await userEvent.type(email(), 'new@example.com')
    await userEvent.type(password(), 'longenoughpw')
    await userEvent.click(submit())

    const note = await screen.findByText(/verification link to new@example.com/i)
    expect(note.parentElement).toHaveFocus()          // the form went, and the focus with it
    expect(register).toHaveBeenCalledWith('new@example.com', 'longenoughpw')
  })
})

describe('the link of a mail', () => {
  const refuse = (status: number, detail: string) => Object.assign(new Error('refused'), { response: { status, data: { detail } } })
  const confirm = async (typed = 'longenoughpw') => {
    const onClose = vi.fn()
    render(<AuthModal onClose={onClose} initialMode="verify" linkToken="from-the-mail" />)
    expect(email()).toBeNull()
    expect(password()).toHaveFocus()
    await userEvent.type(password(), typed)
    expect(authVerifyEmail).not.toHaveBeenCalled()    // not by opening the link alone
    await userEvent.click(submit())
    return onClose
  }

  beforeEach(() => {
    vi.mocked(authVerifyEmail).mockReset().mockResolvedValue({ data: { message: '', email: 'new@example.com' } } as never)
    vi.mocked(authResetPassword).mockReset().mockResolvedValue({ data: { message: '' } } as never)
    login.mockResolvedValue({ mfaRequired: false })
  })

  it('confirms the address together with the password, and signs in with it', async () => {
    const onClose = await confirm()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(authVerifyEmail).toHaveBeenCalledWith('from-the-mail', 'longenoughpw')
    expect(login).toHaveBeenCalledWith('new@example.com', 'longenoughpw')
  })

  it('goes on to the code when the account has a second factor', async () => {
    login.mockResolvedValue({ mfaRequired: true, mfaToken: 'pending' })
    const onClose = await confirm()
    await userEvent.type(await screen.findByLabelText('Authentication code'), '123456')
    await userEvent.click(submit())
    await waitFor(() => expect(verifyMfa).toHaveBeenCalledWith('pending', '123456'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each([
    [401, 'Password is incorrect', 'That is not the password of this account.'],
    [400, 'Link has expired', 'That verification link is invalid or has expired. Sign in to have a new one sent.'],
    [429, 'Too many attempts. Try again in 15 minutes.', 'Too many attempts. Try again in 15 minutes.'],
  ])('says what is wrong (%i) and signs nobody in', async (status, detail, said) => {
    vi.mocked(authVerifyEmail).mockRejectedValue(refuse(status, detail))
    const onClose = await confirm()
    expect(await screen.findByRole('alert')).toHaveTextContent(said)
    expect(login).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('leads to a new password whoever does not know it', async () => {
    render(<AuthModal onClose={vi.fn()} initialMode="verify" linkToken="from-the-mail" />)
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(email()).toHaveFocus()
    expect(submit()).toHaveTextContent('Send reset link')
  })

  it('sets a new password', async () => {
    render(<AuthModal onClose={vi.fn()} initialMode="reset" linkToken="from-the-mail" />)
    await userEvent.type(password(), 'longenoughpw')
    await userEvent.click(submit())
    expect(await screen.findByText('Password updated. You can now sign in.')).toBeInTheDocument()
    expect(authResetPassword).toHaveBeenCalledWith('from-the-mail', 'longenoughpw')
  })
})
