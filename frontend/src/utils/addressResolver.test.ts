import { describe, expect, it } from 'vitest';
import { resolveAddress, resolvePlace } from './addressResolver';

describe('resolvePlace（カードの場所の表示用）', () => {
  it('関東は resolveAddress と同じ', () => {
    expect(resolvePlace('東京都千代田区丸の内1-1')).toEqual(resolveAddress('東京都千代田区丸の内1-1'));
    expect(resolvePlace('神奈川県横浜市中区本町1-1')).toEqual(resolveAddress('神奈川県横浜市中区本町1-1'));
  });
  it('関東以外も関東と同じく市まで、政令指定都市は区だけを出す（大阪の物件に場所が出なかった）', () => {
    expect(resolvePlace('大阪府大阪市阿倍野区阪南町1-12-22')).toEqual({ prefecture: '大阪府', area: '阿倍野区' });
    expect(resolvePlace('兵庫県伊丹市昆陽東1-2-27')).toEqual({ prefecture: '兵庫県', area: '伊丹市' });
    expect(resolvePlace('大阪府堺市北区新金岡町2-5-3')).toEqual({ prefecture: '大阪府', area: '北区' });
    expect(resolvePlace('京都府京都市中京区西ノ京1')).toEqual({ prefecture: '京都府', area: '中京区' });
    expect(resolvePlace('北海道札幌市中央区北1条')).toEqual({ prefecture: '北海道', area: '中央区' });
  });
  it('頭の郵便番号は飛ばして読む（LRT の住所「〒602-8155 京都府京都市上京区…」で県名しか出なかった）', () => {
    expect(resolvePlace('〒602-8155 京都府京都市上京区千本通二条下る東入主税町１１２０ 番')).toEqual({ prefecture: '京都府', area: '上京区' });
    expect(resolvePlace('〒890-0056 鹿児島県鹿児島市下荒田１丁目４３−９')).toEqual({ prefecture: '鹿児島県', area: '鹿児島市' });
    expect(resolvePlace('〒664-0861 兵庫県伊丹市稲野町１丁目６２')).toEqual({ prefecture: '兵庫県', area: '伊丹市' });
    expect(resolvePlace('〒100-0005 東京都千代田区丸の内1-1')).toEqual(resolveAddress('東京都千代田区丸の内1-1'));
  });
  it('予定に書く resolveAddress は今までどおり関東以外は空', () => {
    expect(resolveAddress('大阪府大阪市阿倍野区阪南町1-12-22')).toEqual({ prefecture: '', area: '' });
  });
});
