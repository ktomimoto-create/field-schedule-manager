import { supabase } from '../supabaseClient';
import { isSamePropertyName } from './propertyName';

// 訪問先の位置: 号機 → 物件マスタ（properties）の住所 → 国土地理院の住所検索で緯度経度。
// 結果はこの端末の localStorage に貯めて、同じ住所は 2 度問い合わせない（国土地理院は無料・キー不要）。

export interface LatLng {
  lat: number;
  lng: number;
}

const CACHE_KEY = 'field_app_geocode_cache_v1';

const readCache = (): Record<string, LatLng | null> => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
};

const writeCache = (c: Record<string, LatLng | null>) => {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch { /* 保存できなくても動く */ }
};

/** 号機 → 住所（物件マスタ）。まとめて 1 回で引く。
 *  namesByUnit（号機 → 予定の物件名）を渡すと、物件マスタの物件名と食い違う号機は住所を返さない
 *  （号機の打ち間違いで別の物件、たとえば大阪の物件の住所を拾うと、移動の見込みが何百分にもなるため） */
export const fetchAddressesByUnit = async (units: string[], namesByUnit?: Record<string, string>): Promise<Record<string, string>> => {
  const uniq = [...new Set(units.map(u => u.trim()).filter(Boolean))];
  if (uniq.length === 0) return {};
  const out: Record<string, string> = {};
  for (let i = 0; i < uniq.length; i += 100) {
    const chunk = uniq.slice(i, i + 100);
    const { data } = await supabase.from('properties').select('unit_number, address, property_name').in('unit_number', chunk);
    for (const r of (data || []) as { unit_number: string; address: string | null; property_name: string | null }[]) {
      if (!r.address) continue;
      if (namesByUnit && !isSamePropertyName(namesByUnit[r.unit_number], r.property_name)) continue;
      out[r.unit_number] = r.address;
    }
  }
  return out;
};

/** 国土地理院は混むと 1 件 10 秒ほどかかる（2026-12-28 実測） */
const GSI_TIMEOUT_MS = 20_000;

/** undefined = 調べられなかった（つながらない・断られた）。null = 調べたが見つからない */
const askGsi = async (key: string): Promise<LatLng | null | undefined> => {
  try {
    const res = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(GSI_TIMEOUT_MS) });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { geometry: { coordinates: [number, number] } }[];
    const hit = json[0]?.geometry?.coordinates;
    const val = hit ? { lng: hit[0], lat: hit[1] } : null;
    // 待っている間にほかの住所が貯まっているので、読み直してから足す（同時に調べた分を消さない）
    writeCache({ ...readCache(), [key]: val });
    return val;
  } catch {
    return undefined;
  }
};

/** 調べている途中の住所。同じ住所を同時に頼まれたら、同じ返事を待つ */
const asking = new Map<string, Promise<LatLng | null | undefined>>();

/** 住所 → 緯度経度（国土地理院）。見つからなければ null、調べられなければ undefined（1 回だけ調べ直す） */
export const lookupAddress = async (address: string): Promise<LatLng | null | undefined> => {
  const key = address.trim();
  if (!key) return null;
  const cache = readCache();
  if (key in cache) return cache[key];
  const running = asking.get(key);
  if (running) return running;
  const job = askGsi(key).then(p => (p === undefined ? askGsi(key) : p)).finally(() => asking.delete(key));
  asking.set(key, job);
  return job;
};

/** 住所 → 緯度経度（国土地理院）。見つからない・調べられないときは null */
export const geocodeAddress = async (address: string): Promise<LatLng | null> => (await lookupAddress(address)) ?? null;

export interface AddressHit {
  title: string;
  ll: LatLng;
}

/** 住所の一部 → 候補すべて（国土地理院）。つながらないときは null。打つたびに変わるので端末には貯めない */
export const searchAddress = async (address: string): Promise<AddressHit[] | null> => {
  try {
    const res = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(address.trim())}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { geometry: { coordinates: [number, number] }; properties: { title: string } }[];
    return json.map(h => ({ title: h.properties.title, ll: { lng: h.geometry.coordinates[0], lat: h.geometry.coordinates[1] } }));
  } catch {
    return null;
  }
};

const REV_KEY = 'field_app_revgeo_cache_v1';

/** 緯度経度 → 住所（OpenStreetMap の Nominatim。カードを出したときだけ問い合わせ、端末に貯める） */
export const reverseGeocode = async (lat: number, lng: number): Promise<string | null> => {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  let cache: Record<string, string | null> = {};
  try {
    cache = JSON.parse(localStorage.getItem(REV_KEY) || '{}');
  } catch { /* noop */ }
  if (key in cache) return cache[key];
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=ja&lat=${lat}&lon=${lng}`);
    const json = (await res.json()) as { address?: Record<string, string>; display_name?: string };
    const a = json.address || {};
    // 日本の住所の順（都道府県 → 市区町村 → 町名）に組み立てる
    const parts = [a.province || a.state, a.city || a.town || a.village, a.city_district || a.suburb, a.quarter || a.neighbourhood].filter(Boolean);
    const val = parts.length ? parts.join('') : json.display_name || null;
    cache[key] = val;
    try {
      localStorage.setItem(REV_KEY, JSON.stringify(cache));
    } catch { /* noop */ }
    return val;
  } catch {
    return null;
  }
};
