import { describe, expect, it } from 'vitest';
import { isPersonalLeave } from './leave';

describe('isPersonalLeave', () => {
  it('人の付いた休暇は休み', () => {
    expect(isPersonalLeave({ work_type: '休暇', staff_id: 24, staff_name: '伊比 幸永' })).toBe(true);
    expect(isPersonalLeave({ work_type: '休暇', staff_id: null, staff_name: '近藤' })).toBe(true);
  });
  it('人が付いていない休暇は休みとして数えない（表に出す）', () => {
    expect(isPersonalLeave({ work_type: '休暇', staff_id: null, staff_name: '' })).toBe(false);
    expect(isPersonalLeave({ work_type: '休暇', staff_id: null, staff_name: '  ' })).toBe(false);
    expect(isPersonalLeave({ work_type: '休暇', staff_id: undefined as unknown as null, staff_name: null as unknown as string })).toBe(false);
  });
  it('休暇でなければ休みではない', () => {
    expect(isPersonalLeave({ work_type: '障害', staff_id: 24, staff_name: '伊比 幸永' })).toBe(false);
  });
});
