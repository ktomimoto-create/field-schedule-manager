// 動態マップの「拠点から近い FE」（FE動態 fe-dotai のピン留め一覧を移したもの）。
// 拠点（会社の支店）を選ぶと、勤務中で今の位置が分かる人を、直線距離の近い順に並べる。副作用なし。
import { distanceM } from './feEvents';

interface Pt {
  lat: number;
  lng: number;
}

/** 近い順に並べる人の数 */
export const NEAREST_COUNT = 5;

/** 勤務中（勤務前・勤務終了以外）で位置がある人を、origin からの直線距離の近い順に n 人 */
export const nearestPeople = <T extends { pos: Pt | null; status: string }>(origin: Pt, people: T[], n = NEAREST_COUNT): { person: T; m: number }[] =>
  people
    .filter(p => p.pos && p.status !== 'off' && p.status !== 'done')
    .map(p => ({ person: p, m: distanceM(origin, p.pos as Pt) }))
    .sort((a, b) => a.m - b.m)
    .slice(0, n);

/** 距離の表示（1km 未満は 10m 単位、それ以上は 0.1km 単位） */
export const formatDistance = (m: number): string => (m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`);
