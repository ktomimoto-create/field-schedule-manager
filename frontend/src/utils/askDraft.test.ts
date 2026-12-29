import { describe, expect, it } from 'vitest';
import type { Staff } from '../types';
import { applyReading, dayLabel, draftPayload, draftSchedule, EMPTY_DRAFT, isGhost, isPlainYes, matchPeople, nextStep, onlyRefno, type AskDraft } from './askDraft';

const person = (id: number, name: string, over: Partial<Staff> = {}): Staff =>
  ({ id, name, role: 'staff', is_active: 1, default_course: null, employee_code: String(id), ...over }) as Staff;
const STAFF = [
  person(1, '原 悠介', { default_course: '3' }),
  person(2, '原 拓平', { role: 'manager' }),
  person(3, '佐藤 健文'),
  person(4, '佐藤 正治'),
  person(5, '藤井 一', { is_active: 0 }),
  person(6, 'FE武田', { default_course: '91' }),
];
const FULL: AskDraft = { ...EMPTY_DRAFT, refno: '12612280012', unit: '510234', propertyName: '見本', date: '2026-12-29', staffId: 1, workType: '障害' };

describe('次に聞くこと', () => {
  it('足りないものを 1 つずつ、順に聞く', () => {
    expect(nextStep(EMPTY_DRAFT)).toBe('refno');
    expect(nextStep({ ...FULL, date: '' })).toBe('date');
    expect(nextStep({ ...FULL, staffId: null })).toBe('person');
    expect(nextStep({ ...FULL, workType: '' })).toBe('workType');
    expect(nextStep(FULL)).toBe('confirm');
  });
});

describe('読み取った項目を当てる', () => {
  const none = { date: '', time: '', workType: '', description: '' };
  it('書かれていない項目は変えない', () => {
    const d = { ...FULL, time: 'PM', description: '扉' };
    expect(applyReading(d, none)).toEqual(d);
  });
  it("'-' は消す。時間は予定表の書き方にそろえる", () => {
    expect(applyReading({ ...FULL, time: 'PM', description: '扉' }, { ...none, time: '-', description: '-' })).toMatchObject({ time: '', description: '' });
    expect(applyReading(FULL, { ...none, time: '午後' }).time).toBe('PM');
    expect(applyReading(FULL, { ...none, time: '13:30' }).time).toBe('13:30');
  });
});

describe('名前から人を探す', () => {
  const names = (n: string) => matchPeople(STAFF, n).map(s => s.name);
  it('同じ苗字が 2 人いたら 2 人とも返す（勝手に決めない）', () => {
    expect(names('佐藤').sort()).toEqual(['佐藤 健文', '佐藤 正治'].sort());
    expect(names('佐藤正治')).toEqual(['佐藤 正治']);
  });
  it('現地対応者を予定管理者より先に見る。姓名なら管理者にも当たる', () => {
    expect(names('原')).toEqual(['原 悠介']);
    expect(names('原拓平')).toEqual(['原 拓平']);
  });
  it('無効の人・名簿にない人・空の名前は当たらない', () => {
    expect(names('藤井')).toEqual([]);
    expect(names('山田')).toEqual([]);
    expect(names(' ')).toEqual([]);
  });
  it('委託の人も呼び名で当たる', () => expect(names('武田')).toEqual(['FE武田']));
});

describe('保存する形', () => {
  it('コース番号から区分を決める。番号が無ければ FTS', () => {
    expect(draftPayload(FULL, STAFF[0], 1)).toMatchObject({ division: 'FTS', course: '3', staff_id: 1, staff_name: '原 悠介', request_number: '12612280012', status: 'free', is_transferred: 1 });
    expect(draftPayload(FULL, STAFF[5], 0)).toMatchObject({ division: '委託', course: '91', is_transferred: 0 });
    expect(draftPayload(FULL, STAFF[2], 1)).toMatchObject({ division: 'FTS', course: null });
  });
  it('id は付けない（新しい予定として保存する）。仮の予定は印で見分ける', () => {
    expect(draftPayload(FULL, STAFF[0], 1)).not.toHaveProperty('id');
    expect(isGhost(draftSchedule(FULL, STAFF))).toBe(true);
    expect(isGhost({ id: 12 })).toBe(false);
  });
});

describe('AI に聞くまでもない言葉', () => {
  it('依頼番号だけ', () => {
    expect(onlyRefno(' １２６１２２８００１２ ')).toBe('12612280012');
    expect(onlyRefno('12612280012を明日')).toBe('');
    expect(onlyRefno('1261228001')).toBe('');
  });
  it('「はい」は、文がまるごとその言葉のときだけ', () => {
    expect(isPlainYes('はい')).toBe(true);
    expect(isPlainYes('追加して。')).toBe(true);
    expect(isPlainYes('はい、でも午前にして')).toBe(false);
  });
  it('日付の書き方', () => expect(dayLabel('2026-12-29')).toBe('12/29(火)'));
});
