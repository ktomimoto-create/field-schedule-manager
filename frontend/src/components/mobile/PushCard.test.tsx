import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { PushCard } from './PushCard'
import type { PushControl } from '../../hooks/usePush'

const control = (o: Partial<PushControl>): PushControl => ({
  state: 'off', available: true, busy: false, later: false, closeCard: vi.fn(), start: vi.fn(async () => 'on' as const), stop: vi.fn(async () => {}), ...o,
})

describe('PushCard（通知の案内）', () => {
  it('まだ入れていないときだけ出す', () => {
    const { container, rerender } = render(<PushCard push={control({})} />)
    expect(screen.getByRole('button', { name: '通知を受け取る' })).toBeEnabled()
    for (const o of [{ state: 'on' }, { state: 'denied' }, { later: true }, { available: false }] as Partial<PushControl>[]) {
      rerender(<PushCard push={control(o)} />)
      expect(container).toBeEmptyDOMElement()
    }
  })

  it('iPhone でホーム画面から開いていないときは、置き方を出す', () => {
    render(<PushCard push={control({ state: 'needs-home' })} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: '通知を受け取る' })).toBeNull()
  })

  it('失敗したら理由を出す。× で閉じられる', async () => {
    const push = control({ start: vi.fn(async () => { throw new Error('通信できませんでした') }) })
    render(<PushCard push={push} />)
    fireEvent.click(screen.getByRole('button', { name: '通知を受け取る' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('通信できませんでした')
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(push.closeCard).toHaveBeenCalled()
  })
})
