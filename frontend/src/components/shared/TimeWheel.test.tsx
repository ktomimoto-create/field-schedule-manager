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
