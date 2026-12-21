// 動態マップの「作業中の可能性」（FE動態 fe-dotai の fd_dwell・status.ts を移したもの）。副作用なし。
// 到着が押されていない訪問先の近くに、15 分以上とどまっている人を見つける（到着の押し忘れ）。
//
// 判定（fe-dotai と同じ）: 最新の位置が、まだ到着していない訪問先から 150m 以内なら、その訪問先について
//   「最後に 200m より離れていた位置」より後の最初の位置の時刻を、とどまり始めた時刻とする（150m／200m は GPS の揺れの余裕）。
// fe-dotai は DB の関数で計算していたが、Waypoint では候補の人（最新の位置が訪問先の近く）だけ位置の履歴を読んで画面で計算する。
import { distanceM } from './feEvents';

interface Pt {
  lat: number;
  lng: number;
}

/** 訪問先からこの距離以内なら「近くにいる」 */
export const DWELL_NEAR_M = 150;
/** この距離より離れた位置があれば、そこでとどまりが途切れたとみなす */
export const DWELL_FAR_M = 200;
/** この分数以上とどまっていたら「作業中の可能性」を出す */
export const DWELL_MIN = 15;

/** 最新の位置から 150m 以内にある、まだ到着していない訪問先のうち一番近いもの */
export const dwellCandidate = <T extends { site: Pt | null }>(pos: Pt, visits: T[]): T | null => {
  let best: { v: T; m: number } | null = null;
  for (const v of visits) {
    if (!v.site) continue;
    const m = distanceM(pos, v.site);
    if (m <= DWELL_NEAR_M && (!best || m < best.m)) best = { v, m };
  }
  return best?.v ?? null;
};

/**
 * 位置の履歴（古い順・最新の位置を含む）と訪問先 → とどまり始めた時刻（ms）。
 * 最新の位置が 150m より遠い・履歴が無いときは null
 */
export const dwellSince = (positions: (Pt & { at: string })[], site: Pt): number | null => {
  if (positions.length === 0) return null;
  const last = positions[positions.length - 1];
  if (distanceM(last, site) > DWELL_NEAR_M) return null;
  let start = 0;
  for (let i = positions.length - 1; i >= 0; i--) {
    if (distanceM(positions[i], site) > DWELL_FAR_M) {
      start = i + 1;
      break;
    }
  }
  return Date.parse(positions[start].at);
};

/** とどまっている分数（最新の位置の時刻まで）。15 分に満たなければ null */
export const dwellMinutes = (sinceMs: number | null, lastAtIso: string): number | null => {
  if (sinceMs == null) return null;
  const m = Math.floor((Date.parse(lastAtIso) - sinceMs) / 60_000);
  return m >= DWELL_MIN ? m : null;
};
