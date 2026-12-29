import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ResultMenu } from './ResultMenu'

describe('ResultMenu（結果の選択肢）', () => {
  it('完了・NG・キャンセル・未対応に戻す を出し、今の結果は押せない', () => {
    render(<ResultMenu at={{ x: 10, y: 10 }} current="NG" onSelect={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('menuitemradio', { name: '完了' })).toBeEnabled()
    expect(screen.getByRole('menuitemradio', { name: 'NG' })).toBeDisabled()
    expect(screen.getByRole('menuitemradio', { name: 'キャンセル' })).toBeEnabled()
    expect(screen.getByRole('menuitemradio', { name: '未対応に戻す' })).toBeEnabled()
  })

  it('未対応のときは「未対応に戻す」を押せない', () => {
    render(<ResultMenu at={{ x: 10, y: 10 }} current="" onSelect={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('menuitemradio', { name: '未対応に戻す' })).toBeDisabled()
  })

  it('選ぶと onSelect に結果を渡して閉じる', async () => {
    const onSelect = vi.fn(async () => {})
    const onClose = vi.fn()
    render(<ResultMenu at={{ x: 10, y: 10 }} current="" onSelect={onSelect} onClose={onClose} />)
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'キャンセル' }))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onSelect).toHaveBeenCalledWith('キャンセル')
  })

  it('カーソルが選択肢から離れたら閉じ、選択肢の近く・ボタンのある側では閉じない', () => {
    const onClose = vi.fn()
    render(<ResultMenu at={{ x: 100, y: 100 }} current="" onSelect={vi.fn()} onClose={onClose} />)
    const panel = screen.getByRole('menu')
    panel.getBoundingClientRect = () => ({ left: 100, top: 100, right: 220, bottom: 260, width: 120, height: 160, x: 100, y: 100, toJSON: () => ({}) })
    fireEvent.mouseMove(document, { clientX: 150, clientY: 70 }) // ボタンの上（選択肢の上 44px 以内）
    fireEvent.mouseMove(document, { clientX: 230, clientY: 200 }) // 選択肢の右 16px 以内
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.mouseMove(document, { clientX: 500, clientY: 200 }) // 表のほかの所
    expect(onClose).toHaveBeenCalled()
  })

  it('差し戻すは渡したときだけ出し、押すと onSendBack を呼ぶ。差し戻しのコメントは選択肢の上に出す', () => {
    const { rerender } = render(<ResultMenu at={{ x: 10, y: 10 }} current="完了" onSelect={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('menuitem', { name: '差し戻す' })).toBeNull()
    const onSendBack = vi.fn()
    rerender(<ResultMenu at={{ x: 10, y: 10 }} current="完了" onSelect={vi.fn()} onSendBack={onSendBack} note="部品名を書いてください" onClose={vi.fn()} />)
    expect(screen.getByText('部品名を書いてください')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '差し戻す' }))
    expect(onSendBack).toHaveBeenCalledTimes(1)
  })

  it('Esc で閉じる', () => {
    const onClose = vi.fn()
    render(<ResultMenu at={{ x: 10, y: 10 }} current="" onSelect={vi.fn()} onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
