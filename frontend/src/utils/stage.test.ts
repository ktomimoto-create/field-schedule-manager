import { describe, expect, it } from 'vitest';
import { stageOf, stageSince } from './stage';

const s = (o: Partial<{ id: number; result: string | null; started_at: string | null; completed_at: string | null }> = {}) =>
  ({ id: 1, result: null, started_at: null, completed_at: null, ...o });
const ev = (kind: string, at = '2026-12-18T05:41:36Z', schedule_id: number | null = 1) => ({ schedule_id, kind, occurred_at: at });

describe('stageOf（予定の段階: 未着手・移動中・作業中・完了）', () => {
  it('記録が無ければ未着手', () => {
    expect(stageOf(s(), [])).toBe('todo');
  });
  it('出発だけなら移動中（12/18 米田さんのプラウドシティ伊丹）', () => {
    expect(stageOf(s(), [ev('depart')])).toBe('moving');
  });
  it('到着したら作業中', () => {
    expect(stageOf(s(), [ev('depart'), ev('arrive')])).toBe('working');
  });
  it('結果が「作業中」か、開始の時刻だけあるときも作業中', () => {
    expect(stageOf(s({ result: '作業中' }), [])).toBe('working');
    expect(stageOf(s({ started_at: '9:30' }), [])).toBe('working');
  });
  it('完了・NG・完了の記録は完了', () => {
    expect(stageOf(s({ result: '完了' }), [ev('depart')])).toBe('done');
    expect(stageOf(s({ result: 'NG' }), [])).toBe('done');
    expect(stageOf(s(), [ev('depart'), ev('arrive'), ev('finish')])).toBe('done');
  });
  it('ほかの予定の記録は見ない', () => {
    expect(stageOf(s(), [ev('depart', undefined, 2)])).toBe('todo');
  });
});

describe('stageSince（移動中・作業中になった時刻）', () => {
  it('移動中は出発の時刻、作業中は到着の時刻（日本時間の HH:MM）', () => {
    expect(stageSince(s(), [ev('depart', '2026-12-18T05:41:36Z')])).toBe('14:41');
    expect(stageSince(s(), [ev('depart', '2026-12-18T00:02:52Z'), ev('arrive', '2026-12-18T00:32:06Z')])).toBe('09:32');
  });
  it('記録が無く開始の時刻だけなら開始の時刻、未着手・完了は null', () => {
    expect(stageSince(s({ started_at: '9:30' }), [])).toBe('9:30');
    expect(stageSince(s(), [])).toBeNull();
    expect(stageSince(s({ result: '完了' }), [])).toBeNull();
  });
});
