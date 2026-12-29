import { describe, it, expect, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useAnswer } from './useAnswer'

/** Every request stays open until the test ends it, by its place in the order they were asked. */
function asked() {
  const open: { yes: (a: string) => void; no: () => void }[] = []
  const ask = vi.fn(() => new Promise<string>((res, rej) => { open.push({ yes: res, no: () => rej(new Error('down')) }) }))
  const end = (i: number, a?: string) => act(async () => { if (a === undefined) open[i].no(); else open[i].yes(a) })
  const hook = renderHook(({ subject, question, again }) => useAnswer(subject, question, again, ask),
                          { initialProps: { subject: 'a' as string | null, question: 'now', again: '0' } })
  const on = () => { const { answer, failed, loading } = hook.result.current; return { answer, failed, loading } }
  return { ask, end, on, ...hook }
}
const LOADING = { answer: null, failed: false, loading: true }
const FAILED  = { answer: null, failed: true, loading: false }
const shows = (answer: string) => ({ answer, failed: false, loading: false })

describe('the answer a panel stands on', () => {
  it('is awaited, shown, and asked for once more when none came', async () => {
    const { ask, end, on, result } = asked()
    expect(on()).toEqual(LOADING)
    await end(0)
    expect(on()).toEqual(FAILED)
    act(() => result.current.retry())
    expect(on()).toEqual(LOADING)
    await end(1, 'first')
    expect(on()).toEqual(shows('first'))
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('stays while another day is asked for, is hidden when that has none, and is there again on the way back', async () => {
    const { end, on, rerender } = asked()
    await end(0, 'today')
    rerender({ subject: 'a', question: '2019', again: '0' })
    expect(on()).toEqual(shows('today'))
    await end(1)
    expect(on()).toEqual(FAILED)
    rerender({ subject: 'a', question: 'now', again: '0' })
    expect(on()).toEqual(shows('today'))            // at once, before any answer
    await end(2)
    expect(on()).toEqual(shows('today'))            // and still the right one without it
  })

  it('does not bring the old one back while the new one is asked for once more', async () => {
    const { end, on, rerender, result } = asked()
    await end(0, 'today')
    rerender({ subject: 'a', question: '2019', again: '0' })
    await end(1)
    act(() => result.current.retry())
    expect(on()).toEqual(LOADING)
    await end(2)
    expect(on()).toEqual(FAILED)
  })

  it('says so on the way back as well, once the old one was given up', async () => {
    const { end, on, rerender, result } = asked()
    await end(0, 'today')
    rerender({ subject: 'a', question: '2019', again: '0' })
    await end(1)
    act(() => result.current.retry())
    await end(2)
    rerender({ subject: 'a', question: 'now', again: '0' })
    expect(on()).toEqual(LOADING)
    await end(3)
    expect(on()).toEqual(FAILED)
  })

  it('is shown when a day that had none is chosen again and answers', async () => {
    const { end, on, rerender } = asked()
    await end(0, 'today')
    rerender({ subject: 'a', question: '2019', again: '0' })
    await end(1)
    rerender({ subject: 'a', question: 'now', again: '0' })
    rerender({ subject: 'a', question: '2019', again: '0' })
    await end(3, 'in 2019')
    expect(on()).toEqual(shows('in 2019'))
  })

  it('is not taken away by a second look that gets no answer', async () => {
    const { ask, end, on, rerender } = asked()
    await end(0, 'today')
    rerender({ subject: 'a', question: 'now', again: '1' })
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
    await end(1)
    expect(on()).toEqual(shows('today'))
  })

  it('never stands under the next subject, however late it comes', async () => {
    const { end, on, rerender } = asked()
    await end(0, 'of a')
    rerender({ subject: 'b', question: 'now', again: '0' })
    expect(on()).toEqual(LOADING)
    rerender({ subject: 'c', question: 'now', again: '0' })
    await end(1, 'of b')
    expect(on()).toEqual(LOADING)
    await end(2, 'of c')
    expect(on()).toEqual(shows('of c'))
  })

  it('nor under the day chosen meanwhile, and neither does its failure', async () => {
    const { end, on, rerender } = asked()
    await end(0, 'today')
    rerender({ subject: 'a', question: '2015', again: '0' })
    rerender({ subject: 'a', question: '2019', again: '0' })
    await end(2, 'in 2019')
    await end(1, 'in 2015')
    expect(on()).toEqual(shows('in 2019'))

    rerender({ subject: 'a', question: '2015', again: '0' })
    rerender({ subject: 'a', question: 'now', again: '0' })
    await end(4)
    await end(3)
    expect(on()).toEqual(FAILED)                    // of today, not taken back by the one of 2015
  })

  it('asks for nothing without a subject', () => {
    const ask = vi.fn(() => new Promise<string>(() => {}))
    const { result } = renderHook(() => useAnswer(null, 'now', '0', ask))
    expect(ask).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(false)
  })
})
