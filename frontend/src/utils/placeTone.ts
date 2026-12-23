// カードの場所バッジ（区・市 1 つ）の色。色は県ごとに 1 色（23区・都下・神奈川・千葉・埼玉・そのほか）で、
// 丸・枠線・薄い背景をその色にそろえる（2026-12-10 上田さん。方面ごとの濃淡はやめた）。
// 方面（都心・城東…）は色にはせず、ホバーの説明と、県別が空のときに区の名前から県を決めるのに使う。

export type PlaceTone = {
  /** 画面の県の名前（23区・東京都下・神奈川県…）。分からなければ空 */
  prefLabel: string;
  /** 画面の区・市の名前（見分けの印 T/C/S/K/Y は外す）。空のこともある */
  areaLabel: string;
  /** 方面（都心・城東…）。分からなければ空 */
  group: string;
  /** 県の色（丸・枠線・薄い背景に使う） */
  color: string;
};

type Group = { name: string; areas: string[] };
type Pref = { key: string; label: string; base: string; groups: Group[] };

// 色は 5 つの県で色相を分け、赤・オレンジ（障害・2次のアイコン、東のバッジ）と緑（西のバッジ）は使わない
const PREFS: Pref[] = [
  {
    key: '23', label: '23区', base: '#378ADD',
    groups: [
      { name: '都心', areas: ['千代田区', '中央区', '港区', '新宿区', '渋谷区', '文京区'] },
      { name: '城東', areas: ['台東区', '墨田区', '江東区', '荒川区', '足立区', '葛飾区', '江戸川区'] },
      { name: '城南', areas: ['品川区', '目黒区', '大田区', '世田谷区'] },
      { name: '城西・城北', areas: ['中野区', '杉並区', '練馬区', '豊島区', '北区', '板橋区'] },
    ],
  },
  {
    key: '都下', label: '東京都下', base: '#D4537E',
    groups: [
      { name: '多摩東部', areas: ['武蔵野市', '三鷹市', '調布市', '狛江市', '府中市', '小金井市', '小平市', '国分寺市', '国立市', '西東京市', '東久留米市', '清瀬市', '東村山市', '東大和市'] },
      { name: '多摩西部・南部', areas: ['立川市', '日野市', '八王子市', '町田市', '昭島市', '稲城市', '多摩市', '武蔵村山市', '福生市', '羽村市', 'あきる野市', '青梅市'] },
    ],
  },
  {
    key: '神奈川', label: '神奈川県', base: '#1D9E75',
    groups: [
      { name: '川崎', areas: ['川崎市', '川崎区', '幸区', '中原区', '高津区', '宮前区', '多摩区', '麻生区'] },
      // 南区・緑区・中央区は相模原市にもあるが、件数の多い横浜市として扱う
      { name: '横浜', areas: ['横浜市', '鶴見区', '神奈川区', '西区', '中区', '南区', '保土ケ谷区', '保土ヶ谷区', '磯子区', '金沢区', '港北区', '戸塚区', '港南区', '旭区', '緑区', '瀬谷区', '栄区', '泉区', '青葉区', '都筑区'] },
      { name: '湘南・県央・そのほか', areas: [] },
    ],
  },
  {
    key: '千葉', label: '千葉県', base: '#BA7517',
    groups: [
      { name: '京葉', areas: ['市川市', '船橋市', '習志野市', '浦安市', '八千代市', '千葉市', '中央区', '花見川区', '稲毛区', '若葉区', '緑区', '美浜区'] },
      { name: '東葛', areas: ['松戸市', '柏市', '流山市', '野田市', '我孫子市', '鎌ケ谷市', '鎌ヶ谷市'] },
      { name: 'そのほか', areas: [] },
    ],
  },
  {
    key: '埼玉', label: '埼玉県', base: '#7F77DD',
    groups: [
      { name: '南部・東部', areas: ['さいたま市', '浦和区', '大宮区', '中央区', '西区', '北区', '南区', '緑区', '見沼区', '桜区', '岩槻区', '川口市', '蕨市', '戸田市', '草加市', '越谷市', '八潮市', '三郷市', '春日部市'] },
      { name: '西部', areas: ['所沢市', '入間市', '入間郡', '川越市', '新座市', '朝霞市', '和光市', '志木市', '富士見市', '狭山市', 'ふじみ野市'] },
      { name: 'そのほか', areas: [] },
    ],
  },
];
const OTHER = { base: '#888780' };
/**
 * 関東以外の府県の色（関東と同じく 1 府県 1 色。2026-12-18 上田さん「京都で色は統一、関東と同じルールで」）。無い府県は灰色。
 * 2026-12-22 上田さん「水戸市とか新潟市も色決めたいな、被らないように、類似で紛らわしくならないように」→ 確認カードで「全部に色」。
 * 札の色は小さな丸と枠にしか出ないので、明るさより色合いの違いを重く見て（OKLab の明るさの差を 0.35 倍）、
 * 東（本社）と西（大阪支店）それぞれの中で、よく出る県から順に、今ある色といちばん離れる色を選んだ。
 * 明るさは関東の 5 色に合わせて 0.58〜0.72。赤・オレンジ（障害・2次のアイコン、東のバッジ）と緑（西のバッジ）の色合いは避けた。
 * 年に数件の県（北海道・静岡・宮城・福島・山梨、福岡・鹿児島・三重・岡山）は色の数が足りず、ほかの県と少し近い色がある。
 */
const PREF_COLOR: Record<string, string> = {
  // 東（よく出る順）
  茨城県: '#A2AF10', 長野県: '#D67EDB', 栃木県: '#4DB4CC', 新潟県: '#A1628D', 群馬県: '#837D2F',
  北海道: '#B395D7', 静岡県: '#86A4E4', 宮城県: '#90B16D', 福島県: '#975AC0', 山梨県: '#C4A032',
  // 西
  大阪府: '#0E9AA7', 京都府: '#B4519A', 兵庫県: '#5B8C1F', 滋賀県: '#3A6EA5',
  愛知県: '#D49838', 奈良県: '#AD8DFD', 和歌山県: '#19AFFE', 広島県: '#3FBE90',
  福岡県: '#8C69A7', 鹿児島県: '#617DE6', 三重県: '#887B2C', 岡山県: '#CF8CB8',
};
/** 同じ画面に並ぶ県の組（東＝本社、西＝大阪支店）。frequent はよく出る県（ここはとくに離す）。テストで確かめる */
export const PLACE_COLOR_GROUPS: Record<'east' | 'west', { frequent: string[]; rare: string[] }> = {
  east: {
    frequent: ['23区', '東京都下', '神奈川県', '千葉県', '埼玉県', '茨城県', '長野県', '栃木県', '新潟県', '群馬県'],
    rare: ['北海道', '静岡県', '宮城県', '福島県', '山梨県'],
  },
  west: {
    frequent: ['大阪府', '京都府', '兵庫県', '滋賀県', '愛知県', '奈良県', '和歌山県', '広島県'],
    rare: ['福岡県', '鹿児島県', '三重県', '岡山県'],
  },
};
// 同じ名前の区を見分ける印（中央区T＝東京・C＝千葉・S＝さいたま・K/Y＝神奈川）
const SUFFIX_PREF: Record<string, string> = { T: '23', C: '千葉', S: '埼玉', K: '神奈川', Y: '神奈川' };

const prefByKey = (k: string) => PREFS.find(p => p.key === k);

export const PREF47 = [
  '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県',
  '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県',
  '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県',
];
/** 「京都」「京都府」→「京都府」、「兵庫」→「兵庫県」（予定の県別の書き方がまちまちなので、出すときは正式名にそろえる） */
export const prefFullName = (raw: string): string => {
  const t = (raw || '').trim();
  if (!t) return '';
  return PREF47.find(p => p === t || p.replace(/[都道府県]$/, '') === t) ?? (/[都道府県]$/.test(t) ? t : `${t}県`);
};
/** 県の短い名前（表の県別の列。「23区」→「23」、「東京都下」→「都下」、「神奈川県」→「神奈川」） */
export const prefShortLabel = (label: string): string =>
  label === '23区' ? '23' : label === '東京都下' ? '都下' : label.replace(/[都府県]$/, '');
const normPrefKey = (p: string) => {
  const t = p.trim().replace(/[都道府県]$/, '');
  if (t === '23' || t === '23区') return '23';
  if (t === '都下' || t === '東京都下') return '都下';
  return t;
};

/** エリアだけから県別の値（'23'・'都下'・'神奈川'・'千葉'・'埼玉'）を決める。印付きの区か、1 つの県にしか無い名前のときだけ。分からなければ空 */
export const prefKeyFromArea = (areaRaw: string): string => {
  const areaTrim = (areaRaw || '').trim();
  const m = /^(.+区)([A-Z])$/.exec(areaTrim);
  if (m && SUFFIX_PREF[m[2]]) return SUFFIX_PREF[m[2]];
  const area = m ? m[1] : areaTrim;
  if (!area) return '';
  const hits = PREFS.filter(p => p.groups.some(g => g.areas.includes(area)));
  return hits.length === 1 ? hits[0].key : '';
};

/** 予定の県別（'23'・'都下'・'神奈川' など）とエリア（'中央区T' など、印付きのまま）から、出す文字と丸の色を決める。どちらも空なら null */
export const placeTone = (prefRaw: string, areaRaw: string): PlaceTone | null => {
  const areaTrim = (areaRaw || '').trim();
  const m = /^(.+区)([A-Z])$/.exec(areaTrim);
  let area = m ? m[1] : areaTrim;
  let key = normPrefKey(prefRaw || '');
  // 県別に区の名前が入っている（「世田谷区」）ときは区として読む
  if (key && !prefByKey(key) && /[区市]$/.test(key)) {
    if (!area) area = key;
    key = '';
  }
  // 県別に県として読めない値（号機の「110022」など）が入っているときは空として読む（2026-12-21 上田さん: 港区が 2 つで色が違う）
  if (key && !prefByKey(key) && !PREF47.includes(prefFullName(prefRaw))) key = '';
  // 県別が空なら、区の見分けの印か、1 つの県にしか無い名前から県を決める
  if (!key && area) {
    if (m && SUFFIX_PREF[m[2]]) key = SUFFIX_PREF[m[2]];
    else {
      const hits = PREFS.filter(p => p.groups.some(g => g.areas.includes(area)));
      if (hits.length === 1) key = hits[0].key;
    }
  }
  if (!key && !area) return null;
  const pref = prefByKey(key);
  if (!pref) {
    const label = key ? prefFullName(prefRaw) : '';
    return { prefLabel: label, areaLabel: area, group: '', color: PREF_COLOR[label] ?? OTHER.base };
  }
  const listed = pref.groups.find(g => g.areas.includes(area));
  // 一覧に無い市町村は「そのほか」の方面があればそこ
  const group = listed ?? (area ? pref.groups.find(g => g.areas.length === 0) : undefined);
  return { prefLabel: pref.label, areaLabel: area, group: group?.name ?? '', color: pref.base };
};

/** バッジのホバーの説明: 「23区・千代田区（都心）」 */
export const placeToneTitle = (t: PlaceTone) =>
  [t.prefLabel, t.areaLabel].filter(Boolean).join('・') + (t.group ? `（${t.group}）` : '');

/** 凡例（ホバーの説明などに使う）: 県ごとの方面と色 */
export const PLACE_TONE_LEGEND = PREFS.map(p => ({ label: p.label, base: p.base, groups: p.groups.map(g => g.name) }));
