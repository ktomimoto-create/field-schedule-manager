import { describe, expect, it } from 'vitest';

// 中継（共有 Supabase の Edge Function）の読み取りの検査。中継の置き場は frontend の外で、ビルドに巻き込まないように glob で読む
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const found = import.meta.glob<any>('../../../sql/shared/functions/fsm-ask/reading.ts', { eager: true });
const { cleanReading, cleanRequest, jstToday, userContent, READING_SCHEMA, MAX_TEXT } = Object.values(found)[0];

const req = (text: string) => ({ text, workTypes: ['障害', '2次'], draft: null });
const raw = (over = {}) => ({ intent: 'add', refno: '', unit: '', date: '', person: '', time: '', workType: '', description: '', area: '', ...over });

describe('AI の返事の検査', () => {
  it('依頼番号・号機は、書いた文にそのまま無ければ捨てる', () => {
    expect(cleanReading(raw({ refno: '12612280012' }), req('12612280012を明日')).refno).toBe('12612280012');
    expect(cleanReading(raw({ refno: '12612280012' }), req('１２６１２２８００１２を明日')).refno).toBe('12612280012');
    expect(cleanReading(raw({ refno: '12612280013' }), req('12612280012を明日')).refno).toBe('');
    expect(cleanReading(raw({ unit: '510234号機' }), req('510234号機を明日')).unit).toBe('510234');
    expect(cleanReading(raw({ unit: '999999' }), req('510234号機を明日')).unit).toBe('');
  });
  it('無い日付・一覧に無い種別は捨てる', () => {
    const r = cleanReading(raw({ date: '2026-02-30', workType: '点検' }), req('x'));
    expect(r).toMatchObject({ date: '', workType: '' });
    expect(cleanReading(raw({ date: '2026-12-29', workType: '2次' }), req('x'))).toMatchObject({ date: '2026-12-29', workType: '2次' });
  });
  it('時間の書き方をそろえ、読めないものは捨てる', () => {
    const t = (time: string) => cleanReading(raw({ time }), req('x')).time;
    expect(['PM', 'am', '必ず', '-', '9:00', '１３：３０', '10:00~15:00', '10:00〜15:00'].map(t)).toEqual(['PM', 'AM', '必ず', '-', '9:00', '13:30', '10:00〜15:00', '10:00〜15:00']);
    expect(['25:00', '夕方ごろ', '10:00〜'].map(t)).toEqual(['', '', '']);
  });
  it('敬称は外す。形が違う返事は null', () => {
    expect(cleanReading(raw({ person: '藤井さん' }), req('x')).person).toBe('藤井');
    expect(cleanReading(raw({ intent: 'delete' }), req('x'))).toBeNull();
    expect(cleanReading('x', req('x'))).toBeNull();
  });
});

describe('画面から来た中身の検査', () => {
  it('空・長すぎる文は断る。作りかけは決めた項目だけ通す', () => {
    expect(cleanRequest({ text: ' ' })).toBeNull();
    expect(cleanRequest({ text: 'あ'.repeat(MAX_TEXT + 1) })).toBeNull();
    const r = cleanRequest({ text: 'やっぱり午前で', workTypes: ['障害', 5], draft: { date: '2026-12-29', propertyName: '見本' } });
    expect(r).toEqual({ text: 'やっぱり午前で', workTypes: ['障害'], draft: { date: '2026-12-29', time: '', workType: '', person: '' } });
  });
});

it('今日は日本時間で渡す', () => {
  const now = new Date('2026-12-28T15:30:00Z');
  expect(jstToday(now)).toEqual({ date: '2026-12-29', weekday: '火' });
  expect(JSON.parse(userContent(req('明日'), now)).today).toBe('2026-12-29（火）');
});

it('返してもらう形は、全部の項目が必須で、ほかの項目を許さない', () => {
  expect([...READING_SCHEMA.required].sort()).toEqual(Object.keys(READING_SCHEMA.properties).sort());
  expect(READING_SCHEMA.additionalProperties).toBe(false);
});
