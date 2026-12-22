import { describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useConfirm } from './useConfirm'
import { resultChangeNote, resultConfirmOptions } from './resultConfirm'
import { appendCancelReason } from '../../utils/result'

function Harness({ onDone }: { onDone: (ok: boolean) => void }) {
  const [confirm, element] = useConfirm()
  return (
    <>
      <button type="button" onClick={async () => onDone(await confirm(resultConfirmOptions({ property_name: 'アビュー広尾', staff_name: '山内', result: '' }, '完了')))}>開く</button>
      {element}
    </>
  )
}

describe('確認のポップ（結果の変更）', () => {
  it('変更の中身を出し、「変更する」で true', async () => {
    const answers: boolean[] = []
    render(<Harness onDone={ok => answers.push(ok)} />)
    fireEvent.click(screen.getByRole('button', { name: '開く' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('結果を変更しますか？')
    expect(screen.getByRole('alertdialog')).toHaveTextContent('アビュー広尾（山内）')
    expect(screen.getByRole('alertdialog')).toHaveTextContent('未対応→完了')
    // 最初は「やめる」にフォーカス（Enter の押し間違いで変えない）
    expect(screen.getByRole('button', { name: 'やめる' })).toHaveFocus()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '変更する' })) })
    expect(answers).toEqual([true])
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('「やめる」・Esc・外側では false', async () => {
    const answers: boolean[] = []
    render(<Harness onDone={ok => answers.push(ok)} />)
    fireEvent.click(screen.getByRole('button', { name: '開く' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'やめる' })) })
    fireEvent.click(screen.getByRole('button', { name: '開く' }))
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }) })
    fireEvent.click(screen.getByRole('button', { name: '開く' }))
    const backdrop = document.querySelector('.cd-backdrop') as HTMLElement
    await act(async () => { fireEvent.mouseDown(backdrop) })
    expect(answers).toEqual([false, false, false])
  })

  it('キャンセル・未対応に戻すでは、一緒に変わることを書く', () => {
    expect(resultChangeNote('', 'キャンセル')).toContain('予定もキャンセル')
    expect(resultChangeNote('完了', '')).toContain('時刻は消えます')
    expect(resultChangeNote('キャンセル', '完了')).toContain('確定に戻ります')
    expect(resultChangeNote('', '完了')).toBeNull()
  })
})

function AskHarness({ onDone }: { onDone: (v: string | null) => void }) {
  const [, element, ask] = useConfirm()
  return (
    <>
      <button type="button" onClick={async () => onDone(await ask(resultConfirmOptions({ property_name: 'オーベル目黒', staff_name: '神崎', result: '' }, 'キャンセル', true)))}>キャンセルにする</button>
      {element}
    </>
  )
}

describe('キャンセルの事由（必須）', () => {
  it('事由を入れるまで「変更する」は押せず、入れると事由を返す', async () => {
    const answers: (string | null)[] = []
    render(<AskHarness onDone={v => answers.push(v)} />)
    fireEvent.click(screen.getByRole('button', { name: 'キャンセルにする' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('キャンセルの事由（備考に入ります）')
    expect(screen.getByRole('button', { name: '変更する' })).toBeDisabled()
    const box = screen.getByRole('textbox')
    expect(box).toHaveFocus()
    fireEvent.change(box, { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: '変更する' })).toBeDisabled()
    fireEvent.change(box, { target: { value: ' お客様の都合で日程変更 ' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '変更する' })) })
    expect(answers).toEqual(['お客様の都合で日程変更'])
  })

  it('やめると null', async () => {
    const answers: (string | null)[] = []
    render(<AskHarness onDone={v => answers.push(v)} />)
    fireEvent.click(screen.getByRole('button', { name: 'キャンセルにする' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'やめる' })) })
    expect(answers).toEqual([null])
  })

  it('キャンセルから未対応に戻すときは、区分が未定・対応者が空になると知らせる（予定だけキャンセルの行も）', () => {
    expect(resultChangeNote('キャンセル', '')).toBe('予定は確定に戻り、区分は未定に、対応者・同行者は空になります。')
    const render0 = render(<>{resultConfirmOptions({ property_name: 'x', staff_name: 'y', result: '', status: 'cancelled' }, '', true).body}</>)
    expect(render0.container.textContent).toContain('キャンセル→未対応')
    expect(render0.container.textContent).toContain('区分は未定に')
    render0.unmount()
  })

  it('キャンセル以外では入力欄を出さない', () => {
    expect(resultConfirmOptions({ property_name: 'x', staff_name: 'y', result: '' }, '完了', true).input).toBeUndefined()
  })

  it('事由は備考の後ろに足す', () => {
    expect(appendCancelReason('', '日程変更')).toBe('キャンセル事由：日程変更')
    expect(appendCancelReason('FC作成', ' 日程変更 ')).toBe('FC作成 / キャンセル事由：日程変更')
  })
})
