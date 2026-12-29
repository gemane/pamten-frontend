/**
 * What lies over the page (Modal, and hooks/useLayer beneath it): who has the focus, what
 * can be used, what Escape closes. jsdom does not know `inert`, so the attribute is what
 * is checked; that a browser keeps the Tab key inside by it was seen in Chromium
 * (backend findings item 434).
 */
import { StrictMode, useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Modal from './Modal'
import Toast from './Toast'
import UpdateGate from './UpdateGate'

const REQUIRED = { kind: 'required', storeUrl: 'https://play.example.com/x', message: null } as const

/** A page with a dialog that opens another one. */
function Page({ onPageClick, required = false }: { onPageClick?: () => void; required?: boolean }) {
  const [open, setOpen] = useState(0), [row, setRow] = useState(true)
  return (
    <div onClick={onPageClick}>
      <button onClick={() => setOpen(1)}>open</button>
      {open > 0 && (
        <Modal label="The first" onClose={() => setOpen(0)}>
          <h2>The first</h2>
          {row && <button onClick={() => setOpen(2)}>more</button>}
        </Modal>
      )}
      {open > 1 && (
        <Modal label="The second" onClose={() => setOpen(1)} className="modal--wide">
          <input aria-label="a field" autoFocus />
          <button onClick={() => { setRow(false); setOpen(1) }}>remove the row</button>
        </Modal>
      )}
      {required && <UpdateGate state={REQUIRED} />}
    </div>
  )
}
function start(page = <Page />) {
  const root = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
  return { root, ...render(<StrictMode>{page}</StrictMode>, { container: root }) }     // as main.tsx does
}
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const dialog = (name: string) => screen.getByRole('dialog', { name })

describe('a dialog', () => {
  it('has a name, the focus, and an X with a name; the page behind it is out of reach', async () => {
    const { root } = start()
    await press('open')
    expect(dialog('The first')).toHaveAttribute('aria-modal', 'true')
    expect(dialog('The first')).toHaveFocus()
    expect(root).toHaveAttribute('inert')
    expect(root).not.toContainElement(dialog('The first'))
    await userEvent.keyboard('a{Enter}{Tab}')
    expect(dialog('The first')).toBeInTheDocument()   // Escape is the one key that closes it
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await press('open')
    await press('Close')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(root).not.toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: 'open' })).toHaveFocus()
  })

  it('over a dialog: the field that asks for the focus has it, and Escape closes the topmost only', async () => {
    const { root } = start()
    await press('open')
    await press('more')
    expect(screen.getByLabelText('a field')).toHaveFocus()
    expect(dialog('The second')).toHaveClass('modal', 'modal--wide')
    expect(dialog('The second')).not.toHaveAttribute('inert')
    expect(dialog('The first')).toHaveAttribute('inert')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'The second' })).toBeNull()
    expect(dialog('The first')).not.toHaveAttribute('inert')
    expect(root).toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: 'more' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(root).not.toHaveAttribute('inert')
  })

  it('keeps the focus when the button it came from is gone', async () => {
    start()
    await press('open')
    await press('more')
    await press('remove the row')
    expect(dialog('The first')).toHaveFocus()
  })

  it('closes on a press beside it, not on one inside, and the page behind hears of neither', async () => {
    const onPageClick = vi.fn()
    start(<Page onPageClick={onPageClick} />)
    await press('open')
    onPageClick.mockClear()
    await userEvent.click(screen.getByRole('heading', { name: 'The first' }))
    expect(dialog('The first')).toBeInTheDocument()
    await userEvent.click(dialog('The first').parentElement!)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onPageClick).not.toHaveBeenCalled()        // React would tell the component it was opened from
  })

  it('stays open when a press that began inside it ends beside it', async () => {
    // Marking the words of a note with the mouse and going too far: the browser reports the
    // click on what holds both, the veil, and the note was gone (backend findings item 435).
    start()
    await press('open')
    const veil = dialog('The first').parentElement!
    fireEvent.mouseDown(screen.getByRole('heading', { name: 'The first' }))
    fireEvent.mouseUp(veil)
    fireEvent.click(veil)
    expect(dialog('The first')).toBeInTheDocument()
    await userEvent.click(veil)                       // … and the next press beside it closes it as before
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('leaves nothing behind that listens to the keys', async () => {
    const add = vi.spyOn(document, 'addEventListener'), remove = vi.spyOn(document, 'removeEventListener')
    const keys = (spy: typeof add | typeof remove) => spy.mock.calls.filter(([type]) => type === 'keydown').map(([, f]) => f)
    start()
    await press('open')
    await press('Close')
    expect(keys(add).length).toBeGreaterThan(0)
    expect(keys(remove)).toEqual(keys(add))
    add.mockRestore(); remove.mockRestore()
  })

  it('an Escape that belongs to the words being typed does not close it', async () => {
    start()
    await press('open')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape', isComposing: true })
    expect(dialog('The first')).toBeInTheDocument()
  })
})

describe('what stays usable over a dialog', () => {
  it('a message: it comes with the sign-in dialog when an address was verified', async () => {
    const onClose = vi.fn()
    const { root } = start(<><Page /><Toast toast={{ message: 'Verified', type: 'success', sticky: true }} onClose={onClose} /></>)
    await press('open')
    expect(root).toHaveAttribute('inert')
    expect(root).not.toContainElement(screen.getByRole('status'))
    expect(screen.getByRole('status').closest('[inert]')).toBeNull()
  })

  it('the offer of a newer app', () => {
    const { root } = start(<UpdateGate state={{ kind: 'available', storeUrl: null, message: null, latest: '2.0.0' }} />)
    expect(root).not.toContainElement(screen.getByRole('status'))
  })

  it('"update required" lies over everything, and nothing leads past it', async () => {
    const { root, rerender } = start()
    await press('open')
    rerender(<StrictMode><Page required /></StrictMode>)
    const notice = screen.getByRole('alertdialog', { name: 'Update required' })
    expect(notice).toHaveFocus()
    expect(root).toHaveAttribute('inert')
    expect(dialog('The first')).toHaveAttribute('inert')
    await userEvent.keyboard('{Escape}')
    expect(notice).toBeInTheDocument()
    expect(dialog('The first')).toBeInTheDocument()   // Escape did not reach past the notice either
    fireEvent.click(screen.getByText('more'))         // … and what opens now, opens beneath it
    expect(dialog('The second')).toHaveAttribute('inert')
    expect(notice).not.toHaveAttribute('inert')
    await waitFor(() => expect(notice).toHaveFocus())
  })
})
