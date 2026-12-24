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

/**
 * キャンセルの予定を未対応に戻したときに一緒に書く値: 区分を未定にし、対応者・同行者・移動・コースを外す（担当を決め直す前提）。
 * それ以外の変更では null（区分・対応者は変えない。キャンセルから完了・NG にしたときもそのまま）。
 * 2026-12-22 上田さん「未対応に戻したときは未定になるよね？」→「区分を未定・対応者を空に」
 * （それまでは、キャンセルは表で区分・対応者を空に見せるだけで、戻すとキャンセル前の区分・対応者がそのまま出ていた）
 */
export const revertFromCancelFields = (
  s: { status?: string | null; result?: string | null } | undefined,
  resultValue: string,
): Pick<Schedule, 'division' | 'staff_id' | 'co_worker' | 'transport' | 'course'> & { staff_name: string } | null => {
  if (!s || !isCancelledSchedule(s) || resultValue.trim() !== '') return null
  return { division: '未定', staff_id: null, staff_name: '', co_worker: null, transport: null, course: null }
}

const PARENT_ID_RE = /\[__parent_id:(\d+)__\]/

/**
 * 親の予定がキャンセルの、同行者の子予定（notes の [__parent_id:N__]）を、表示用にキャンセル扱いにする。
 * 親を確定に戻せば子も元に戻る（データは変えない）。変わる行が無ければ同じ配列を返す
 */
export const markCancelledCoWorkerChildren = <T extends Pick<Schedule, 'id' | 'status' | 'result' | 'notes'>>(list: T[]): T[] => {
  const cancelled = new Set<string>()
  for (const s of list) if (isCancelledSchedule(s)) cancelled.add(String(s.id))
  if (cancelled.size === 0) return list
  let changed = false
  const out = list.map(s => {
    const m = s.notes ? PARENT_ID_RE.exec(s.notes) : null
    if (!m || !cancelled.has(m[1]) || s.status === 'cancelled') return s
    changed = true
    return { ...s, status: 'cancelled' as const }
  })
  return changed ? out : list
}

/**
 * 「行動予定へ移行」で移す予定か。まだ移していない予定のうち、キャンセルになったものは移さない（月間予定にだけ残す）。
 * 移したあとにキャンセルになった予定は、行動予定に残る（2026-12-24 富本さん）
 */
export const isPendingTransfer = (s: Pick<Schedule, 'status' | 'result' | 'is_transferred'>): boolean =>
  s.is_transferred !== 1 && !isCancelledSchedule(s)

/** キャンセルの予定は、対応者・同行者・移動・コースを空で見せる（日別予定表。データは変えない） */
export const hideAssigneesIfCancelled = <T extends Pick<Schedule, 'status' | 'result' | 'staff_id' | 'co_worker' | 'transport' | 'course'> & { staff_name?: string }>(s: T): T =>
  isCancelledSchedule(s) ? { ...s, staff_id: null, staff_name: '', co_worker: null, transport: null, course: '' } : s
