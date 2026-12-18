import { describe, expect, it } from 'vitest';
import { detailsSummaryText } from './scheduleForm';

const empty = { box: '', type: '', area: '', prefecture: '', division: '', transport: '' };

describe('畳んだ詳細の 1 行', () => {
  it('入っている項目だけを「・」でつなぐ', () => {
    expect(
      detailsSummaryText({ ...empty, box: '5', type: 'H', area: '江東区', prefecture: '東京都', division: 'FTS', transport: '車' })
    ).toBe('BOX 5・H・江東区・東京都・FTS・車');
  });

  it('空白だけの項目は出さない', () => {
    expect(detailsSummaryText({ ...empty, box: ' ', division: 'FTS' })).toBe('FTS');
  });

  it('何も無ければ空', () => {
    expect(detailsSummaryText(empty)).toBe('');
  });
});
