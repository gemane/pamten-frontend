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

  it('says so when setting it up fails, instead of nothing', async () => {
    vi.mocked(authMfaSetup).mockReset().mockRejectedValue(new Error('down'))
    render(<MfaSection />)
    await userEvent.click(await screen.findByRole('button', { name: /enable two-factor/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
  })
})
