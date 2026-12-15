import { describe, expect, it } from 'vitest';
import { fillPrefectureFromArea } from './fillPrefecture';
import type { Schedule } from '../types';

const s = (id: number, area: string | null, prefecture: string | null, unit_number: string | null = null) =>
  ({ id, area, prefecture, unit_number } as Schedule);

describe('fillPrefectureFromArea', () => {
  it('県別が空の予定に、同じエリアのほかの予定で一番多い県別を入れる', () => {
    const out = fillPrefectureFromArea([
      s(1, '台東区', '23'),
      s(2, '台東区', '23'),
      s(3, '台東区', '都下'),
      s(4, '台東区', ''),
      s(5, '川崎区', '神奈川'),
      s(6, '川崎区', null),
    ]);
    expect(out.find(x => x.id === 4)!.prefecture).toBe('23');
    expect(out.find(x => x.id === 6)!.prefecture).toBe('神奈川');
  });

  it('県別が入っている予定は変えない', () => {
    const out = fillPrefectureFromArea([s(1, '台東区', '23'), s(2, '台東区', '23'), s(3, '台東区', '都下')]);
    expect(out.find(x => x.id === 3)!.prefecture).toBe('都下');
  });

  it('エリアが空、または見本も一覧も無いエリアなら空のまま', () => {
    const out = fillPrefectureFromArea([s(1, '台東区', '23'), s(2, '', ''), s(3, '水戸市', null)]);
    expect(out.find(x => x.id === 2)!.prefecture).toBe('');
    expect(out.find(x => x.id === 3)!.prefecture).toBeNull();
  });

  it('見本が無いときは、区・市の名前から決める（2 つの県にある名前は決めない）', () => {
    const out = fillPrefectureFromArea([s(1, '野田市', ''), s(2, '緑区K', ''), s(3, '東久留米市', ''), s(4, '南区', '')]);
    expect(out.map(x => x.prefecture)).toEqual(['千葉', '神奈川', '都下', '']);
  });

  it('見本の県別のほうを、名前の一覧より優先する', () => {
    const out = fillPrefectureFromArea([s(1, '南区', '埼玉'), s(2, '南区', '')]);
    expect(out.find(x => x.id === 2)!.prefecture).toBe('埼玉');
  });

  it('いちばん多い県別が 2 つ並ぶときは見本を使わず、名前の一覧で決める（一覧にも無ければ空のまま）', () => {
    const out = fillPrefectureFromArea([
      s(1, '港区', '23'), s(2, '港区', '愛知'), s(3, '港区', ''),
      s(4, '古河市', '茨城'), s(5, '古河市', '栃木'), s(6, '古河市', ''),
    ]);
    expect(out.find(x => x.id === 3)!.prefecture).toBe('23');
    expect(out.find(x => x.id === 6)!.prefecture).toBe('');
  });

  it('エリアの前後の空白は無視する', () => {
    const out = fillPrefectureFromArea([s(1, '台東区 ', '23'), s(2, ' 台東区', '')]);
    expect(out.find(x => x.id === 2)!.prefecture).toBe('23');
  });

  it('入れるものが無ければ元の配列をそのまま返す', () => {
    const input = [s(1, '台東区', '23')];
    expect(fillPrefectureFromArea(input)).toBe(input);
  });

  it('号機の物件マスタの住所から決めた県別を、いちばん先に使う', () => {
    const out = fillPrefectureFromArea(
      [s(1, '南区', '', '1234'), s(2, '台東区', '23'), s(3, '台東区', '', '999'), s(4, '南区', '', ' 5678 ')],
      { '1234': '神奈川', '999': '都下', '5678': '埼玉' },
    );
    expect(out.map(x => x.prefecture)).toEqual(['神奈川', '23', '都下', '埼玉']);
  });

  it('住所から決まらない号機は、今までどおりエリアから決める', () => {
    const out = fillPrefectureFromArea([s(1, '台東区', '23'), s(2, '台東区', '', '1')], { '2': '千葉' });
    expect(out.find(x => x.id === 2)!.prefecture).toBe('23');
  });
});
