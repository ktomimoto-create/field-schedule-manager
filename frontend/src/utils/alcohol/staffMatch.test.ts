import { describe, expect, it } from 'vitest';
import { compareByEmployeeCode, makeDriverStaffLookup } from './staffMatch';
import type { Staff } from '../../types';

const staff: Staff[] = [
  { id: 1, name: '吉沼 亮', email: 'r_yoshinuma@fts.co.jp', employee_code: '0120' },
  { id: 2, name: '阿部　太郎', email: 'abe@fts.co.jp', employee_code: '0007' },
];

describe('makeDriverStaffLookup', () => {
  const find = makeDriverStaffLookup(staff);
  it('メールで当てる（大文字小文字は問わない）', () => {
    expect(find({ email: 'ABE@fts.co.jp', last_name: '阿部', first_name: '太郎' })?.id).toBe(2);
  });
  it('メールの綴りが違っても、空白を除いた氏名で当てる', () => {
    expect(find({ email: 'r_yosinuma@fts.co.jp', last_name: '吉沼', first_name: '亮' })?.id).toBe(1);
  });
  it('どちらも当たらなければ undefined', () => {
    expect(find({ email: 'x@fts.co.jp', last_name: '佐藤', first_name: '次郎' })).toBeUndefined();
  });
});

describe('compareByEmployeeCode', () => {
  it('社員番号の順で、番号が無い人は最後に氏名順', () => {
    const rows = [
      { name: '佐藤 次郎', code: undefined },
      { name: '吉沼 亮', code: '0120' },
      { name: '阿部 太郎', code: '0007' },
      { name: '伊藤 一', code: undefined },
    ];
    expect(rows.slice().sort(compareByEmployeeCode).map(r => r.name)).toEqual(['阿部 太郎', '吉沼 亮', '伊藤 一', '佐藤 次郎']);
  });
});
