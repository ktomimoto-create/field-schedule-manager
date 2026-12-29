import { useEffect, useState } from 'react';
import { fetchFcVendorsOfDay } from '../utils/fcVendor';

const NONE: ReadonlyMap<string, string> = new Map();
// FC の同期は 5 分おき。画面を見ているあいだだけ、同じ間隔で読み直す
const REREAD_MS = 5 * 60_000;

/** 見ている日の依頼書の業者（依頼番号 → 業者）。大阪の画面だけで読む（東京は対象外なので読まない） */
export function useFcVendors(date: string, enabled: boolean): ReadonlyMap<string, string> {
  const [state, setState] = useState<{ date: string; map: ReadonlyMap<string, string> }>({ date: '', map: NONE });
  useEffect(() => {
    if (!enabled || !date) return;
    let alive = true;
    let last = 0;
    const read = async () => {
      last = Date.now();
      const map = await fetchFcVendorsOfDay(date);
      if (alive && map) setState({ date, map });
    };
    const tick = () => {
      if (document.visibilityState === 'visible' && Date.now() - last >= REREAD_MS) void read();
    };
    void read();
    const timer = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [date, enabled]);
  return enabled && state.date === date ? state.map : NONE;
}
