import { describe, expect, it } from 'vitest';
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

  it('5 つ以外の県は灰色で、県名だけでも出す', () => {
    const t = placeTone('群馬', '高崎市')!;
    expect(t.prefLabel).toBe('群馬県');
    expect(t.color).toBe(placeTone('静岡', '熱海市')!.color);
    expect(placeTone('北海道', '')!.prefLabel).toBe('北海道');
  });

  it('区が空で県だけのときは県名、どちらも空なら null', () => {
    const t = placeTone('千葉', '')!;
    expect(t.areaLabel).toBe('');
    expect(t.prefLabel).toBe('千葉県');
    expect(placeTone('', '')).toBeNull();
  });
});
