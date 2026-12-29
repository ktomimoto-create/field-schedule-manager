import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Schedule } from '../types';
import { fetchAddressesByUnit } from './geocode';
import { resolvePlace } from './addressResolver';
import { placeTone, type PlaceTone } from './placeTone';

// カードの 4 行目「場所」。予定の県別・エリアが空のときは物件マスタの住所から出す（読むだけ）

/** カードの場所（区・市の名前と、県・方面の丸の色）。県もエリアも分からなければ null */
export type PlaceLabel = PlaceTone | null;

// 物件マスタの住所から読めた県別・エリア（号機ごと）。画面を切り替えて戻ったときに読み直して描き直さないよう覚えておく（2026-12-23）。
// 読めなかった号機は覚えない（あとでマスタに入ったら、次に画面を開いたときに読める）
const knownPlaces: Record<string, { prefecture: string; area: string }> = {};
// 読めなかった号機は 10 分だけ覚える（画面を切り替えるたびに同じ号機を問い合わせて描き直さない）
const UNKNOWN_TTL_MS = 10 * 60_000;
const unknownUntil: Record<string, number> = {};
const NO_PLACE = { prefecture: '', area: '' };
const initialMaster = () => {
  const now = Date.now();
  const m: Record<string, { prefecture: string; area: string }> = { ...knownPlaces };
  for (const [u, until] of Object.entries(unknownUntil)) if (until > now && !(u in m)) m[u] = NO_PLACE;
  return m;
};

export const usePlaceLabel = (schedules: Schedule[]) => {
  const [master, setMaster] = useState<Record<string, { prefecture: string; area: string }>>(initialMaster);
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
      for (const u of units) {
        next[u] = addr[u] ? resolvePlace(addr[u]) : { prefecture: '', area: '' };
        if (addr[u]) knownPlaces[u] = next[u];
        else unknownUntil[u] = Date.now() + UNKNOWN_TTL_MS;
      }
      setMaster(prev => ({ ...prev, ...next }));
    }).catch(() => { /* 出せなければエリアだけ */ });
    return () => {
      cancelled = true;
    };
  }, [missing]);

  // 並べ替え（月間予定の計算の使い回し）にも使うので、読めた住所が変わったときだけ新しくする
  return useCallback((s: Schedule): PlaceLabel => {
    // LRT の予定は県別だけでエリアが無いので、LRT の住所から市まで出す
    const lrtAddress = (s.lrt_detail?.address || '').trim();
    if (!(s.area || '').trim() && lrtAddress) {
      const r = resolvePlace(lrtAddress);
      if (r.prefecture || r.area) return placeTone(r.prefecture || (s.prefecture || '').trim(), r.area);
    }
    const m = master[(s.unit_number || '').trim()];
    return placeTone((s.prefecture || '').trim() || m?.prefecture || '', (s.area || '').trim() || m?.area || '');
  }, [master]);
};
