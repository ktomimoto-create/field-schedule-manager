import { describe, expect, it } from 'vitest';
import { DISORDER_CATEGORIES, effectiveLevel, findDisorderCategory, levelOfDisorder } from './disorderLevel';

describe('障害区分と level', () => {
  it('定義表は 22 区分で、名前が重ならない', () => {
    expect(DISORDER_CATEGORIES).toHaveLength(22);
    expect(new Set(DISORDER_CATEGORIES.map(c => c.name)).size).toBe(22);
  });

  it('区分から定義表の level を引く', () => {
    expect(levelOfDisorder('F-ics関連')).toBe('A');
    expect(levelOfDisorder('停止関連')).toBe('B');
    expect(levelOfDisorder('メールポスト関連')).toBe('C');
    expect(levelOfDisorder('扉関連')).toBe('D');
    expect(levelOfDisorder('プリンター用紙交換')).toBe('E');
  });

  it('全角・半角の空白の違いでは割れない', () => {
    const c = findDisorderCategory('デバイス（LCD CR Printer Stanp LED Camera 10key button）');
    expect(c?.level).toBe('D');
    expect(c?.name).toBe('デバイス（LCD\u3000CR\u3000Printer Stanp LED Camera 10key button）');
  });

  it('定義表にない区分・空は null', () => {
    expect(levelOfDisorder('なにか別の区分')).toBeNull();
    expect(levelOfDisorder('')).toBeNull();
    expect(levelOfDisorder(null)).toBeNull();
  });

  it('level 2 が入っていれば、そちらを正とする', () => {
    expect(effectiveLevel({ level: 'B', level_3: 'C' })).toBe('C');
    expect(effectiveLevel({ level: 'B', level_3: '' })).toBe('B');
    expect(effectiveLevel({ level: 'B', level_3: null })).toBe('B');
    expect(effectiveLevel({ level: null, level_3: null })).toBeNull();
  });
});
