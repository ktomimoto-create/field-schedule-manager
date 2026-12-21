// 動態マップの「通った道」（FE動態 fe-dotai の track を移したもの）。
// FE画面でボタンを押した地点（記録の lat・lng）と、画面を開いている間に送った位置の履歴（fe_positions）を
// 時刻の順につなぐ。近すぎる点（測位のぶれ）は間引く。副作用なし。

export interface TrailPoint {
  lat: number;
  lng: number;
  /** ISO */
  at: string;
}

/** 前の点からこれより近い点は、同じ場所のぶれとして捨てる（m） */
export const TRAIL_MIN_STEP_M = 15;

const distanceM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** ボタンの記録と位置の履歴 → 通った道の点（古い順）。2 点に満たなければ線は引かない（呼ぶ側で判断） */
export const buildTrail = (
  events: { lat: number | null; lng: number | null; occurred_at: string }[],
  positions: { lat: number; lng: number; recorded_at: string }[]
): TrailPoint[] => {
  const all: TrailPoint[] = [
    ...events.filter(e => e.lat != null && e.lng != null).map(e => ({ lat: e.lat as number, lng: e.lng as number, at: e.occurred_at })),
    ...positions.map(p => ({ lat: p.lat, lng: p.lng, at: p.recorded_at })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const out: TrailPoint[] = [];
  for (const p of all) {
    const prev = out[out.length - 1];
    if (prev && distanceM(prev, p) < TRAIL_MIN_STEP_M) continue;
    out.push(p);
  }
  return out;
};
