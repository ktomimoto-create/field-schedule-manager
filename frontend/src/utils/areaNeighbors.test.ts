import { describe, expect, it } from 'vitest';
import * as data from '../data/areaNeighborData';
import { AREA_ORDER } from './areaOrder';
import { areaFocusCss, areaNameOfKey, neighborsOf, parseNeighborData, placeKeyOf } from './areaNeighbors';
import { placeTone } from './placeTone';

const index = parseNeighborData(data);
const names = (key: string) => neighborsOf(key, index).names;

describe('隣のエリア', () => {
  it('中野区の隣は、新宿・渋谷・杉並・豊島・練馬', () => {
    expect(names('23区|中野区').sort()).toEqual(['新宿区', '杉並区', '渋谷区', '練馬区', '豊島区'].sort());
  });
  it('県をまたぐ隣も出す（大田区と川崎市の区）。区を書くときは市の名前は書かない', () => {
    const n = names('23区|大田区');
    expect(n).toEqual(expect.arrayContaining(['世田谷区', '品川区', '目黒区', '川崎区', '幸区', '中原区']));
    expect(n).not.toContain('川崎市');
    expect(neighborsOf('23区|大田区', index).keys).toContain('神奈川県|川崎市');
  });
  it('同じ名前の区は県で分ける（東京の中央区に、千葉やさいたまの隣は出ない）', () => {
    expect(names('23区|中央区').sort()).toEqual(['千代田区', '台東区', '墨田区', '江東区', '港区'].sort());
    expect(names('千葉県|中央区')).toEqual(expect.arrayContaining(['稲毛区', '若葉区', '緑区', '市原市']));
  });
  it('政令市は、中の区も目立たせる', () => {
    expect(neighborsOf('神奈川県|横浜市', index).keys).toEqual(expect.arrayContaining(['神奈川県|港北区', '神奈川県|藤沢市']));
    expect(neighborsOf('神奈川県|港北区', index).keys).toContain('神奈川県|横浜市');
    expect(names('神奈川県|港北区')).not.toContain('横浜市');
  });
  it('大阪の北区は大阪市の北区', () => {
    expect(names('大阪府|北区')).toEqual(expect.arrayContaining(['都島区', '福島区', '中央区', '淀川区']));
  });
  it('どちらから見ても隣になる', () => {
    for (const [k, list] of index.adjacent) for (const n of list) expect(index.adjacent.get(n)).toContain(k);
  });
  it('画面の並びに使っている関東のエリアは、全部引ける', () => {
    const missing = Object.entries(AREA_ORDER).flatMap(([pref, areas]) =>
      areas.map(a => placeKeyOf({ prefLabel: pref, areaLabel: a })).filter(k => !index.adjacent.get(k)?.length));
    expect(missing).toEqual([]);
  });
  it('一覧に無いエリアは、隣なし', () => {
    expect(neighborsOf('23区|無い区', index)).toEqual({ keys: [], names: [] });
  });
});

describe('エリアのキー', () => {
  it('書き方が違っても同じキー', () => {
    expect(placeKeyOf(placeTone('23', '中央区T'))).toBe('23区|中央区');
    expect(placeKeyOf(placeTone('神奈川', '保土ヶ谷区'))).toBe(placeKeyOf(placeTone('神奈川県', '保土ケ谷区')));
    expect(placeKeyOf({ prefLabel: '大阪府', areaLabel: '大阪市北区' })).toBe('大阪府|北区');
    expect(placeKeyOf({ prefLabel: '埼玉県', areaLabel: '北足立郡伊奈町' })).toBe('埼玉県|伊奈町');
    expect(placeKeyOf({ prefLabel: '奈良県', areaLabel: '大和郡山市' })).toBe('奈良県|大和郡山市');
  });
  it('エリアが無ければ空（押せない）', () => {
    expect(placeKeyOf(placeTone('千葉', ''))).toBe('');
    expect(placeKeyOf(null)).toBe('');
  });
  it('名前だけを取り出す', () => expect(areaNameOfKey('23区|中野区')).toBe('中野区'));
});

describe('強調の CSS', () => {
  it('押したエリアと隣のほかを薄くする', () => {
    const css = areaFocusCss('23区|中野区', ['23区|新宿区']);
    expect(css).toContain('[data-place]:not([data-place="23区|中野区"],[data-place="23区|新宿区"]){opacity:.3}');
  });
  it('引用符の入った名前でも、CSS が途中で切れない', () => {
    expect(areaFocusCss('県|a"b', [])).toContain('[data-place="県|a\\"b"]');
  });
});
