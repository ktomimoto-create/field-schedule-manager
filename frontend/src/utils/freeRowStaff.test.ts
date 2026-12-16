import { describe, it, expect } from 'vitest';
import type { Staff } from '../types';
import { getFreeRowStaff, matchesStaffCourse } from './freeRowStaff';

const st = (id: number, name: string, extra: Partial<Staff> = {}): Staff =>
  ({ id, name, role: 'staff', is_active: 1, default_course: null, ...extra } as Staff);

describe('getFreeRowStaff', () => {
  const list = [
    st(1, '平本 篤', { default_course: '1' }),
    st(55, '有本佳晋'),
    st(64, '宮地秀晃', { role: 'manager' }),
    st(54, '黒川 裕之', { role: 'developer', is_active: 0 }),
    st(56, '安藤恭平', { is_active: 0 }),
    st(11, '高橋 健吾', { default_course: '11', is_active: 0 }),
  ];

  it('東京はコース番号のある在籍者だけ（今までどおり）', () => {
    expect(getFreeRowStaff(list).map(s => s.id)).toEqual([1]);
  });

  it('大阪はコース番号が無くても在籍中の現地対応者を全員出す（予定管理者・開発者・無効の人は出さない）', () => {
    expect(getFreeRowStaff(list, true).map(s => s.id)).toEqual([1, 55]);
  });
});

describe('matchesStaffCourse', () => {
  it('コース番号が同じなら当たる', () => {
    expect(matchesStaffCourse('8', ' 8 ')).toBe(true);
    expect(matchesStaffCourse('8', '9')).toBe(false);
  });

  it('コース番号が無い人は、コースの空いた予定に当てない', () => {
    expect(matchesStaffCourse(null, '')).toBe(false);
    expect(matchesStaffCourse('', '')).toBe(false);
  });
});
