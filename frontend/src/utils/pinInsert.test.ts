import { describe, expect, it } from 'vitest';
import { insertPinAfter, type PinStop } from './pinInsert';
import { travelMin } from './route';

const A = { lat: 35.7, lng: 139.7 };
const B = { lat: 35.68, lng: 139.72 };
const C = { lat: 35.66, lng: 139.76 };
const PIN = { lat: 35.65, lng: 139.79 };
const stop = (no: number, ll: PinStop<string>['ll'], begun = false): PinStop<string> => ({ no, ll, begun, item: `v${no}` });

describe('ピンを何番のあとに入れるか', () => {
  it('間に入れると、前後の移動から今の移動を引いた分が増える', () => {
    const r = insertPinAfter([stop(1, A, true), stop(2, B), stop(3, C)], 2, PIN, 'car');
    if (!r || r === 'begun') throw new Error('入らない');
    expect([r.prev.no, r.next?.no]).toEqual([2, 3]);
    expect(r.before).toEqual([A, B]);
    expect(r.after).toEqual([C]);
    expect(r.addMove).toBe(travelMin(B, PIN, 'car') + travelMin(PIN, C, 'car') - travelMin(B, C, 'car'));
  });

  it('最後の訪問のあとなら、ピンまでの移動だけ増える', () => {
    const r = insertPinAfter([stop(1, A), stop(2, B)], 2, PIN, 'transit');
    if (!r || r === 'begun') throw new Error('入らない');
    expect(r.next).toBeNull();
    expect(r.after).toEqual([]);
    expect(r.fromPin).toBeNull();
    expect(r.addMove).toBe(travelMin(B, PIN, 'transit'));
  });

  it('あとの訪問をもう始めている番号には入れない', () => {
    expect(insertPinAfter([stop(1, A, true), stop(2, B, true), stop(3, C)], 1, PIN, 'car')).toBe('begun');
    expect(insertPinAfter([stop(1, A, true), stop(2, B, true), stop(3, C)], 2, PIN, 'car')).not.toBe('begun');
  });

  it('位置の分からない訪問は飛ばし、同じ敷地が続くときは線の点を 1 つにする', () => {
    const r = insertPinAfter([stop(1, A), stop(2, A), stop(3, null), stop(4, C)], 2, PIN, 'car');
    if (!r || r === 'begun') throw new Error('入らない');
    expect(r.before).toEqual([A]);
    expect(r.next?.no).toBe(4);
    expect(insertPinAfter([stop(1, A), stop(2, null)], 2, PIN, 'car')).toBeNull();
  });
});
