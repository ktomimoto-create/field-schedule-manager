import { describe, expect, it } from 'vitest';
import { copyDoneMessage, unitAndPropertyText } from './copyText';

describe('unitAndPropertyText', () => {
  it('号機と物件名を半角の空白でつなぐ', () => {
    expect(unitAndPropertyText('9001', '見本マンション西新宿')).toBe('9001 見本マンション西新宿');
  });
  it('片方が空ならあるほうだけ、両方空なら空', () => {
    expect(unitAndPropertyText(null, '帰社後面談')).toBe('帰社後面談');
    expect(unitAndPropertyText('9001', '')).toBe('9001');
    expect(unitAndPropertyText(undefined, null)).toBe('');
  });
  it('途中の改行や続いた空白は 1 つにする', () => {
    expect(unitAndPropertyText(' 9001 ', '見本\nマンション  東館')).toBe('9001 見本 マンション 東館');
  });
});

describe('copyDoneMessage', () => {
  it('コピーした中身を出す。失敗はそう伝える', () => {
    expect(copyDoneMessage('9001', true)).toBe('コピーしました: 9001');
    expect(copyDoneMessage('9001', false)).toContain('コピーできませんでした');
  });
});
