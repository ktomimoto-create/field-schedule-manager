import { useEffect, useMemo, useState } from 'react';
import { talkScriptSupabase } from '../supabaseClient';
import type { Staff } from '../types';

// その日にだれがどの車・バイクを使うか（共有 Supabase の fsm_vehicle_day。sql/shared/fsm_vehicle_day.sql）。
// 元は FE動態（fe-dotai）が Fun-navi から取り込んでいる予約と車両の一覧。表の「移動」と、移動の見込みの車・電車に使う。

export interface VehicleUse {
  reg_no: string;
  model: string;
  /** 使う人（Waypoint の名簿の苗字、または車の基本利用者。「FR」は FR の共用車） */
  users: string[];
  /** Fun-navi の予約（false は Fun-navi に無い専用車・専用バイクで、毎日使う） */
  funnavi: boolean;
  starts_at: string | null;
  ends_at: string | null;
}

export type TransportKind = 'car' | 'bike' | 'train';
export interface DayTransport {
  kind: TransportKind;
  /** 表に出す短い文字（「89-91」「バイク」「電車」） */
  label: string;
  /** カーソルを乗せたときの説明 */
  title: string;
  /** 自家用車に決めている人（Fun-navi から決めたのではない） */
  fixed?: boolean;
}

/** 4 桁のナンバーは「89-91」の形にする */
export const plateLabel = (reg: string) => (/^\d{4}$/.test(reg) ? `${reg.slice(0, 2)}-${reg.slice(2)}` : reg);

/** バイクの車種か */
export const isBikeModel = (model: string) => /CBF|PCX|トリシティ|フォルツァ|バイク|スクーター|NMAX|ADV/i.test(model || '');

const compact = (s: string) => s.replace(/\s/g, '');
const surname = (name: string) => name.trim().split(/\s+/)[0];
const matches = (staffName: string, user: string) => !!user && (surname(staffName) === user || compact(staffName).startsWith(user));

const jstHmOf = (iso: string) => {
  const j = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${j.getUTCHours()}:${String(j.getUTCMinutes()).padStart(2, '0')}`;
};
const dayBounds = (date: string) => {
  const from = new Date(`${date}T00:00:00+09:00`).getTime();
  return { from, to: from + 24 * 3600_000 };
};
const spanText = (u: VehicleUse, date: string) => {
  if (!u.funnavi || !u.starts_at || !u.ends_at) return '専用';
  const { from, to } = dayBounds(date);
  const s = new Date(u.starts_at).getTime() <= from ? '' : jstHmOf(u.starts_at);
  const e = new Date(u.ends_at).getTime() >= to ? '' : jstHmOf(u.ends_at);
  return s || e ? `Fun-navi ${s}〜${e}` : 'Fun-navi 終日';
};

/**
 * 移動を自家用車に決めている人（Fun-navi の予約に関係なく、毎日「自家用車」と出す）。名前は空白を除いた氏名で見る
 * - 2026-12-21 上田さん「清水君は自家用車固定で」
 */
export const OWN_CAR_STAFF: readonly string[] = ['清水孔達'];

/**
 * その人のその日の移動。
 * - 自家用車に決めている人（OWN_CAR_STAFF）は、いつも自家用車。
 * - Fun-navi の予約があればその車（予約が専用のバイクより先）。無ければ専用車・専用バイク。
 * - どちらも無ければ、今日・過去は電車。明日以降は予約がまだ取り込まれていないので出さない。
 * - uses が null（読めない・関数がまだ無い）・名前が無いときは出さない。
 */
export const transportOf = (staffName: string | null | undefined, uses: VehicleUse[] | null, date: string, today: string): DayTransport | null => {
  if (!staffName || !staffName.trim()) return null;
  if (OWN_CAR_STAFF.includes(compact(staffName))) return { kind: 'car', label: '自家用車', title: '自家用車（固定）', fixed: true };
  if (!uses) return null;
  const mine = uses.filter(u => u.users.some(x => matches(staffName, x)));
  const pick = mine.find(u => u.funnavi) ?? mine.find(u => !u.funnavi);
  if (pick) {
    const bike = isBikeModel(pick.model);
    const plate = plateLabel(pick.reg_no);
    return {
      kind: bike ? 'bike' : 'car',
      label: bike ? 'バイク' : plate,
      title: `${pick.model} ${pick.reg_no}（${spanText(pick, date)}）`,
    };
  }
  if (date > today) return null;
  return { kind: 'train', label: '電車', title: '車・バイクの予約なし（電車・徒歩）' };
};

/** その日の車の使い方を共有 Supabase から読む。読めなければ null（表の「移動」は空のまま、移動の見込みは今までどおり） */
export const useVehicleDay = (date: string, staff: Staff[]): VehicleUse[] | null => {
  const names = useMemo(
    () => [...new Set(staff.map(st => surname(st.name || '')).filter(n => n.length >= 1 && n.length <= 20))].slice(0, 300),
    [staff]
  );
  const namesKey = names.join('|');
  const [state, setState] = useState<{ key: string; uses: VehicleUse[] | null } | null>(null);
  const key = `${date}#${namesKey}`;
  useEffect(() => {
    if (!date || names.length === 0) return;
    let cancelled = false;
    void Promise.resolve(talkScriptSupabase.rpc('fsm_vehicle_day', { p_date: date, p_names: names })).then(({ data, error }) => {
      if (cancelled) return;
      if (error) {
        console.warn('[車の使い方]', error.message);
        setState({ key, uses: null });
        return;
      }
      setState({ key, uses: (data || []) as VehicleUse[] });
    });
    return () => {
      cancelled = true;
    };
    // names は namesKey で見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state.uses : null;
};
