/**
 * The Android back gesture.
 *
 * Capacitor's native bridge contains no back handling whatsoever — no
 * onBackPressed, no OnBackInvokedCallback, no KEYCODE_BACK — so without a
 * listener on the web side one back press closes the app from anywhere in it.
 * That is what these tests pin, since jsdom cannot press a hardware button:
 * that the listener is registered on device, that it closes what is open before it
 * turns the page beneath, that it walks history when there is history, that it exits
 * only when there is not, and that it stays out of the way in a browser.
 */
import { useState, type ReactElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const isNativePlatform = vi.fn()
const addListener = vi.fn()
const exitApp = vi.fn()
const remove = vi.fn()

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => isNativePlatform() } }))
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (...args: unknown[]) => addListener(...args),
    exitApp: () => exitApp(),
  },
}))

vi.mock('../services/api', () => ({ search: vi.fn(), getHistory: vi.fn(async () => ({ data: [] })) }))

import { search } from '../services/api'
import ActionMenu from '../components/ActionMenu'
import GraphFilters from '../components/GraphFilters'
import GraphLegend from '../components/GraphLegend'
import { DEFAULT_STAKE } from '../components/GraphStakeFilter'
import ImageZoom from '../components/ImageZoom'
import Modal from '../components/Modal'
import SearchBar from '../components/SearchBar'
import UpdateGate from '../components/UpdateGate'
import { useAndroidBackButton } from './useAndroidBackButton'

/** The handler the hook registered, so a back press can be simulated. */
const press = (canGoBack: boolean) => {
  const handler = addListener.mock.calls[0][1] as (e: { canGoBack: boolean }) => void
  act(() => handler({ canGoBack }))
}

beforeEach(() => {
  vi.clearAllMocks()
  addListener.mockResolvedValue({ remove })
  isNativePlatform.mockReturnValue(true)
  vi.spyOn(window.history, 'back').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('useAndroidBackButton', () => {
  it('registers a back handler on a device', () => {
    renderHook(() => useAndroidBackButton())
    expect(addListener).toHaveBeenCalledWith('backButton', expect.any(Function))
  })

  it('does nothing in a browser, where the real Back button already works', () => {
    isNativePlatform.mockReturnValue(false)
    renderHook(() => useAndroidBackButton())
    expect(addListener).not.toHaveBeenCalled()
  })

  it('walks history back when there is somewhere to go', () => {
    renderHook(() => useAndroidBackButton())
    press(true)
    expect(window.history.back).toHaveBeenCalled()
    expect(exitApp).not.toHaveBeenCalled()
  })

  it('exits only from the first screen', () => {
    // The Android convention, and the reason canGoBack is consulted rather than
    // always exiting — which is today's bug — or never exiting, which traps you.
    renderHook(() => useAndroidBackButton())
    press(false)
    expect(exitApp).toHaveBeenCalled()
    expect(window.history.back).not.toHaveBeenCalled()
  })

  it('removes the listener on unmount', async () => {
    const { unmount } = renderHook(() => useAndroidBackButton())
    await Promise.resolve()
    unmount()
    expect(remove).toHaveBeenCalled()
  })

  it('removes a listener that resolved after unmount', async () => {
    // addListener is async: unmounting before it resolves would otherwise leak a
    // handler that outlives the component and keeps handling back presses.
    let resolve!: (v: { remove: () => void }) => void
    addListener.mockReturnValue(new Promise(r => { resolve = r }))

    const { unmount } = renderHook(() => useAndroidBackButton())
    unmount()
    resolve({ remove })
    await Promise.resolve()

    expect(remove).toHaveBeenCalled()
  })
})

describe('back with something open on the page (backend findings item 435)', () => {
  /** A button that opens it, and the thing itself. */
  function Opens({ what }: { what: (close: () => void) => ReactElement }) {
    const [open, setOpen] = useState(false)
    return <><button onClick={() => setOpen(true)}>open</button>{open && what(() => setOpen(false))}</>
  }
  const pressed = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
  const nothing = () => vi.fn()

  const CREDIT = { url: '/x', author: 'Jane Doe', license: 'CC BY-SA 4.0', license_url: null, attribution_required: true,
    file_page: 'https://commons.wikimedia.org/wiki/File:X.jpg', source: 'Wikimedia Commons' }
  const THINGS: [string, ReactElement, () => Promise<unknown>, () => HTMLElement | null][] = [
    ['a dialog', <Opens what={close => <Modal label="The dialog" onClose={close}>words</Modal>} />,
      () => pressed('open'), () => screen.queryByRole('dialog')],
    ['a picture opened big', <ImageZoom image={{ src: '/x.png', credit: CREDIT }} alt="A person" />,
      () => pressed(/A person/), () => screen.queryByRole('dialog')],
    ['a menu', <ActionMenu triggerLabel="Actions" items={[{ key: 'a', label: 'Share', onSelect: nothing() }]} />,
      () => pressed('Actions'), () => screen.queryByRole('menu')],
    ['the filters', <GraphFilters hasGraph stake={DEFAULT_STAKE} onStakeChange={nothing()} stated={1} total={2}
                                  allLevels={false} asOf={null} onAsOfChange={nothing()} centerId="e1"
                                  country="" countries={[]} />,
      () => pressed(/^Filters/), () => screen.queryByRole('dialog')],
    ['the key', <GraphLegend />, () => pressed('Legend'), () => screen.queryByRole('group', { name: 'Legend' })],
    ['the list of the search', <SearchBar onSelect={nothing()} />, async () => {
      vi.mocked(search).mockResolvedValue({ data: [{ type: 'Entity', score: 1, node: { id: 'e1', name: 'Example Corp' } }] } as never)
      await userEvent.type(screen.getByRole('combobox'), 'example', { delay: null })
      await screen.findByText('Example Corp')
    }, () => screen.queryByRole('listbox')],
  ]
  it.each(THINGS)('closes %s and stays on the page; the next one goes back', async (_, thing, open, seen) => {
    renderHook(() => useAndroidBackButton())
    render(thing)
    await open()
    expect(seen()).toBeInTheDocument()
    press(true)
    expect(seen()).toBeNull()
    expect(window.history.back).not.toHaveBeenCalled()
    press(true)
    expect(window.history.back).toHaveBeenCalledTimes(1)
    expect(exitApp).not.toHaveBeenCalled()
  })

  it('does not leave the app from the first screen either', async () => {
    renderHook(() => useAndroidBackButton())
    render(THINGS[0][1])
    await pressed('open')
    press(false)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(exitApp).not.toHaveBeenCalled()
  })

  it('closes the one opened last and no other', async () => {
    renderHook(() => useAndroidBackButton())
    render(<Opens what={close => (
      <Modal label="The first" onClose={close}>
        <Opens what={closeIt => <Modal label="The second" onClose={closeIt}>words</Modal>} />
      </Modal>
    )} />)
    await pressed('open')
    await userEvent.click(screen.getAllByText('open').at(-1)!)
    expect(screen.getByRole('dialog', { name: 'The second' })).toBeInTheDocument()
    press(true)
    expect(screen.queryByRole('dialog', { name: 'The second' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'The first' })).toBeInTheDocument()
  })

  it('leaves the app from "update required", which has no other way out', () => {
    renderHook(() => useAndroidBackButton())
    render(<UpdateGate state={{ kind: 'required', storeUrl: null, message: null }} />)
    press(true)
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(exitApp).toHaveBeenCalledTimes(1)
    expect(window.history.back).not.toHaveBeenCalled()
  })
})
