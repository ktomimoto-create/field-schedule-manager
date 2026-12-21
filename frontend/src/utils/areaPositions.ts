import { useEffect, useMemo, useRef, useState } from 'react';
import type { Schedule } from '../types';
import { fetchAddressesByUnit, geocodeAddress, type LatLng } from './geocode';
import { placeTone } from './placeTone';

/** 予定のエリアのキー（県別|エリア。表の人の枠の「回るエリア」と同じ） */
export const areaKeyOf = (s: Pick<Schedule, 'prefecture' | 'area'>) => `${(s.prefecture || '').trim()}|${(s.area || '').trim()}`;

/** エリアの名前（見分けの印 T/C/S/K/Y は外す: 中央区T → 中央区） */
const areaLabelOf = (area: string) => area.trim().replace(/^(.+区)[A-Z]$/, '$1');

/**
 * 住所から、エリアの名前まで（県＋市＋区）を切り出す。「大阪府大阪市城東区野江2丁目」→「大阪府大阪市城東区」。
 * 区だけで調べると別の市の同じ名前の区に当たる（「中区」「福岡県東区」）ので、物件の住所の市まで付けて調べる。住所にエリアの名前が無ければ空
 */
export const areaQueryFromAddress = (address: string, area: string): string => {
  const label = areaLabelOf(area);
  const a = (address || '').trim();
  if (!label || !a) return '';
  const i = a.indexOf(label);
  return i >= 0 ? a.slice(0, i + label.length) : '';
};

/** 物件の住所が無いときに調べる文字（県＋エリア）。市の名前が無いと外れる区（23区以外の「◯区」）は調べない */
export const areaQueryFallback = (prefecture: string, area: string): string => {
  const label = areaLabelOf(area);
  if (!label) return '';
  const tone = placeTone(prefecture || '', area || '');
  const pref = tone?.prefLabel === '23区' || tone?.prefLabel === '東京都下' ? '東京都' : tone?.prefLabel || '';
  if (!pref) return '';
  if (/区$/.test(label) && tone?.prefLabel !== '23区') return '';
  return `${pref}${label}`;
};

/**
 * エリア（県別|エリア）→ その区役所・市役所あたりの位置（国土地理院。この端末に貯めるので 2 回目からはすぐ）。
 * エリアの物件の住所（物件マスタ、無ければ LRT の住所）から「県＋市＋区」を切り出して調べる。分かったものから返す
 */
export const useAreaPositions = (schedules: Schedule[]): Record<string, LatLng | null> => {
  const [pos, setPos] = useState<Record<string, LatLng | null>>({});
  const unit = (s: Schedule) => (s.unit_number || '').trim();
  const key = useMemo(
    () => [...new Set(schedules.filter(s => (s.area || '').trim()).map(s => `${areaKeyOf(s)}#${unit(s)}`))].sort().join(','),
    [schedules],
  );
  const rowsRef = useRef<Schedule[]>([]);
  // 下の effect より先に動くので、調べるときは今の予定を使える
  useEffect(() => {
    rowsRef.current = schedules;
  });
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    (async () => {
      const rows = rowsRef.current.filter(s => (s.area || '').trim());
      const units = [...new Set(rows.map(unit).filter(Boolean))];
      const names = Object.fromEntries(rows.filter(unit).map(s => [unit(s), s.property_name || '']));
      const addr = units.length ? await fetchAddressesByUnit(units, names).catch(() => ({} as Record<string, string>)) : {};
      // エリアごとに調べる文字を 1 つ決める（物件の住所から切り出せたもの、無ければ県＋エリア）
      const queryOf = new Map<string, string>();
      for (const s of rows) {
        const k = areaKeyOf(s);
        if (queryOf.get(k)) continue;
        const lrtAddr = (s.lrt_detail?.address || '').trim();
        const lrtPref = (s.lrt_detail?.prefecture || '').trim();
        const address = addr[unit(s)] || (lrtAddr && lrtPref && !lrtAddr.startsWith(lrtPref) ? `${lrtPref}${lrtAddr}` : lrtAddr);
        const q = areaQueryFromAddress(address, s.area || '') || areaQueryFallback(s.prefecture || '', s.area || '');
        queryOf.set(k, q);
      }
      const next: Record<string, LatLng | null> = {};
      for (const [k, q] of queryOf) {
        if (cancelled) return;
        next[k] = q ? await geocodeAddress(q) : null;
      }
      if (!cancelled) setPos(prev => ({ ...prev, ...next }));
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);
  return pos;
};
