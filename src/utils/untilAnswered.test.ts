import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { untilAnswered } from './untilAnswered'

const down = () => Promise.reject(new Error('down'))

describe('what a page shows without being asked for it', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('is asked for again while no answer comes, and kept when one does', async () => {
    const ask = vi.fn().mockImplementationOnce(down).mockImplementationOnce(down).mockResolvedValue({ data: 7 })
    const keep = vi.fn()
    untilAnswered(ask, keep)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(ask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(keep).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(keep.mock.calls).toEqual([[7]])
    await vi.advanceTimersByTimeAsync(600_000)
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('is given up after the fourth time', async () => {
    const ask = vi.fn(down)
    untilAnswered(ask, vi.fn())
    await vi.advanceTimersByTimeAsync(600_000)
    expect(ask).toHaveBeenCalledTimes(4)
  })

  it('is let go when the page is left, whether an answer or the next try was due', async () => {
    const failing = vi.fn(down), keep = vi.fn()
    let arrive!: (r: { data: number }) => void
    const stops = [untilAnswered(failing, keep), untilAnswered(() => new Promise<{ data: number }>(r => { arrive = r }), keep)]
    await vi.advanceTimersByTimeAsync(0)
    stops.forEach(stop => stop())
    arrive({ data: 7 })
    await vi.advanceTimersByTimeAsync(600_000)
    expect(failing).toHaveBeenCalledTimes(1)
    expect(keep).not.toHaveBeenCalled()
  })
})
