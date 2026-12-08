import { describe, expect, it } from 'vitest';
import type { Staff } from '../types';
import { compareLanes, compareStaffByCode, isOutsourceStaff, laneRank, type LaneLike } from './laneOrder';

const UN = '担当未定';
const staff = (id: number, name: string, p: Partial<Staff> = {}): Staff => ({ id, name, ...p });
const lane = (name: string, member?: Staff, course = Infinity): LaneLike => ({ name, member, course });

describe('laneOrder', () => {
  it('委託はコース 90 番台か社員番号の無い人', () => {
    expect(isOutsourceStaff(staff(29, 'FR岡崎', { default_course: '92' }))).toBe(true);
    expect(isOutsourceStaff(staff(27, 'FE武田', { default_course: '90', employee_code: '' }))).toBe(true);
    expect(isOutsourceStaff(staff(1, '平本 篤', { default_course: '1', employee_code: '000828' }))).toBe(false);
  });

  it('社員(写真あり) → 社員(写真なし) → 委託 → 協力会社 → 担当未定', () => {
    const photo = lane('平本 篤', staff(1, '平本 篤', { employee_code: '000828', avatar_url: 'x' }), 1);
    const noPhoto = lane('片山章太', staff(57, '片山章太', { employee_code: '000699' }));
    const fr = lane('FR岡崎', staff(29, 'FR岡崎', { default_course: '92' }), 92);
    const blp = lane('BLP');
    const un = lane(UN);
    expect([un, blp, fr, noPhoto, photo].map(l => laneRank(l, UN))).toEqual([4, 3, 2, 1, 0]);
    expect([un, blp, fr, noPhoto, photo].sort(compareLanes(UN)).map(l => l.name)).toEqual(['平本 篤', '片山章太', 'FR岡崎', 'BLP', UN]);
  });

  it('社員は社員番号順（コースより優先）', () => {
    const takada = lane('高田晴規', staff(46, '高田晴規', { employee_code: '000974', avatar_url: 'x' }));
    const hiramoto = lane('平本 篤', staff(1, '平本 篤', { employee_code: '000828', avatar_url: 'x', default_course: '1' }), 1);
    const tsukiji = lane('築地 峻一', staff(2, '築地 峻一', { employee_code: '000368', avatar_url: 'x', default_course: '2' }), 2);
    const hanawa = lane('塙 達也', staff(23, '塙 達也', { employee_code: '100105', avatar_url: 'x', default_course: '23' }), 23);
    const nakagawa = lane('中川 利之', staff(17, '中川 利之', { employee_code: '500001', avatar_url: 'x', default_course: '17' }), 17);
    expect([nakagawa, takada, hanawa, hiramoto, tsukiji].sort(compareLanes(UN)).map(l => l.name)).toEqual(['築地 峻一', '平本 篤', '高田晴規', '塙 達也', '中川 利之']);
  });

  it('委託はコース順', () => {
    const kanaya = lane('FR金谷', staff(32, 'FR金谷', { default_course: '95' }), 95);
    const okazaki = lane('FR岡崎', staff(29, 'FR岡崎', { default_course: '92' }), 92);
    const takeda = lane('FE武田', staff(27, 'FE武田', { default_course: '90' }), 90);
    expect([kanaya, okazaki, takeda].sort(compareLanes(UN)).map(l => l.name)).toEqual(['FE武田', 'FR岡崎', 'FR金谷']);
  });

  it('名簿は社員番号順（コースの有無や追加順ではなく）→ 委託はコース順', () => {
    const list: Staff[] = [
      staff(45, '高倉 大地', { employee_code: '000984' }),
      staff(29, 'FR岡崎', { default_course: '92' }),
      staff(1, '平本 篤', { employee_code: '000828', default_course: '1' }),
      staff(47, '村木政雪', { employee_code: '000015', is_active: 0 }),
      staff(27, 'FE武田', { default_course: '90' }),
      staff(17, '中川 利之', { employee_code: '500001', default_course: '17' }),
    ];
    expect([...list].sort(compareStaffByCode).map(s => s.name)).toEqual(['村木政雪', '平本 篤', '高倉 大地', '中川 利之', 'FE武田', 'FR岡崎']);
  });
});
