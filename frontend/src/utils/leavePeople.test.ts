import { describe, expect, it } from 'vitest';
import type { Schedule, Staff } from '../types';
import type { ProfileCard } from './staffBranch';
import { leaveGroupsOf, leaveText } from './leavePeople';

const st = (id: number, name: string, code: string | null, is_active = 1) =>
  ({ id, name, employee_code: code, is_active, role: 'staff', branch: 'tokyo' }) as unknown as Staff;
const off = (id: number, staff_id: number | null, staff_name: string, work_type = '休暇') =>
  ({ id, staff_id, staff_name, work_type, date: '2026-12-28', branch: 'tokyo' }) as unknown as Schedule;

const staff = [
  st(1, '藤田 一郎', '000848'), st(2, '藤井 二郎', '000542'), st(3, '藤崎 三郎', '500026'),
  st(4, '伊比 四郎', '000631', 0), st(5, 'FE武田', null),
];

describe('leaveGroupsOf', () => {
  it('外勤と内勤に分け、それぞれ社員番号順。番号の無い委託は後ろ', () => {
    const g = leaveGroupsOf([off(1, 5, 'FE武田'), off(2, 1, '藤田 一郎'), off(3, 4, '伊比 四郎'), off(4, 3, '藤崎 三郎'), off(5, 2, '藤井 二郎')], staff);
    expect(g.map(x => [x.label, x.people.map(p => p.name)])).toEqual([
      ['外勤', ['藤井', '藤田', '藤崎', '武田']],
      ['内勤', ['伊比']],
    ]);
    expect(leaveText(g)).toBe('外勤 藤井・藤田・藤崎・武田／内勤 伊比');
  });
  it('メンバーにいない人はエンジ名簿の社員番号で並べ、内勤に入れる', () => {
    const profiles = [{ employee_id: '000427', display_name: '近藤 五郎', department: '東京', section: '3課' }] as unknown as ProfileCard[];
    const g = leaveGroupsOf([off(1, 4, '伊比 四郎'), off(2, null, '近藤')], staff, profiles);
    expect(g).toHaveLength(1);
    expect(g[0].label).toBe('内勤');
    expect(g[0].people.map(p => p.name)).toContain('近藤');
  });
  it('同じ人は 1 回だけ。休暇でない予定は入れない', () => {
    const g = leaveGroupsOf([off(1, 1, '藤田 一郎'), off(2, 1, '藤田 一郎'), off(3, 2, '藤井 二郎', '障害')], staff);
    expect(g.flatMap(x => x.people.map(p => p.name))).toEqual(['藤田']);
  });
  it('休みの人がいなければ空', () => {
    expect(leaveGroupsOf([], staff)).toEqual([]);
  });
});
