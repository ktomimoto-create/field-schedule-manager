import type { PlaceTone } from './placeTone';
import { prefFullName } from './placeTone';

// 拠点（株式会社フルタイムシステム）と、県ごとの受け持ち。
// 出動の記録が無い日は、その日の 1 件目の訪問先の県を受け持つ拠点から出る見込みにする
// （2026-12-18 上田さん「フルタイムシステムの拠点からにして（大阪は大阪支店、仙台は仙台支店）」
//   「日本地図で県別の支店対応範囲を決めたい。その枠の中ではその拠点から出る」）。
// 住所は https://www.fts.co.jp/corporate/profile/ の事業所一覧（2026-12-18 確認）。
// 受け持ちは 2026-12-18 に上田さんがモック（fc-ops out/mock/拠点の受け持ち範囲_モック.html）で決めたもの。決め直すときは PREF_BRANCH だけを変える。
// 2 つ以上の拠点が受け持つ県（静岡＝東京本社と横浜支店）は、その人の拠点が入っていればその人の拠点、入っていなければ訪問先に近い拠点から出る

export type BranchId = 'sapporo' | 'sendai' | 'honsha' | 'yokohama' | 'nagoya' | 'osaka' | 'hiroshima' | 'fukuoka' | 'okinawa';

export interface BranchOffice {
  id: BranchId;
  name: string;
  /** 表示用の住所（公式サイトの書き方） */
  address: string;
  /** 位置を引く住所（県から番地まで。建物名は外す） */
  geocode: string;
}

export const BRANCH_OFFICES: BranchOffice[] = [
  { id: 'sapporo', name: '札幌支店', address: '〒064-0801 札幌市中央区南一条西23-1-33 北勝ビルヂング3-A', geocode: '北海道札幌市中央区南一条西23丁目1-33' },
  { id: 'sendai', name: '仙台支店', address: '〒980-0012 仙台市青葉区錦町1-10-11 勾当台上杉通りビル10F', geocode: '宮城県仙台市青葉区錦町1丁目10-11' },
  { id: 'honsha', name: '東京本社', address: '〒101-0032 東京都千代田区岩本町2-10-1', geocode: '東京都千代田区岩本町2丁目10-1' },
  { id: 'yokohama', name: '横浜支店', address: '〒223-0059 神奈川県横浜市港北区北新横浜1-4-7', geocode: '神奈川県横浜市港北区北新横浜1丁目4-7' },
  { id: 'nagoya', name: '名古屋支店', address: '〒466-0053 名古屋市昭和区滝子町29-15', geocode: '愛知県名古屋市昭和区滝子町29-15' },
  { id: 'osaka', name: '大阪支店', address: '〒541-0054 大阪市中央区南本町1-3-9 サンコービル5F', geocode: '大阪府大阪市中央区南本町1丁目3-9' },
  { id: 'hiroshima', name: '広島支店', address: '〒730-0013 広島市中区八丁堀14番4号 JEI広島八丁堀ビル12F', geocode: '広島県広島市中区八丁堀14-4' },
  { id: 'fukuoka', name: '福岡支店', address: '〒812-0036 福岡市博多区上呉服町3-6', geocode: '福岡県福岡市博多区上呉服町3-6' },
  { id: 'okinawa', name: '沖縄営業所', address: '〒902-0076 沖縄県那覇市与儀368-16', geocode: '沖縄県那覇市与儀368-16' },
];

const g = (prefs: string[], ...ids: BranchId[]) => prefs.map(p => [p, ids] as const);
/** 県（正式名）→ 受け持つ拠点（1 つ以上） */
export const PREF_BRANCH: Record<string, BranchId[]> = Object.fromEntries([
  ...g(['北海道'], 'sapporo'),
  ...g(['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県'], 'sendai'),
  ...g(['東京都', '埼玉県', '千葉県', '茨城県', '栃木県', '群馬県', '山梨県', '長野県', '新潟県'], 'honsha'),
  ...g(['神奈川県'], 'yokohama'),
  ...g(['静岡県'], 'honsha', 'yokohama'),
  ...g(['愛知県', '岐阜県', '三重県', '富山県', '石川県', '福井県'], 'nagoya'),
  ...g(['大阪府', '京都府', '兵庫県', '奈良県', '和歌山県', '滋賀県', '徳島県', '香川県'], 'osaka'),
  ...g(['広島県', '岡山県', '山口県', '鳥取県', '島根県', '愛媛県', '高知県'], 'hiroshima'),
  ...g(['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県'], 'fukuoka'),
  ...g(['沖縄県'], 'okinawa'),
]);

/** 場所のバッジ（placeTone）→ 県の正式名。東京 23 区・都下は「東京都」。分からなければ空 */
export const prefNameOfPlace = (p: PlaceTone | null | undefined): string => {
  const label = (p?.prefLabel || '').trim();
  if (!label) return '';
  if (label === '23区' || label.includes('都下') || label.startsWith('東京')) return '東京都';
  return prefFullName(label);
};

/** 県（正式名でも「福島」「23」でもよい）→ 受け持つ拠点（1 つ以上）。決まっていなければ空 */
export const branchesOfPref = (prefRaw: string): BranchOffice[] => {
  const t = (prefRaw || '').trim();
  if (!t) return [];
  const name = t === '23' || t === '23区' || t.includes('都下') ? '東京都' : prefFullName(t);
  return (PREF_BRANCH[name] ?? []).map(id => BRANCH_OFFICES.find(b => b.id === id)).filter((b): b is BranchOffice => !!b);
};

/** 受け持つ拠点から 1 つ選ぶ: 1 つならそれ。2 つ以上なら、その人の拠点が入っていればその人の拠点、
 *  入っていなければ distanceOf（訪問先までの近さ。分からなければ null）がいちばん小さい拠点、どれも分からなければ先頭 */
export const pickBranch = (cands: BranchOffice[], own: BranchId | null, distanceOf: (b: BranchOffice) => number | null): BranchOffice | null => {
  if (cands.length <= 1) return cands[0] ?? null;
  const mine = own ? cands.find(b => b.id === own) : undefined;
  if (mine) return mine;
  let best: BranchOffice | null = null;
  let bestD = Infinity;
  for (const b of cands) {
    const d = distanceOf(b);
    if (d != null && d < bestD) {
      best = b;
      bestD = d;
    }
  }
  return best ?? cands[0];
};
