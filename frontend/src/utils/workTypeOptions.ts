import type { WorkType } from '../types';

// 種別の選択肢（詳細画面と月間予定表のセルで同じもとから作る）。
// 「2次」「設置」は種別マスタに無いことがあるので、いつも足す（2026-12-23 上田さん「ここに2次ないよ」）。
const FIELD_DEFAULTS = ['定期', '障害', '2次', '依頼者承認済', '工事', '設置', 'フリー'];

const unique = (names: string[]) => [...new Set(names.filter(Boolean))];

/** 現場の作業の種別（詳細画面の選択肢）。使わない「保守」「依頼有/非認可」は出さない */
export const fieldWorkTypeNames = (workTypes: WorkType[] | null | undefined): string[] => {
  const excluded = ['保守', '依頼有/非認可'];
  return unique([
    ...FIELD_DEFAULTS,
    ...(workTypes || []).filter(t => t.is_internal === 0 && !excluded.includes(t.name)).map(t => t.name),
  ]);
};

/** 表のセルの選択肢: 現場の種別 → マスタの残り（社内・休暇など）。今の値がどこにも無ければ、それも最後に足す */
export const cellWorkTypeNames = (workTypes: WorkType[] | null | undefined, current?: string | null): string[] =>
  unique([...fieldWorkTypeNames(workTypes), ...(workTypes || []).map(t => t.name), (current || '').trim()]);
