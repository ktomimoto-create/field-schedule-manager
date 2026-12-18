import type { Staff } from '../types';
import { getShortName } from '../types';

/** 比べるための形（空白を除き、全角英数を半角、カタカナをひらがな、大文字を小文字に） */
export const normalizeForSearch = (s: string): string =>
  (s || '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .toLowerCase();

/**
 * 人の候補を絞る。打った文字が名前のどこかに入っている人。名前の頭が合う人を先に出す。
 * 止めている人（is_active=0）と、除く人（選び済みの同行者など。名前か苗字で比べる）は出さない。
 */
export const filterPeople = (staff: Staff[], query: string, exclude: string[] = [], limit = 30): Staff[] => {
  const q = normalizeForSearch(query);
  const ex = new Set(exclude.flatMap(n => [n.trim(), getShortName(n.trim())]).filter(Boolean));
  const hits = staff.filter(st => {
    if (st.is_active === 0) return false;
    if (ex.has(st.name.trim()) || ex.has(getShortName(st.name))) return false;
    if (!q) return true;
    return normalizeForSearch(st.name).includes(q);
  });
  if (!q) return hits.slice(0, limit);
  const head = hits.filter(st => normalizeForSearch(st.name).startsWith(q));
  const rest = hits.filter(st => !normalizeForSearch(st.name).startsWith(q));
  return [...head, ...rest].slice(0, limit);
};
