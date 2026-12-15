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

  it('Esc で閉じる', () => {
    const onClose = vi.fn()
    render(<ResultMenu at={{ x: 10, y: 10 }} current="" onSelect={vi.fn()} onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
