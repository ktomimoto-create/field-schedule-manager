import { describe, expect, it } from 'vitest';
import { detailsSummaryText } from './scheduleForm';

const empty = { box: '', type: '', area: '', prefecture: '', division: '', transport: '', timeLimit: '', disorderType: '', level: '', level3: '' };

describe('畳んだ詳細の 1 行', () => {
  it('入っている項目だけを「・」でつなぐ', () => {
    expect(
      detailsSummaryText({ ...empty, box: '5', type: 'H', area: '江東区', prefecture: '東京都', division: 'FTS', timeLimit: '1h', disorderType: '停止関連', level: 'B' })
    ).toBe('BOX 5・H・江東区・東京都・FTS・TIME 1h・停止関連（B）');
  });

  it('level 2 があれば、そちらを出す', () => {
    expect(detailsSummaryText({ ...empty, disorderType: '停止関連', level: 'B', level3: 'D' })).toBe('停止関連（D）');
  });

  it('何も無ければ空', () => {
    expect(detailsSummaryText(empty)).toBe('');
  });
});
