import { describe, expect, it } from 'vitest';
import { BRANCH_OFFICES, PREF_BRANCH, branchOfPref, prefNameOfPlace } from './branchArea';

describe('branchArea', () => {
  it('47 都道府県すべてに拠点が決まっている', () => {
    expect(Object.keys(PREF_BRANCH)).toHaveLength(47);
    for (const id of Object.values(PREF_BRANCH)) expect(BRANCH_OFFICES.some(b => b.id === id)).toBe(true);
  });

  it('県から受け持つ拠点を引く（略した書き方・23区・都下も）', () => {
    expect(branchOfPref('福島県')?.name).toBe('仙台支店');
    expect(branchOfPref('福島')?.name).toBe('仙台支店');
    expect(branchOfPref('大阪府')?.name).toBe('大阪支店');
    expect(branchOfPref('大阪')?.name).toBe('大阪支店');
    expect(branchOfPref('23')?.name).toBe('東京本社');
    expect(branchOfPref('都下')?.name).toBe('東京本社');
    expect(branchOfPref('神奈川')?.name).toBe('横浜支店');
    expect(branchOfPref('')).toBeNull();
    expect(branchOfPref('どこか')).toBeNull();
  });

  it('場所のバッジから県の正式名を出す', () => {
    expect(prefNameOfPlace({ prefLabel: '23区', areaLabel: '千代田区', group: '', color: '' })).toBe('東京都');
    expect(prefNameOfPlace({ prefLabel: '東京都下', areaLabel: '八王子市', group: '', color: '' })).toBe('東京都');
    expect(prefNameOfPlace({ prefLabel: '福島県', areaLabel: '郡山市', group: '', color: '' })).toBe('福島県');
    expect(prefNameOfPlace(null)).toBe('');
  });
});
