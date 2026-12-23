import { useEffect, useState } from 'react';
import { presenceStateAt, type PresenceState } from '../utils/presenceState';
import { readLastActivity } from './useIdleLogout';

const CHECK_EVERY_MS = 30 * 1000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

export interface MyPresence {
  state: PresenceState;
  /** 状態が変わったときの、最後に操作した時刻 */
  activeAt: number;
}

/**
 * 自分の状態（オンライン・退席中・オフライン）。変わったときだけ新しい値を返す。
 * 同じブラウザのほかのタブでの操作も数える（最後の操作の時刻は useIdleLogout が localStorage に書いている）。
 */
export function usePresenceState(enabled: boolean): MyPresence {
  const [mine, setMine] = useState<MyPresence>(() => ({ state: 'online', activeAt: Date.now() }));
  useEffect(() => {
    if (!enabled) return;
    let lastHere = Date.now(); // 開いたことも操作に数える
    const check = () => {
      const now = Date.now();
      const activeAt = Math.max(lastHere, readLastActivity() ?? 0);
      const state = presenceStateAt(activeAt, now);
      setMine(prev => (prev.state === state ? prev : { state, activeAt }));
    };
    const onActivity = () => {
      lastHere = Date.now();
      check();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') onActivity();
    };
    check();
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity, { capture: true });
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [enabled]);
  return mine;
}
