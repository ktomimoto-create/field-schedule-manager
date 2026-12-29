import type { Schedule } from '../types';
import { getShortName, isLrtSchedule } from '../types';
import { nowHmJst } from './timeline/dates';
import { sendBackState } from './sendBack';

/** 確認待ちの判定に使う項目 */
type CheckFields = Pick<Schedule, 'date' | 'result' | 'status' | 'work_type' | 'admin_checked_at' | 'send_back_at' | 'send_back_fixed_at'> & Partial<Pick<Schedule, 'id' | 'source'>>;

/** 管理者の確認が要る結果（対応者が終わらせた結果） */
const CHECK_TARGET = new Set(['完了', 'NG']);

/**
 * 管理者の確認待ちか: 今日以降の予定で、結果が完了・NG、まだ確認していないもの。
 * 差し戻して対応者が直すのを待っている予定は数えない。直した予定は、何日後でも確認待ちに戻す（utils/sendBack.ts）。
 * LRT から読み込んだ予定は対象にしない。今日より前の日の分は確認済みとして扱う（入れたときに過去の完了がすべて未確認にならないように）。
 */
export const needsAdminCheck = (
  s: CheckFields,
  today: string
): boolean => {
  // LRT（工事進行管理）から読み込んだ予定は予定表の DB に無いので、確認を保存できない
  if (isLrtSchedule(s)) return false;
  if (s.work_type === '休暇' || s.status === 'cancelled') return false;
  if (!CHECK_TARGET.has((s.result || '').trim())) return false;
  if (s.admin_checked_at) return false;
  const sentBack = sendBackState(s);
  if (sentBack) return sentBack === 'fixed';
  return (s.date || '') >= today;
};

/** 管理者 未確認の件数 */
export const countUnchecked = (
  schedules: CheckFields[],
  today: string
): number => schedules.filter(s => needsAdminCheck(s, today)).length;

/** 管理者の確認待ちを、結果（完了・NG）で分ける。まとめて確認するときに使う */
export const uncheckedByResult = <T extends CheckFields>(
  schedules: T[],
  today: string
): { done: T[]; ng: T[] } => {
  const done: T[] = [];
  const ng: T[] = [];
  for (const s of schedules) {
    if (!needsAdminCheck(s, today)) continue;
    if ((s.result || '').trim() === 'NG') ng.push(s);
    else done.push(s);
  }
  return { done, ng };
};

/** 確認した時刻（日本時間の「13:25」）。確認していなければ空 */
export const adminCheckTime = (s: Pick<Schedule, 'admin_checked_at'>): string => {
  if (!s.admin_checked_at) return '';
  const d = new Date(s.admin_checked_at);
  return Number.isNaN(d.getTime()) ? '' : nowHmJst(d);
};

/** 確認した人と時刻（「富本 13:25」）。確認していなければ空 */
export const adminCheckLabel = (s: Pick<Schedule, 'admin_checked_by' | 'admin_checked_at'>): string => {
  if (!s.admin_checked_at) return '';
  return [getShortName(s.admin_checked_by || ''), adminCheckTime(s)].filter(Boolean).join(' ');
};
