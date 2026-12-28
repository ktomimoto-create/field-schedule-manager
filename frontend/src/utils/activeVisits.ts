import type { VisitState } from './feEvents';

// 動態マップの「残り」・進みのバー・次の訪問・遅れと、FE画面の件数・次のボタンで数える訪問（specification.md 61・62 章。2026-12-28 上田さん）

/**
 * その日に行く（行った）訪問だけにする。
 * - 結果がキャンセルの訪問は数えない（予定の状態が確定のままでも）
 * - 結果が NG の訪問は、行って終わったので済んだものにする
 */
export const activeVisitsOf = (visits: VisitState[]): VisitState[] =>
  visits
    .filter(v => (v.schedule.result || '').trim() !== 'キャンセル')
    .map(v => (v.stage !== 'done' && (v.schedule.result || '').trim() === 'NG' ? { ...v, stage: 'done' as const } : v));

/** 次の訪問: 移動中・作業中があればそれ、無ければ最初の未着手 */
export const nextVisitOf = (active: VisitState[]): VisitState | null =>
  active.find(v => v.stage === 'moving' || v.stage === 'working') ?? active.find(v => v.stage === 'todo') ?? null;
