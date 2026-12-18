import type { LatLng } from './geocode';

// 動態マップを最初に開いたときに地図へ入れる点。
// その日の予定の訪問先（号機 → 位置）を全部。位置が 1 つも分からなければ、FE の位置。

export interface FitPerson {
  /** その日の予定の号機 */
  units: (string | null | undefined)[];
  /** FE のいちばん新しい位置 */
  pos: LatLng | null;
}

export const dayFitPoints = (people: FitPerson[], sitePos: Record<string, LatLng | null>): LatLng[] => {
  const seen = new Set<string>();
  const sites: LatLng[] = [];
  for (const p of people) {
    for (const u of p.units) {
      const unit = (u || '').trim();
      if (!unit || seen.has(unit)) continue;
      seen.add(unit);
      const ll = sitePos[unit];
      if (ll) sites.push({ lat: ll.lat, lng: ll.lng });
    }
  }
  if (sites.length > 0) return sites;
  return people.flatMap(p => (p.pos ? [{ lat: p.pos.lat, lng: p.pos.lng }] : []));
};
