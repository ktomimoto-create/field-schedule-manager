import type { Branch, Schedule } from '../types'

const BRANCH_TAG = /\s*\[__branch:\w+__\]/g

/**
 * 保存する備考に拠点の印（[__branch:tokyo__] など）を付けた文字列を返す。
 * - 保存データに notes があれば（null も「空にする」指示として）それを元にする
 * - notes が無い部分更新（表の貼り付け・結果ボタンなど）は、今の予定の備考を元にする
 *   （ここで空として扱うと、貼り付けた行の備考が拠点の印だけに上書きされて消える）
 */
export function notesWithBranch(
  scheduleData: Partial<Schedule>,
  existing: Pick<Schedule, 'notes'> | null | undefined,
  branch: Branch,
): string {
  const base = scheduleData.notes !== undefined ? scheduleData.notes : existing?.notes
  const stripped = (base || '').replace(BRANCH_TAG, '').trim()
  return stripped ? `${stripped}\n\n[__branch:${branch}__]` : `[__branch:${branch}__]`
}
