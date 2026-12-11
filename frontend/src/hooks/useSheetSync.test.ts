import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
vi.mock('../supabaseClient', () => ({ supabase: {} }))
vi.mock('../utils/sheetSync', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../utils/sheetSync')>()
  return { ...orig, fetchRemnants: vi.fn(), fetchOpenNotices: vi.fn(), resolveNotice: vi.fn() }
})
import { fetchOpenNotices, fetchRemnants, type SheetNotice, type SheetRemnant } from '../utils/sheetSync'
import { useSheetSync } from './useSheetSync'

const remnant: SheetRemnant = { id: 1, work_date: '2026-12-09', label: 'キャンセル', moved_to: null, unit_number: null, property_name: '物件G', work_type: null, staff_text: null, sort_order: 1, cells: null }
const notice: SheetNotice = { id: 1, created_at: '2026-12-08T06:00:00Z', work_date: '2026-12-09', kind: 'write_in_daily', schedule_id: null, message: '後から書き足されています' }

describe('useSheetSync', () => {
  afterEach(() => { vi.clearAllMocks(); vi.restoreAllMocks() })

  it('東京では名残とお知らせを読む', async () => {
    vi.mocked(fetchRemnants).mockResolvedValue([remnant])
    vi.mocked(fetchOpenNotices).mockResolvedValue([notice])
    const { result } = renderHook(() => useSheetSync('2026-12-01', '2026-12-31', true))
    await waitFor(() => expect(result.current.notices).toHaveLength(1))
    expect(result.current.remnantsByDate['2026-12-09'].map(r => r.id)).toEqual([1])
  })

  it('東京以外（enabled=false）では読みに行かず、1 分ごとの読み直しもせず、空のまま', async () => {
    vi.mocked(fetchRemnants).mockResolvedValue([remnant])
    vi.mocked(fetchOpenNotices).mockResolvedValue([notice])
    const setIntervalSpy = vi.spyOn(window, 'setInterval')
    const { result } = renderHook(() => useSheetSync('2026-12-01', '2026-12-31', false))
    await new Promise(r => setTimeout(r, 0))
    expect(fetchRemnants).not.toHaveBeenCalled()
    expect(fetchOpenNotices).not.toHaveBeenCalled()
    expect(setIntervalSpy).not.toHaveBeenCalled()
    expect(result.current.remnantsByDate).toEqual({})
    expect(result.current.notices).toEqual([])
  })

  it('東京から大阪に切り替えると、読んでいた名残とお知らせを消す', async () => {
    vi.mocked(fetchRemnants).mockResolvedValue([remnant])
    vi.mocked(fetchOpenNotices).mockResolvedValue([notice])
    const { result, rerender } = renderHook(({ on }) => useSheetSync('2026-12-01', '2026-12-31', on), { initialProps: { on: true } })
    await waitFor(() => expect(result.current.notices).toHaveLength(1))
    rerender({ on: false })
    expect(result.current.remnantsByDate).toEqual({})
    expect(result.current.notices).toEqual([])
  })
})
