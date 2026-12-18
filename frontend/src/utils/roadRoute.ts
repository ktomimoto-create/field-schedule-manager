// 地図に引く訪問の順の線を、直線ではなく実際の道に沿わせる（Google Maps の Routes。2026-12-18 上田さんの依頼）。
// ・車で、いちばん道のりが短いルートを選ぶ（候補を出させて distanceMeters が最小のもの）
// ・直線で 5km 以内の区間は高速道路を使わない（それより遠い区間だけ高速を許す）
// ・同じ区間は 1 回だけ問い合わせる（ページを開いている間は覚えておく）
// 問い合わせに失敗した区間は直線のままにする。

export interface RoutePoint {
  lat: number;
  lng: number;
}

/** 直線でこの距離以内の区間は高速道路を使わない */
export const AVOID_HIGHWAY_KM = 5;

export const straightKm = (a: RoutePoint, b: RoutePoint): number => {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** 区間の覚え場所のキー（約 1m の精度でそろえる） */
export const legKey = (a: RoutePoint, b: RoutePoint): string =>
  `${a.lat.toFixed(5)},${a.lng.toFixed(5)}>${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;

/** ルートの候補から、道のりがいちばん短いものを選ぶ（道のりの分からない候補は後ろに回す） */
export const pickShortest = <T extends { distanceMeters?: number | null; path?: unknown[] | null }>(routes: T[] | null | undefined): T | null => {
  const usable = (routes ?? []).filter(r => (r.path?.length ?? 0) >= 2);
  if (usable.length === 0) return null;
  return usable.reduce((best, r) => ((r.distanceMeters ?? Infinity) < (best.distanceMeters ?? Infinity) ? r : best));
};

const cache = new Map<string, Promise<RoutePoint[] | null>>();

/** 1 区間の道に沿った線。取れなければ null（呼ぶ側で直線にする） */
export const fetchRoadLeg = (a: RoutePoint, b: RoutePoint): Promise<RoutePoint[] | null> => {
  const key = legKey(a, b);
  const hit = cache.get(key);
  if (hit) return hit;
  const p = (async () => {
    try {
      const { Route } = (await google.maps.importLibrary('routes')) as google.maps.RoutesLibrary;
      const res = await Route.computeRoutes({
        origin: a,
        destination: b,
        travelMode: 'DRIVING',
        routeModifiers: { avoidHighways: straightKm(a, b) <= AVOID_HIGHWAY_KM },
        computeAlternativeRoutes: true,
        fields: ['path', 'distanceMeters'],
      });
      const best = pickShortest(res.routes);
      return best?.path ? best.path.map(p => ({ lat: p.lat, lng: p.lng })) : null;
    } catch {
      return null;
    }
  })();
  cache.set(key, p);
  // 失敗した区間は覚えず、次に開いたときにもう一度問い合わせる
  p.then(r => {
    if (!r) cache.delete(key);
  });
  return p;
};

/** 点の並び（1→2→3…）を、区間ごとに道に沿った線へ置き換えてつなぐ。取れない区間は直線 */
export const fetchRoadPath = async (points: RoutePoint[]): Promise<RoutePoint[]> => {
  if (points.length < 2) return points;
  const legs = await Promise.all(points.slice(1).map((b, i) => fetchRoadLeg(points[i], b)));
  const out: RoutePoint[] = [points[0]];
  legs.forEach((leg, i) => {
    const seg = leg && leg.length >= 2 ? leg : [points[i], points[i + 1]];
    out.push(...seg.slice(1));
  });
  return out;
};
