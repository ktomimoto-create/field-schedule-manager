// アルコールチェックの 1 日分（とその前の日）の材料を読む。
// 本番: 共有 Supabase の Edge Function「fsm-alcohol-day」（sql/shared/functions/fsm-alcohol-day）に、Waypoint のログインを付けて頼む。
//   中継が Waypoint の予定管理者・開発者かを確かめてから、FE動態が取り込んでいる元データ（fd_ac_*）を
//   FE動態の fetchAcDay と同じ範囲で、その日（cur）と前の日（prev）の 2 日分返す。
// お試しモード: FE動態の見本データ（本番のデータではない）。
import { supabase, talkScriptSupabase } from '../../supabaseClient';
import { withTimeout } from '../withTimeout';
import { demoAcDay } from './demo';
import type { AcDayInput, AcDriverChange, AcNoticeRecord, AcOverrideLog, AcSyncStatus } from './types';

/** FE動態の repo.ts の AcDayData と同じ形 */
export type AcDayData = AcDayInput & { sync: AcSyncStatus[]; changes: AcDriverChange[]; overrideLogs?: AcOverrideLog[]; notices?: AcNoticeRecord[] };

export const prevDateOf = (date: string): string => new Date(Date.parse(`${date}T00:00:00Z`) - 24 * 3600_000).toISOString().slice(0, 10);

type Shared = Pick<AcDayData, 'drivers' | 'vehicles' | 'nameLinks' | 'sync' | 'changes' | 'rsvLinks'>;
type DayPart = Omit<AcDayData, keyof Shared>;

export const fetchAcDays = async (date: string, sandbox: boolean): Promise<{ cur: AcDayData; prev: AcDayData }> => {
  if (sandbox) return { cur: demoAcDay(date), prev: demoAcDay(prevDateOf(date)) };
  const { data: s } = await supabase.auth.getSession();
  const token = s.session?.access_token;
  if (!token) throw new Error('ログインが確かめられません。ログインし直してください');
  const { data, error } = await withTimeout(
    talkScriptSupabase.functions.invoke('fsm-alcohol-day', {
      body: { date },
      headers: { 'x-waypoint-token': token, 'x-waypoint-apikey': (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '' },
    }),
    20_000,
    'アルコールチェックの読み込み'
  );
  if (error) {
    // 中継が返した理由（「予定管理者・開発者だけが見られます」など）があればそれを出す
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === 'function' ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
    throw new Error(body?.error || error.message || '読み込めませんでした');
  }
  const d = data as { shared: Shared; cur: DayPart; prev: DayPart };
  return { cur: { ...d.shared, ...d.cur }, prev: { ...d.shared, ...d.prev } };
};
