import { toHalfWidth, type Schedule } from '../types';

// 動態マップの一覧の検索。氏名・物件名・号機・依頼番号・エリア・県で探す。
// 全角／半角・大文字／小文字・空白の違いは無視する。空白で区切った語は、全部が どこかに 含まれる人だけ残す。

const norm = (s: string | null | undefined) => toHalfWidth(s || '').toLowerCase().replace(/\s+/g, '');

export const searchTokens = (query: string): string[] =>
  toHalfWidth(query)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

type VisitFields = Pick<Schedule, 'property_name' | 'unit_number' | 'request_number' | 'area' | 'prefecture'>;

export const matchesPerson = (name: string, visits: VisitFields[], tokens: string[]): boolean => {
  if (tokens.length === 0) return true;
  const fields = [name, ...visits.flatMap(v => [v.property_name, v.unit_number, v.request_number, v.area, v.prefecture])].map(norm);
  return tokens.every(t => fields.some(f => f.includes(t)));
};
