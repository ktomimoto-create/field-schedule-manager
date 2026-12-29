// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Schedule, Staff } from '../../types';

const { readAsk, lookupRefno } = vi.hoisted(() => ({ readAsk: vi.fn(), lookupRefno: vi.fn() }));
vi.mock('../../utils/askApi', () => ({ readAsk, lookupRefno }));
vi.mock('../shared/AssignSuggest', () => ({ AssignSuggest: () => <div data-who /> }));
vi.mock('../../utils/useAssignSuggestions', () => ({ useAssignSuggestions: () => ({ loading: false, pending: false, missing: false, noPlace: false, list: [], onLeave: [], dutyIds: null, daySchedules: [] }) }));
vi.mock('../../utils/refnoCandidates', () => ({ listRefnoCandidates: vi.fn() }));

import { AskPanel, type AskPanelProps } from './AskPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = () => {};
const STAFF = [{ id: 1, name: '見本 一郎', role: 'staff', is_active: 1, default_course: '3' }] as Staff[];
const FOUND = { refno: '12612280012', unit: '510234', propertyName: '見本レジデンス', area: '渋谷区', prefecture: '東京都', box: '', type: '', duplicates: [] };
const reading = (o = {}) => ({ intent: 'add', refno: '', unit: '', date: '', person: '', time: '', workType: '', description: '', area: '', ...o });

let root: Root;
let host: HTMLDivElement;
const props = (o: Partial<AskPanelProps> = {}): AskPanelProps => ({
  open: true, onClose: vi.fn(), staff: STAFF, schedules: [] as Schedule[], branch: 'tokyo', feEvents: [], workTypes: ['障害'], viewDate: '2099-12-28',
  onViewDate: vi.fn(), onGhost: vi.fn(), onAdd: vi.fn(async () => 77), onUndo: vi.fn(async () => {}), isClosed: () => false, transferred: 1, ...o,
});
const show = (p: AskPanelProps) => act(async () => root.render(<AskPanel {...p} />));
const say = async (t: string) => {
  const ta = host.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, t);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
};
const press = (label: string) => act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!.click());

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  readAsk.mockReset();
  lookupRefno.mockReset().mockResolvedValue(FOUND);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const FULL = reading({ refno: '12612280012', date: '2099-12-29', person: '見本', time: 'PM', workType: '障害' });

it('全部そろった文 → 確認カード。「追加する」を押すまで保存しない', async () => {
  const p = props();
  readAsk.mockResolvedValue(FULL);
  await show(p);
  await say('12612280012を明日の午後、見本さんに障害で');
  expect(host.textContent).toContain('見本レジデンス');
  expect(p.onAdd).not.toHaveBeenCalled();
  await press('追加する');
  expect(p.onAdd).toHaveBeenCalledTimes(1);
  expect(p.onAdd).toHaveBeenCalledWith(expect.objectContaining({ request_number: '12612280012', date: '2099-12-29', staff_id: 1, target_time: 'PM', work_type: '障害' }));
  expect(p.onGhost).toHaveBeenLastCalledWith(null);
  await press('元に戻す');
  expect(p.onUndo).toHaveBeenCalledWith(77);
});

it('AI が「はい」と読んでも保存しない（押すか、文がまるごと「はい」のときだけ）', async () => {
  const p = props();
  readAsk.mockResolvedValueOnce(FULL).mockResolvedValueOnce(reading({ intent: 'yes' }));
  await show(p);
  await say('12612280012を明日の午後、見本さんに障害で');
  await say('うん、たぶん');
  expect(p.onAdd).not.toHaveBeenCalled();
  await say('はい');
  expect(p.onAdd).toHaveBeenCalledTimes(1);
});

it('依頼番号だけなら AI に聞かない。足りないものを順に聞く', async () => {
  await show(props());
  await say('12612280012');
  expect(readAsk).not.toHaveBeenCalled();
  expect(host.textContent).toContain('いつ入れますか？');
  await press('明日');
  expect(host.querySelector('[data-who]')).toBeTruthy();
});

it('見つからない依頼番号・重なり・完了確定した日', async () => {
  lookupRefno.mockResolvedValueOnce(null);
  await show(props());
  await say('12612280099');
  expect(host.textContent).toContain('見つかりませんでした');

  lookupRefno.mockResolvedValueOnce({ ...FOUND, duplicates: [{ id: 5, date: '2099-12-30', staffName: '見本 二郎' }] });
  readAsk.mockResolvedValue(FULL);
  await show(props({ isClosed: () => true }));
  await say('全部入りの文');
  expect(host.textContent).toContain('もう 12/30');
  const add = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('それでも追加する'))!;
  expect(add.disabled).toBe(true);
});

it('保存に失敗したら、追加したとは言わず、カードを出し直す', async () => {
  const p = props({ onAdd: vi.fn(async () => { throw new Error('x'); }) });
  readAsk.mockResolvedValue(FULL);
  await show(p);
  await say('全部入りの文');
  await press('追加する');
  expect(host.textContent).toContain('追加できませんでした');
  expect(host.textContent).not.toContain('追加しました');
  expect([...host.querySelectorAll('button')].some(b => b.textContent?.trim() === '追加する')).toBe(true);
});

it('読み取れないときは理由を出す', async () => {
  readAsk.mockRejectedValue(new Error('AI の鍵がまだ入っていません'));
  await show(props());
  await say('明日どう？');
  expect(host.textContent).toContain('AI の鍵がまだ入っていません');
});
