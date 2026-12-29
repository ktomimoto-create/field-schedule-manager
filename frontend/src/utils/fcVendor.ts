import { supabase } from '../supabaseClient';
import type { Schedule } from '../types';
import { tidyConsignName } from './consignNames';
import { normalizeForSearch } from './peoplePicker';

/**
 * FC の依頼書の業者（表 fc_vendor_visits。FC の同期が西日本の分を書く。sql/fc_vendor.sql）。
 * 2026-12-29 上田さん「依頼番号入れたら、この対応予定業者が対応者に入れば、委託で表記ゆれ起きないと思うけど」
 * → 対応者が空の予定にだけ入れる。手で入れた名前は上書きせず、違うときは表に「依頼書: 縄手産業」と出す。
 * 同じ依頼でも日によって業者が替わるので、依頼番号と業者が行く日の両方で引く。
 */

const withTimeout = <T,>(p: PromiseLike<T>, ms = 15000): Promise<T> =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

/** その依頼・その日の業者。無い・読めない（表がまだ無いときも）なら null */
export async function fetchFcVendor(refno: string, date: string | null | undefined): Promise<string | null> {
  const no = refno.trim();
  if (!/^\d{11}$/.test(no) || !date) return null;
  try {
    const { data, error } = await withTimeout(
      supabase.from('fc_vendor_visits').select('vendor').eq('refno', no).eq('visit_date', date).limit(1),
    );
    return error ? null : data?.[0]?.vendor || null;
  } catch {
    return null; // 補完できなくても入力の妨げにしない
  }
}

/** その日に行く業者を 1 回で読む（依頼番号 → 業者）。読めないときは null（前に読んだ分を残す） */
export async function fetchFcVendorsOfDay(date: string): Promise<Map<string, string> | null> {
  try {
    const { data, error } = await withTimeout(
      supabase.from('fc_vendor_visits').select('refno,vendor').eq('visit_date', date),
    );
    if (error || !data) return null;
    return new Map(data.map((r: { refno: string; vendor: string }) => [r.refno, r.vendor]));
  } catch {
    return null;
  }
}

const isCancelled = (s: Partial<Schedule>) => s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル';
const hasRosterStaff = (s: Partial<Schedule>) => s.staff_id !== null && s.staff_id !== undefined;

/**
 * 業者を対応者に入れてよい予定か（対応者が空・結果がまだ・取消でない）。SQL の fsm_fill_fc_vendors と同じ条件。
 * 区分は見ない（画面から対応者を空で追加すると、区分は初期値の「FTS」で入るため）
 */
export const canFillVendor = (s: Partial<Schedule>): boolean =>
  !hasRosterStaff(s)
  && !(s.staff_name || '').trim()
  && !(s.result || '').trim()
  && !isCancelled(s);

/** 対応者が依頼書の業者と違うときだけ、依頼書の業者の名前を返す。名簿の人が行く予定・空の予定・キャンセルは見比べない */
export function vendorMismatch(s: Partial<Schedule>, vendor: string | null | undefined): string | null {
  const name = (s.staff_name || '').trim();
  if (!vendor || !name || hasRosterStaff(s) || isCancelled(s)) return null;
  const key = (v: string) => normalizeForSearch(tidyConsignName(v));
  return key(name) === key(vendor) ? null : vendor;
}
