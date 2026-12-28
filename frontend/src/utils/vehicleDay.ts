import { useEffect, useMemo, useState } from 'react';
import { supabase, talkScriptSupabase } from '../supabaseClient';
import type { Schedule, Staff } from '../types';
import { resolveStaffBranch } from '../types';
import { isOutsourceStaff } from './laneOrder';
import { isConsignment } from './remainingCount';
import { withTimeout } from './withTimeout';

// その日にだれがどの車・バイクを使うか（共有 Supabase の fsm_vehicle_day。sql/shared/fsm_vehicle_day.sql）。
// 共有 Supabase には Waypoint のログインが効かないので、中継「fsm-vehicle-day」（sql/shared/functions/fsm-vehicle-day）に頼む。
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

/** 仕事に出る時刻（9:00）。移動の見込みの出発（dayPlan.ts の DAY_START）と同じ */
const WORK_START_MS = 9 * 3600_000;
/**
 * 前の日から借りていて、朝 9:00 までに返す予約か。その日の仕事には使わないので、その日の移動には数えない
 * （2026-12-23 上田さん「Funnaviで藤井は車両利用になっていないよ」。0:00〜8:30 の予約で「100」が出ていた）
 */
export const isReturnedBeforeWork = (u: VehicleUse, date: string): boolean =>
  u.funnavi && !!u.ends_at && new Date(u.ends_at).getTime() <= dayBounds(date).from + WORK_START_MS;

/**
 * 移動を自家用車に決めている人（Fun-navi の予約に関係なく、毎日「自家用車」と出す）。名前は空白を除いた氏名で見る
 * - 2026-12-21 上田さん「清水君は自家用車固定で」
 */
export const OWN_CAR_STAFF: readonly string[] = ['清水孔達'];

/**
 * その人のその日の移動。
 * - 自家用車に決めている人（OWN_CAR_STAFF）は、いつも自家用車。
 * - Fun-navi の予約があればその車（予約が専用のバイクより先）。無ければ専用車・専用バイク。朝 9:00 までに返す予約は数えない。
 * - どちらも無ければ、今日・過去は電車。明日以降は予約がまだ取り込まれていないので出さない。
 * - uses が null（読めない・関数がまだ無い）・名前が無いときは出さない。
 */
export const transportOf = (staffName: string | null | undefined, uses: VehicleUse[] | null, date: string, today: string): DayTransport | null => {
  if (!staffName || !staffName.trim()) return null;
  if (OWN_CAR_STAFF.includes(compact(staffName))) return { kind: 'car', label: '自家用車', title: '自家用車（固定）', fixed: true };
  if (!uses) return null;
  const mine = uses.filter(u => u.users.some(x => matches(staffName, x)));
  const pick = mine.find(u => u.funnavi && !isReturnedBeforeWork(u, date)) ?? mine.find(u => !u.funnavi);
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
  const returned = mine.find(u => isReturnedBeforeWork(u, date));
  if (returned?.ends_at) {
    return { kind: 'train', label: '電車', title: `${plateLabel(returned.reg_no)} の予約は朝 ${jstHmOf(returned.ends_at)} まで（電車・徒歩）` };
  }
  return { kind: 'train', label: '電車', title: '車・バイクの予約なし（電車・徒歩）' };
};

/**
 * 人ごとのその日の移動（動態マップの一覧・カード・ピン、FE画面）。表の「移動」と同じ決まり:
 * - その人のその日の予定に手で入れた「移動」があれば、それ（最初のもの）
 * - 無ければ、東京の FTS の人だけ Fun-navi から自動（委託の人・委託の予定だけの人には出さない）
 */
export const personTransportOf = (
  member: Staff | null | undefined,
  daySchedules: Pick<Schedule, 'transport' | 'division' | 'work_type'>[],
  uses: VehicleUse[] | null,
  date: string,
  today: string,
): (DayTransport & { manual?: boolean }) | null => {
  const manual = daySchedules.map(s => (s.transport || '').trim()).find(Boolean);
  if (manual) {
    const kind: TransportKind = /電車|徒歩|公共/.test(manual) ? 'train' : /バイク|二輪/.test(manual) ? 'bike' : 'car';
    return { kind, label: manual, title: `移動: ${manual}`, manual: true };
  }
  if (!member || resolveStaffBranch(member) !== 'tokyo' || isOutsourceStaff(member)) return null;
  if (daySchedules.length > 0 && daySchedules.every(s => isConsignment(s))) return null;
  return transportOf(member.name, uses, date, today);
};

/** 地図のピン（HTML の文字列）に入れる小さな印（lucide の Car・Bike・TrainFront と同じ線） */
export const TRANSPORT_SVG: Record<TransportKind, string> = {
  car: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  bike: '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
  train: '<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>',
};

/** 中継に Waypoint のログインを付けて頼む。読めなければ投げる */
export const fetchVehicleDay = async (date: string, names: string[]): Promise<VehicleUse[]> => {
  const { data: s } = await supabase.auth.getSession();
  const token = s.session?.access_token;
  if (!token) throw new Error('ログインが確かめられません');
  const { data, error } = await withTimeout(
    talkScriptSupabase.functions.invoke('fsm-vehicle-day', {
      body: { date, names },
      headers: { 'x-waypoint-token': token, 'x-waypoint-apikey': (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '' },
    }),
    15_000,
    '車の使い方の読み込み'
  );
  if (error) throw error;
  const uses = (data as { uses?: VehicleUse[] } | null)?.uses;
  if (!Array.isArray(uses)) throw new Error('車の使い方を読み込めませんでした');
  return uses;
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
    fetchVehicleDay(date, names).then(
      uses => {
        if (!cancelled) setState({ key, uses });
      },
      (e: unknown) => {
        if (cancelled) return;
        console.warn('[車の使い方]', e);
        setState({ key, uses: null });
      }
    );
    return () => {
      cancelled = true;
    };
    // names は namesKey で見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state.uses : null;
};
