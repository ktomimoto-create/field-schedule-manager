import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const { insert } = vi.hoisted(() => ({ insert: vi.fn(() => Promise.resolve({ error: null })) }))
vi.mock('../supabaseClient', () => ({
  supabase: {
    from: () => ({ insert }),
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: vi.fn() },
  },
}))
vi.mock('../utils/staffDirectory', () => ({ fetchStaffDirectory: () => Promise.resolve([]) }))

import { MasterManagementView } from './MasterManagementView'

describe('MasterManagementView（予定項目の追加）', () => {
  it('項目の分類をボタンで選べて、選んだほうで登録する', async () => {
    render(
      <MasterManagementView
        currentUserRole="developer"
        staff={[]}
        workTypes={[]}
        onRefresh={() => {}}
        onClearSchedules={() => Promise.resolve()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /予定項目/ }))

    const group = screen.getByRole('group', { name: '項目の分類' })
    const internal = screen.getByRole('button', { name: /社内予定/ })
    const field = screen.getByRole('button', { name: /現場作業/ })
    expect(group).toContainElement(internal)
    expect(internal).toHaveAttribute('aria-pressed', 'true')
    expect(field).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(field)
    expect(internal).toHaveAttribute('aria-pressed', 'false')
    expect(field).toHaveAttribute('aria-pressed', 'true')
    // 選んだだけでは登録しない
    expect(insert).not.toHaveBeenCalled()

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '点検' } })
    fireEvent.click(screen.getByRole('button', { name: /追加する/ }))
    await waitFor(() => expect(insert).toHaveBeenCalledWith([{ name: '点検', is_internal: 0 }]))
  })
})
