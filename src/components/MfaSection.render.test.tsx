import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MfaSection from './MfaSection'

vi.mock('../services/api', () => ({
  authMfaStatus: vi.fn(), authMfaSetup: vi.fn(), authMfaEnable: vi.fn(), authMfaDisable: vi.fn(),
}))
import { authMfaSetup, authMfaStatus } from '../services/api'

const status = (on: boolean) => ({ data: { mfa_enabled: on } }) as never
beforeEach(() => { vi.mocked(authMfaStatus).mockReset().mockResolvedValue(status(false)) })

describe('whether two-factor is on', () => {
  it('is not said to be off when nobody answered', async () => {
    // Who has it on read an offer to enable it (backend findings item 448).
    vi.mocked(authMfaStatus).mockReset().mockRejectedValueOnce(new Error('down')).mockResolvedValue(status(true))
    render(<MfaSection />)
    expect(await screen.findByRole('alert')).toHaveTextContent('This could not be loaded.')
    expect(screen.queryByRole('button', { name: /enable two-factor/i })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Two-factor is on')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

})

describe('setting two-factor up', () => {
  const start = async () => {
    render(<MfaSection />)
    await userEvent.click(await screen.findByRole('button', { name: /enable two-factor/i }))
    expect(authMfaSetup).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Confirm with your password'), 'longenoughpw')
  }
  beforeEach(() => {
    vi.mocked(authMfaSetup).mockReset().mockResolvedValue({ data: { secret: 'JBSWY3DPEHPK3PXP', otpauth_uri: 'otpauth://totp/x' } } as never)
  })

  it('asks for the password before it shows the code to scan', async () => {
    await start()
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
    expect(authMfaSetup).toHaveBeenCalledWith('longenoughpw')
    expect(screen.queryByLabelText('Confirm with your password')).toBeNull()
  })

  it.each([
    [{ response: { data: { detail: 'Password is incorrect' } } }, 'Password is incorrect'],
    [new Error('down'), 'Something went wrong. Try again.'],
  ])('says so when it fails, instead of nothing', async (failure, said) => {
    vi.mocked(authMfaSetup).mockRejectedValue(failure)
    await start()
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(said)
    expect(screen.getByLabelText('Confirm with your password')).toHaveValue('longenoughpw')
  })

  it('forgets the password when it is broken off', async () => {
    await start()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(await screen.findByRole('button', { name: /enable two-factor/i }))
    expect(screen.getByLabelText('Confirm with your password')).toHaveValue('')
  })
})
