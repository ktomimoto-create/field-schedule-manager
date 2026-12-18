import { describe, expect, it } from 'vitest';
import { formatNos, groupBySite, siteLabelLines } from './sitePins';

// ライオンズタワー相模原の 2 棟（約 30m）と、離れた多摩の物件
const SAGAMIHARA_A = { lat: 35.5718, lng: 139.3731 };
const SAGAMIHARA_B = { lat: 35.5720, lng: 139.3734 };
const TAMA = { lat: 35.6249, lng: 139.4241 };

describe('groupBySite', () => {
  it('同じ敷地（100m 以内）の訪問を 1 つにまとめ、番号を並べる', () => {
    const g = groupBySite([
      { no: 1, ll: SAGAMIHARA_A, item: 'a' },
      { no: 2, ll: SAGAMIHARA_B, item: 'b' },
      { no: 3, ll: TAMA, item: 'c' },
    ]);
    expect(g).toHaveLength(2);
    expect(g[0]).toEqual({ ll: SAGAMIHARA_A, nos: [1, 2], items: ['a', 'b'] });
    expect(g[1].nos).toEqual([3]);
  });

  it('間に別の場所をはさんでも、同じ敷地ならまとめる', () => {
    const g = groupBySite([
      { no: 1, ll: SAGAMIHARA_A, item: 'a' },
      { no: 2, ll: TAMA, item: 'b' },
      { no: 3, ll: SAGAMIHARA_B, item: 'c' },
    ]);
    expect(g.map(x => x.nos)).toEqual([[1, 3], [2]]);
  });
});

describe('formatNos', () => {
  it('1 件・2 件・続き番号・飛び番号', () => {
    expect(formatNos([2])).toBe('2');
    expect(formatNos([1, 2])).toBe('1・2');
    expect(formatNos([1, 3])).toBe('1・3');
    expect(formatNos([2, 3, 4])).toBe('2〜4');
    expect(formatNos([1, 3, 5])).toBe('1+2');
  });
});

describe('siteLabelLines', () => {
  it('1 件はそのまま、同じ名前は「×件数」、違う名前は番号つきで 1 行ずつ', () => {
    expect(siteLabelLines([1], ['ヴェッセル木場南Aブロック'])).toEqual(['ヴェッセル木場南Aブロック']);
    expect(siteLabelLines([1, 2], ['ライオンズタワー相模原', 'ライオンズタワー相模原'])).toEqual(['ライオンズタワー相模原 ×2']);
    expect(siteLabelLines([1, 2], ['グランアルト豊洲B棟', 'グランアルト豊洲C棟'])).toEqual(['1 グランアルト豊洲B棟', '2 グランアルト豊洲C棟']);
  });
});
