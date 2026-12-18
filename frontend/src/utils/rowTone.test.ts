import { describe, expect, it } from 'vitest';
import { rowToneClass } from './rowTone';

describe('rowToneClass（行動予定の表の行の色）', () => {
  it('完了で確認済みは緑', () => {
    expect(rowToneClass({ cancelled: false, unchecked: false, progress: 'done', result: '完了' })).toBe('row-completed');
  });
  it('NG で確認済みは赤（結果の札の NG と同じ色。緑にしない）', () => {
    expect(rowToneClass({ cancelled: false, unchecked: false, progress: 'done', result: 'NG' })).toBe('row-ng');
    expect(rowToneClass({ cancelled: false, unchecked: false, progress: 'done', result: ' NG ' })).toBe('row-ng');
  });
  it('管理者の未確認は、完了でも NG でもオレンジ', () => {
    expect(rowToneClass({ cancelled: false, unchecked: true, progress: 'done', result: 'NG' })).toBe('row-unchecked');
    expect(rowToneClass({ cancelled: false, unchecked: true, progress: 'done', result: '完了' })).toBe('row-unchecked');
  });
  it('キャンセルはいちばん強い（灰）', () => {
    expect(rowToneClass({ cancelled: true, unchecked: true, progress: 'done', result: 'NG' })).toBe('row-cancelled');
  });
  it('対応中（移動中・作業中）は黄、まだは色なし', () => {
    expect(rowToneClass({ cancelled: false, unchecked: false, progress: 'working', result: null })).toBe('row-working');
    expect(rowToneClass({ cancelled: false, unchecked: false, progress: 'todo', result: null })).toBe('');
  });
});
