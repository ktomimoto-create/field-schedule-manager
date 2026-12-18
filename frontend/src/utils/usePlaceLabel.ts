import { useEffect, useMemo, useState } from 'react';
import type { Schedule } from '../types';
import { fetchAddressesByUnit } from './geocode';
import { resolvePlace } from './addressResolver';
import { placeTone, type PlaceTone } from './placeTone';

// カードの 4 行目「場所」。予定の県別・エリアが空のときは物件マスタの住所から出す（読むだけ）

/** カードの場所（区・市の名前と、県・方面の丸の色）。県もエリアも分からなければ null */
export type PlaceLabel = PlaceTone | null;

export const usePlaceLabel = (schedules: Schedule[]) => {
  const [master, setMaster] = useState<Record<string, { prefecture: string; area: string }>>({});
  const missing = useMemo(
    () => [...new Set(schedules.filter(s => !(s.prefecture || '').trim() && (s.unit_number || '').trim()).map(s => s.unit_number!.trim()))].filter(u => !(u in master)).sort().join(','),
    [schedules, master]
  );
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    const units = missing.split(',');
    void fetchAddressesByUnit(units).then(addr => {
      if (cancelled) return;
      const next: Record<string, { prefecture: string; area: string }> = {};
      for (const u of units) next[u] = addr[u] ? resolvePlace(addr[u]) : { prefecture: '', area: '' };
      setMaster(prev => ({ ...prev, ...next }));
    }).catch(() => { /* 出せなければエリアだけ */ });
    return () => {
      cancelled = true;
    };
  }, [missing]);

  return (s: Schedule): PlaceLabel => {
    // LRT の予定は県別だけでエリアが無いので、LRT の住所から市まで出す
    const lrtAddress = (s.lrt_detail?.address || '').trim();
    if (!(s.area || '').trim() && lrtAddress) {
      const r = resolvePlace(lrtAddress);
      if (r.prefecture || r.area) return placeTone(r.prefecture || (s.prefecture || '').trim(), r.area);
    }
    const m = master[(s.unit_number || '').trim()];
    return placeTone((s.prefecture || '').trim() || m?.prefecture || '', (s.area || '').trim() || m?.area || '');
  };
};
