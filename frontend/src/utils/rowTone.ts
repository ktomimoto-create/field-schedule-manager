import type { Progress } from './scheduleDisplay';

/**
 * 行動予定の表（GridView）の行の色のクラス。強い順に
 *   キャンセル＝灰 → 管理者の未確認（完了・NG）＝オレンジ → NG＝赤 → 完了＝緑 → 対応中（移動中・作業中）＝黄
 * NG は済んだ扱い（progress = 'done'）だが、結果の札と同じ赤にする（2026-12-18 上田さん「NG だけど緑」）。
 */
export function rowToneClass(p: { cancelled: boolean; unchecked: boolean; progress: Progress; result?: string | null }): string {
  if (p.cancelled) return 'row-cancelled';
  if (p.unchecked) return 'row-unchecked';
  if (p.progress === 'done') return (p.result || '').trim() === 'NG' ? 'row-ng' : 'row-completed';
  if (p.progress === 'working') return 'row-working';
  return '';
}
