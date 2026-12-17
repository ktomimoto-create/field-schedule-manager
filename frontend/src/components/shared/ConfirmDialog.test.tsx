import { describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useConfirm } from './useConfirm'
import { resultChangeNote, resultConfirmOptions } from './resultConfirm'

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
