import type { Schedule } from '../types';
import { prefKeyFromArea } from './placeTone';

/**
 * 県別が空の予定に、エリアから県別を入れて表示する。
 * 行動予定表に直接足された予定は県別の欄が空のことが多いため。
 * 決め方 1: 号機の物件マスタの住所から決めた県別（prefByUnit。号機 → 県別。App が resolveAddress で作る）。
 * 決め方 2: 同じエリアのほかの予定で一番多い県別（同数で並ぶときは決めない）。
 * 決め方 3: 区・市の名前から決める（placeTone の一覧。印付きの区か、1 つの県にしか無い名前だけ）。
 * DB は書き換えない（表示用の配列だけを作る）。入れるものが無ければ元の配列を返す。
 */
export function fillPrefectureFromArea(schedules: Schedule[], prefByUnit: Record<string, string> = {}): Schedule[] {
  const counts = new Map<string, Map<string, number>>();
  for (const s of schedules) {
    const area = (s.area || '').trim();
    const pref = (s.prefecture || '').trim();
    if (!area || !pref) continue;
    let m = counts.get(area);
    if (!m) counts.set(area, (m = new Map()));
    m.set(pref, (m.get(pref) || 0) + 1);
  }

  const best = new Map<string, string>();
  counts.forEach((m, area) => {
    let top = '';
    let topCount = 0;
    let tie = false;
    m.forEach((n, pref) => {
      if (n > topCount) { top = pref; topCount = n; tie = false; }
      else if (n === topCount) tie = true;
    });
    if (top && !tie) best.set(area, top);
  });

  let changed = false;
  const out = schedules.map(s => {
    if ((s.prefecture || '').trim()) return s;
    const area = (s.area || '').trim();
    const pref = prefByUnit[(s.unit_number || '').trim()] || best.get(area) || prefKeyFromArea(area);
    if (!pref) return s;
    changed = true;
    return { ...s, prefecture: pref };
  });
  return changed ? out : schedules;
}
