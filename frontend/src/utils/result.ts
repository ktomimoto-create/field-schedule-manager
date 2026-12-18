import type { Schedule } from '../types'

/** 行動予定の結果（行動予定表の「結果」の欄と同じ言葉）。空は未対応 */
export type ResultChoice = '完了' | 'NG' | 'キャンセル' | ''

/** 結果の選択肢（表の結果のボタンを押したときに出す順） */
export const RESULT_CHOICES: { value: ResultChoice; label: string }[] = [
  { value: '完了', label: '完了' },
  { value: 'NG', label: 'NG' },
  { value: 'キャンセル', label: 'キャンセル' },
  { value: '', label: '未対応に戻す' },
]

/** その日の対応が済んだ結果（完了・NG・キャンセル）。残件数では済んだ扱いにする */
export const isResultClosed = (result: string | null | undefined): boolean => {
  const r = (result || '').trim()
  return r === '完了' || r === 'NG' || r === 'キャンセル'
}

/** キャンセルの事由を備考の後ろに足す（備考が空なら事由だけ） */
export const appendCancelReason = (notes: string | null | undefined, reason: string): string => {
  const n = (notes || '').trim()
  const r = `キャンセル事由：${reason.trim()}`
  return n ? `${n} / ${r}` : r
}

/** 画面に出す結果の文字。空なら「未対応」 */
/** キャンセルの予定（予定がキャンセル、または結果がキャンセル）。ガント・時間軸には出さない */
export const isCancelledSchedule = (s: { status?: string | null; result?: string | null }): boolean =>
  s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル'

export const resultLabel = (result: string | null | undefined): string => (result || '').trim() || '未対応'

/**
 * 結果を選んだときに書く値。
 * - 完了・NG: 今の時刻を完了の時刻にし、開始が空なら開始にも入れる
 * - キャンセル: 時刻を消し、予定もキャンセルにする（行動予定表の結果「キャンセル」と同じ扱い）
 * - 未対応に戻す: 時刻を消す（開始だけ残ると「対応中」に見えるため）
 * - キャンセルの予定をほかの結果にしたときは、予定を確定に戻す
 */
export const resultChange = (
  s: Pick<Schedule, 'result' | 'status' | 'started_at'>,
  choice: ResultChoice,
  nowHm: string,
): { result: ResultChoice; startedAt: string | null; completedAt: string | null; status?: 'cancelled' | 'confirmed' } => {
  if (choice === 'キャンセル') return { result: choice, startedAt: null, completedAt: null, status: 'cancelled' }
  const wasCancelled = s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル'
  const base = choice === ''
    ? { result: choice, startedAt: null, completedAt: null }
    : { result: choice, startedAt: s.started_at || nowHm, completedAt: nowHm }
  return wasCancelled ? { ...base, status: 'confirmed' } : base
}
