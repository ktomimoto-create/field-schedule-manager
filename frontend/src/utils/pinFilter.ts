import type { VisitStage } from './feEvents';
import { isResultClosed } from './result';

// 動態マップの訪問先のピンを、未完了だけ・完了だけにする（specification.md 60 章。2026-12-28 上田さん）

export type PinFilter = 'all' | 'open' | 'done';

/** 選ぶ順 */
export const PIN_FILTERS: readonly PinFilter[] = ['all', 'open', 'done'];

export const PIN_FILTER_LABEL: Record<PinFilter, string> = { all: 'すべて', open: '未完了', done: '完了' };

/**
 * この訪問のピンを出すか。
 * - 未完了: これから行く・移動中・作業中（結果が NG・キャンセルの訪問は、もう行かないので出さない）
 * - 完了: 完了と NG。キャンセルはどちらにも出さない
 */
export const isPinShown = (filter: PinFilter, stage: VisitStage, result: string | null | undefined): boolean => {
  if (filter === 'all') return true;
  const r = (result || '').trim();
  if (filter === 'done') return stage === 'done' || r === 'NG';
  return stage !== 'done' && !isResultClosed(r);
};
