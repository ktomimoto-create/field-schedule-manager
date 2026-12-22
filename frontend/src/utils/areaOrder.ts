/**
 * 人の枠（人ごとにまとめる表示）の「回るエリア」の札の並び。拠点から近い順にする
 * （2026-12-21 上田さん「エリアの並び方は、東京本社を中心に近い区から順にして。県別は23区、都下、神奈川、千葉、埼玉としてそのあとは近い県順で。西も大阪支社から近いところ順で」）。
 *
 * - 東: 23区 → 東京都下 → 神奈川県 → 千葉県 → 埼玉県。そのあとの県は、本社にいちばん近い物件のある県から順
 * - 西: 大阪支店にいちばん近い物件のある県から順
 * - 同じ県の中は、23区・都下・神奈川・千葉・埼玉なら役所の一覧の順（全国地方公共団体コードの順。千代田・中央・港・新宿…）
 *   （2026-12-21 上田さん「新宿、中野、豊島、練馬では？」→ 距離ではなく決まった順に）。
 *   一覧に無いエリアと、そのほかの県の中は、エリアの位置が拠点に近い順
 * - 場所（エリアの位置）が分からないエリアは県の最後に今の順のまま。県の中が全部分からなければ、その県は最後
 */
export const EAST_PREF_FIRST = ['23区', '東京都下', '神奈川県', '千葉県', '埼玉県'] as const;

/** 県の中のエリアの順（全国地方公共団体コードの順。政令市はその市の区を市の位置に並べる。郡は最後） */
export const AREA_ORDER: Record<string, string[]> = {
  '23区': [
    '千代田区', '中央区', '港区', '新宿区', '文京区', '台東区', '墨田区', '江東区', '品川区', '目黒区', '大田区', '世田谷区',
    '渋谷区', '中野区', '杉並区', '豊島区', '北区', '荒川区', '板橋区', '練馬区', '足立区', '葛飾区', '江戸川区',
  ],
  東京都下: [
    '八王子市', '立川市', '武蔵野市', '三鷹市', '青梅市', '府中市', '昭島市', '調布市', '町田市', '小金井市', '小平市', '日野市',
    '東村山市', '国分寺市', '国立市', '福生市', '狛江市', '東大和市', '清瀬市', '東久留米市', '武蔵村山市', '多摩市', '稲城市',
    '羽村市', 'あきる野市', '西東京市', '西多摩郡', '瑞穂町', '日の出町', '檜原村', '奥多摩町',
  ],
  神奈川県: [
    '横浜市', '鶴見区', '神奈川区', '西区', '中区', '南区', '保土ケ谷区', '保土ヶ谷区', '磯子区', '金沢区', '港北区', '戸塚区', '港南区',
    '旭区', '緑区', '瀬谷区', '栄区', '泉区', '青葉区', '都筑区',
    '川崎市', '川崎区', '幸区', '中原区', '高津区', '多摩区', '宮前区', '麻生区',
    '相模原市', '中央区',
    '横須賀市', '平塚市', '鎌倉市', '藤沢市', '小田原市', '茅ヶ崎市', '茅ケ崎市', '逗子市', '三浦市', '秦野市', '厚木市', '大和市',
    '伊勢原市', '海老名市', '座間市', '南足柄市', '綾瀬市',
    '三浦郡', '葉山町', '高座郡', '寒川町', '中郡', '大磯町', '二宮町', '足柄上郡', '足柄下郡', '箱根町', '真鶴町', '湯河原町', '愛甲郡', '愛川町', '清川村',
  ],
  千葉県: [
    '千葉市', '中央区', '花見川区', '稲毛区', '若葉区', '緑区', '美浜区',
    '銚子市', '市川市', '船橋市', '館山市', '木更津市', '松戸市', '野田市', '茂原市', '成田市', '佐倉市', '東金市', '旭市', '習志野市',
    '柏市', '勝浦市', '市原市', '流山市', '八千代市', '我孫子市', '鴨川市', '鎌ケ谷市', '鎌ヶ谷市', '君津市', '富津市', '浦安市',
    '四街道市', '袖ケ浦市', '袖ヶ浦市', '八街市', '印西市', '白井市', '富里市', '南房総市', '匝瑳市', '香取市', '山武市', 'いすみ市', '大網白里市',
    '印旛郡', '酒々井町', '栄町',
  ],
  埼玉県: [
    'さいたま市', '西区', '北区', '大宮区', '見沼区', '中央区', '桜区', '浦和区', '南区', '緑区', '岩槻区',
    '川越市', '熊谷市', '川口市', '行田市', '秩父市', '所沢市', '飯能市', '加須市', '本庄市', '東松山市', '春日部市', '狭山市', '羽生市',
    '鴻巣市', '深谷市', '上尾市', '草加市', '越谷市', '蕨市', '戸田市', '入間市', '朝霞市', '志木市', '和光市', '新座市', '桶川市',
    '久喜市', '北本市', '八潮市', '富士見市', '三郷市', '蓮田市', '坂戸市', '幸手市', '鶴ヶ島市', '日高市', '吉川市', 'ふじみ野市', '白岡市',
    '北足立郡', '伊奈町', '入間郡', '三芳町', '毛呂山町', '越生町', '比企郡', '北葛飾郡', '杉戸町', '松伏町',
  ],
};

export type PlaceOrderItem = {
  /** 県の名前（placeTone の prefLabel: 23区・東京都下・神奈川県・大阪府…） */
  prefLabel: string;
  /** エリアの名前（placeTone の areaLabel: 千代田区・川口市…）。県の中の順に使う */
  areaLabel?: string;
  /** 拠点からエリアの位置までの距離（m）。分からなければ null */
  dist: number | null;
};

/** 県の中の一覧の何番目か。一覧に無ければ Infinity */
const areaRank = (pref: string, area: string | undefined) => {
  const i = (AREA_ORDER[pref] ?? []).indexOf((area || '').trim());
  return i >= 0 ? i : Infinity;
};

const orNone = (d: number | null | undefined) => (d === null || d === undefined || !Number.isFinite(d) ? Infinity : d);

export const orderPlaces = <T extends PlaceOrderItem>(items: T[], branch: 'tokyo' | 'osaka'): T[] => {
  const prefMin = new Map<string, number>();
  for (const it of items) prefMin.set(it.prefLabel, Math.min(prefMin.get(it.prefLabel) ?? Infinity, orNone(it.dist)));
  const firstRank = (pref: string) => {
    if (branch !== 'tokyo') return EAST_PREF_FIRST.length;
    const i = (EAST_PREF_FIRST as readonly string[]).indexOf(pref);
    return i >= 0 ? i : EAST_PREF_FIRST.length;
  };
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => {
      const ra = firstRank(a.it.prefLabel);
      const rb = firstRank(b.it.prefLabel);
      if (ra !== rb) return ra - rb;
      if (a.it.prefLabel !== b.it.prefLabel) {
        const da = prefMin.get(a.it.prefLabel) ?? Infinity;
        const db = prefMin.get(b.it.prefLabel) ?? Infinity;
        if (da !== db) return da - db;
        // 距離が同じ（どちらも分からない）県は、先に出てきた県から
        const fa = items.findIndex(x => x.prefLabel === a.it.prefLabel);
        const fb = items.findIndex(x => x.prefLabel === b.it.prefLabel);
        return fa - fb;
      }
      const ka = areaRank(a.it.prefLabel, a.it.areaLabel);
      const kb = areaRank(b.it.prefLabel, b.it.areaLabel);
      if (ka !== kb) return ka - kb;
      const da = orNone(a.it.dist);
      const db = orNone(b.it.dist);
      if (da !== db) return da - db;
      return a.i - b.i;
    })
    .map(x => x.it);
};
