import { isCancelledSchedule, resultLabel } from '../../utils/result'
import type { Schedule } from '../../types'
import type { ConfirmOptions } from './ConfirmDialog'

// 結果を変える前の確認のポップの中身（誤操作防止・2026-12-17 上田さん「結果で更新するときに、必ずポップを出してほしい」）

const tagTone = (r: string) => (r === '完了' ? ' is-done' : r === 'NG' ? ' is-ng' : r === 'キャンセル' ? ' is-cancel' : '')

/** 結果を変えると、ほかに何が変わるか（時刻・予定のキャンセル） */
export const resultChangeNote = (from: string, to: string): string | null => {
  const f = from.trim()
  const t = to.trim()
  if (t === 'キャンセル') return '予定もキャンセルになり、開始・完了の時刻は消えます。'
  // キャンセルから未対応に戻すと、区分は未定・対応者は空になる（utils/result.ts の revertFromCancelFields）
  if (f === 'キャンセル' && t === '') return '予定は確定に戻り、区分は未定に、対応者・同行者は空になります。'
  if (t === '') return '開始・完了の時刻は消えます。'
  if (f === 'キャンセル') return '予定はキャンセルから確定に戻ります。'
  return null
}

/**
 * withNote: 時刻・予定のキャンセルも一緒に変わる画面（表の結果のボタン。utils/result.ts の resultChange）だけ true
 */
export function resultConfirmOptions(
  s: Pick<Schedule, 'property_name' | 'staff_name' | 'result'> & { status?: string | null },
  to: string,
  withNote = false,
): ConfirmOptions {
  // 予定だけキャンセル（行動予定表から「キャンセル」で入り、結果は空）の行も、今の結果はキャンセルとして見せる
  const from = isCancelledSchedule(s) ? 'キャンセル' : (s.result || '').trim()
  const note = withNote ? resultChangeNote(from, to) : null
  const target = [s.property_name, s.staff_name].filter(Boolean).join('（') + (s.property_name && s.staff_name ? '）' : '')
  return {
    title: '結果を変更しますか？',
    confirmLabel: '変更する',
    // キャンセルにするときは事由を必須にし、備考に足す（2026-12-17 上田さん「キャンセルにしたときは備考に事由を必須としたい」）
    ...(to.trim() === 'キャンセル'
      ? { input: { label: 'キャンセルの事由（備考に入ります）', placeholder: '例：お客様の都合で日程変更', required: true } }
      : {}),
    body: (
      <>
        {target && <div className="cd-result-target">{target}</div>}
        <div className="cd-result-change">
          <span className={`cd-result-tag${tagTone(from)}`}>{resultLabel(from)}</span>
          <span aria-hidden>→</span>
          <span className={`cd-result-tag${tagTone(to.trim())}`}>{resultLabel(to)}</span>
        </div>
        {note && <div className="cd-result-note">{note}</div>}
      </>
    ),
  }
}
