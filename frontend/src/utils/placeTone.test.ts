import { describe, expect, it } from 'vitest';
import { PLACE_COLOR_GROUPS } from './placeTone';
import { placeTone, placeToneTitle } from './placeTone';

describe('placeTone', () => {
  it('色は県ごとに 1 色（同じ県なら方面が違っても同じ色、県が違えば違う色）', () => {
    const a = placeTone('23', '千代田区')!;
    const b = placeTone('23', '世田谷区')!;
    expect(a.group).toBe('都心');
    expect(b.group).toBe('城南');
    expect(a.color).toBe(b.color);
    expect(placeTone('神奈川', '中原区')!.color).not.toBe(a.color);
    expect(placeToneTitle(a)).toBe('23区・千代田区（都心）');
  });

  it('見分けの印（中央区T・中央区C）は外して、県を決めるのに使う', () => {
    const t = placeTone('', '中央区T')!;
    const c = placeTone('', '中央区C')!;
    expect(t.areaLabel).toBe('中央区');
    expect(t.prefLabel).toBe('23区');
    expect(c.prefLabel).toBe('千葉県');
    expect(c.group).toBe('京葉');
    expect(t.color).not.toBe(c.color);
  });

  it('県別が空でも、1 つの県にしか無い名前なら県が決まる。いくつかの県にある名前は決めない', () => {
    expect(placeTone('', '中原区')!.prefLabel).toBe('神奈川県');
    expect(placeTone('', '中原区')!.group).toBe('川崎');
    expect(placeTone('', '船橋市')!.group).toBe('京葉');
    const kita = placeTone('', '北区')!;
    expect(kita.prefLabel).toBe('');
    expect(kita.areaLabel).toBe('北区');
  });

  it('県別に区の名前が入っているデータ（「世田谷区」）も区として読む', () => {
    const t = placeTone('世田谷区', '')!;
    expect(t.areaLabel).toBe('世田谷区');
    expect(t.group).toBe('城南');
  });

  it('一覧に無い市町村は「そのほか」の方面、そのほかの方面が無い県は方面なし。色は県の色', () => {
    expect(placeTone('神奈川', '藤沢市')!.group).toBe('湘南・県央・そのほか');
    expect(placeTone('都下', '奥多摩町')!.group).toBe('');
    expect(placeTone('都下', '奥多摩町')!.color).toBe(placeTone('都下', '府中市')!.color);
  });

  it('色を決めていない県は灰色で、県名だけでも出す', () => {
    const t = placeTone('青森', '八戸市')!;
    expect(t.prefLabel).toBe('青森県');
    expect(t.color).toBe('#888780');
    expect(t.color).toBe(placeTone('沖縄', '那覇市')!.color);
    expect(placeTone('北海道', '')!.prefLabel).toBe('北海道');
  });

  it('区が空で県だけのときは県名、どちらも空なら null', () => {
    const t = placeTone('千葉', '')!;
    expect(t.areaLabel).toBe('');
    expect(t.prefLabel).toBe('千葉県');
    expect(placeTone('', '')).toBeNull();
  });
});

describe('placeTone（関東以外の県）', () => {
  it('「京都」「京都府」はどちらも「京都府」と出す（2026-12-18 上田さん: 京都と京都府が混ざる）', () => {
    expect(placeTone('京都', '')!.prefLabel).toBe('京都府');
    expect(placeTone('京都府', '')!.prefLabel).toBe('京都府');
    expect(placeTone('大阪', '')!.prefLabel).toBe('大阪府');
    expect(placeTone('兵庫', '')!.prefLabel).toBe('兵庫県');
    expect(placeTone('北海道', '')!.prefLabel).toBe('北海道');
  });
  it('市・区の名前があればそれを出す', () => {
    expect(placeTone('大阪府', '阿倍野区')!.areaLabel).toBe('阿倍野区');
    expect(placeTone('兵庫県', '伊丹市')!.areaLabel).toBe('伊丹市');
  });
  it('色は府県ごとに 1 色（京都と京都府、市が違っても同じ。府県が違えば違う色、関東とも違う）', () => {
    const kyoto = placeTone('京都', '')!.color;
    expect(placeTone('京都府', '中京区')!.color).toBe(kyoto);
    expect(placeTone('京都府', '宇治市')!.color).toBe(kyoto);
    expect(placeTone('大阪府', '阿倍野区')!.color).not.toBe(kyoto);
    expect(placeTone('兵庫県', '伊丹市')!.color).not.toBe(placeTone('大阪', '')!.color);
    expect(kyoto).not.toBe(placeTone('23', '千代田区')!.color);
    expect(kyoto).not.toBe('#888780');
  });
});

describe('placeTone（県別に県として読めない値が入っている）', () => {
  it('「110022」のような値は県別が空として読み、エリアの名前から県を決める（2026-12-21 上田さん: 港区が 2 つで色が違う）', () => {
    const t = placeTone('110022', '港区')!
    expect(t.prefLabel).toBe('23区')
    expect(t.color).toBe(placeTone('23', '港区')!.color)
    expect(placeTone('110022', '')).toBeNull()
  })

  it('本当の県名（長野・東京）はそのまま', () => {
    expect(placeTone('長野', '松本市')!.prefLabel).toBe('長野県')
    expect(placeTone('東京', '')!.prefLabel).toBe('東京都')
  })
})

// 色の近さ（OKLab の距離。札の色は小さな丸と枠にしか出ないので、明るさの差は 0.35 倍に軽く見る）
const oklab = (hex: string) => {
  const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const dist = (x: string, y: string) => { const [a, b] = [oklab(x), oklab(y)]; return Math.hypot(0.35 * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]); };
const pairs = (xs: string[]) => xs.flatMap((x, i) => xs.slice(i + 1).map(y => [x, y] as const));
const colorOf = (pref: string) => placeTone(pref, '')!.color;

describe('県の色（2026-12-22 上田さん「水戸市とか新潟市も色決めたいな、被らないように、類似で紛らわしくならないように」）', () => {
  it('茨城・新潟など、東・西でよく出る県と年に数件の県にも色が付く（灰色ではない）', () => {
    for (const g of Object.values(PLACE_COLOR_GROUPS)) {
      for (const pref of [...g.frequent, ...g.rare]) expect(colorOf(pref), pref).not.toBe('#888780');
    }
    expect(placeTone('茨城', '水戸市')!.color).toBe(colorOf('茨城県'));
    expect(placeTone('新潟', '新潟市')!.color).toBe(colorOf('新潟県'));
  });

  it('東・西それぞれで、よく出る県どうしはしっかり離れ（0.08 以上）、年に数件の県も含めて似すぎない（0.06 以上）。灰色と障害の赤からも離れる', () => {
    for (const [name, g] of Object.entries(PLACE_COLOR_GROUPS)) {
      const all = [...g.frequent, ...g.rare];
      for (const [x, y] of pairs(g.frequent)) expect(dist(colorOf(x), colorOf(y)), `${name} ${x} と ${y}`).toBeGreaterThanOrEqual(0.08);
      for (const [x, y] of pairs(all)) expect(dist(colorOf(x), colorOf(y)), `${name} ${x} と ${y}`).toBeGreaterThanOrEqual(0.06);
      for (const x of all) {
        expect(dist(colorOf(x), '#888780'), `${name} ${x} と灰色`).toBeGreaterThanOrEqual(0.08);
        expect(dist(colorOf(x), '#EF4444'), `${name} ${x} と赤`).toBeGreaterThanOrEqual(0.08);
      }
    }
  });
});
