import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropQueryOf, searchDropPlace, sortCandidates } from './dropSearch';

const row = vi.hoisted(() => ({ data: [] as unknown[] | null, error: null as unknown }));
vi.mock('../supabaseClient', () => {
  const q: Record<string, unknown> = {};
  for (const k of ['select', 'eq', 'limit']) q[k] = () => q;
  q.abortSignal = () => Promise.resolve(row);
  return { supabase: { from: () => q } };
});

const gsi = (...hits: [string, number, number][]) =>
  vi.fn(async () => new Response(JSON.stringify(hits.map(([title, lat, lng]) => ({ properties: { title }, geometry: { coordinates: [lng, lat] } })))));

afterEach(() => {
  vi.unstubAllGlobals();
  row.data = [];
  row.error = null;
});

describe('動態マップのピンを号機・住所で立てる', () => {
  it('英数字だけなら号機、日本語が入れば住所。全角は半角にする', () => {
    expect(dropQueryOf(' １５１００３ ')).toEqual({ kind: 'unit', value: '151003' });
    expect(dropQueryOf('新宿区西新宿２-８-１')).toEqual({ kind: 'address', value: '新宿区西新宿2-8-1' });
    expect(dropQueryOf('　')).toBeNull();
  });

  it('候補は同じ位置を 1 つにまとめ、その日の訪問先に近い順にする', () => {
    const hits = [
      { title: '広島県府中市', ll: { lat: 34.5683, lng: 133.2364 } },
      { title: '東京都府中市', ll: { lat: 35.6694, lng: 139.4776 } },
      { title: '府中市役所', ll: { lat: 35.6694, lng: 139.4776 } },
    ];
    expect(sortCandidates(hits, [{ lat: 35.7, lng: 139.7 }]).map(h => h.title)).toEqual(['東京都府中市', '広島県府中市']);
    expect(sortCandidates(hits, []).map(h => h.title)).toEqual(['広島県府中市', '東京都府中市']);
  });

  it('駅や郵便局より、住所を先に出す', () => {
    const hits = [
      { title: '中野駅', ll: { lat: 35.7058, lng: 139.6659 } },
      { title: '東京都中野区', ll: { lat: 35.7074, lng: 139.6638 } },
      { title: '青森県弘前市中野', ll: { lat: 40.5921, lng: 140.3213 } },
    ];
    expect(sortCandidates(hits, [{ lat: 35.7058, lng: 139.6659 }]).map(h => h.title)).toEqual(['東京都中野区', '青森県弘前市中野', '中野駅']);
  });

  it('号機は物件マスタの住所の位置に、物件名つきで出す', async () => {
    row.data = [{ property_name: '見本マンション', address: '東京都新宿区西新宿2丁目8-1' }];
    vi.stubGlobal('fetch', gsi(['東京都新宿区西新宿二丁目８番', 35.6896, 139.6918]));
    const r = await searchDropPlace('9001', []);
    expect(r.places).toEqual([{ name: '見本マンション', address: '東京都新宿区西新宿2丁目8-1', ll: { lat: 35.6896, lng: 139.6918 } }]);
  });

  it('無い号機・住所の無い号機・見つからない住所は、理由を返す', async () => {
    expect((await searchDropPlace('1', [])).message).toContain('物件マスタにありません');
    row.data = [{ property_name: 'A', address: null }];
    expect((await searchDropPlace('1', [])).message).toContain('住所が入っていません');
    vi.stubGlobal('fetch', gsi());
    expect((await searchDropPlace('あいうえお', [])).message).toContain('見つかりませんでした');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('net'); }));
    expect((await searchDropPlace('中野区', [])).message).toContain('調べられませんでした');
  });

  it('候補が多いときは 6 件までにして、残りの数を返す', async () => {
    vi.stubGlobal('fetch', gsi(...Array.from({ length: 9 }, (_, i): [string, number, number] => [`中野${i}`, 35 + i, 139])));
    const r = await searchDropPlace('中野', [{ lat: 43, lng: 139 }]);
    expect(r.places.map(p => p.address)).toEqual(['中野8', '中野7', '中野6', '中野5', '中野4', '中野3']);
    expect(r.more).toBe(3);
  });
});
