// カードの場所バッジ（区・市 1 つ）の左の丸の色。
// 丸の枠の色＝県（23区・都下・神奈川・千葉・埼玉・そのほか）、丸の塗り＝同じ県の中の方面（3〜4 段の濃淡）。
// 区ごとに別の色にすると多すぎて見分けられないので、近い区は同じ色にまとめる（2026-12-10 上田さん）。

export type PlaceTone = {
  /** 画面の県の名前（23区・東京都下・神奈川県…）。分からなければ空 */
  prefLabel: string;
  /** 画面の区・市の名前（見分けの印 T/C/S/K/Y は外す）。空のこともある */
  areaLabel: string;
  /** 方面（都心・城東…）。分からなければ空 */
  group: string;
  /** 丸の塗り */
  fill: string;
  /** 丸の枠（県の色） */
  ring: string;
};

type Group = { name: string; fill: string; areas: string[] };
type Pref = { key: string; label: string; base: string; groups: Group[] };

// 色は 5 つの県で色相を分け、赤・オレンジ（障害・2次のアイコン、東のバッジ）と緑（西のバッジ）は使わない
const PREFS: Pref[] = [
  {
    key: '23', label: '23区', base: '#378ADD',
    groups: [
      { name: '都心', fill: '#0C447C', areas: ['千代田区', '中央区', '港区', '新宿区', '渋谷区', '文京区'] },
      { name: '城東', fill: '#185FA5', areas: ['台東区', '墨田区', '江東区', '荒川区', '足立区', '葛飾区', '江戸川区'] },
      { name: '城南', fill: '#85B7EB', areas: ['品川区', '目黒区', '大田区', '世田谷区'] },
      { name: '城西・城北', fill: '#E6F1FB', areas: ['中野区', '杉並区', '練馬区', '豊島区', '北区', '板橋区'] },
    ],
  },
  {
    key: '都下', label: '東京都下', base: '#D4537E',
    groups: [
      { name: '多摩東部', fill: '#993556', areas: ['武蔵野市', '三鷹市', '調布市', '狛江市', '府中市', '小金井市', '小平市', '国分寺市', '国立市', '西東京市', '東久留米市', '清瀬市', '東村山市', '東大和市'] },
      { name: '多摩西部・南部', fill: '#F4C0D1', areas: ['立川市', '日野市', '八王子市', '町田市', '昭島市', '稲城市', '多摩市', '武蔵村山市', '福生市', '羽村市', 'あきる野市', '青梅市'] },
    ],
  },
  {
    key: '神奈川', label: '神奈川県', base: '#1D9E75',
    groups: [
      { name: '川崎', fill: '#085041', areas: ['川崎市', '川崎区', '幸区', '中原区', '高津区', '宮前区', '多摩区', '麻生区'] },
      // 南区・緑区・中央区は相模原市にもあるが、件数の多い横浜市として扱う
      { name: '横浜', fill: '#5DCAA5', areas: ['横浜市', '鶴見区', '神奈川区', '西区', '中区', '南区', '保土ケ谷区', '保土ヶ谷区', '磯子区', '金沢区', '港北区', '戸塚区', '港南区', '旭区', '緑区', '瀬谷区', '栄区', '泉区', '青葉区', '都筑区'] },
      { name: '湘南・県央・そのほか', fill: '#E1F5EE', areas: [] },
    ],
  },
  {
    key: '千葉', label: '千葉県', base: '#BA7517',
    groups: [
      { name: '京葉', fill: '#854F0B', areas: ['市川市', '船橋市', '習志野市', '浦安市', '八千代市', '千葉市', '中央区', '花見川区', '稲毛区', '若葉区', '緑区', '美浜区'] },
      { name: '東葛', fill: '#EF9F27', areas: ['松戸市', '柏市', '流山市', '野田市', '我孫子市', '鎌ケ谷市', '鎌ヶ谷市'] },
      { name: 'そのほか', fill: '#FAEEDA', areas: [] },
    ],
  },
  {
    key: '埼玉', label: '埼玉県', base: '#7F77DD',
    groups: [
      { name: '南部・東部', fill: '#534AB7', areas: ['さいたま市', '浦和区', '大宮区', '中央区', '西区', '北区', '南区', '緑区', '見沼区', '桜区', '岩槻区', '川口市', '蕨市', '戸田市', '草加市', '越谷市', '八潮市', '三郷市', '春日部市'] },
      { name: '西部', fill: '#AFA9EC', areas: ['所沢市', '入間市', '入間郡', '川越市', '新座市', '朝霞市', '和光市', '志木市', '富士見市', '狭山市', 'ふじみ野市'] },
      { name: 'そのほか', fill: '#EEEDFE', areas: [] },
    ],
  },
];
const OTHER = { base: '#888780' };
// 同じ名前の区を見分ける印（中央区T＝東京・C＝千葉・S＝さいたま・K/Y＝神奈川）
const SUFFIX_PREF: Record<string, string> = { T: '23', C: '千葉', S: '埼玉', K: '神奈川', Y: '神奈川' };

const prefByKey = (k: string) => PREFS.find(p => p.key === k);
const normPrefKey = (p: string) => {
  const t = p.trim().replace(/[都道府県]$/, '');
  if (t === '23' || t === '23区') return '23';
  if (t === '都下' || t === '東京都下') return '都下';
  return t;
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
    const label = key ? (/[都道府県]$/.test((prefRaw || '').trim()) ? prefRaw.trim() : `${key}県`) : '';
    return { prefLabel: label, areaLabel: area, group: '', fill: OTHER.base, ring: OTHER.base };
  }
  const listed = pref.groups.find(g => g.areas.includes(area));
  // 一覧に無い市町村は「そのほか」の段があればそこ、無ければ県の色そのまま
  const group = listed ?? (area ? pref.groups.find(g => g.areas.length === 0) : undefined);
  return { prefLabel: pref.label, areaLabel: area, group: group?.name ?? '', fill: group?.fill ?? pref.base, ring: pref.base };
};

/** バッジのホバーの説明: 「23区・千代田区（都心）」 */
export const placeToneTitle = (t: PlaceTone) =>
  [t.prefLabel, t.areaLabel].filter(Boolean).join('・') + (t.group ? `（${t.group}）` : '');

/** 凡例（ホバーの説明などに使う）: 県ごとの方面と色 */
export const PLACE_TONE_LEGEND = PREFS.map(p => ({ label: p.label, base: p.base, groups: p.groups.map(g => ({ name: g.name, fill: g.fill })) }));
