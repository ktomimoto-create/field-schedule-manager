import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { TimeWheelButton } from './TimeWheel'

describe('TimeWheelButton（時・分のロール）', () => {
  it('ロールで時・分を選び、決定で書き込む', () => {
    const onChange = vi.fn()
    render(<TimeWheelButton value={{ hour: 9, minute: 0 }} onChange={onChange} label="開始の時刻" />)
    fireEvent.click(screen.getByRole('button', { name: '開始の時刻' }))
    const hours = screen.getByRole('listbox', { name: '時' })
    fireEvent.click(Array.from(hours.querySelectorAll('[role=option]')).find(o => o.textContent === '10')!)
    const minutes = screen.getByRole('listbox', { name: '分' })
    fireEvent.click(Array.from(minutes.querySelectorAll('[role=option]')).find(o => o.textContent === '30')!)
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '決定' }))
    expect(onChange).toHaveBeenCalledWith({ hour: 10, minute: 30 })
  })

  it('ホイールは 1 目盛りで 1 段ずつ進む（13 時の次は 14 時）', () => {
    const onChange = vi.fn()
    render(<TimeWheelButton value={{ hour: 13, minute: 0 }} onChange={onChange} label="開始の時刻" />)
    fireEvent.click(screen.getByRole('button', { name: '開始の時刻' }))
    const hours = screen.getByRole('listbox', { name: '時' })
    fireEvent.wheel(hours, { deltaY: 100 })
    fireEvent.click(screen.getByRole('button', { name: '決定' }))
    expect(onChange).toHaveBeenLastCalledWith({ hour: 14, minute: 0 })
  })

  it('トラックパッドの小さな動きはためて 1 段にし、上へ回すと戻る', () => {
    const onChange = vi.fn()
    render(<TimeWheelButton value={{ hour: 13, minute: 0 }} onChange={onChange} label="開始の時刻" />)
    fireEvent.click(screen.getByRole('button', { name: '開始の時刻' }))
    const hours = screen.getByRole('listbox', { name: '時' })
    fireEvent.wheel(hours, { deltaY: 10 })
    fireEvent.wheel(hours, { deltaY: 10 })
    fireEvent.wheel(hours, { deltaY: 10 }) // 30px で 1 段（14 時）
    fireEvent.wheel(hours, { deltaY: -100 })
    fireEvent.wheel(hours, { deltaY: -100 }) // 2 段戻る（12 時）
    fireEvent.click(screen.getByRole('button', { name: '決定' }))
    expect(onChange).toHaveBeenLastCalledWith({ hour: 12, minute: 0 })
  })

  it('掴んで上へドラッグすると先の時刻へ回り、離すと近い段に止まる', () => {
    const onChange = vi.fn()
    render(<TimeWheelButton value={{ hour: 9, minute: 0 }} onChange={onChange} label="開始の時刻" />)
    fireEvent.click(screen.getByRole('button', { name: '開始の時刻' }))
    const hours = screen.getByRole('listbox', { name: '時' })
    hours.scrollTop = 9 * 36
    fireEvent.mouseDown(hours, { button: 0, clientY: 200 })
    fireEvent.mouseMove(window, { clientY: 150 })
    fireEvent.mouseMove(window, { clientY: 130 }) // 70px 上 ≒ 2 段先
    fireEvent.mouseUp(window, { clientY: 130 })
    fireEvent.click(screen.getByRole('button', { name: '決定' }))
    expect(onChange).toHaveBeenLastCalledWith({ hour: 11, minute: 0 })
  })

  it('キャンセルでは書き込まない', () => {
    const onChange = vi.fn()
    render(<TimeWheelButton value={null} onChange={onChange} label="開始の時刻" />)
    expect(screen.getByRole('button', { name: '開始の時刻' }).textContent).toContain('--:--')
    fireEvent.click(screen.getByRole('button', { name: '開始の時刻' }))
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
