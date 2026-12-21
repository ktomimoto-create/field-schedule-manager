// 予定完了確定（管理者がその日・その拠点の予定を確定すると、確定を取り消すまで誰もその日の予定を変更できなくなる。管理者も同じ）
// DB: sql/day_close.sql（表 fsm_day_closes・関数 fsm_close_day / fsm_reopen_day・schedules のトリガー）
// 表がまだ無い（SQL を流す前）ときは unavailable を返し、画面は確定のボタンを出さない。
import { supabase } from '../supabaseClient';
import { withTimeout } from './withTimeout';
import { resolveScheduleBranch, type Branch, type Schedule } from '../types';

export interface DayClose {
  work_date: string;
  branch: Branch;
  closed_by: string | null;
  closed_at: string;
}

export const DAY_CLOSED_MESSAGE =
  'この日の予定は管理者が「予定完了確定」したので、変更できません。直したいときは予定管理者に連絡してください。';
/** 予定管理者向け: 管理者も、確定を取り消してからでないと変えられない */
export const DAY_CLOSED_MESSAGE_ADMIN =
  'この日の予定は「予定完了確定」しているので、変更できません。直すときは、表の右上の「完了確定」の札の鍵のボタンで確定を取り消してから直してください。';

const SANDBOX_KEY = 'field_app_sandbox_day_closes';
const readSandbox = (): DayClose[] => {
  try {
    const v = JSON.parse(localStorage.getItem(SANDBOX_KEY) || '[]');
    return Array.isArray(v) ? (v as DayClose[]) : [];
  } catch {
    return [];
  }
};
const writeSandbox = (list: DayClose[]) => {
  try { localStorage.setItem(SANDBOX_KEY, JSON.stringify(list)); } catch { /* 保存できない環境では何もしない */ }
};

export const findDayClose = (list: DayClose[], date: string | null | undefined, branch: Branch): DayClose | null =>
  (date && list.find(c => c.work_date === date && c.branch === branch)) || null;

/** その予定の日・拠点が確定済みか */
export const scheduleDayClose = (
  list: DayClose[],
  s: Pick<Schedule, 'date' | 'branch' | 'notes'> | null | undefined
): DayClose | null => (s ? findDayClose(list, s.date, resolveScheduleBranch(s as Schedule)) : null);

/** 確定した時刻（JST の HH:MM） */
export const dayCloseHm = (c: DayClose): string => {
  const d = new Date(c.closed_at);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
};

export const listDayCloses = async (fromDate: string, sandbox: boolean): Promise<{ closes: DayClose[]; unavailable: boolean }> => {
  if (sandbox) return { closes: readSandbox().filter(c => c.work_date >= fromDate), unavailable: false };
  const { data, error } = await supabase
    .from('fsm_day_closes')
    .select('work_date, branch, closed_by, closed_at')
    .gte('work_date', fromDate)
    .order('work_date', { ascending: true });
  if (error) return { closes: [], unavailable: true };
  return { closes: (data || []) as DayClose[], unavailable: false };
};

export const closeDay = async (date: string, branch: Branch, sandbox: boolean, closedBy: string): Promise<DayClose> => {
  if (sandbox) {
    const list = readSandbox();
    const found = findDayClose(list, date, branch);
    if (found) return found;
    const row: DayClose = { work_date: date, branch, closed_by: closedBy, closed_at: new Date().toISOString() };
    writeSandbox([...list, row]);
    return row;
  }
  const { data, error } = await withTimeout(
    supabase.rpc('fsm_close_day', { p_date: date, p_branch: branch }),
    15_000,
    '予定完了確定'
  );
  if (error) throw new Error(error.message || '予定完了確定ができませんでした');
  return data as DayClose;
};

export const reopenDay = async (date: string, branch: Branch, sandbox: boolean): Promise<void> => {
  if (sandbox) {
    writeSandbox(readSandbox().filter(c => !(c.work_date === date && c.branch === branch)));
    return;
  }
  const { error } = await withTimeout(
    supabase.rpc('fsm_reopen_day', { p_date: date, p_branch: branch }),
    15_000,
    '確定の取り消し'
  );
  if (error) throw new Error(error.message || '確定を取り消せませんでした');
};

/** 月のカレンダー用: その日・その拠点の状態 */
export type DayCloseState = 'closed' | 'open' | 'none' | 'future';
export const dayCloseState = (
  list: DayClose[],
  date: string,
  branch: Branch,
  today: string,
  hasSchedules: boolean
): DayCloseState => {
  if (findDayClose(list, date, branch)) return 'closed';
  if (date > today) return 'future';
  return hasSchedules ? 'open' : 'none';
};
