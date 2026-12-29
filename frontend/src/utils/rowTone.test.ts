import { describe, expect, it } from 'vitest';
import { rowToneClass } from './rowTone';

describe('rowToneClass（行動予定の表の行の色）', () => {
  it('完了で確認済みは緑', () => {
    expect(rowToneClass({ cancelled: false, unchecked: false, stage: 'done', result: '完了' })).toBe('row-completed');
  });
  it('NG で確認済みは赤（結果の札の NG と同じ色。緑にしない）', () => {
    expect(rowToneClass({ cancelled: false, unchecked: false, stage: 'done', result: 'NG' })).toBe('row-ng');
    expect(rowToneClass({ cancelled: false, unchecked: false, stage: 'done', result: ' NG ' })).toBe('row-ng');
  });
  it('差し戻し中は赤紫（未確認より強い）。キャンセルには負ける', () => {
    expect(rowToneClass({ cancelled: false, unchecked: true, sentBack: true, stage: 'done', result: '完了' })).toBe('row-sent-back');
    expect(rowToneClass({ cancelled: true, unchecked: false, sentBack: true, stage: 'done', result: '完了' })).toBe('row-cancelled');
  });
  it('管理者の未確認は、完了でも NG でもオレンジ', () => {
    expect(rowToneClass({ cancelled: false, unchecked: true, stage: 'done', result: 'NG' })).toBe('row-unchecked');
    expect(rowToneClass({ cancelled: false, unchecked: true, stage: 'done', result: '完了' })).toBe('row-unchecked');
  });
  it('キャンセルはいちばん強い（灰）', () => {
    expect(rowToneClass({ cancelled: true, unchecked: true, stage: 'done', result: 'NG' })).toBe('row-cancelled');
  });
  it('移動中は青、作業中は黄（動態マップと同じ）、まだは色なし', () => {
    expect(rowToneClass({ cancelled: false, unchecked: false, stage: 'moving', result: null })).toBe('row-moving');
    expect(rowToneClass({ cancelled: false, unchecked: false, stage: 'working', result: null })).toBe('row-working');
    expect(rowToneClass({ cancelled: false, unchecked: false, stage: 'todo', result: null })).toBe('');
  });
});
