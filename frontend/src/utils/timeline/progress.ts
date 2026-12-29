import type { Schedule } from '../../types'
import { nowHmJst } from './dates'

export type Progress = 'done' | 'active' | 'todo' | 'cancelled'

export const PROGRESS_LABEL: Record<Progress, string> = {
  done: '完了',
  active: '対応中',
  todo: '未着手',
  cancelled: 'キャンセル',
}

type ProgressFields = Pick<Schedule, 'status' | 'result'> & Partial<Pick<Schedule, 'started_at' | 'completed_at' | 'send_back_fixed_at'>>

export const progressOf = (s: ProgressFields): Progress => {
  // 結果欄だけを見る（旧画面は結果を戻しても時刻を消さないので、時刻からは決めない）
  if (s.status === 'cancelled' || s.result === 'キャンセル') return 'cancelled'
  // NG もその日の対応は済んだので完了と同じ扱い（カードの印は ActionCard で「NG」と出す）
  if (s.result === '完了' || s.result === 'NG') return 'done'
  if (s.result === '作業中') return 'active'
  return 'todo'
}

/** 変更前後を比べて「開始」「完了」「差し戻しを直した」になった瞬間だけを拾う（通知用） */
export const detectProgressEvent = (
  prev: ProgressFields | undefined,
  next: ProgressFields,
): { kind: 'start' | 'complete' | 'fixed'; at: string } | null => {
  if (!prev) return null
  if (next.send_back_fixed_at && !prev.send_back_fixed_at) {
    const d = new Date(next.send_back_fixed_at)
    return { kind: 'fixed', at: Number.isNaN(d.getTime()) ? '' : nowHmJst(d) }
  }
  const before = progressOf(prev)
  const after = progressOf(next)
  if (before === after) return null
  if (after === 'done' && before !== 'cancelled') return { kind: 'complete', at: next.completed_at ?? '' }
  if (after === 'active' && before === 'todo') return { kind: 'start', at: next.started_at ?? '' }
  return null
}
