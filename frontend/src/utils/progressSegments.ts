import type { VisitStage } from './feEvents';

/** 進みのバーの 1 枠（予定 1 件） */
export interface ProgressSegment {
  stage: VisitStage;
  /** 枠に出す名前（物件名など。title 用） */
  label: string;
  /** 済んだ枠の色の位置（0 = 左端の薄い色 〜 1 = 右端の濃い色）。済んでいない枠は null */
  tone: number | null;
}

/** 左から 済み → 作業中 → 移動中 → 未着手 の順に並べる（設置カレンダーの進みの帯と同じく、済んだ分を左から埋める） */
const RANK: Record<VisitStage, number> = { done: 0, working: 1, moving: 2, todo: 3 };

export const STAGE_LABEL: Record<VisitStage, string> = { todo: '未着手', moving: '移動中', working: '作業中', done: '完了' };

/**
 * 今日の予定（並び順どおり）から、進みのバーの枠を作る。
 * - 1 件 = 1 枠。同じ段階の中では予定の並び順を保つ
 * - 済んだ枠の色は、バーの左端から右端へ 1 本のグラデーションの、その枠の位置の色（進むほど濃い）
 */
export function progressSegments(visits: { stage: VisitStage; label: string }[]): ProgressSegment[] {
  const n = visits.length;
  return visits
    .map((v, i) => ({ ...v, i }))
    .sort((a, b) => RANK[a.stage] - RANK[b.stage] || a.i - b.i)
    .map((v, pos) => ({
      stage: v.stage,
      label: v.label,
      tone: v.stage === 'done' ? (n > 1 ? pos / (n - 1) : 1) : null,
    }));
}
