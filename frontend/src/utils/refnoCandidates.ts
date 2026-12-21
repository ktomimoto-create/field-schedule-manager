import { supabase } from '../supabaseClient';
import type { Schedule } from '../types';

/**
 * 依頼番号の候補（FC の依頼一覧 fc_requests から、号機と依頼日で探す）。
 * - 依頼日は予定日の 30 日前〜当日（後日対応の予定があるため。2026-10〜12 の障害 716 件で、依頼日から 30 日以内が 96%）
 * - DB の自動補完（sql/refno_autofill.sql）は、候補が 1 件のときだけ入れる（今日と先の予定は 3 日前まで・過ぎた日は 14 日前まで）
 * - ほかの予定（取消を除く）ですでに使われている番号は「使用中」として出す（選べない）
 * - 候補が 1 件なら DB が自動で入れる。2 件以上・自動で入らなかったときに、表の「要入力」から選ぶ
 * - 2026-12-21 上田さん「依頼番号は自動で入るようにして（候補が2件あるときは要入力押したら出てきて選べるように）」
 */
export interface FcRequestRow {
  refno: string;
  request_date: string;
  property_name: string | null;
}

export interface UsedRow {
  id: number | string;
  request_number: string | null;
  date: string;
  property_name: string | null;
}

export interface RefnoCandidate {
  refno: string;
  requestDate: string;
  propertyName: string;
  /** ほかの予定で使っていれば、その予定 */
  usedBy: { date: string; propertyName: string } | null;
}

/** 候補にする依頼日の幅（日） */
export const CANDIDATE_DAYS = 30;

/** 依頼日の範囲（予定日の 30 日前〜当日） */
export const candidateRange = (date: string): { from: string; to: string } => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - CANDIDATE_DAYS);
  return { from: d.toISOString().slice(0, 10), to: date };
};

/** 候補に並べる（新しい依頼から。選べるものを先に） */
export const toCandidates = (fc: FcRequestRow[], used: UsedRow[], selfId: number | string): RefnoCandidate[] =>
  fc
    .map(f => {
      const u = used.find(x => x.id !== selfId && (x.request_number || '').trim() === f.refno);
      return {
        refno: f.refno,
        requestDate: f.request_date,
        propertyName: f.property_name || '',
        usedBy: u ? { date: u.date, propertyName: u.property_name || '' } : null,
      };
    })
    .sort((a, b) =>
      Number(!!a.usedBy) - Number(!!b.usedBy) || b.requestDate.localeCompare(a.requestDate) || b.refno.localeCompare(a.refno)
    );

/** 予定 1 件の候補を読む */
export const listRefnoCandidates = async (s: Pick<Schedule, 'id' | 'date' | 'unit_number'>): Promise<RefnoCandidate[]> => {
  const unit = (s.unit_number || '').trim();
  if (!unit || !s.date) return [];
  const { from, to } = candidateRange(s.date);
  const { data: fc, error } = await supabase
    .from('fc_requests')
    .select('refno, request_date, property_name')
    .eq('unit_number', unit)
    .gte('request_date', from)
    .lte('request_date', to);
  if (error) throw new Error(error.message);
  const rows = (fc || []) as FcRequestRow[];
  if (rows.length === 0) return [];
  const { data: used, error: e2 } = await supabase
    .from('schedules')
    .select('id, request_number, date, property_name')
    .in('request_number', rows.map(r => r.refno))
    .neq('status', 'cancelled');
  if (e2) throw new Error(e2.message);
  return toCandidates(rows, (used || []) as UsedRow[], s.id);
};
