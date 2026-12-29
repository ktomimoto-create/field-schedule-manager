import type { Stage } from './stage';

/**
 * 行動予定の表の行の色（強い順）。
 * キャンセル＝灰 → 差し戻し中＝赤紫 → 管理者の未確認＝オレンジ → NG＝赤 → 完了＝緑 → 作業中＝黄 → 移動中＝青（動態マップの色と同じ）→ まだ＝色なし
 */
export function rowToneClass(p: { cancelled: boolean; unchecked: boolean; sentBack?: boolean; stage: Stage; result?: string | null }): string {
  if (p.cancelled) return 'row-cancelled';
  if (p.sentBack) return 'row-sent-back';
  if (p.unchecked) return 'row-unchecked';
  if (p.stage === 'done') return (p.result || '').trim() === 'NG' ? 'row-ng' : 'row-completed';
  if (p.stage === 'working') return 'row-working';
  if (p.stage === 'moving') return 'row-moving';
  return '';
}
