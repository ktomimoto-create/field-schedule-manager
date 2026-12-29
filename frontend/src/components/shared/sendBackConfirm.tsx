import { getShortName, type Schedule } from '../../types'
import type { ConfirmOptions } from './ConfirmDialog'
import './SendBack.css'

const targetOf = (s: Pick<Schedule, 'property_name' | 'staff_name'>): string => {
  const who = getShortName(s.staff_name || '')
  return `${s.property_name || '（物件名なし）'}${who ? `（${who}）` : ''}`
}

/** 管理者が差し戻すときのポップ。コメントは必須（何を直すかが伝わらないと直せない） */
export const sendBackOptions = (s: Pick<Schedule, 'property_name' | 'staff_name'>): ConfirmOptions => ({
  title: '対応者に差し戻しますか？',
  confirmLabel: '差し戻す',
  body: (
    <>
      <div className="sb-target">{targetOf(s)}</div>
      <div className="sb-hint">対応者の画面にコメントが出ます。結果と時刻は変わりません。</div>
    </>
  ),
  input: { label: '直してほしいこと', placeholder: '例：交換した部品の名前を書いてください', required: true },
})

/** 対応者が「直しました」を押したときのポップ。ひとことは任意 */
export const sendBackFixedOptions = (s: Pick<Schedule, 'property_name' | 'staff_name'>): ConfirmOptions => ({
  title: '直したと知らせますか？',
  confirmLabel: '直しました',
  body: <div className="sb-target">{s.property_name || '（物件名なし）'}</div>,
  input: { label: '直した内容・書き足すこと（任意）', placeholder: '例：交換した部品は電磁錠です' },
})
