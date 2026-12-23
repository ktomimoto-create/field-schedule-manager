// アルコールチェック画面の語と色（FE動態 fe-dotai の src/lib/alcohol/meta.ts を移したもの。語・基準は同じ）。
import type { AcCategory, AcChangeKind, AcFlag, AcSource, AcSyncSource } from './types';

export type AcTone = 'accent' | 'info' | 'neutral' | 'danger' | 'warning';

export const AC_CATEGORY_META: Record<AcCategory, { label: string; tone: AcTone }> = {
  target: { label: '対象', tone: 'accent' },
  half: { label: '半休', tone: 'info' },
  // 休暇は「車なし」（灰色）と見分けられる色にする
  leave: { label: '休暇', tone: 'info' },
  novehicle: { label: '車なし', tone: 'neutral' },
};

export const AC_CATEGORY_ORDER: AcCategory[] = ['target', 'half', 'leave', 'novehicle'];

export const AC_SOURCE_LABEL: Record<AcSource, string> = {
  schedule: '行動予定表',
  vehicle: '車両管理表（基本利用者）',
  purpose: 'Fun-navi（利用目的）',
  mail: 'メール',
};

export const AC_CHANGE_META: Record<AcChangeKind, { label: string; tone: AcTone }> = {
  reassigned: { label: '付け替え', tone: 'warning' },
  added: { label: '追加', tone: 'info' },
  removed: { label: '削除', tone: 'neutral' },
  status: { label: '状態の変更', tone: 'neutral' },
};

export const AC_FLAG_META: Record<AcFlag, { label: string; tone: AcTone }> = {
  alcohol_detected: { label: '酒気帯びあり', tone: 'danger' },
  method_missing: { label: '確認方法なし', tone: 'warning' },
  leave_but_checked: { label: '休暇なのに測定', tone: 'warning' },
  novehicle_but_checked: { label: '予約なしで測定', tone: 'warning' },
};

export const AC_SYNC_META: Record<AcSyncSource, { label: string; staleDayMin: number; staleNightMin: number }> = {
  '3zero_checks': { label: 'スリーゼロ', staleDayMin: 10, staleNightMin: 45 },
  '3zero_drivers': { label: 'スリーゼロ名簿', staleDayMin: 120, staleNightMin: 120 },
  funnavi: { label: 'Fun-navi', staleDayMin: 30, staleNightMin: 45 },
  mail: { label: 'メール', staleDayMin: 30, staleNightMin: 45 },
  schedule: { label: '行動予定表', staleDayMin: 10, staleNightMin: 45 },
  vehicles: { label: '車両管理表', staleDayMin: 120, staleNightMin: 120 },
};

export const AC_SYNC_ORDER: AcSyncSource[] = ['3zero_checks', 'funnavi', 'mail', 'schedule', 'vehicles', '3zero_drivers'];

/** Fun-navi・休暇の取り込みを始めた日。これより前の日は前日の未測定を出さない（FE動態の month.ts と同じ） */
export const AC_DATA_SINCE = '2026-10-08';

/** 8〜19 時は昼の基準、それ以外は夜の基準で「古い」とみなす */
export function isStale(source: AcSyncSource, lastOkAt: string | null, now: Date): boolean {
  if (!lastOkAt) return true;
  const h = now.getHours();
  const meta = AC_SYNC_META[source];
  const limitMin = h >= 8 && h < 19 ? meta.staleDayMin : meta.staleNightMin;
  return now.getTime() - new Date(lastOkAt).getTime() > limitMin * 60_000;
}
