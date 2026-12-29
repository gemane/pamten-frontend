import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ReportModal from './ReportModal'

vi.mock('../services/api', () => ({ createFlag: vi.fn() }))
import { createFlag } from '../services/api'
const mockCreate = vi.mocked(createFlag)

beforeEach(() => { mockCreate.mockReset() })

describe('ReportModal (render)', () => {
  it('offers node-appropriate categories and submits a flag, then thanks the user', async () => {
    mockCreate.mockResolvedValue({ data: { status: 'open' } } as never)
    const onReported = vi.fn()
    render(<ReportModal targetKind="entity" targetLabel="Acme Corp" nodeId="e1" onClose={vi.fn()} onReported={onReported} />)

    // A node target can't be reported for edge-only reasons like "wrong owner".
    expect(screen.getByRole('option', { name: 'Out of date' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Wrong owner' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ target_kind: 'entity', node_id: 'e1', category: 'not-real' }),
    )
    const thanks = await screen.findByText(/a moderator will review it/i)
    expect(onReported).toHaveBeenCalled()
    // the form is gone, and the focus was in it: it goes to the words, so they are read out
    expect(thanks.parentElement).toHaveFocus()
    await userEvent.tab()
    expect(document.activeElement).toHaveTextContent('Close')
  })

  it('says aloud that a report could not be sent', async () => {
    mockCreate.mockRejectedValue(new Error('down'))
    render(<ReportModal targetKind="entity" targetLabel="Acme" nodeId="e1" onClose={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't send the report. Please try again.")
  })

  it('offers edge-appropriate categories for an owns edge', () => {
    render(<ReportModal targetKind="owns" targetLabel="A → B" fromId="a" toId="b" onClose={vi.fn()} />)
    expect(screen.getByRole('option', { name: 'Wrong ownership %' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: "This isn't a real entity" })).toBeNull()
  })

  it('closes via the close button', async () => {
    const onClose = vi.fn()
    render(<ReportModal targetKind="entity" targetLabel="Acme" nodeId="e1" onClose={onClose} />)
    // The × button is the first control in the modal.
    await userEvent.click(screen.getAllByRole('button')[0])
    expect(onClose).toHaveBeenCalled()
  })
})
