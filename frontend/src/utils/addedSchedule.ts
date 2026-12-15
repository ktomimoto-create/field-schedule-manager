import type { Schedule } from '../types'

/**
 * あとから足した予定（「追加」）。
 * 行動予定表では BOX の欄に「追加」と書いて表しているが、BOX 数の欄に入るのは分かりにくいので、
 * アプリでは BOX には出さず、物件名の横に「追加」のバッジを出す（2026-12-15 上田さん）。
 * - BOX が「追加」（行動予定表で追加と書いた行）
 * - アプリの「予定を追加」で入れた予定（取り込みでない）
 */
export const isAddedBox = (box: string | null | undefined): boolean => (box || '').trim() === '追加'

export const isAddedSchedule = (s: Pick<Schedule, 'box' | 'created_by'>): boolean =>
  isAddedBox(s.box) || (!!(s.created_by || '').trim() && (s.created_by || '').trim() !== 'シート取り込み')

/** BOX の欄に出す値（「追加」は出さない） */
export const boxText = (box: string | null | undefined): string => (isAddedBox(box) ? '' : (box || '').trim())
