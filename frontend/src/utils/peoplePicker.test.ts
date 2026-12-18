import { describe, expect, it } from 'vitest';
import type { Staff } from '../types';
import { filterPeople, normalizeForSearch } from './peoplePicker';

const st = (id: number, name: string, is_active = 1) => ({ id, name, is_active }) as unknown as Staff;
const staff = [st(1, '平本 篤'), st(2, '藤井 健'), st(3, '本間 亮'), st(4, '山本 太郎'), st(5, '休止 中', 0)];

describe('人の候補の絞り込み', () => {
  it('打った文字が名前に入っている人。頭が合う人を先に出す', () => {
    expect(filterPeople(staff, '本').map(s => s.id)).toEqual([3, 1, 4]);
  });

  it('空白・全角は気にしない', () => {
    expect(filterPeople(staff, '平本篤').map(s => s.id)).toEqual([1]);
    expect(normalizeForSearch('ＡＢ　ｃ')).toBe('abc');
    expect(normalizeForSearch('カタカナ')).toBe('かたかな');
  });

  it('止めている人と、選び済みの人（苗字でも）は出さない', () => {
    expect(filterPeople(staff, '').map(s => s.id)).toEqual([1, 2, 3, 4]);
    expect(filterPeople(staff, '', ['藤井']).map(s => s.id)).toEqual([1, 3, 4]);
    expect(filterPeople(staff, '', ['平本 篤']).map(s => s.id)).toEqual([2, 3, 4]);
  });
});
