// アルコールチェックの 1 日分（とその前の日）の材料を読む。
// 本番: 共有 Supabase の Edge Function「fsm-alcohol-day」（sql/shared/functions/fsm-alcohol-day）に、Waypoint のログインを付けて頼む。
//   中継が Waypoint の予定管理者・開発者かを確かめてから、FE動態が取り込んでいる元データ（fd_ac_*）を
//   FE動態の fetchAcDay と同じ範囲で、その日（cur）と前の日（prev）の 2 日分返す。
// お試しモード: FE動態の見本データ（本番のデータではない）。
import { supabase, talkScriptSupabase } from '../../supabaseClient';
import { withTimeout } from '../withTimeout';
import { demoAcDay } from './demo';
import { applyAcEdit, type AcEdit } from './edit';
import type { AcDayInput, AcDriverChange, AcNoticeRecord, AcOverrideLog, AcSyncStatus } from './types';

/** FE動態の repo.ts の AcDayData と同じ形 */
export type AcDayData = AcDayInput & { sync: AcSyncStatus[]; changes: AcDriverChange[]; overrideLogs?: AcOverrideLog[]; notices?: AcNoticeRecord[] };

export const prevDateOf = (date: string): string => new Date(Date.parse(`${date}T00:00:00Z`) - 24 * 3600_000).toISOString().slice(0, 10);

type Shared = Pick<AcDayData, 'drivers' | 'vehicles' | 'nameLinks' | 'sync' | 'changes' | 'rsvLinks'>;
type DayPart = Omit<AcDayData, keyof Shared>;

/** 中継（fsm-alcohol-day）に Waypoint のログインを付けて頼む。中継が返した理由（「予定管理者・開発者だけが見られます」など）があればそれを出す */
const callRelay = async (body: Record<string, unknown>, what: string): Promise<unknown> => {
  const { data: s } = await supabase.auth.getSession();
  const token = s.session?.access_token;
  if (!token) throw new Error('ログインが確かめられません。ログインし直してください');
  const { data, error } = await withTimeout(
    talkScriptSupabase.functions.invoke('fsm-alcohol-day', {
      body,
      headers: { 'x-waypoint-token': token, 'x-waypoint-apikey': (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '' },
    }),
    30_000,
    what
  );
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const res = ctx && typeof ctx.json === 'function' ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
    throw new Error(res?.error || error.message || '読み込めませんでした');
  }
  return data;
};

/** お試しモードで直した分。画面を読み込み直すまでの間だけ覚える（本番には送らない） */
const demoEdits: AcEdit[] = [];

/** 区分の修正・紐付け・名簿の確認を保存する。本番は中継が役割を確かめて、FE動態と同じ表に書く */
export const saveAcEdit = async (edit: AcEdit, sandbox: boolean): Promise<void> => {
  if (sandbox) {
    demoEdits.push(edit);
    return;
  }
  const r = (await callRelay({ edit }, 'アルコールチェックの保存')) as { ok?: boolean } | null;
  if (r?.ok !== true) throw new Error('保存できたか確かめられませんでした。読み直して確かめてください');
};

export const fetchAcDays = async (date: string, sandbox: boolean): Promise<{ cur: AcDayData; prev: AcDayData }> => {
  if (sandbox) return { cur: demoEdits.reduce(applyAcEdit, demoAcDay(date) as AcDayData), prev: demoEdits.reduce(applyAcEdit, demoAcDay(prevDateOf(date)) as AcDayData) };
  const d = (await callRelay({ date }, 'アルコールチェックの読み込み')) as { shared: Shared; cur: DayPart; prev: DayPart };
  return { cur: { ...d.shared, ...d.cur }, prev: { ...d.shared, ...d.prev } };
};

/** 月全体の材料（FE動態の fetchAcMonth と同じ範囲。月・年の表に使う）。お試しモードは見本のデータ */
export const fetchAcMonth = async (month: string, sandbox: boolean): Promise<AcDayInput> => {
  if (sandbox) {
    const t = new Date();
    const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    return { ...demoAcDay(today), date: `${month}-01` };
  }
  const d = (await callRelay({ month }, 'アルコールチェックの月の読み込み')) as { month: AcDayInput };
  return d.month;
};
