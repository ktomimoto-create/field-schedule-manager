import { describe, expect, it } from 'vitest';
import type { WorkType } from '../types';
import { cellWorkTypeNames, fieldWorkTypeNames } from './workTypeOptions';

const master = [
  { id: 1, name: '休暇', is_internal: 1, sort_order: 1 },
  { id: 2, name: '障害', is_internal: 0, sort_order: 1 },
  { id: 3, name: '保守', is_internal: 0, sort_order: 4 },
  { id: 4, name: '現調', is_internal: 0, sort_order: 5 },
] as WorkType[];

describe('種別の選択肢', () => {
  it('マスタに無くても 2次・設置を出し、詳細画面には保守を出さない', () => {
    expect(fieldWorkTypeNames(master)).toEqual(['定期', '障害', '2次', '依頼者承認済', '工事', '設置', 'フリー', '現調']);
  });
  it('表のセルはマスタの種別を 1 つも落とさず、重ねない', () => {
    const names = cellWorkTypeNames(master, '2次');
    expect(names).toEqual(['定期', '障害', '2次', '依頼者承認済', '工事', '設置', 'フリー', '現調', '休暇', '保守']);
  });
  it('一覧に無い今の値も選べる', () => {
    expect(cellWorkTypeNames(master, '特別点検')).toContain('特別点検');
    expect(cellWorkTypeNames([], '')).not.toContain('');
  });
});
