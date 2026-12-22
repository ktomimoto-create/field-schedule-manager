import type { Schedule } from '../types';

/**
 * 月間予定表の対応者の欄に入った値の読み方（2026-12-22 上田さん）
 * 「対応者かキャンセル、未設定しか入れられないようにしたい（12/25へとかは事由であって、キャンセルなので）」
 * - 空 → 未設定
 * - 「キャンセル」 → キャンセル（事由は備考にあるものを使う）
 * - 「12/25へ」「来年1月へ」「延期」のような事由 → キャンセルにして、事由を備考の頭に入れる
 * - それ以外 → 対応者の名前（名簿に無い協力会社「トーヨー」「ALSOK大阪」なども通す）
 */
export type AssigneeInput =
  | { kind: 'empty' }
  | { kind: 'name'; name: string }
  | { kind: 'cancel'; reason: string | null };

const CANCEL_WORDS = /^(キャンセル|ｷｬﾝｾﾙ|cancel)$/i;
// 事由の目印: 数字（日付・時刻・「来年1月」）、または「へ」「延期」「中止」「移動」「振替」「未定」で終わる
const REASON_TAIL = /(へ|延期|中止|移動|振替|振り替え)$/;

export function readAssigneeInput(raw: string | null | undefined): AssigneeInput {
  const v = (raw || '').replace(/[\s\u3000]+/g, ' ').trim();
  if (!v) return { kind: 'empty' };
  if (CANCEL_WORDS.test(v)) return { kind: 'cancel', reason: null };
  if (/[0-9０-９]/.test(v) || REASON_TAIL.test(v)) return { kind: 'cancel', reason: v };
  return { kind: 'name', name: v };
}

const META = /\s*\[__[a-z_]+:?[^\]]*__\]/g;

/** キャンセルにするときの項目。事由は備考の頭に「事由 / もとの備考」で入れる（同じ事由が頭にあれば重ねない） */
export function cancelFieldsOf(reason: string | null, notes: string | null | undefined): Partial<Schedule> {
  const original = notes || '';
  const visible = original.replace(META, '').trim();
  const meta = (original.match(META) || []).map(m => m.trim());
  let body = visible;
  if (reason && !visible.startsWith(reason)) body = visible ? `${reason} / ${visible}` : reason;
  const nextNotes = [body, ...meta].filter(Boolean).join('\n\n');
  return {
    status: 'cancelled',
    staff_id: null,
    staff_name: '',
    course: '',
    division: '未定',
    notes: nextNotes,
  };
}

/** キャンセルにできるか（事由が入力にも備考にも無いときはできない。予定の画面の「キャンセルには事由が要る」と同じ） */
export function hasCancelReason(reason: string | null, notes: string | null | undefined): boolean {
  return !!reason || !!(notes || '').replace(META, '').trim();
}
