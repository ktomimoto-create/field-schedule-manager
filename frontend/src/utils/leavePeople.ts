import type { Schedule, Staff } from '../types';
import { findStaffByName, getShortName, resolveScheduleBranch } from '../types';
import { compareByEmployeeCode } from './alcohol/staffMatch';
import { isPersonalLeave } from './leave';
import { findProfileInBranch, type ProfileCard } from './staffBranch';

export interface LeavePerson {
  /** 画面に出す短い名前 */
  name: string;
  member?: Staff;
  /** メンバーにいない人のエンジ名簿の行（1 人に絞れたときだけ） */
  profile?: ProfileCard;
  code?: string;
}

export interface LeaveGroup {
  key: 'field' | 'office';
  label: '外勤' | '内勤';
  people: LeavePerson[];
}

/**
 * 公休の人を外勤・内勤に分け、それぞれ社員番号順に並べる（2026-12-28 上田さん）。行動予定・月間予定・スマホで同じものを使う。
 * - 外勤: 予定表の担当に出る人（マスタ管理で有効のメンバー）。委託など社員番号の無い人は後ろに名前順
 * - 内勤: それ以外（無効のメンバーと、エンジ名簿だけの人・名簿に無い名前）
 * 誰もいない組は返さない。
 */
export const leaveGroupsOf = (schedules: Schedule[], staff: Staff[], profiles: ProfileCard[] = []): LeaveGroup[] => {
  const people = new Map<string, LeavePerson>();
  for (const s of schedules) {
    if (!isPersonalLeave(s)) continue;
    const member = staff.find(st => st.id === s.staff_id) ?? findStaffByName(staff, s.staff_name);
    const name = getShortName(member ? member.name : s.staff_name || '');
    if (!name || people.has(name)) continue;
    const profile = member ? undefined : findProfileInBranch(profiles, s.staff_name, resolveScheduleBranch(s));
    const code = String(member?.employee_code ?? profile?.employee_id ?? '').trim() || undefined;
    people.set(name, { name, member, profile, code });
  }
  const sorted = [...people.values()].sort((a, b) =>
    compareByEmployeeCode({ name: a.name, code: a.code }, { name: b.name, code: b.code }));
  const isField = (p: LeavePerson) => !!p.member && p.member.is_active !== 0;
  const groups: LeaveGroup[] = [
    { key: 'field', label: '外勤', people: sorted.filter(isField) },
    { key: 'office', label: '内勤', people: sorted.filter(p => !isField(p)) },
  ];
  return groups.filter(g => g.people.length > 0);
};

/** 「外勤 藤井・神崎／内勤 近藤」（幅の狭い所・ツールチップ用） */
export const leaveText = (groups: LeaveGroup[]): string =>
  groups.map(g => `${g.label} ${g.people.map(p => p.name).join('・')}`).join('／');
