import { useEffect } from 'react';
import { supabase } from '../supabaseClient';
import { readLastActivity } from './useIdleLogout';

/** 開いている間、この間隔で「最後に開いていた時刻」を記録する（マスタ管理の最終ログインの細かさ） */
export const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;

/** sql/last_login.sql の fsm_touch_last_seen()。関数がまだ無い・失敗したときは false */
export async function touchLastSeen(): Promise<boolean> {
  const { error } = await supabase.rpc('fsm_touch_last_seen');
  return !error;
}

/**
 * Waypoint を開いている間（オンラインの間）、最後に開いていた時刻をサーバーに記録する。
 * 開いたとき・タブに戻ってきたときと、5 分おき（その間に操作があったときだけ。開いたまま離席した時間は数えない）に記録する。マスタ管理の「最終ログイン」はこの時刻
 * （2026-12-22 上田さん「最終ログインって、オンラインだった最後の時刻のことだよ」）。
 * 関数がまだ入っていない・失敗したときは、警告を 1 回だけ出して画面は止めない。
 * touch は毎回同じ関数を渡す（変わると数え直す。ふだんは省略して touchLastSeen を使う）。
 */
export function useLastSeenHeartbeat(enabled: boolean, touch: () => Promise<boolean> = touchLastSeen): void {
  useEffect(() => {
    if (!enabled) return;
    let warned = false;
    const beat = () => {
      touch()
        .then(ok => {
          if (!ok && !warned) {
            warned = true;
            console.warn('[最終ログイン] 開いていた時刻を記録できませんでした（sql/last_login.sql が未適用かもしれません）');
          }
        })
        .catch(() => undefined);
    };
    beat();
    const timer = window.setInterval(() => {
      if (Date.now() - (readLastActivity() ?? 0) <= LAST_SEEN_INTERVAL_MS) beat();
    }, LAST_SEEN_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') beat();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, touch]);
}
