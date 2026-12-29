import type { Schedule } from '../types';
import { isLrtSchedule } from '../types';
import { nowHmJst } from './timeline/dates';

// 差し戻し（管理者が、完了・NG の予定の報告に不備があるときに、コメントを付けて対応者へ返す）。DB は sql/send_back.sql
// 流れ: 差し戻す → 対応者の FE画面に出る（waiting）→ 対応者が「直しました」→ 管理者の未確認に戻る（fixed）→ 確認する

type SendBackFields = Pick<Schedule, 'result' | 'status' | 'work_type' | 'admin_checked_at' | 'send_back_at' | 'send_back_fixed_at'> &
  Partial<Pick<Schedule, 'id' | 'source'>>;

/** waiting: 対応者が直すのを待っている。fixed: 直したので管理者の確認待ち。null: 差し戻していない・確認が済んだ */
export type SendBackState = 'waiting' | 'fixed' | null;

const isCancelled = (s: Pick<Schedule, 'status' | 'result'>): boolean =>
  s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル';

export const sendBackState = (s: SendBackFields): SendBackState => {
  if (!s.send_back_at || s.admin_checked_at || isCancelled(s)) return null;
  return s.send_back_fixed_at ? 'fixed' : 'waiting';
};

/** 差し戻せる予定か: 完了・NG の予定。LRT の予定は予定表の DB に無いので対象にしない。すでに差し戻している間は出さない */
export const canSendBack = (s: SendBackFields): boolean => {
  if (isLrtSchedule(s) || s.work_type === '休暇' || isCancelled(s)) return false;
  const r = (s.result || '').trim();
  return (r === '完了' || r === 'NG') && sendBackState(s) !== 'waiting';
};

/** DB に差し戻しの列があるか（sql/send_back.sql を流す前は false。画面は「差し戻す」を出さない） */
export const hasSendBackColumns = (schedules: Schedule[]): boolean =>
  schedules.some(s => typeof s.id === 'number' && 'send_back_at' in s);

/** 差し戻し中（waiting）・直し済み（fixed）を、差し戻した時刻の古い順に分ける */
export const splitSendBacks = <T extends SendBackFields>(schedules: T[]): { waiting: T[]; fixed: T[] } => {
  const byTime = (a: T, b: T) => (a.send_back_at || '').localeCompare(b.send_back_at || '');
  return {
    waiting: schedules.filter(s => sendBackState(s) === 'waiting').sort(byTime),
    fixed: schedules.filter(s => sendBackState(s) === 'fixed').sort(byTime),
  };
};

/** 差し戻し・直した時刻（日本時間の「12/29 10:20」）。無ければ空 */
export const sendBackTime = (at: string | null | undefined): string => {
  if (!at) return '';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const md = d.toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric' });
  return `${md} ${nowHmJst(d)}`;
};

export const sendBackPatch = (by: string, comment: string, now: string) => ({
  send_back_by: by,
  send_back_at: now,
  send_back_comment: comment.trim(),
  send_back_fixed_at: null,
  send_back_reply: null,
  // 確認済みの予定を差し戻したら、確認は取り消す
  admin_checked_by: null,
  admin_checked_at: null,
});

export const sendBackFixedPatch = (by: string, reply: string, now: string) => ({
  send_back_fixed_at: now,
  send_back_reply: reply.trim() || null,
  // 自分が押したものを自分に通知しない（useRealtimeNotifications）ために、押した人を入れる
  updated_by: by,
});
