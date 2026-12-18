import { describe, expect, it } from 'vitest';
import { RELEASE_NOTES, formatReleaseDate, hasUnseenRelease, isNewerThanSeen, latestReleaseId, type ReleaseNote } from './releaseNotes';

const notes: ReleaseNote[] = [
  { id: '2026-12-18', date: '2026-12-18', sections: [] },
  { id: '2026-12-17', date: '2026-12-17', sections: [] },
];

describe('更新のお知らせ', () => {
  it('いちばん新しい id は先頭のもの', () => {
    expect(latestReleaseId(notes)).toBe('2026-12-18');
    expect(latestReleaseId([])).toBe('');
  });

  it('まだ見ていないお知らせがあるか', () => {
    expect(hasUnseenRelease(null, notes)).toBe(true);
    expect(hasUnseenRelease('2026-12-17', notes)).toBe(true);
    expect(hasUnseenRelease('2026-12-18', notes)).toBe(false);
    expect(hasUnseenRelease(null, [])).toBe(false);
  });

  it('前に見たときより新しいお知らせに印を付ける', () => {
    expect(isNewerThanSeen('2026-12-18', '2026-12-17')).toBe(true);
    expect(isNewerThanSeen('2026-12-17', '2026-12-17')).toBe(false);
    expect(isNewerThanSeen('2026-12-18b', '2026-12-18')).toBe(true);
    expect(isNewerThanSeen('2026-12-16', null)).toBe(true);
  });

  it('日付は「12月18日（金）」の形', () => {
    expect(formatReleaseDate('2026-12-18')).toBe('12月18日（金）');
    expect(formatReleaseDate('2026-12-16')).toBe('12月16日（水）');
  });

  it('お知らせは新しい順に並び、id が重ならない', () => {
    const ids = RELEASE_NOTES.map(n => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort().reverse()).toEqual(ids);
    RELEASE_NOTES.forEach(n => {
      expect(n.sections.length).toBeGreaterThan(0);
      n.sections.forEach(s => expect(s.items.length).toBeGreaterThan(0));
    });
  });
});
