import { isSameSite } from './route';
import type { LatLng } from './geocode';

// 動態マップで、同じ物件・同じ敷地（100m 以内）の訪問を 1 つのピンにまとめる（2026-12-18 上田さん）。
// まとめないと番号つきのピンが真上に重なり、下の番号が隠れていた。

export interface SiteGroup<T> {
  /** ピンを置く位置（そのまとまりの最初の訪問の位置） */
  ll: LatLng;
  /** 訪問の番号（1 始まり、小さい順） */
  nos: number[];
  items: T[];
}

/** 訪問の並び（番号順）を、同じ敷地ごとにまとめる。離れた順番どうし（1 と 3 など）も同じ敷地ならまとめる */
export const groupBySite = <T>(visits: { no: number; ll: LatLng; item: T }[]): SiteGroup<T>[] => {
  const groups: SiteGroup<T>[] = [];
  for (const v of visits) {
    const g = groups.find(x => isSameSite(x.ll, v.ll));
    if (g) {
      g.nos.push(v.no);
      g.items.push(v.item);
    } else {
      groups.push({ ll: v.ll, nos: [v.no], items: [v.item] });
    }
  }
  return groups;
};

/** ピンに書く番号。1 件は「1」、2 件は「1・2」、3 件以上の続き番号は「1〜3」、それ以外は「1+2」（最初の番号＋ほかの件数） */
export const formatNos = (nos: number[]): string => {
  if (nos.length <= 1) return String(nos[0] ?? '');
  if (nos.length === 2) return `${nos[0]}・${nos[1]}`;
  const consecutive = nos.every((n, i) => i === 0 || n === nos[i - 1] + 1);
  return consecutive ? `${nos[0]}〜${nos[nos.length - 1]}` : `${nos[0]}+${nos.length - 1}`;
};

/** 札の行。物件名がすべて同じなら「物件名 ×2」の 1 行、違えば「番号 物件名」を 1 行ずつ */
export const siteLabelLines = (nos: number[], names: string[]): string[] => {
  const uniq = [...new Set(names)];
  if (names.length <= 1) return names;
  if (uniq.length === 1) return [`${uniq[0]} ×${names.length}`];
  return names.map((n, i) => `${nos[i]} ${n}`);
};
