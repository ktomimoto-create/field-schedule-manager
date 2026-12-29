import { describe, expect, it } from 'vitest';
import { fitCamera, flyDuration, flyPath, flyStart, type Camera } from './mapFly';

const VIEW = { width: 1200, height: 700 };
const PAD = { top: 60, right: 60, bottom: 60, left: 60 };
const OVERVIEW: Camera = { lat: 35.653, lng: 139.709, zoom: 11 };
const ICHIKAWA = { lat: 35.733, lng: 139.925 };
const steps = Array.from({ length: 101 }, (_, i) => i / 100);

describe('fitCamera（全部が入る中心と拡大率）', () => {
  it('1 か所だけなら、はじめから上限の拡大率にする（地面まで寄ってから引き戻さない）', () => {
    expect(fitCamera([ICHIKAWA], VIEW, PAD, 15)).toEqual({ lat: expect.closeTo(35.733, 6), lng: expect.closeTo(139.925, 6), zoom: 15 });
  });

  it('離れた点は、余白の内側に全部入るいちばん大きい整数の拡大率にする', () => {
    const pts = [{ lat: 35.86, lng: 139.65 }, { lat: 35.44, lng: 139.64 }, { lat: 35.69, lng: 139.98 }];
    const cam = fitCamera(pts, VIEW, PAD, 15);
    expect(Number.isInteger(cam.zoom)).toBe(true);
    const world = 256 * 2 ** cam.zoom;
    const y = (lat: number) => 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
    const spanY = (y(35.44) - y(35.86)) * world;
    expect(spanY).toBeLessThanOrEqual(VIEW.height - 120);
    expect(spanY * 2).toBeGreaterThan(VIEW.height - 120);
  });

  it('片側の余白が広いときは、空いた側の真ん中に来るように中心をずらす', () => {
    const cam = fitCamera([ICHIKAWA], VIEW, { top: 0, right: 0, bottom: 0, left: 300 }, 15);
    // 場所が画面の右寄りに来る＝中心は場所より西
    expect((ICHIKAWA.lng - cam.lng) / 360 * 256 * 2 ** 15).toBeCloseTo(150, 3);
    expect(cam.lat).toBeCloseTo(ICHIKAWA.lat, 6);
  });

  it('余白が画面より大きくても、数にならない値を返さない', () => {
    const cam = fitCamera([ICHIKAWA, OVERVIEW], { width: 100, height: 80 }, PAD, 15);
    expect(Number.isFinite(cam.zoom) && Number.isFinite(cam.lat) && Number.isFinite(cam.lng)).toBe(true);
  });
});

describe('flyPath（上から降りていく道のり）', () => {
  const person: Camera = { ...ICHIKAWA, zoom: 15 };

  it('始めと終わりは、渡したとおりの位置になる', () => {
    const at = flyPath(OVERVIEW, person, VIEW);
    expect(at(0)).toEqual({ lat: expect.closeTo(OVERVIEW.lat, 6), lng: expect.closeTo(OVERVIEW.lng, 6), zoom: expect.closeTo(11, 6) });
    expect(at(1)).toEqual(person);
  });

  it('途中で行き先より地面に近づかない（下から広がって見えない）', () => {
    for (const [a, b] of [[OVERVIEW, person], [person, OVERVIEW], [person, { lat: 35.417, lng: 139.627, zoom: 15 }]] as const) {
      const at = flyPath(a, b, VIEW);
      for (const t of steps) expect(at(t).zoom).toBeLessThanOrEqual(Math.max(a.zoom, b.zoom) + 1e-6);
    }
  });

  it('全体から寄るとき、降り始めたら上がらない', () => {
    const zooms = steps.map(flyPath(OVERVIEW, person, VIEW)).map(c => c.zoom);
    const top = zooms.indexOf(Math.min(...zooms));
    zooms.slice(top).reduce((prev, z) => { expect(z).toBeGreaterThanOrEqual(prev - 1e-9); return z; });
    expect(OVERVIEW.zoom - Math.min(...zooms)).toBeLessThan(0.5);
  });

  it('離れた人から人へは、いったん上がってから降りる', () => {
    const at = flyPath(person, { lat: 35.417, lng: 139.627, zoom: 15 }, VIEW);
    expect(Math.min(...steps.map(t => at(t).zoom))).toBeLessThan(13);
  });

  it('同じ場所で拡大だけ変わるとき・まったく動かないときも計算できる', () => {
    expect(flyPath({ ...person, zoom: 11 }, person, VIEW)(0.5)).toEqual({ lat: expect.closeTo(person.lat, 6), lng: expect.closeTo(person.lng, 6), zoom: expect.closeTo(13, 6) });
    expect(flyPath(person, person, VIEW)(0.5)).toEqual({ lat: expect.closeTo(person.lat, 6), lng: expect.closeTo(person.lng, 6), zoom: 15 });
  });
});

it('flyDuration: 短い移動も長い移動も、0.4〜1 秒に収める', () => {
  const person: Camera = { ...ICHIKAWA, zoom: 15 };
  expect(flyDuration(person, person, VIEW)).toBe(400);
  const dive = flyDuration(OVERVIEW, person, VIEW);
  expect(dive).toBeGreaterThan(500);
  expect(dive).toBeLessThanOrEqual(1000);
  expect(flyDuration(person, { lat: 34.7, lng: 135.5, zoom: 15 }, VIEW)).toBe(1000);
});

describe('flyStart（引く動きは見せない。絵が間に合わず灰色になるため）', () => {
  const person: Camera = { ...ICHIKAWA, zoom: 15 };

  it('全体から人へ寄るときは、今の位置から動かす', () => {
    expect(flyStart(OVERVIEW, person, VIEW)).toBe(OVERVIEW);
  });

  it('人から全員に戻すときは、動かさずにすぐ出す', () => {
    expect(flyStart(person, OVERVIEW, VIEW)).toBeNull();
  });

  it('離れた人へ切り替えるときは、2 人とも入る高さから降りる', () => {
    const other: Camera = { lat: 35.417, lng: 139.627, zoom: 15 };
    const start = flyStart(person, other, VIEW)!;
    expect(start.zoom).toBeLessThan(13);
    expect(Number.isInteger(start.zoom)).toBe(true);
    expect(start.lat).toBeGreaterThan(other.lat);
    expect(start.lat).toBeLessThan(person.lat);
  });

  it('すぐ近くへの移動は、そのまま動かす', () => {
    expect(flyStart(person, { ...person, lng: person.lng + 0.004 }, VIEW)).toBe(person);
  });
});
