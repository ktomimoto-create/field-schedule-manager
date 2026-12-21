import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { getShortName, type Schedule, type Staff } from '../types';
import type { FeEvent } from './feEvents';

/**
 * 完了・NG にした人（表の結果のボタンに、完了時刻と一緒に出す）。
 * - FE 画面の「作業完了」（fe_events の finish）と、表などで結果を変えた記録（audit_logs の update_result）のうち、
 *   いちばん新しいもので決める。表の記録は、今の結果（完了・NG）にしたものだけを使う
 * - どちらも無く、シートから取り込んだ予定なら「シート」
 * - 2026-12-21 上田さん「完了した人の名前も表に出して」
 */
export interface ResultAudit {
  schedule_id: number;
  details: string;
  changed_by: string;
  timestamp: string;
}

export interface CompletedBy {
  /** 表に出す短い名前（例: 平本・シート） */
  name: string;
  /** どこで完了にしたか */
  via: 'fe' | 'app' | 'sheet';
  /** いつ（ISO）。シートは null */
  at: string | null;
}

const RESULT_PREFIX = '予定の結果を更新しました: ';

/** 結果の記録の文から結果を取り出す（「予定の結果を更新しました: 完了」→「完了」）。結果の記録でなければ null */
export const resultOfAudit = (details: string | null | undefined): string | null => {
  const d = (details || '').trim();
  return d.startsWith(RESULT_PREFIX) ? d.slice(RESULT_PREFIX.length).trim() : null;
};

const nameByEmail = (email: string, staff: Pick<Staff, 'name' | 'email'>[]): string => {
  const e = (email || '').trim().toLowerCase();
  const m = staff.find(st => (st.email || '').trim().toLowerCase() === e);
  if (m) return getShortName(m.name);
  return e.includes('@') ? e.split('@')[0] : e;
};

export const completedByOf = (
  s: Pick<Schedule, 'id' | 'result' | 'updated_by' | 'created_by'>,
  feEvents: Pick<FeEvent, 'schedule_id' | 'kind' | 'staff_id' | 'occurred_at'>[],
  audits: ResultAudit[],
  staff: Pick<Staff, 'id' | 'name' | 'email'>[]
): CompletedBy | null => {
  const result = (s.result || '').trim();
  if (result !== '完了' && result !== 'NG') return null;
  const fe = result === '完了'
    ? feEvents
        .filter(e => e.schedule_id === s.id && e.kind === 'finish')
        .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))[0]
    : undefined;
  const mine = audits
    .filter(a => a.schedule_id === s.id && resultOfAudit(a.details) !== null)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  // 今の結果にした記録だけ（後から別の結果にして戻した場合も、いちばん新しい「今の結果にした」記録）
  const app = mine[0] && resultOfAudit(mine[0].details) === result ? mine[0] : undefined;
  if (fe && (!app || fe.occurred_at >= app.timestamp)) {
    const m = staff.find(st => st.id === fe.staff_id);
    return { name: m ? getShortName(m.name) : 'FE', via: 'fe', at: fe.occurred_at };
  }
  if (app) return { name: nameByEmail(app.changed_by, staff), via: 'app', at: app.timestamp };
  if (s.updated_by === 'シート取り込み' || s.created_by === 'シート取り込み') return { name: 'シート', via: 'sheet', at: null };
  return null;
};

/** その日の予定の、結果を変えた記録を読む。結果が変わるたびに読み直す */
export const useResultAudits = (schedules: Pick<Schedule, 'id' | 'result'>[]): ResultAudit[] => {
  const ids = schedules.map(s => s.id).filter((id): id is number => typeof id === 'number');
  const key = schedules.filter(s => typeof s.id === 'number').map(s => `${s.id}:${s.result || ''}`).join('|');
  const [state, setState] = useState<{ key: string; rows: ResultAudit[] }>({ key: '', rows: [] });
  useEffect(() => {
    if (ids.length === 0) return;
    let cancelled = false;
    void (async () => {
      const rows: ResultAudit[] = [];
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await supabase
          .from('audit_logs')
          .select('schedule_id, details, changed_by, timestamp')
          .eq('action', 'update_result')
          .like('details', `${RESULT_PREFIX}%`)
          .in('schedule_id', ids.slice(i, i + 150));
        if (error) {
          console.warn('[完了した人]', error.message);
          return;
        }
        rows.push(...((data || []) as ResultAudit[]));
      }
      if (!cancelled) setState({ key, rows });
    })();
    return () => {
      cancelled = true;
    };
    // ids は key で見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // 読み直しの間は前の記録を出したままにする（名前がちらつかないように）
  return state.rows;
};
