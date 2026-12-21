import { beforeEach, describe, expect, it } from 'vitest';
import { __putTrafficForTest, __resetTrafficForTest, lookupTraffic, parseDurationMin, trafficAskable, trafficDepartAt, trafficKey } from './trafficTravel';

const A = { lat: 35.637234, lng: 140.103226 };
const B = { lat: 35.69, lng: 139.775 };
// 2026-12-21 12:00 JST
const NOW = Date.parse('2026-12-21T12:00:00+09:00');

describe('trafficTravel', () => {
  beforeEach(() => __resetTrafficForTest());
  it('key は小数 4 桁の緯度経度と日付', () => {
    expect(trafficKey(A, B, '2026-12-21')).toBe('35.6372,140.1032>35.6900,139.7750@2026-12-21');
  });
  it('Google に問い合わせるのは今日と明日だけ（日本時間）', () => {
    expect(trafficAskable('2026-12-21', NOW)).toBe(true);
    expect(trafficAskable('2026-12-22', NOW)).toBe(true);
    expect(trafficAskable('2026-12-20', NOW)).toBe(false);
    expect(trafficAskable('2026-12-23', NOW)).toBe(false);
    // 日本時間の 0:30 は、UTC ではまだ前の日
    expect(trafficAskable('2026-12-22', Date.parse('2026-12-22T00:30:00+09:00'))).toBe(true);
  });
  it('出発時刻: 今日は少し先、明日は 10:00', () => {
    expect(trafficDepartAt('2026-12-21', NOW).getTime()).toBe(NOW + 120_000);
    expect(trafficDepartAt('2026-12-22', NOW).toISOString()).toBe('2026-12-22T01:00:00.000Z');
  });
  it('所要時間の "1234s" を分にする', () => {
    expect(parseDurationMin('1234s')).toBe(21);
    expect(parseDurationMin('0s')).toBe(0);
    expect(parseDurationMin(undefined)).toBeNull();
    expect(parseDurationMin('abc')).toBeNull();
  });
  it('覚えていれば分を返し、無ければ null', () => {
    expect(lookupTraffic(A, B, '2026-12-21')).toBeNull();
    __putTrafficForTest(trafficKey(A, B, '2026-12-21'), 37);
    expect(lookupTraffic(A, B, '2026-12-21')).toBe(37);
    expect(lookupTraffic(A, B, '2026-12-22')).toBeNull();
  });
});
