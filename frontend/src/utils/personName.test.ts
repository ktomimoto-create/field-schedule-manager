import { describe, expect, it } from 'vitest';
import { personNameLines } from './personName';

describe('personNameLines', () => {
  it('「・」が無ければ 1 行', () => {
    expect(personNameLines('神崎 竜之介')).toEqual(['神崎 竜之介']);
    expect(personNameLines('廣田')).toEqual(['廣田']);
  });
  it('「・」で 2 行に折り、「・」は 1 行目に残す', () => {
    expect(personNameLines('グエン・ヴァン・アン')).toEqual(['グエン・', 'ヴァン・アン']);
    expect(personNameLines('ジョン･スミス')).toEqual(['ジョン･', 'スミス']);
  });
  it('先頭・末尾の「・」では折らない', () => {
    expect(personNameLines('・山田')).toEqual(['・山田']);
    expect(personNameLines('山田・')).toEqual(['山田・']);
  });
  it('空でも落ちない', () => {
    expect(personNameLines('')).toEqual(['']);
  });
});
