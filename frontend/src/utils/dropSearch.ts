// 動態マップのピンを、号機か住所で立てる（specification.md 57 章）。
// 号機は物件マスタの住所から、住所はそのまま、国土地理院の住所検索で位置を出す。
import { supabase } from '../supabaseClient';
import { distanceM } from './feEvents';
import { geocodeAddress, searchAddress, type AddressHit, type LatLng } from './geocode';
import { toHalfWidth } from '../types';

export interface DropPlace {
  /** 物件名（号機で探したときだけ） */
  name: string | null;
  address: string;
  ll: LatLng;
}

export interface DropSearchResult {
  places: DropPlace[];
  /** places に入れなかった候補の数 */
  more: number;
  /** 見つからないときの案内 */
  message: string | null;
}

/** 候補を並べる数 */
export const DROP_CANDIDATES = 6;

/** 英数字とハイフンだけなら号機、それ以外は住所として探す */
export const dropQueryOf = (text: string): { kind: 'unit' | 'address'; value: string } | null => {
  const value = toHalfWidth(text).replace(/\s+/g, ' ');
  if (!value) return null;
  return { kind: /^[0-9A-Za-z-]+$/.test(value) ? 'unit' : 'address', value };
};

/** 検索には駅・学校などの名前も混ざる。都道府県から始まるものを住所とみなす */
const isAddress = (title: string) => /^(東京都|北海道|京都府|大阪府|.{2,3}県)/.test(title);

/** 同じ位置の候補を 1 つにまとめ、住所 → 施設の順、その中は near（その日の訪問先）に近い順に並べる。near が無ければ見つかった順 */
export const sortCandidates = (hits: AddressHit[], near: LatLng[]): AddressHit[] => {
  const seen = new Set<string>();
  const ordered = [...hits.filter(h => isAddress(h.title)), ...hits.filter(h => !isAddress(h.title))];
  const uniq = ordered.filter(h => {
    const key = `${h.ll.lat.toFixed(4)},${h.ll.lng.toFixed(4)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (near.length === 0) return uniq;
  const dist = (ll: LatLng) => near.reduce((m, p) => Math.min(m, distanceM(ll, p)), Infinity);
  return uniq
    .map(h => ({ h, m: dist(h.ll) }))
    .sort((a, b) => Number(isAddress(b.h.title)) - Number(isAddress(a.h.title)) || a.m - b.m)
    .map(x => x.h);
};

const fail = (message: string): DropSearchResult => ({ places: [], more: 0, message });

export const searchDropPlace = async (text: string, near: LatLng[]): Promise<DropSearchResult> => {
  const q = dropQueryOf(text);
  if (!q) return fail('号機か住所を入れてください');

  if (q.kind === 'unit') {
    const { data, error } = await supabase
      .from('properties')
      .select('unit_number, property_name, address')
      .eq('unit_number', q.value)
      .limit(1)
      .abortSignal(AbortSignal.timeout(10_000));
    if (error) return fail('調べられませんでした。もう一度押してください');
    const row = (data as { property_name: string | null; address: string | null }[] | null)?.[0];
    if (!row) return fail(`号機 ${q.value} は物件マスタにありません。住所で探してください`);
    if (!row.address) return fail(`号機 ${q.value} は住所が入っていません。住所で探してください`);
    const ll = await geocodeAddress(row.address);
    if (!ll) return fail(`${row.address} の位置が分かりませんでした`);
    return { places: [{ name: row.property_name, address: row.address, ll }], more: 0, message: null };
  }

  const hits = await searchAddress(q.value);
  if (!hits) return fail('調べられませんでした。もう一度押してください');
  if (hits.length === 0) return fail('見つかりませんでした。号機か、区・市から始まる住所を入れてください');
  const sorted = sortCandidates(hits, near);
  return {
    places: sorted.slice(0, DROP_CANDIDATES).map(h => ({ name: null, address: h.title, ll: h.ll })),
    more: Math.max(0, sorted.length - DROP_CANDIDATES),
    message: null,
  };
};
