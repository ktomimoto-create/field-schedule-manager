// アルコールチェックの直し（区分の修正・取り消し、名前の紐付け、予約の紐付け、名簿の変更の確認）。
// 本番は中継 fsm-alcohol-day がこの形のまま受け取り、共有 Supabase の関数 fsm_ac_edit で書く。
import type { AcCategory, AcDayInput, AcDriverChange, AcOverrideLog, AcSource } from './types';

export type AcEdit =
  | { action: 'set_override'; date: string; driver_id: string; category: AcCategory; reason: string }
  | { action: 'clear_override'; date: string; driver_id: string }
  | { action: 'link_name'; source: AcSource; raw_name: string; driver_id: string }
  | { action: 'link_reservations'; rsv_nos: string[]; driver_id: string }
  | { action: 'ack_changes'; ids: number[] };

type Editable = AcDayInput & { changes: AcDriverChange[]; overrideLogs?: AcOverrideLog[] };

/** 直しを 1 つ、手元の 1 日分に当てる（お試しモード用。fsm_ac_edit と同じ結果になるようにする） */
export const applyAcEdit = <T extends Editable>(day: T, e: AcEdit): T => {
  switch (e.action) {
    case 'set_override':
    case 'clear_override': {
      if (e.date !== day.date) return day;
      const prev = day.overrides.find(o => o.driver_id === e.driver_id);
      if (e.action === 'clear_override' && !prev) return day;
      const rest = day.overrides.filter(o => o.driver_id !== e.driver_id);
      const logs = day.overrideLogs ?? [];
      const log: AcOverrideLog = {
        id: logs.length + 1,
        work_date: e.date,
        driver_id: e.driver_id,
        action: e.action === 'set_override' ? 'set' : 'clear',
        category: e.action === 'set_override' ? e.category : null,
        prev_category: prev?.category ?? null,
        reason: e.action === 'set_override' ? e.reason : '',
        changed_by_name: 'お試し',
        changed_at: new Date().toISOString(),
      };
      return {
        ...day,
        overrides: e.action === 'set_override' ? [...rest, { work_date: e.date, driver_id: e.driver_id, category: e.category, reason: e.reason }] : rest,
        overrideLogs: [...logs, log],
      };
    }
    case 'link_name':
      return {
        ...day,
        nameLinks: [
          ...day.nameLinks.filter(l => !(l.source === e.source && l.raw_name === e.raw_name)),
          { id: `demo:${e.source}:${e.raw_name}`, source: e.source, raw_name: e.raw_name, driver_id: e.driver_id, active: true },
        ],
      };
    case 'link_reservations':
      return {
        ...day,
        rsvLinks: [...(day.rsvLinks ?? []).filter(l => !e.rsv_nos.includes(l.rsv_no)), ...e.rsv_nos.map(rsv_no => ({ rsv_no, driver_id: e.driver_id }))],
      };
    case 'ack_changes':
      return { ...day, changes: day.changes.filter(c => !e.ids.includes(c.id)) };
  }
};
