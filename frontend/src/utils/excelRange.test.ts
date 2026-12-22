import { describe, expect, it } from 'vitest';
import { datesBetween, excelDateSerial, presetRange, rangeFileLabel } from './excelRange';

describe('datesBetween', () => {
  it('from〜to の日付を古い順に、両端を含めて返す', () => {
    expect(datesBetween('2026-12-29', '2027-01-02')).toEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
  it('逆向きに選んでも古い順', () => {
    expect(datesBetween('2026-12-03', '2026-12-01')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });
  it('1 日だけ', () => {
    expect(datesBetween('2026-12-22', '2026-12-22')).toEqual(['2026-12-22']);
  });
  it('うるう年の 2 月をまたぐ', () => {
    expect(datesBetween('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });
  it('上限の日数で止める', () => {
    expect(datesBetween('2026-01-01', '2027-12-31', 10)).toHaveLength(10);
  });
  it('壊れた日付は空', () => {
    expect(datesBetween('', '2026-12-22')).toEqual([]);
  });
});

describe('excelDateSerial', () => {
  it('Excel の通し番号（1900 年方式）', () => {
    expect(excelDateSerial('1900-03-01')).toBe(61);
    expect(excelDateSerial('2026-12-22')).toBe(46378);
  });
});

describe('presetRange', () => {
  it('その日', () => {
    expect(presetRange('day', '2026-12-22')).toEqual({ from: '2026-12-22', to: '2026-12-22' });
  });
  it('その週は月曜〜日曜（火曜から）', () => {
    expect(presetRange('week', '2026-12-22')).toEqual({ from: '2026-12-21', to: '2026-12-27' });
  });
  it('その週は月曜〜日曜（日曜から）', () => {
    expect(presetRange('week', '2026-12-27')).toEqual({ from: '2026-12-21', to: '2026-12-27' });
  });
  it('その月は 1 日〜末日', () => {
    expect(presetRange('month', '2026-12-22')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});

describe('rangeFileLabel', () => {
  it('1 日ならその日', () => {
    expect(rangeFileLabel('2026-12-22', '2026-12-22')).toBe('2026-12-22');
  });
  it('複数日なら from〜to（逆向きでも古い順）', () => {
    expect(rangeFileLabel('2026-12-31', '2026-12-01')).toBe('2026-12-01〜2026-12-31');
  });
});
