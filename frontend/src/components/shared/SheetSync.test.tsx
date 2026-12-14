import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
vi.mock('../../supabaseClient', () => ({ supabase: {} }))
import { SheetRemnantRow, SheetNoticeBar } from './SheetSync'
import type { SheetNotice } from '../../utils/sheetSync'

describe('SheetRemnantRow', () => {
  it('予定表と同じ列の灰色の行を出し、備考の列に「12/7へ移動」を入れる', () => {
    const item = { id: 1, work_date: '2026-12-09', label: '移動済み', moved_to: '12/7', unit_number: '932', property_name: '物件G', work_type: '障害', staff_text: '12/7へ', sort_order: 1, cells: { unit_number: '932', property_name: '物件G', work_type: '障害', staff_name: '12/7へ' } }
    const { container } = render(
      <table><tbody><SheetRemnantRow item={item} fields={['unit_number', 'property_name', 'staff_name', 'notes']} /></tbody></table>
    )
    const row = container.querySelector('tr.sheet-remnant-row')
    expect(row).not.toBeNull()
    const cells = Array.from(row!.querySelectorAll('td')).map(td => td.textContent)
    expect(cells).toEqual(['932', '物件G', '12/7へ', '12/7へ移動'])
  })
})

describe('SheetNoticeBar', () => {
  const notices: SheetNotice[] = [
    { id: 1, created_at: '2026-12-08T06:00:00Z', work_date: '2026-12-09', kind: 'write_in_daily', schedule_id: null, message: '後から書き足されています' },
    { id: 2, created_at: '2026-12-08T06:00:00Z', work_date: '2026-12-10', kind: 'sheet_entry_needed', schedule_id: 5, message: '物件Eをシートに書いてください' },
  ]
  it('件数を出し、開くと中身と「確認した」ボタンを出す（シート記入待ちには出さない）', () => {
    const onResolve = vi.fn()
    render(<SheetNoticeBar notices={notices} onResolve={onResolve} />)
    fireEvent.click(screen.getByRole('button', { name: /シート取り込みのお知らせ 2 件/ }))
    expect(screen.getByText('後から書き足されています')).toBeInTheDocument()
    expect(screen.getByText('物件Eをシートに書いてください')).toBeInTheDocument()
    // シート記入待ちは、シートに書いて取り込まれたときに自動で消える。手で消すとシート管理に戻れなくなるのでボタンを出さない
    const buttons = screen.getAllByRole('button', { name: '確認した' })
    expect(buttons).toHaveLength(1)
    fireEvent.click(buttons[0])
    expect(onResolve).toHaveBeenCalledWith(1)
    expect(onResolve).not.toHaveBeenCalledWith(2)
  })
  it('お知らせが無ければ何も出さない', () => {
    const { container } = render(<SheetNoticeBar notices={[]} onResolve={() => {}} />)
    expect(container.firstChild).toBeNull()
  })
})

describe('SheetRemnantRow の吹き出し', () => {
  it('文字のあるセルにマウスを合わせると全文が出るよう title を付ける（空のセルには付けない）', () => {
    const long = 'キャリブレーション実施も現地タッチパネルの表示が戻らず、後日あらためて訪問する'
    const item = { id: 2, work_date: '2026-12-09', label: 'キャンセル', moved_to: null, unit_number: '32569', property_name: 'ルクレ住吉', work_type: '依頼者承認済', staff_text: null, sort_order: 1, cells: { unit_number: '32569', description: long } }
    const { container } = render(
      <table><tbody><SheetRemnantRow item={item} fields={['unit_number', 'description', 'staff_name', 'notes']} /></tbody></table>
    )
    const tds = Array.from(container.querySelectorAll('td'))
    expect(tds[1].getAttribute('title')).toBe(long)
    expect(tds[2].hasAttribute('title')).toBe(false)
    expect(tds[3].getAttribute('title')).toBe('キャンセル')
  })
})
