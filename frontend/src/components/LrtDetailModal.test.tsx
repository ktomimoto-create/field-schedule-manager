import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

// LRT_TASK_STATUS_LABEL を読むと supabaseClient も読まれるので差し替える
vi.mock('../supabaseClient', () => ({ supabase: { auth: { getSession: vi.fn() } } }))

import { LrtDetailModal } from './LrtDetailModal'
import { makeSchedule } from '../test/factories'

const lrt = makeSchedule({
  id: 'lrt:p-1:2026-12-16:10' as unknown as number,
  source: 'lrt',
  lrt_url: 'https://lrt.example/projects/p-1',
  date: '2026-12-16',
  staff_name: '佐藤 太郎',
  unit_number: 'A123',
  property_name: 'ロッカー物件',
  prefecture: '東京都',
  lrt_detail: {
    projectId: 'p-1',
    email: 'sato@fts.co.jp',
    role: 'companion',
    address: '東京都江東区1-1',
    tasks: [
      { label: '開口確認', status: 'confirmed' },
      { label: '搬入', status: 'scheduling' },
    ],
    coWorkers: ['鈴木 花子'],
  },
})

describe('LrtDetailModal（LRT の工事予定の詳細）', () => {
  it('予定が無ければ何も出さない', () => {
    const { container } = render(<LrtDetailModal schedule={null} onClose={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('号機・物件・住所・作業ごとの状態を出し、LRT へのリンクを付ける', () => {
    render(<LrtDetailModal schedule={lrt} onClose={() => {}} />)
    expect(screen.getByText('2026年12月16日（水）')).toBeInTheDocument()
    expect(screen.getByText('佐藤 太郎（同行）')).toBeInTheDocument()
    expect(screen.getByText('A123')).toBeInTheDocument()
    expect(screen.getByText('ロッカー物件')).toBeInTheDocument()
    // 住所に都道府県が入っているので重ねない
    expect(screen.getByText('東京都江東区1-1')).toBeInTheDocument()
    expect(screen.getByText('鈴木 花子')).toBeInTheDocument()
    expect(screen.getByText('開口確認')).toBeInTheDocument()
    expect(screen.getByText('確定')).toBeInTheDocument()
    expect(screen.getByText('予定調整中')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /LRT で開く/ })
    expect(link).toHaveAttribute('href', 'https://lrt.example/projects/p-1')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('住所に県が無ければ LRT の元の県名を前に付ける（予定の県別「23」などは付けない）', () => {
    const osaka = makeSchedule({
      ...lrt,
      prefecture: '大阪府',
      area: '阿倍野区',
      lrt_detail: { ...lrt.lrt_detail!, address: '大阪市阿倍野区天王寺町北2丁目', prefecture: '大阪府' },
    })
    const { unmount } = render(<LrtDetailModal schedule={osaka} onClose={() => {}} />)
    expect(screen.getByText('大阪府 大阪市阿倍野区天王寺町北2丁目')).toBeInTheDocument()
    unmount()
    const tokyo = makeSchedule({ ...lrt, prefecture: '23', area: '江東区', lrt_detail: { ...lrt.lrt_detail!, prefecture: '東京都' } })
    render(<LrtDetailModal schedule={tokyo} onClose={() => {}} />)
    expect(screen.getByText('東京都江東区1-1')).toBeInTheDocument()
    expect(screen.queryByText(/^23 /)).toBeNull()
  })

  it('閉じるボタン・背景・Esc で閉じる。中を押しても閉じない', () => {
    const onClose = vi.fn()
    render(<LrtDetailModal schedule={lrt} onClose={onClose} />)
    fireEvent.click(screen.getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('button', { name: '閉じる' })[1])
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(screen.getByRole('dialog').parentElement!)
    expect(onClose).toHaveBeenCalledTimes(3)
  })
})
