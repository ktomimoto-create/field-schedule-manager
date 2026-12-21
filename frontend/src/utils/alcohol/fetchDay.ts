// アルコールチェックの 1 日分の材料を読む。
// 本番: 共有 Supabase の Edge Function「fsm-alcohol-day」（sql/shared/functions/fsm-alcohol-day）に、Waypoint のログインを付けて頼む。
//   中継が Waypoint の予定管理者・開発者かを確かめてから、FE動態が取り込んでいる元データ（fd_ac_*）を返す。
// お試しモード: FE動態の見本データ（本番のデータではない）。
import { supabase, talkScriptSupabase } from '../../supabaseClient';
import { withTimeout } from '../withTimeout';
import { demoAcDay } from './demo';
import type { AcDayInput, AcDriverChange, AcSyncStatus } from './types';

export type AcDayData = AcDayInput & { sync: AcSyncStatus[]; changes: AcDriverChange[]; prevDate: string };

const prevDateOf = (date: string): string => new Date(Date.parse(`${date}T00:00:00+09:00`) - 15 * 3600_000).toISOString().slice(0, 10);

export const fetchAcDay = async (date: string, sandbox: boolean): Promise<AcDayData> => {
  if (sandbox) return { ...demoAcDay(date), prevDate: prevDateOf(date) };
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
  const d = data as AcDayInput & { prev: string; sync: AcSyncStatus[]; changes: AcDriverChange[] };
  return { ...d, date, prevDate: d.prev || prevDateOf(date) };
};
