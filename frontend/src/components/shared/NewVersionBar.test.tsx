import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NewVersionBar } from './NewVersionBar'

describe('NewVersionBar', () => {
  it('押すまで更新せず、「更新する」「あとで」をそれぞれ知らせる', () => {
    const onReload = vi.fn()
    const onLater = vi.fn()
    render(<NewVersionBar onReload={onReload} onLater={onLater} />)
    expect(screen.getByRole('status').textContent).toContain('新しい版があります')
    expect(onReload).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'あとで' }))
    expect(onLater).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '更新する' }))
    expect(onReload).toHaveBeenCalledTimes(1)
  })
})
