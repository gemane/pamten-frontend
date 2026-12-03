/**
 * The Ownership / Voting power switch on the graph's canvas (findings item
 * 176): the map's switch in look and behaviour.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import StakeViewSwitch from './StakeViewSwitch'

const show = (view: 'ownership' | 'voting') => {
  const onChange = vi.fn()
  render(<StakeViewSwitch view={view} onChange={onChange} />)
  return onChange
}

describe('the switch on the canvas', () => {
  it('offers the two readings as one labelled group, the chosen one pressed', () => {
    show('ownership')
    const group = screen.getByRole('group', { name: 'Show' })
    expect(group).toHaveClass('map-basis', 'graph-view-switch')
    expect(screen.getByRole('button', { name: 'Ownership' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Ownership' })).toHaveClass('map-basis-btn--active')
    expect(screen.getByRole('button', { name: 'Voting power' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Voting power' })).not.toHaveClass('map-basis-btn--active')
  })

  it('says what each reading is when pointed at', () => {
    show('ownership')
    expect(screen.getByRole('button', { name: 'Voting power' })).toHaveAttribute('title', 'What each holder controls of the vote')
    expect(screen.getByRole('button', { name: 'Ownership' })).toHaveAttribute('title', 'What each holder owns of the company')
  })

  it('turning it tells the app', async () => {
    const onChange = show('ownership')
    await userEvent.click(screen.getByRole('button', { name: 'Voting power' }))
    expect(onChange).toHaveBeenCalledWith('voting')
  })

  it('and back', async () => {
    const onChange = show('voting')
    expect(screen.getByRole('button', { name: 'Voting power' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Ownership' }))
    expect(onChange).toHaveBeenCalledWith('ownership')
  })

  it('pressing the reading already shown changes nothing', async () => {
    const onChange = show('voting')
    await userEvent.click(screen.getByRole('button', { name: 'Voting power' }))
    expect(onChange).not.toHaveBeenCalled()
  })
})
