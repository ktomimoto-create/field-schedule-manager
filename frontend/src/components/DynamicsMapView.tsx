import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, CalendarDays, Check, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, Circle, CircleCheck, CircleX, Clock, CloudRain, Crosshair, Expand, Eye, EyeOff, Handshake, Layers, LocateFixed, MapPin as MapPinIcon, MapPinPlus, Megaphone, MoreHorizontal, PanelLeftClose, Pin, PanelLeftOpen, Search, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import type { Schedule, Staff, UserRole } from '../types';
import { canManageSchedules, compareSchedules, findStaffByName, getShortName, normalizeTargetTime } from '../types';
import { buildDayState, canRecordVisit, FE_EVENT_LABELS, jstDate, jstHm, listPositionTrail, type FeEvent, type FePosition, type VisitStage } from '../utils/feEvents';
import { buildTrail } from '../utils/trail';
import { dwellCandidate, dwellMinutes, dwellSince } from '../utils/dwell';
import { formatDistance, nearestPeople, nearestToPin } from '../utils/nearestPeople';
import { BRANCH_OFFICES, type BranchId } from '../utils/branchArea';
import { useBranchBase } from '../utils/route';
import { insertPinAfter, type PinStop } from '../utils/pinInsert';
import { nearestFrame, RAIN_MAX_ZOOM, RAIN_ZOOM_STEP, useWeather } from '../utils/weather';
import { DmWeatherPanel } from './DmWeatherPanel';
import { fetchAddressesByUnit, geocodeAddress, reverseGeocode, type LatLng } from '../utils/geocode';
import { searchDropPlace, type DropPlace, type DropSearchResult } from '../utils/dropSearch';
import { StaffAvatar } from './ScheduleCards';
import { TransportBadge } from './TransportBadge';
import { personTransportOf, TRANSPORT_SVG, useVehicleDay } from '../utils/vehicleDay';
import { MapCanvas, type MapCanvasHandle, type MapCircle, type MapLine, type MapPin, type MapTileOverlay } from './MapCanvas';
import { hasGoogleMapsKey, MAP_KINDS, mapKindLabel, type MapKind } from '../utils/mapKind';
import { dayNoticesOf, isOfficeNotice, noticesByPerson } from '../utils/dayNotices';
import { isSameSite, travelModeOf } from '../utils/route';
import { orderFinishedFirst } from '../utils/finishedOrder';
import { progressSegments, STAGE_LABEL, type ProgressSegment } from '../utils/progressSegments';
import { formatNos, groupBySite, siteLabelLines } from '../utils/sitePins';
import { dayFitPoints } from '../utils/dayFitPoints';
import { isPinShown, PIN_FILTER_LABEL, PIN_FILTERS, type PinFilter } from '../utils/pinFilter';
import { matchesPerson, searchTokens } from '../utils/dmSearch';
import { consignIdOf, consignNameOf, isConsignVisit, mapStaffOf } from '../utils/dmPeople';
import { isOutsourceStaff } from '../utils/laneOrder';
import { companyLabel } from '../utils/halfKana';
import { normalizeLrtAddress } from '../utils/lrtSchedules';
import { dmAlertOf, formatAgoShort, formatElapsed, isPositionStale } from '../utils/dmAlerts';
import { currentDelayMin, delayTone, formatDelay } from '../utils/dmDelay';
import { activeVisitsOf, nextVisitOf } from '../utils/activeVisits';
import { TimelineView } from './TimelineView';
import { isResultClosed } from '../utils/result';
import { weekdayJa } from '../utils/timeline/dates';
import DatePicker from './shared/DatePicker';
import { Spinner } from './shared/Spinner';
import './DynamicsMapView.css';

// 動態管理（FE動態 #/map を移したもの）: 左に担当ごとの訪問カード（たためる・状態と完了件数つき）、右に地図。
// FE の位置は、FE画面でボタンを押したときの位置（いちばん新しいもの）。訪問先は物件マスタの住所から置く。

type Status = 'off' | 'ready' | 'moving' | 'working' | 'waiting' | 'done';

// 状態は丸 1 つで表す（2026-12-18 上田さん）。○に× ＝ 今は動いていない（勤務前）、○にチェック ＝ 勤務終了、
// 塗った丸 ＝ 今日オンサイト。色は 緑 ＝ 準備中・待機、青 ＝ 移動中、黄 ＝ 作業中。
// 絞り込みの札・地図の名札・右上のカードも同じ色にそろえる。
const STATUS: Record<Status, { label: string; icon: LucideIcon; color: string; filled?: boolean }> = {
  off: { label: '勤務前', icon: CircleX, color: '#94a3b8' },
  ready: { label: '準備中', icon: Circle, color: '#10b981', filled: true },
  moving: { label: '移動中', icon: Circle, color: '#2563eb', filled: true },
  working: { label: '作業中', icon: Circle, color: '#d97706', filled: true },
  waiting: { label: '待機', icon: Circle, color: '#10b981', filled: true },
  done: { label: '勤務終了', icon: CircleCheck, color: '#64748b' },
};

/** 状態の丸（塗りは今日オンサイトの人だけ） */
const StatusDot = ({ status, size = 14 }: { status: Status; size?: number }) => {
  const st = STATUS[status];
  return <st.icon size={size} color={st.color} fill={st.filled ? st.color : 'none'} strokeWidth={st.filled ? 0 : 2} aria-hidden />;
};
/** 訪問先のピンの小さな印（未完了・完了の切替に使う。色と形は地図のピンと同じ） */
const MiniPin = ({ done = false }: { done?: boolean }) => (
  <span className={`dm-mini-pin${done ? ' is-done' : ''}`} aria-hidden>
    {done && <Check size={8} strokeWidth={4} />}
  </span>
);
const STATUS_ORDER: Status[] = ['moving', 'working', 'waiting', 'ready', 'off', 'done'];

// 訪問先のピンの色。地図にある色（公園・IC の緑、海・川の水色、道路の灰色）は使わない（2026-12-25 上田さん「類似色あるから見づらい」）。
// 未着手＝紫（一覧の番号の色に近い）、移動中・作業中＝人の状態と同じ青・橙、完了＝濃い紺に一覧と同じ緑のチェック・番号
const STAGE_COLOR: Record<VisitStage, string> = { todo: '#7c3aed', moving: '#2563eb', working: '#d97706', done: '#0f172a' };
/** ほかの人の、番号の無い完了のピンに入れるチェック */
const DONE_CHECK = '<svg class="dm-site-pin-check" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
/** 自分で立てるピン（先が地点） */
const DROP_COLOR = '#dc2626';
const DROP_PIN_SVG = `<svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><path d="M12 23s8-7.6 8-13.5a8 8 0 1 0-16 0C4 15.4 12 23 12 23z" fill="${DROP_COLOR}" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="9.5" r="3" fill="#fff"/></svg>`;
/** まとめたピンの色: 作業中 → 移動中 → 未着手 → 完了 の順に、いちばん今に近い段階 */
const groupStage = (stages: VisitStage[]): VisitStage =>
  (['working', 'moving', 'todo', 'done'] as const).find(st => stages.includes(st)) ?? 'todo';

interface Person {
  key: string;
  member?: Staff;
  /** 名簿にいない委託（会社・人）。勤務・位置・移動の記録は無く、回る順番も分からない。member は一覧の行を作るための仮のもの */
  consign?: boolean;
  /** 名簿の委託の人（FE武田など）。勤務・位置の記録はあるので、社員と同じ行で出す */
  outsource?: boolean;
  name: string;
  visits: Schedule[];
  events: FeEvent[];
  status: Status;
  pos: (LatLng & { at: string }) | null;
  /** 数える訪問（キャンセルを除く） */
  totalCount: number;
  /** 終わった訪問（完了・NG） */
  doneCount: number;
  /** 進みのバーの枠（予定 1 件 = 1 枠） */
  segments: ProgressSegment[];
}

interface Props {
  schedules: Schedule[];
  staff: Staff[];
  feEvents: FeEvent[];
  /** 画面を開いている間に送った位置（いちばん新しいもの） */
  fePositions?: FePosition[];
  isSandbox: boolean;
  /** 見ている日（App で共通に持つ）。今日以外は予定と記録だけ（今の位置は出さない） */
  date?: string;
  onDateChange?: (date: string) => void;
  /** 担当ごとのカード（予定表の「担当ごと」をここへ移した）で使う */
  currentUserRole: UserRole;
  currentStaffId: number | null;
  onOpenEditModal: (s: Schedule) => void;
  onUpdateResult: (scheduleId: number | string, result: string, startedAt?: string | null, completedAt?: string | null, reportNotes?: string | null) => Promise<void>;
  onReorder: (orders: { id: number | string; sort_order: number }[]) => Promise<void>;
  /** スマホの画面: 地図を上に大きく、一覧は人の行だけ（押した人だけ開く）、開いても終わった便は出さない */
  compact?: boolean;
}

const statusOf = (events: FeEvent[]): Status => {
  const last = [...events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)).pop();
  if (!last) return 'off';
  return ({ shift_start: 'ready', depart: 'moving', arrive: 'working', finish: 'waiting', shift_end: 'done' } as const)[last.kind];
};

/** 地図に出さない人（Person.key。名簿にある人は id-◯、名簿に無い担当名は name-◯。この端末に残す） */
const HIDDEN_KEY = 'fsm_dm_hidden_people';
const readHidden = (): Set<string> => {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]') as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
};

/** 地図の表示の設定（この端末に残す）: 地図の種類・一覧を開いているか */
const SETTINGS_KEY = 'fsm_dm_map_settings';
interface MapSettings {
  kind: MapKind;
  listOpen: boolean;
  /** 気象防災情報（雨雲・台風）を重ねるか */
  weather: boolean;
}
const readSettings = (): MapSettings => {
  const fallback: MapSettings = { kind: 'map', listOpen: true, weather: false };
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null') as Partial<MapSettings> | null;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return fallback;
    return {
      kind: MAP_KINDS.includes(v.kind as MapKind) ? (v.kind as MapKind) : fallback.kind,
      listOpen: typeof v.listOpen === 'boolean' ? v.listOpen : fallback.listOpen,
      weather: typeof v.weather === 'boolean' ? v.weather : fallback.weather,
    };
  } catch {
    return fallback;
  }
};

/** 「委託」を押したときだけ出す人・会社（地図の最初の広さには入れない） */
const isExtra = (p: Person) => !!p.consign || !!p.outsource;
/** 地図・一覧に出す名前（人は苗字、委託は会社名のまま） */
const labelOf = (p: Person) => (p.consign ? p.name : getShortName(p.name));

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const DynamicsMapView: React.FC<Props> = ({ schedules, staff, feEvents, fePositions = [], isSandbox, date, onDateChange, currentUserRole, currentStaffId, onOpenEditModal, onUpdateResult, onReorder, compact = false }) => {
  const realToday = jstDate();
  const today = date ?? realToday;
  const shiftDay = (days: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    onDateChange?.(d.toISOString().slice(0, 10));
  };
  const [filter, setFilter] = useState<Status | 'all'>('all');
  /** 地図に出す訪問先のピン（すべて・未完了だけ・完了だけ）。開き直すと「すべて」に戻る */
  const [pinFilter, setPinFilter] = useState<PinFilter>('all');
  /** 委託の予定（名簿の委託の人・名簿にいない委託）も出すか。開くたびに「出さない」から始める（2026-12-29 上田さん「デフォルトではなく」） */
  const [consignOn, setConsignOn] = useState(false);
  /** 委託の場所が分かったら、委託も入る広さに合わせるか */
  const consignFitRef = useRef(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [addrByPos, setAddrByPos] = useState<Record<string, string | null>>({});
  const [sitePos, setSitePos] = useState<Record<string, LatLng | null>>({});
  /** 場所を調べ終わった訪問先の組（unitsKey） */
  const [geoDoneKey, setGeoDoneKey] = useState('');
  const [geoProgress, setGeoProgress] = useState<{ done: number; total: number } | null>(null);
  // 位置の古さ・注意の判定に使う「いま」（30 秒ごとに進める）
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const isToday = today === realToday;

  const people = useMemo<Person[]>(() => {
    // 社内用務（全体事項）は現地の予定ではないので出さない（2026-12-18 上田さん）
    const todays = schedules.filter(s => s.is_transferred === 1 && s.date === today && s.work_type !== '休暇' && s.status !== 'cancelled' && !isOfficeNotice(s));
    const evToday = feEvents.filter(e => e.work_date === today);
    const map = new Map<string, Person>();
    const ensure = (member: Staff | undefined, name: string) => {
      const key = member ? `id-${member.id}` : `name-${name}`;
      if (!map.has(key)) map.set(key, { key, member, name: member?.name || name, visits: [], events: [], status: 'off', pos: null, totalCount: 0, doneCount: 0, segments: [] });
      return map.get(key)!;
    };
    for (const s of todays) {
      const member = mapStaffOf(s, staff);
      if (member) {
        // 名簿の委託の人も、「委託」を押している間だけ出す
        if (isOutsourceStaff(member) && !consignOn) continue;
        ensure(member, member.name).visits.push(s);
        continue;
      }
      // 名簿にいない担当名だけの予定は出さない。委託は「委託」を押している間だけ、会社ごとに出す
      const name = consignOn ? consignNameOf(s, staff) : null;
      if (!name) continue;
      const p = ensure({ id: consignIdOf(name), name }, name);
      p.consign = true;
      p.visits.push(s);
    }
    for (const e of evToday) {
      const member = staff.find(st => st.id === e.staff_id);
      if (member && (consignOn || !isOutsourceStaff(member))) ensure(member, member.name).events.push(e);
    }
    for (const p of map.values()) {
      p.outsource = !p.consign && !!p.member && isOutsourceStaff(p.member);
      p.visits.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || compareSchedules(a, b));
      // 一覧のカードと同じく、終わった予定を上にまとめて終わった順に（ピンの番号・ルートもこの順）
      p.visits = orderFinishedFirst(p.visits);
      p.status = statusOf(p.events);
      const located = [...p.events].filter(e => e.lat != null && e.lng != null).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)).pop();
      p.pos = located ? { lat: located.lat!, lng: located.lng!, at: located.occurred_at } : null;
      // 画面を開いている間に送った位置の方が新しければ、そちらを使う（今日の分だけ）
      const live = p.member ? fePositions.find(fp => fp.staff_id === p.member!.id && jstDate(new Date(fp.recorded_at)) === today) : undefined;
      if (live && (!p.pos || live.recorded_at > p.pos.at)) p.pos = { lat: live.lat, lng: live.lng, at: live.recorded_at };
      const dayVisits = activeVisitsOf(buildDayState(p.visits, p.events).visits);
      p.totalCount = dayVisits.length;
      p.doneCount = dayVisits.filter(v => v.stage === 'done').length;
      p.segments = progressSegments(dayVisits.map(v => ({ stage: v.stage, label: `${v.schedule.property_name || v.schedule.work_type || '予定'}${(v.schedule.result || '').trim() === 'NG' ? '（NG）' : ''}` })));
    }
    const courseOf = (p: Person) => {
      const n = Number(p.member?.default_course);
      return Number.isFinite(n) && String(p.member?.default_course ?? '').trim() !== '' ? n : Infinity;
    };
    return [...map.values()].sort((a, b) => courseOf(a) - courseOf(b) || a.name.localeCompare(b.name, 'ja'));
  }, [schedules, staff, feEvents, fePositions, today, consignOn]);
  /** この日の委託の件数（切り替えのボタンに出す） */
  const consignCount = useMemo(
    () => schedules.filter(s => s.is_transferred === 1 && s.date === today && s.work_type !== '休暇' && s.status !== 'cancelled' && !isOfficeNotice(s) && isConsignVisit(s, staff)).length,
    [schedules, staff, today],
  );

  // その日の移動（Fun-navi の車・バイク・電車。表の「移動」と同じ決まり）。一覧の見出しの下・右上のカード・地図の人のピンに出す（2026-12-22 上田さん）
  const vehicleUses = useVehicleDay(today, staff);
  const transportByKey = useMemo(
    () => new Map(people.filter(p => !p.consign).map(p => [p.key, personTransportOf(p.member, p.visits, vehicleUses, today, realToday)] as const)),
    [people, vehicleUses, today, realToday],
  );

  // 注意の一文（今日だけ）: 勤務中なのに位置が 15 分以上届いていない／最初の訪問の時刻を過ぎても勤務開始が押されていない
  // 作業中の可能性（今日だけ。FE動態の fd_dwell）: 勤務中で位置が新しく、最新の位置がまだ到着していない訪問先の 150m 以内の人を候補にし、
  // 候補の人だけその日の位置の履歴を読んで、15 分以上とどまっているかを見る（全員の履歴は読まない）
  const dwellCands = useMemo(() => {
    const out: { key: string; staffId: number; name: string; site: LatLng; pos: LatLng & { at: string } }[] = [];
    if (!isToday) return out;
    for (const p of people) {
      const onShift = p.status !== 'off' && p.status !== 'done';
      if (!onShift || !p.pos || !p.member || isPositionStale(onShift, p.pos, nowMs)) continue;
      const notArrived = buildDayState(p.visits, p.events)
        .visits.filter(v => canRecordVisit(v.schedule) && (v.stage === 'todo' || v.stage === 'moving'))
        .map(v => ({ name: v.schedule.property_name || v.schedule.work_type || '訪問先', site: sitePos[(v.schedule.unit_number || '').trim()] ?? null }));
      const c = dwellCandidate(p.pos, notArrived);
      if (c?.site) out.push({ key: p.key, staffId: p.member.id, name: c.name, site: c.site, pos: p.pos });
    }
    return out;
  }, [people, isToday, sitePos, nowMs]);
  const dwellKey = dwellCands.map(c => `${c.key}@${c.pos.at}@${c.name}`).join('|');
  const [dwells, setDwells] = useState<Map<string, { name: string; minutes: number }>>(() => new Map());
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      dwellCands.map(async c => {
        const rows = await listPositionTrail(c.staffId, today, isSandbox);
        const pts = [...rows.map(r => ({ lat: r.lat, lng: r.lng, at: r.recorded_at })), c.pos].sort((a, b) => a.at.localeCompare(b.at));
        const minutes = dwellMinutes(dwellSince(pts, c.site), c.pos.at);
        return minutes == null ? null : ([c.key, { name: c.name, minutes }] as const);
      })
    ).then(list => {
      if (!cancelled) setDwells(new Map(list.filter((x): x is NonNullable<typeof x> => x != null)));
    });
    return () => {
      cancelled = true;
    };
    // dwellKey に候補の人・最新の位置の時刻・訪問先をまとめている（位置が届くたびに読み直す）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dwellKey, today, isSandbox]);

  const alerts = useMemo(() => {
    const m = new Map<string, string>();
    if (!isToday) return m;
    for (const p of people) {
      if (p.consign) continue; // 委託は勤務・到着の記録が無い
      const onShift = p.status !== 'off' && p.status !== 'done';
      const visits = activeVisitsOf(buildDayState(p.visits, p.events).visits);
      const a = dmAlertOf({ onShift, hasEvents: p.events.length > 0, pos: p.pos, visits, date: today, nowMs });
      const d = dwells.get(p.key);
      if (a) m.set(p.key, a);
      else if (d) m.set(p.key, `「${d.name}」の近くに${d.minutes}分います。到着が押されていない（作業中の可能性）`);
    }
    return m;
  }, [people, isToday, today, nowMs, dwells]);

  // いまの遅れ（今日だけ）: 向かっている訪問の間に合う時刻・作業中の訪問の終わりの時刻を何分過ぎたか
  const delays = useMemo(() => {
    const m = new Map<string, number>();
    if (!isToday) return m;
    for (const p of people) {
      if (p.consign) continue;
      const visits = activeVisitsOf(buildDayState(p.visits, p.events).visits);
      const d = currentDelayMin({ visits, ended: p.status === 'done', date: today, nowMs });
      if (d != null) m.set(p.key, d);
    }
    return m;
  }, [people, isToday, today, nowMs]);

  const counts = useMemo(() => {
    const c: Record<Status, number> = { off: 0, ready: 0, moving: 0, working: 0, waiting: 0, done: 0 };
    for (const p of people) if (!p.consign) c[p.status]++;
    return c;
  }, [people]);

  // 一覧の検索（氏名・物件名・号機・依頼番号・エリア・県）
  const [query, setQuery] = useState('');
  // スマホ（compact）は検索の欄を「…」の「名前で探す」を押したときだけ出す（2026-12-22 上田さん「MAPはもっとシンプルに操作したい」）
  const [searchOpen, setSearchOpen] = useState(false);
  const tokens = useMemo(() => searchTokens(query), [query]);
  /** 一覧に出す人（状態の札と検索で絞る） */
  const listed = useMemo(
    () => people.filter(p => (filter === 'all' || (!p.consign && p.status === filter)) && matchesPerson(p.name, p.visits, tokens)),
    [people, filter, tokens]
  );
  // 地図に出さない人（一覧の目のアイコンで切り替える。この端末に残す）
  const [hidden, setHidden] = useState<Set<string>>(readHidden);
  const updateHidden = (next: Set<string>) => {
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
    } catch { /* 残せない環境では画面の中だけ */ }
  };
  const isHidden = (p: Person) => hidden.has(p.key);
  /** 地図に出す人（一覧に出ている人のうち、目のアイコンで隠していない人） */
  const shown = useMemo(() => listed.filter(p => !hidden.has(p.key)), [listed, hidden]);
  const listedIds = useMemo(() => listed.map(p => p.member?.id).filter((id): id is number => id != null), [listed]);
  const shownCount = shown.length;
  const allOnMap = listed.length > 0 && shownCount === listed.length;
  // 一括の切替は、名簿に無い担当名だけの人（一覧に見出しが出ない人）も含めて全員
  const toggleAllOnMap = () => {
    const next = new Set(hidden);
    for (const p of listed) {
      if (allOnMap) next.add(p.key);
      else next.delete(p.key);
    }
    updateHidden(next);
  };
  const selected = people.find(p => p.key === selectedKey) || null;
  const shownIds = useMemo(() => new Set(listedIds), [listedIds]);
  const personById = useMemo(() => new Map(people.filter(p => p.member).map(p => [p.member!.id, p])), [people]);
  // たたんでいる担当
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());
  const toggleCollapsed = (id: number) =>
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // スマホでは、はじめは全員たたんでおき、押した人だけ開く（地図を一覧で覆わない）
  const [opened, setOpened] = useState<Set<number>>(() => new Set());
  const collapsedIds = useMemo(
    // 委託は 1 社で何十件もあるので、PC でもはじめはたたんでおく
    () => new Set([...(compact ? [] : collapsed), ...[...shownIds].filter(id => (compact || id < 0) && !opened.has(id))]),
    [compact, shownIds, opened, collapsed],
  );
  const toggleFold = (id: number) => {
    if (!compact && id > 0) return toggleCollapsed(id);
    setOpened(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const allCollapsed = shownIds.size > 0 && [...shownIds].every(id => collapsedIds.has(id));
  const setAllFolded = (fold: boolean) => {
    setOpened(fold ? new Set() : new Set(shownIds));
    if (!compact) setCollapsed(fold ? new Set(shownIds) : new Set());
  };
  // スマホの一覧には、終わった便（完了・NG・キャンセル）を出さない（進み具合のバーと残りの数には入る）
  // 社内用務（全体事項）は予定のカードにせず、人の見出しの下と一覧の上に出す（2026-12-21 上田さん「社内用務（備考）はここじゃなくて、別で表現したい」）
  const listSchedules = useMemo(
    () => schedules.filter(s => !isOfficeNotice(s) && (!compact || (!isResultClosed(s.result) && s.status !== 'cancelled'))),
    [compact, schedules],
  );
  // 一覧の行は担当の id で予定を集めるので、委託の予定には仮の番号を付けて渡す（押したときは元の予定に戻して開く）
  const consignStaff = useMemo(() => people.filter(p => p.consign).map(p => p.member!), [people]);
  const boardStaff = useMemo(() => (consignStaff.length ? [...staff, ...consignStaff] : staff), [staff, consignStaff]);
  const boardSchedules = useMemo(
    () =>
      !consignStaff.length
        ? listSchedules
        : listSchedules.map(s => {
            const name = consignNameOf(s, staff);
            return name ? { ...s, staff_id: consignIdOf(name) } : s;
          }),
    [listSchedules, consignStaff, staff],
  );
  const openFromBoard = (s: Schedule) => onOpenEditModal(s.staff_id != null && s.staff_id < 0 ? schedules.find(x => x.id === s.id) ?? s : s);
  const dayNotices = useMemo(
    () =>
      dayNoticesOf(
        schedules.filter(s => s.date === today),
        s => {
          const st = staff.find(x => x.id === s.staff_id) ?? findStaffByName(staff, s.staff_name);
          return getShortName(st ? st.name : s.staff_name || '');
        },
      ),
    [schedules, staff, today],
  );
  // 一覧に見出しがある人の分は見出しの下へ。見出しの無い人の用務と全員の行事は一覧の上へ
  const personNotices = useMemo(() => noticesByPerson(dayNotices, new Set(listedIds.map(id => `id:${id}`))), [dayNotices, listedIds]);
  const topNotices = useMemo(
    () =>
      dayNotices.flatMap((n): { key: string; kind: 'task' | 'event'; text: string; schedule?: Schedule }[] => {
        if (n.kind === 'event') return [{ key: n.key, kind: n.kind, text: n.text, schedule: n.schedule }];
        const rest = n.people.filter(pp => !(pp.schedule.staff_id != null && listedIds.includes(pp.schedule.staff_id)));
        return rest.length ? [{ key: n.key, kind: n.kind, text: `${n.title}：${rest.map(pp => pp.name + pp.extra).join('・')}`, schedule: rest.length === 1 ? rest[0].schedule : undefined }] : [];
      }),
    [dayNotices, listedIds],
  );
  // 押すと予定の画面を開いて直せる（表の全体事項と同じ。予定管理者・閲覧者）
  const canOpenNotice = canManageSchedules(currentUserRole) || currentUserRole === 'viewer';
  const noticeOpenProps = (s: Schedule | undefined, label: string) =>
    !s || !canOpenNotice
      ? {}
      : {
          role: 'button' as const,
          tabIndex: 0,
          'aria-label': `${label}を開いて直す`,
          'data-open': '',
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            onOpenEditModal(s);
          },
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onOpenEditModal(s);
            }
          },
        };

  // カード: カーソルを乗せた人（無ければ選んだ人）の状態・更新時刻・進み具合・現在地
  const cardPerson = people.find(p => p.key === (hoverKey ?? selectedKey)) || null;
  const cardDay = useMemo(() => (cardPerson ? buildDayState(cardPerson.visits, cardPerson.events) : null), [cardPerson]);
  const cardPosKey = cardPerson?.pos ? `${cardPerson.pos.lat.toFixed(4)},${cardPerson.pos.lng.toFixed(4)}` : null;
  useEffect(() => {
    if (!cardPerson?.pos || !cardPosKey || cardPosKey in addrByPos) return;
    let cancelled = false;
    const { lat, lng } = cardPerson.pos;
    void reverseGeocode(lat, lng).then(addr => {
      if (!cancelled) setAddrByPos(prev => ({ ...prev, [cardPosKey]: addr }));
    });
    return () => {
      cancelled = true;
    };
  }, [cardPerson, cardPosKey, addrByPos]);

  // 訪問先の位置（号機 → 住所 → 緯度経度）。少しずつ問い合わせて、分かったものから地図に出す
  const unitsKey = useMemo(() => [...new Set(people.flatMap(p => p.visits.map(v => (v.unit_number || '').trim())).filter(Boolean))].sort().join(','), [people]);
  useEffect(() => {
    if (!unitsKey) return;
    let cancelled = false;
    (async () => {
      const units = unitsKey.split(',');
      const names = Object.fromEntries(people.flatMap(p => p.visits).filter(v => (v.unit_number || '').trim()).map(v => [(v.unit_number || '').trim(), v.property_name || '']));
      const addr = await fetchAddressesByUnit(units, names);
      // LRT の工事は、設置の前で物件マスタに無いことがある。無ければ LRT の住所で場所を決める
      for (const v of people.flatMap(p => p.visits)) {
        const u = (v.unit_number || '').trim();
        const lrtAddress = u && !addr[u] ? normalizeLrtAddress(v.lrt_detail?.address, v.lrt_detail?.prefecture) : '';
        if (lrtAddress) addr[u] = lrtAddress;
      }
      const targets = units.filter(u => addr[u]);
      setGeoProgress({ done: 0, total: targets.length });
      let done = 0;
      for (const u of targets) {
        if (cancelled) return;
        const ll = await geocodeAddress(addr[u]);
        done++;
        setSitePos(prev => ({ ...prev, [u]: ll }));
        setGeoProgress({ done, total: targets.length });
      }
      if (!cancelled) setGeoDoneKey(unitsKey);
    })();
    return () => {
      cancelled = true;
    };
  }, [unitsKey]);

  /* ---------- 地図 ---------- */
  const mapRef = useRef<MapCanvasHandle>(null);
  const fittedRef = useRef(false);
  const [mapNote, setMapNote] = useState<string | null>(null);
  // 地図を作り直した回数（Google → 地理院地図に切り替わったら範囲を合わせ直す）
  const [mapGen, setMapGen] = useState(0);
  const usingGoogle = hasGoogleMapsKey && mapNote == null;
  const [settings, setSettings] = useState<MapSettings>(readSettings);
  const updateSettings = (patch: Partial<MapSettings>) =>
    setSettings(prev => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch { /* 残せない環境では画面の中だけ */ }
      return next;
    });
  // 気象防災情報（雨雲・台風。気象庁）。開いている間だけ 5 分ごとに取り直す
  const weather = useWeather(settings.weather);
  const [rainAt, setRainAt] = useState<number | null>(null);
  const rainFrame = weather.now != null ? nearestFrame(weather.frames, rainAt ?? weather.now) : null;
  const rainUrl = rainFrame?.url ?? null;
  const rainOverlay = useMemo<MapTileOverlay | null>(
    () => (rainUrl ? { url: rainUrl, opacity: 0.65, maxNativeZoom: RAIN_MAX_ZOOM, zoomStep: RAIN_ZOOM_STEP, minZoom: 4, attribution: '雨雲・台風: 気象庁' } : null),
    [rainUrl]
  );
  // 台風: 経路（赤）・強風域（黄の円）・予報の進路（白の点線）と予報円（白の点線の円）・中心の名札
  const typhoonCircles = useMemo<MapCircle[]>(
    () =>
      weather.typhoons.flatMap(t => [
        ...(t.gale ? [{ id: `tc-gale-${t.id}`, center: t.gale.center, radius: t.gale.radius, color: '#facc15', fillOpacity: 0.12 }] : []),
        ...t.forecasts.map(f => ({ id: `tc-fc-${t.id}-${f.hours}`, center: f.center, radius: f.radius, color: '#ffffff', dashed: true })),
      ]),
    [weather.typhoons]
  );
  const typhoonLines = useMemo<MapLine[]>(
    () =>
      weather.typhoons.flatMap(t => [
        ...(t.track.length > 1 ? [{ id: `tc-track-${t.id}`, path: t.track, color: '#ef4444', weight: 3 }] : []),
        ...(t.forecasts.length ? [{ id: `tc-course-${t.id}`, path: [t.center, ...t.forecasts.map(f => f.center)], color: '#ffffff', weight: 2, dashed: true }] : []),
      ]),
    [weather.typhoons]
  );
  const focusTyphoon = (id: string) => {
    const t = weather.typhoons.find(x => x.id === id);
    if (!t) return;
    // 左下の気象パネル・左上の操作ボタンの下に台風が隠れないよう、そのぶん余白を空ける
    const panelH = document.querySelector('.dm-weather')?.getBoundingClientRect().height ?? 0;
    mapRef.current?.fit([t.center, ...t.forecasts.map(f => f.center)], 7, { top: 60, right: 40, bottom: Math.round(panelH) + 30, left: 40 });
  };
  const [kindMenuOpen, setKindMenuOpen] = useState(false);
  const kindMenuRef = useRef<HTMLDivElement>(null);
  // 地図の種類のメニューは、外を押したら閉じる
  useEffect(() => {
    // スマホは枠の外のシートなので、後ろの幕を押して閉じる
    if (!kindMenuOpen || compact) return;
    const onDown = (e: PointerEvent) => {
      if (!kindMenuRef.current?.contains(e.target as Node)) setKindMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [kindMenuOpen, compact]);
  // 追従（今日だけ）: 位置が届くたびに、選んだ人（選んでいなければ一覧に出ている全員）が入るよう地図を動かす
  const [follow, setFollow] = useState(false);
  // 拠点から近い FE（FE動態のピン留め一覧）。ピン留めの場所は会社の拠点（branchArea の 9 か所。DB は使わない）
  const [placesOpen, setPlacesOpen] = useState(false);
  const [officeId, setOfficeId] = useState<BranchId | null>(null);
  const [officePick, setOfficePick] = useState<{ id: BranchId; n: number } | null>(null);
  const branchPos = useBranchBase();

  // 地図に立てるピン: 押した所（または入れた号機・住所）から、今の位置・これから行く先が近い人を出す（specification.md 56・57 章）。
  // スマホは地図が小さく、一覧がピンを隠すので出さない
  const [dropOn, setDropOn] = useState(false);
  const [dropPin, setDropPin] = useState<LatLng | null>(null);
  const [dropAddr, setDropAddr] = useState<{ key: string; text: string | null } | null>(null);
  const dropKey = dropPin ? `${dropPin.lat.toFixed(5)},${dropPin.lng.toFixed(5)}` : '';
  // 号機・住所で探したとき: 入れた文字・見つかった場所・候補
  const [dropText, setDropText] = useState('');
  const [dropPlace, setDropPlace] = useState<DropPlace | null>(null);
  const [dropFound, setDropFound] = useState<DropSearchResult | null>(null);
  const [dropBusy, setDropBusy] = useState(false);
  // 探している間に閉じる・地図を押す・探し直すと、前の結果は捨てる
  const dropSeq = useRef(0);
  const clearDrop = useCallback(() => {
    dropSeq.current++;
    setDropBusy(false);
    setDropPin(null);
    setDropPlace(null);
    setDropFound(null);
    setDropText('');
  }, []);
  // ピンを、選んだ人のどの訪問のあとに回すか（番号のピンを押して選ぶ。specification.md 58 章）。
  // ピンを立て直しても、選んだ番号のあとのまま比べられるように残す
  const [insertAfter, setInsertAfter] = useState<{ key: string; id: Schedule['id'] } | null>(null);
  const dropByMap = useCallback(
    (ll: LatLng) => {
      clearDrop();
      setDropPin(ll);
    },
    [clearDrop],
  );
  // 「拠点から近い FE」と同じ場所に一覧を出すので、どちらか片方だけ開く
  const toggleDrop = () => {
    setDropOn(o => !o);
    clearDrop();
    setInsertAfter(null);
    setPlacesOpen(false);
  };
  const togglePlaces = () => {
    setPlacesOpen(o => !o);
    setDropOn(false);
    clearDrop();
    setInsertAfter(null);
  };
  useEffect(() => {
    if (!dropPin || dropPlace) return;
    let cancelled = false;
    void reverseGeocode(dropPin.lat, dropPin.lng).then(text => {
      if (!cancelled) setDropAddr({ key: dropKey, text });
    });
    return () => {
      cancelled = true;
    };
  }, [dropPin, dropKey, dropPlace]);
  const pinPeople = useMemo(
    () =>
      dropOn
        ? shown.filter(p => !p.consign).map(p => ({
            ...p,
            todo: buildDayState(p.visits, p.events).visits.flatMap(v => {
              const ll = sitePos[(v.schedule.unit_number || '').trim()];
              return ll && v.stage !== 'done' ? [{ visit: v.schedule, ll }] : [];
            }),
          }))
        : [],
    [dropOn, shown, sitePos],
  );
  const dropNear = useMemo(() => (dropPin ? nearestToPin(dropPin, pinPeople) : []), [dropPin, pinPeople]);
  /** 探した場所にピンを立て、近い 3 人（30km まで）と一緒に入る広さに合わせる。左の一覧に隠れないよう余白を空ける */
  const dropAt = (place: DropPlace) => {
    setDropPin(place.ll);
    setDropPlace(place);
    setDropFound(null);
    const near = nearestToPin(place.ll, pinPeople, 3).filter(x => x.m <= 30_000);
    mapRef.current?.fit([place.ll, ...near.map(x => x.ll)], 15, { top: 80, right: 60, bottom: 60, left: 320 });
  };
  const searchDrop = async () => {
    if (!dropText.trim()) return;
    const seq = ++dropSeq.current;
    setDropBusy(true);
    const found = await searchDropPlace(dropText, Object.values(sitePos).filter((ll): ll is LatLng => !!ll));
    if (seq !== dropSeq.current) return;
    setDropBusy(false);
    if (found.places.length === 1) {
      dropAt(found.places[0]);
      return;
    }
    setDropPin(null);
    setDropPlace(null);
    setDropFound(found);
  };

  // 選んだ人の訪問（番号・位置）と、そこへピンを挟んだときの順路
  const insertBase = useMemo(() => {
    const p = dropPin ? shown.find(x => x.key === selectedKey && !x.consign) : undefined;
    if (!p) return null;
    const stops: PinStop<{ schedule: Schedule; stage: VisitStage }>[] = buildDayState(p.visits, p.events).visits.map((v, i) => ({
      no: i + 1,
      // 未完了だけを出しているときは、終わった所・行かない所を順路に入れない
      ll: pinFilter !== 'open' || isPinShown('open', v.stage, v.schedule.result) ? sitePos[(v.schedule.unit_number || '').trim()] ?? null : null,
      begun: v.stage !== 'todo',
      item: v,
    }));
    const tr = transportByKey.get(p.key);
    return { person: p, stops, mode: tr ? (tr.kind === 'train' ? 'transit' as const : 'car' as const) : travelModeOf(p.visits, false) };
  }, [dropPin, shown, selectedKey, sitePos, transportByKey, pinFilter]);
  const insertNo = insertBase && insertAfter?.key === insertBase.person.key ? insertBase.stops.find(s => s.ll && isPinShown(pinFilter, s.item.stage, s.item.schedule.result) && s.item.schedule.id === insertAfter.id)?.no ?? null : null;
  const inserted = useMemo(
    () => (dropPin && insertBase && insertNo != null ? insertPinAfter(insertBase.stops, insertNo, dropPin, insertBase.mode) : null),
    [dropPin, insertBase, insertNo],
  );

  // ピン: 訪問先（選んだ人は番号つき、それ以外は小さい点）と FE（顔＋苗字。枠の色が状態）
  const pins = useMemo<MapPin[]>(() => {
    const out: MapPin[] = [];
    for (const p of shown) {
      const day = buildDayState(p.visits, p.events);
      const isSel = p.key === selectedKey;
      // 委託のピンは白抜き（段階の色は同じ）。社員のピンの下に出す
      const consignCls = isExtra(p) ? ' is-consign' : '';
      if (isSel) {
        // 選んだ人: 同じ物件・同じ敷地（100m 以内）の訪問は 1 つのピンにまとめ、番号を「1・2」、札に物件名を並べる
        const visits = day.visits.flatMap((v, i) => {
          const ll = sitePos[(v.schedule.unit_number || '').trim()];
          return ll && isPinShown(pinFilter, v.stage, v.schedule.result) ? [{ no: i + 1, ll, item: v }] : [];
        });
        // 委託は 1 社で 20 件を超えることがあり、物件名の札がほかのピンを隠すので、多いときは番号だけにする（名前は乗せると出る）
        const showLabel = !p.consign || visits.length <= 8;
        for (const g of groupBySite(visits)) {
          const stage = groupStage(g.items.map(v => v.stage));
          const names = g.items.map(v => v.schedule.property_name || v.schedule.unit_number || '');
          const lastId = g.items[g.items.length - 1].schedule.id;
          const label = siteLabelLines(g.nos, names).map(l => `<div>${escapeHtml(l)}</div>`).join('');
          out.push({
            id: `s-${p.key}-${g.items.map(v => v.schedule.id).join('-')}`,
            lat: g.ll.lat,
            lng: g.ll.lng,
            zIndex: 500,
            html: `<div class="dm-site-pin is-selected is-${stage}${consignCls}${g.nos.length > 1 ? ' is-group' : ''}${insertNo != null && g.nos.includes(insertNo) ? ' is-insert' : ''}" style="--c:${STAGE_COLOR[stage]}"><div class="dm-site-pin-body"><span class="dm-site-pin-no">${escapeHtml(formatNos(g.nos))}</span></div>${showLabel ? `<div class="dm-site-label">${label}</div>` : ''}</div>`,
            tooltip: g.items
              .map((v, k) => `${labelOf(p)} ${g.nos[k]}. ${normalizeTargetTime(v.schedule.target_time) || '時間指定なし'}（${STAGE_LABEL[v.stage]}）\n${v.schedule.unit_number || ''} ${v.schedule.property_name}`)
              .join('\n'),
            // ピンを立てている間は、押した番号のあとに寄る順路を出す（もう一度押すと戻す）
            onClick: () => {
              setSelectedKey(p.key);
              if (dropPin && !p.consign) setInsertAfter(prev => (prev?.key === p.key && prev.id === lastId ? null : { key: p.key, id: lastId }));
            },
          });
        }
      } else {
        // ほかの人のピンは小さくし、地図の駅などの点と見分けられる形にする（2026-12-18 上田さん「どれが物件か見えない」）
        day.visits.forEach((v, i) => {
          const ll = sitePos[(v.schedule.unit_number || '').trim()];
          if (!ll || !isPinShown(pinFilter, v.stage, v.schedule.result)) return;
          out.push({
            id: `s-${p.key}-${v.schedule.id}`,
            lat: ll.lat,
            lng: ll.lng,
            // 重なったら、これから行く所を上に出す
            zIndex: (v.stage === 'done' ? 0 : 10) - (isExtra(p) ? 5 : 0),
            html: `<div class="dm-site-pin is-${v.stage}${consignCls}" style="--c:${STAGE_COLOR[v.stage]}"><div class="dm-site-pin-body">${v.stage === 'done' ? DONE_CHECK : ''}</div></div>`,
            tooltip: `${labelOf(p)} ${i + 1}. ${normalizeTargetTime(v.schedule.target_time) || '時間指定なし'}（${STAGE_LABEL[v.stage]}）\n${v.schedule.unit_number || ''} ${v.schedule.property_name}`,
            onClick: () => setSelectedKey(p.key),
          });
        });
      }
      if (p.pos) {
        const st = STATUS[p.status];
        // 名札の右に移動の小さな印（車・バイク・電車）
        const tr = transportByKey.get(p.key);
        const modeHtml = tr ? `<span class="dm-fe-mode is-${tr.kind}" title="${escapeHtml(`移動: ${tr.label}`)}"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TRANSPORT_SVG[tr.kind]}</svg></span>` : '';
        const face = p.member?.avatar_url ? `<img src="${escapeHtml(p.member.avatar_url)}" alt="" />` : `<span>${escapeHtml(getShortName(p.name).slice(0, 1))}</span>`;
        // 名札（顔＋苗字）の下に矢印。矢印の先が地点
        out.push({
          id: `fe-${p.key}`,
          lat: p.pos.lat,
          lng: p.pos.lng,
          zIndex: 1000,
          html: `<div class="dm-fe${isSel ? ' is-selected' : ''}" style="--c:${st.color}"><div class="dm-fe-tag"><span class="dm-fe-face">${face}</span><span class="dm-fe-name">${escapeHtml(getShortName(p.name))}</span>${modeHtml}</div><div class="dm-fe-arrow"></div></div>`,
          onHover: on => setHoverKey(on ? p.key : null),
          onClick: () => setSelectedKey(p.key),
        });
      }
    }
    // 拠点のピン（拠点から近い FE を開いている間だけ）
    if (placesOpen) {
      for (const b of BRANCH_OFFICES) {
        const ll = branchPos(b.id);
        if (!ll) continue;
        out.push({
          id: `office-${b.id}`,
          lat: ll.lat,
          lng: ll.lng,
          zIndex: b.id === officeId ? 950 : 900,
          html: `<div class="dm-office${b.id === officeId ? ' is-selected' : ''}"><span class="dm-office-tag">${escapeHtml(b.name)}</span><span class="dm-office-arrow"></span></div>`,
          tooltip: b.address,
          onClick: () => {
            setOfficeId(b.id);
            setOfficePick(prev => ({ id: b.id, n: (prev?.n ?? 0) + 1 }));
          },
        });
      }
    }
    if (dropPin) {
      out.push({
        id: 'drop',
        lat: dropPin.lat,
        lng: dropPin.lng,
        zIndex: 1100,
        html: `<div class="dm-drop-pin">${DROP_PIN_SVG}</div>`,
      });
    }
    // 台風の中心（気象防災情報を開いている間だけ）
    for (const t of weather.typhoons) {
      out.push({
        id: `tc-${t.id}`,
        lat: t.center.lat,
        lng: t.center.lng,
        zIndex: 800,
        html: `<div class="dm-typhoon"><span class="dm-typhoon-tag">${escapeHtml(t.title)}</span><span class="dm-typhoon-dot"></span></div>`,
        tooltip: [t.title, t.category, t.pressure ? `中心気圧 ${t.pressure}hPa` : '', t.observedAt ? `${t.observedAt.slice(11, 16)} の実況` : ''].filter(Boolean).join('\n'),
      });
    }
    return out;
  }, [shown, sitePos, selectedKey, placesOpen, officeId, branchPos, weather.typhoons, transportByKey, dropPin, insertNo, pinFilter]);

  // 選んだ人の訪問の順（1→2→3）を青い線でつなぐ（Google のときは実際の道に沿わせる。矢印は付けない）。
  // 地図の道・川・線路の色に埋もれないよう、太め（7px）の濃い青に白いふちを付ける（2026-12-18 上田さん）。
  // 位置が分からない訪問は飛ばし、同じ場所が続くときは 1 点にする
  // 通った道（選んだ人だけ）: その日の位置の履歴（fe_positions）。表が無ければ空で、ボタンを押した地点だけで描く。
  // 新しい位置が届くたび（位置の時刻が変わったとき）に読み直す
  const [trailPositions, setTrailPositions] = useState<{ key: string; rows: FePosition[] }>({ key: '', rows: [] });
  const trailPerson = shown.find(x => x.key === selectedKey) || null;
  const trailStaffId = trailPerson && !trailPerson.consign ? trailPerson.member?.id ?? null : null;
  const trailReloadKey = `${trailStaffId ?? ''}|${today}|${trailPerson?.pos?.at ?? ''}|${isSandbox ? 's' : ''}`;
  useEffect(() => {
    if (trailStaffId == null) return;
    let cancelled = false;
    void listPositionTrail(trailStaffId, today, isSandbox).then(rows => {
      if (!cancelled) setTrailPositions({ key: `${trailStaffId}|${today}`, rows });
    });
    return () => { cancelled = true; };
    // trailReloadKey に staff・日・最新の位置の時刻・お試しモードをまとめている
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trailReloadKey]);

  const lines = useMemo<MapLine[]>(() => {
    const p = shown.find(x => x.key === selectedKey);
    // 委託は 1 社を何人かで回り、順番も分からないので、訪問先を線でつながない
    if (!p || p.consign) return [];
    // 通った道: ボタンを押した地点と位置の履歴を時刻の順に（予定の順路の青と重ならないマゼンタ＋白いふち。FE動態と同じ色）
    const histRows = p.member && trailPositions.key === `${p.member.id}|${today}` ? trailPositions.rows : [];
    const trail = buildTrail(p.events, [...histRows, ...(p.pos ? [{ lat: p.pos.lat, lng: p.pos.lng, recorded_at: p.pos.at }] : [])]);
    const trailLine: MapLine[] = trail.length >= 2 ? [{ id: `trail-${p.key}`, path: trail.map(t => ({ lat: t.lat, lng: t.lng })), color: '#ff2d95', weight: 4, casing: '#ffffff' }] : [];
    if (dropPin && inserted && inserted !== 'begun') {
      // ピンを挟んだ順路: 変わらない所は青のまま、寄り道はピンと同じ赤、通らなくなる区間は灰色の点線
      const { prev, next, before, after } = inserted;
      const part = (id: string, path: LatLng[], color: string): MapLine[] =>
        path.length >= 2 ? [{ id: `${id}-${p.key}`, path, color, weight: 7, casing: '#ffffff', followRoads: true }] : [];
      return [
        ...(next && !isSameSite(prev.ll, next.ll) ? [{ id: `skip-${p.key}`, path: [prev.ll, next.ll], color: '#475569', weight: 3, followRoads: true, dashed: true }] : []),
        ...part('before', before, '#1d4ed8'),
        ...part('after', after, '#1d4ed8'),
        ...part('detour', [prev.ll, dropPin, ...(next ? [next.ll] : [])], DROP_COLOR),
        ...trailLine,
      ];
    }
    const path: LatLng[] = [];
    for (const v of buildDayState(p.visits, p.events).visits) {
      const ll = sitePos[(v.schedule.unit_number || '').trim()];
      if (!ll || !isPinShown(pinFilter, v.stage, v.schedule.result)) continue; // 線も、出しているピンだけをつなぐ
      // 同じ敷地（100m 以内）が続くときは 1 点にする（ピンも 1 つにまとめているため）
      if (isSameSite(path[path.length - 1], ll)) continue;
      path.push(ll);
    }
    const route: MapLine[] = path.length >= 2 ? [{ id: `route-${p.key}`, path, color: '#1d4ed8', weight: 7, casing: '#ffffff', followRoads: true }] : [];
    // 予定の順路の上に、実際に通った道を重ねる
    return [...route, ...trailLine];
  }, [shown, sitePos, selectedKey, trailPositions, today, dropPin, inserted, pinFilter]);
  // 台風の線（下）＋選んだ人の順路・通った道（上）
  // 立てたピンから近い 3 人へは点線を引く（一覧と地図の人を結びつける）
  const dropLines = useMemo<MapLine[]>(
    // 順路にピンを挟んでいる間は、寄り道の線と紛れるので引かない
    () => (dropPin && !(inserted && inserted !== 'begun') ? dropNear.slice(0, 3).map(x => ({ id: `drop-${x.person.key}`, path: [dropPin, x.ll], color: DROP_COLOR, weight: 2, dashed: true })) : []),
    [dropPin, dropNear, inserted],
  );
  const mapLines = useMemo(() => [...typhoonLines, ...lines, ...dropLines], [typhoonLines, lines, dropLines]);

  // 日を変えたとき・東京／大阪を切り替えたとき（担当の顔ぶれが変わる）は、その日の予定のピンに合わせ直す
  const staffKey = useMemo(() => staff.map(st => st.id).sort((a, b) => a - b).join(','), [staff]);
  useEffect(() => {
    fittedRef.current = false;
  }, [today, staffKey]);

  // 最初の広さ（2026-12-18 上田さん）: その日の予定のピン（訪問先）が全部入る大きさ。
  // 予定は東京／大阪で分けて渡されるので、見ている拠点の分だけ。訪問先の位置が 1 つも分からない日は FE の位置に合わせる。
  // 訪問先の位置を調べ終わってから 1 回だけ合わせる（そのあと手で動かした地図は、日か拠点を変えるまで動かさない）
  useEffect(() => {
    if (fittedRef.current) return;
    // 進み具合（geoProgress）は日を変えた直後だと前の日の「終わり」のままなので、いまの訪問先の組を調べ終わったかで見る
    if (unitsKey && geoDoneKey !== unitsKey) return;
    // 委託は全国に散らばるので、最初の広さは社員の予定だけで決める（委託しか無い日は委託で決める）
    const own = people.filter(p => !isExtra(p));
    const pts = dayFitPoints((own.length ? own : people).map(p => ({ units: p.visits.map(v => v.unit_number), pos: p.pos })), sitePos);
    if (pts.length === 0) return;
    let tries = 0;
    const tryFit = () => {
      const ok = mapRef.current?.fit(pts, 14, undefined, true);
      if (ok) {
        fittedRef.current = true;
      } else if (tries++ < 20) {
        setTimeout(tryFit, 300); // Google の読み込み待ち
      }
    };
    tryFit();
  }, [people, sitePos, unitsKey, geoDoneKey, mapGen]);

  /** 一覧に出ている人の位置と訪問先が全部入るように合わせる */
  const fitAll = (targets: Person[] = shown) => {
    const pts = [
      ...targets.filter(p => p.pos).map(p => ({ lat: p.pos!.lat, lng: p.pos!.lng })),
      ...targets.flatMap(p =>
        buildDayState(p.visits, p.events)
          .visits.filter(v => isPinShown(pinFilter, v.stage, v.schedule.result))
          .map(v => sitePos[(v.schedule.unit_number || '').trim()]),
      ).filter((v): v is LatLng => !!v),
    ];
    if (pts.length) mapRef.current?.fit(pts, 14);
  };

  const fitOwn = () => {
    const own = shown.filter(p => !isExtra(p));
    fitAll(own.length ? own : shown);
  };

  // 追従: 追う人の位置が変わったときだけ合わせ直す（20 秒ごとの取り直しで位置が同じなら動かさない）
  const followTargets = useMemo(() => {
    if (!follow || today !== realToday) return [];
    const sel = shown.find(p => p.key === selectedKey);
    const targets = sel ? [sel] : shown;
    return targets.filter(p => p.pos).map(p => ({ lat: p.pos!.lat, lng: p.pos!.lng }));
  }, [follow, today, realToday, shown, selectedKey]);
  const followKey = followTargets.map(p => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');
  useEffect(() => {
    if (!followKey) return;
    mapRef.current?.fit(followTargets, 15);
    // followTargets は followKey と同じ中身なので、位置が変わったときだけ動かす
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followKey]);

  // 拠点を選ぶ: その拠点と、近い勤務中の 3 人が入るように地図を合わせる
  const officeNearest = useMemo(() => {
    const ll = officeId ? branchPos(officeId) : null;
    return ll ? nearestPeople(ll, shown) : [];
  }, [officeId, branchPos, shown]);
  const selectOffice = (id: BranchId) => {
    setOfficeId(id);
    setPlacesOpen(true);
    setOfficePick(prev => ({ id, n: (prev?.n ?? 0) + 1 }));
  };
  // 拠点を選んだとき（一覧からも地図のピンからも）に 1 回だけ地図を合わせる
  useEffect(() => {
    if (!officePick) return;
    const ll = branchPos(officePick.id);
    if (!ll) return;
    const near = nearestPeople(ll, shown, 3).map(x => x.person.pos as LatLng);
    mapRef.current?.fit([ll, ...near], 14);
    // 選んだときだけ動かす（位置が届くたびには動かさない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [officePick]);

  const unselect = () => {
    setSelectedKey(null);
    setInsertAfter(null);
    // 委託は全国に散らばるので、選択を外したときは社員の広さに戻す（全国は「全員を表示」で見る）
    fitOwn();
  };
  const toggleConsign = () => {
    // 隠すときに委託を選んでいたら、選択も外す（あとで出したときに、選んだままにしない）
    if (consignOn && selected && isExtra(selected)) setSelectedKey(null);
    // 社員を選んで見ている間は、地図を動かさない（その人の近くの委託を見られるように）
    const watching = !!selected && !isExtra(selected);
    if (consignOn && !watching) fitOwn();
    consignFitRef.current = !consignOn && !watching;
    setConsignOn(o => !o);
  };
  // 「委託」を押したら、委託の場所が分かってから、委託も入る広さに 1 回だけ合わせる。
  // 今の広さのままだと、委託が画面の外（九州など）で、押しても何も出ないように見える
  useEffect(() => {
    if (!consignFitRef.current || !consignOn || geoDoneKey !== unitsKey) return;
    consignFitRef.current = false;
    fitAll();
    // 場所を調べ終わったときだけ動かす
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consignOn, geoDoneKey, unitsKey]);
  const focus = (p: Person) => {
    setSelectedKey(p.key);
    consignFitRef.current = false;
    const pts = [
      ...(p.pos ? [{ lat: p.pos.lat, lng: p.pos.lng }] : []),
      ...p.visits.map(v => sitePos[(v.unit_number || '').trim()]).filter((v): v is LatLng => !!v),
    ];
    if (pts.length) mapRef.current?.fit(pts, 15);
  };

  return (
    <div className={`dm-view${settings.listOpen ? '' : ' is-list-closed'}${compact ? ' is-compact' : ''}`}>
      <aside className="dm-side" hidden={!settings.listOpen}>
        {/* スマホ（compact）は日付を上の見出しで選ぶので、ここの日付の行は出さない */}
        {!compact && (
        <div className="dm-date">
          <button type="button" className="dm-date-btn" onClick={() => shiftDay(-1)} title="前の日" aria-label="前の日">
            <ChevronLeft size={16} />
          </button>
          {/* 日付を押すとカレンダーが開き、選んだ日の地図に切り替わる */}
          <DatePicker
            value={today}
            onChange={v => {
              if (v) onDateChange?.(v);
            }}
            noClear
            disabled={!onDateChange}
            trigger={
              <>
                <Calendar size={16} aria-hidden />
                <span className="dm-date-label"><span className="dm-num">{today.replace(/^(\d+)-(\d+)-(\d+)$/, (_, _y, m, d) => `${Number(m)}月${Number(d)}日`)}</span>（{weekdayJa(today)}{today === realToday ? '・今日' : ''}）</span>
              </>
            }
            triggerClassName="dm-date-trigger"
            title="日付を選ぶ"
            aria-label="日付を選ぶ"
          />
          <button type="button" className="dm-date-btn" onClick={() => shiftDay(1)} title="次の日" aria-label="次の日">
            <ChevronRight size={16} />
          </button>
          {today !== realToday && (
            <button type="button" className="dm-date-today" onClick={() => onDateChange?.(realToday)}>今日</button>
          )}
        </div>
        )}
        {/* スマホは上の「お試し中」の印で分かるので、この案内は出さない */}
        {isSandbox && !compact && <div className="dm-note">お試しモードの記録で表示しています</div>}
        {(!compact || searchOpen || query) && (
        <div className="dm-search-row">
          <label className="dm-search">
            <Search size={14} aria-hidden className="dm-search-icon" />
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="氏名・物件名・号機・依頼番号で絞り込み"
              autoFocus={compact && searchOpen && !query}
              aria-label="一覧を絞り込む"
            />
            {(query || compact) && (
              <button
                type="button"
                className="dm-search-clear"
                onClick={() => {
                  setQuery('');
                  if (compact) setSearchOpen(false);
                }}
                title="検索を消す"
                aria-label="検索を消す"
              >
                <X size={14} />
              </button>
            )}
          </label>
          <button
            type="button"
            className="dm-chip dm-eye-all"
            aria-pressed={allOnMap}
            onClick={toggleAllOnMap}
            disabled={listed.length === 0}
            title={allOnMap ? '一覧の全員を地図から隠す' : '一覧の全員を地図に出す'}
            aria-label={allOnMap ? '一覧の全員を地図から隠す' : '一覧の全員を地図に出す'}
          >
            {allOnMap ? <Eye size={14} /> : <EyeOff size={14} />}
            <span className="dm-num">{shownCount}/{listed.length}</span>
          </button>
        </div>
        )}
        {/* 状態の札はスマホでは出さない（人の行の丸の色で分かる。絞り込みは地図の「…」から） */}
        {!compact && (
        <div className="dm-filters" role="group" aria-label="状態で絞り込み">
          <button type="button" className={`dm-chip${filter === 'all' ? ' is-active' : ''}`} onClick={() => setFilter('all')}>
            すべて <b className="dm-num">{people.length}</b>
          </button>
          {STATUS_ORDER.map(s => {
            const st = STATUS[s];
            return (
              <button key={s} type="button" className={`dm-chip${filter === s ? ' is-active' : ''}${counts[s] === 0 ? ' is-zero' : ''}`} style={{ ['--c' as string]: st.color }} onClick={() => setFilter(filter === s ? 'all' : s)} title={`${st.label}の人だけ表示`}>
                <StatusDot status={s} size={12} />
                {st.label} <b className="dm-num">{counts[s]}</b>
              </button>
            );
          })}
          <button
            type="button"
            className="dm-chip dm-fold-all"
            onClick={() => setAllFolded(!allCollapsed)}
            title={allCollapsed ? 'すべて開く' : 'すべてたたむ'}
            aria-label={allCollapsed ? 'すべて開く' : 'すべてたたむ'}
          >
            {allCollapsed ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
          </button>
        </div>
        )}

        {topNotices.length > 0 && (
          <ul className="dm-notices" aria-label="全体事項">
            {topNotices.map(n => (
              <li key={n.key} className="dm-notice" title={`全体事項：${n.text}${n.schedule && canOpenNotice ? '（押すと開いて直せます）' : ''}`} {...noticeOpenProps(n.schedule, n.text)}>
                {n.kind === 'event' ? <CalendarDays size={12} className="dm-notice-icon" aria-hidden /> : <Megaphone size={12} className="dm-notice-icon" aria-hidden />}
                <span className="dm-notice-text">{n.text}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="dm-list dm-board">
          <TimelineView
            embedded
            finishedFirst
            collapsible
            schedules={boardSchedules}
            emptyText={compact ? '残りの便はありません（終わった便は「今日」のタブで見られます）' : undefined}
            staff={boardStaff}
            nameOf={m => (m.id < 0 ? companyLabel(m.name) : getShortName(m.name))}
            staffFilter={m => shownIds.has(m.id)}
            collapsedIds={collapsedIds}
            onToggleCollapse={toggleFold}
            selectedStaffId={selected?.member?.id ?? null}
            onSelectStaff={id => {
              const p = personById.get(id);
              if (!p) return;
              // 選んでいる人をもう一度押したら、選択を外して全員の広さに戻す（2026-12-29 上田さん）
              if (p.key === selectedKey) unselect();
              else focus(p);
            }}
            renderBelowHeader={m => {
              const list = personNotices.get(`id:${m.id}`);
              // 移動のバッジは見出しの中（勤務の状態の丸とバーの間）に出す。下の行に出すと、たたんだときに下の枠に当たる
              if (!list?.length) return null;
              return (
                <div className="dm-below-head">
                {!!list?.length && (
                <ul className="dm-notices is-person" aria-label={`${getShortName(m.name)} さんの全体事項`}>
                  {list!.map(n => (
                    <li key={n.key} className="dm-notice" title={`全体事項：${n.title}${n.extra}${canOpenNotice ? '（押すと開いて直せます）' : ''}`} {...noticeOpenProps(n.schedule, `${n.title}${n.extra}`)}>
                      <Megaphone size={12} className="dm-notice-icon" aria-hidden />
                      <span className="dm-notice-text">{n.title}{n.extra}</span>
                    </li>
                  ))}
                </ul>
                )}
                </div>
              );
            }}
            renderHeaderExtra={m => {
              const p = personById.get(m.id);
              if (!p) return null;
              const st = STATUS[p.status];
              const left = Math.max(0, p.totalCount - p.doneCount);
              const eye = (
                <button
                  type="button"
                  className={`dm-eye${isHidden(p) ? ' is-off' : ''}`}
                  aria-pressed={!isHidden(p)}
                  title={isHidden(p) ? '地図に出す' : '地図から隠す'}
                  aria-label={`${p.name}を地図に出す`}
                  onClick={e => {
                    e.stopPropagation();
                    const next = new Set(hidden);
                    if (next.has(p.key)) next.delete(p.key);
                    else next.add(p.key);
                    updateHidden(next);
                  }}
                  onKeyDown={e => e.stopPropagation()}
                >
                  {isHidden(p) ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              );
              const progress = (
                <span
                  className="dm-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={p.totalCount}
                  aria-valuenow={p.doneCount}
                  title={`終わった（完了・NG） ${p.doneCount} / ${p.totalCount}件`}
                >
                  {p.segments.map((sg, i) => (
                    <span
                      key={i}
                      className={`dm-seg is-${sg.stage}`}
                      style={sg.tone != null ? ({ '--tone': `${Math.round(sg.tone * 100)}%` } as React.CSSProperties) : undefined}
                      title={`${sg.label}：${STAGE_LABEL[sg.stage]}`}
                    />
                  ))}
                </span>
              );
              const leftCount = (
                <span className={`dm-left${left === 0 ? ' is-zero' : ''}`} title={`残り ${left}件`}>
                  残り<b className="dm-num">{left}</b>
                </span>
              );
              // 委託は、勤務の状態・位置・移動の記録が無いので、進みと残りだけを出す
              if (p.consign)
                return (
                  <span className="dm-head-extra is-consign">
                    {progress}
                    {leftCount}
                    <span className="dm-consign-slot"><span className="dm-consign-chip">委託</span></span>
                    {eye}
                  </span>
                );
              const tr = transportByKey.get(p.key) ?? null;
              return (
                <span className="dm-head-extra" onMouseEnter={() => setHoverKey(p.key)} onMouseLeave={() => setHoverKey(null)}>
                  {/* 人 → 勤務の状態 → 乗り物 → バー の順に並べる（2026-12-22 上田さん「人、勤務状況、車両、バーの横並びがいいかと」） */}
                  <span className="dm-head-dot" title={st.label}>
                    <StatusDot status={p.status} />
                  </span>
                  {/* 乗り物の枠は幅を固定し、無い人も空の枠を取って全員のバーの始まりをそろえる */}
                  <span className="dm-head-mode">
                    {tr ? <TransportBadge transport={tr.label === '自家用車' ? { ...tr, label: '自家用' } : tr} /> : p.outsource && <span className="dm-consign-chip">委託</span>}
                  </span>
                  {progress}
                  {leftCount}
                  {/* 位置の最終更新（今日は「◯分」前まで出す。勤務中で 15 分より古ければ黄色） */}
                  <span
                    className={`dm-pos${isToday && p.pos && isPositionStale(p.status !== 'off' && p.status !== 'done', p.pos, nowMs) ? ' is-stale' : ''}`}
                    title={p.pos ? `${jstHm(p.pos.at)} の位置${isToday ? `（${formatElapsed(p.pos.at, nowMs)}前）` : ''}` : '位置の記録なし'}
                  >
                    {p.pos ? (
                      <>
                        <LocateFixed size={12} aria-hidden />
                        {isToday && <span className="dm-pos-ago dm-num">{formatAgoShort(p.pos.at, nowMs)}</span>}
                      </>
                    ) : (
                      <span className="dm-muted">—</span>
                    )}
                  </span>
                  {/* いまの遅れ（遅れているときだけ。無い人も幅を取って、列の位置をそろえる） */}
                  {(() => {
                    const d = delays.get(p.key) ?? null;
                    const late = d != null && d >= 1;
                    return (
                      <span className={`dm-delay dm-num is-${delayTone(d)}`} title={late ? `いまの遅れ ${formatDelay(d)}` : undefined}>
                        {late ? formatDelay(d) : ''}
                      </span>
                    );
                  })()}
                  {/* 注意（無い人も幅を取って、列の位置をそろえる） */}
                  <span className="dm-alert" title={alerts.get(p.key) ?? undefined}>
                    {alerts.has(p.key) && <TriangleAlert size={14} aria-label={alerts.get(p.key)} />}
                  </span>
                  {/* 地図に出す・出さない（見出しを押したときの「選ぶ」は動かさない） */}
                  {eye}
                </span>
              );
            }}
            onOpenEditModal={openFromBoard}
            currentUserRole={currentUserRole}
            currentStaffId={currentStaffId}
            onUpdateResult={onUpdateResult}
            onReorder={onReorder}
            feEvents={feEvents}
            viewDate={today}
            onViewDateChange={onDateChange}
          />
          {listed.length === 0 && <div className="dm-empty">該当する人はいません</div>}
        </div>
      </aside>

      <div className="dm-map-wrap">
        <div className="dm-map">
          <MapCanvas ref={mapRef} pins={pins} lines={mapLines} circles={typhoonCircles} overlay={rainOverlay} kind={settings.kind} onMapClick={dropOn ? dropByMap : undefined} onFallback={reason => {
            setMapNote(`${reason}。地理院地図で表示しています`);
            fittedRef.current = false;
            setMapGen(g => g + 1);
          }} />
        </div>
        {/* 地図の操作（左上）。右上は人のカードを出すので空けておく */}
        <div className="dm-tools" role="toolbar" aria-label="地図の操作">
          {compact ? (
            /* スマホ: 地図の上は「…」と追従・全員を表示だけ。地図の種類・拠点から近い FE・雨雲・名前で探す・一覧・状態の絞り込みは「…」の中（2026-12-22 上田さん「MAPはもっとシンプルに操作したい、ごちゃごちゃしてる」） */
            <span className="dm-tool-group" ref={kindMenuRef}>
              <button
                type="button"
                className="dm-tool"
                aria-expanded={kindMenuOpen}
                aria-haspopup="menu"
                onClick={() => setKindMenuOpen(o => !o)}
                title="地図の設定"
                aria-label="地図の設定"
              >
                <MoreHorizontal size={18} />
              </button>
              {/* 地図の枠（overflow と container）の中に置くと、iPhone の Safari では枠を基準に置かれて切れるので、
                  枠の外（.m-shell の直下）に、ほかの画面と同じ下から出るシートとして出す。
                  訪問先のピンと地図の種類は 1 行ずつにして、流さずに全部見えるようにする（2026-12-29 上田さん「MAPのピンのところとかいけない」） */}
              {kindMenuOpen && createPortal(
                <>
                  <div className="m-scrim" onClick={() => setKindMenuOpen(false)} />
                  <div className="m-sheet dm-more" role="dialog" aria-label="地図の設定">
                    <div className="m-grabber" />
                    <div className="m-sheet-body">
                      <div className="dm-tool-menu-h">訪問先のピン</div>
                      <div className="m-seg" role="group" aria-label="訪問先のピン" style={{ ['--n' as string]: PIN_FILTERS.length, ['--i' as string]: PIN_FILTERS.indexOf(pinFilter) }}>
                        <span className="m-seg-knob m-glass" aria-hidden />
                        {PIN_FILTERS.map(k => (
                          <button
                            key={k}
                            type="button"
                            className={pinFilter === k ? 'is-on' : ''}
                            aria-pressed={pinFilter === k}
                            onClick={() => {
                              setPinFilter(k);
                              setKindMenuOpen(false);
                            }}
                          >
                            {k !== 'all' && <MiniPin done={k === 'done'} />}{PIN_FILTER_LABEL[k]}
                          </button>
                        ))}
                      </div>
                      <div className="dm-tool-menu-h">地図の種類</div>
                      <div className="m-seg" role="group" aria-label="地図の種類" style={{ ['--n' as string]: MAP_KINDS.length, ['--i' as string]: MAP_KINDS.indexOf(settings.kind) }}>
                        <span className="m-seg-knob m-glass" aria-hidden />
                        {MAP_KINDS.map(k => (
                          <button
                            key={k}
                            type="button"
                            className={settings.kind === k ? 'is-on' : ''}
                            aria-pressed={settings.kind === k}
                            onClick={() => {
                              updateSettings({ kind: k });
                              setKindMenuOpen(false);
                            }}
                          >
                            {mapKindLabel(k, usingGoogle)}
                          </button>
                        ))}
                      </div>
                      <div className="dm-tool-menu-h">表示</div>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={placesOpen}
                        className="dm-tool-menu-item"
                        onClick={() => {
                          togglePlaces();
                          setKindMenuOpen(false);
                        }}
                      >
                        <span className="dm-tool-menu-label"><Pin size={16} aria-hidden />拠点から近い FE</span>
                        {placesOpen ? <Check size={16} aria-hidden /> : <span aria-hidden />}
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={settings.weather}
                        className="dm-tool-menu-item"
                        onClick={() => {
                          setRainAt(null);
                          updateSettings({ weather: !settings.weather });
                          setKindMenuOpen(false);
                        }}
                      >
                        <span className="dm-tool-menu-label"><CloudRain size={16} aria-hidden />雨雲・台風</span>
                        {settings.weather ? <Check size={16} aria-hidden /> : <span aria-hidden />}
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={consignOn}
                        className="dm-tool-menu-item"
                        onClick={() => {
                          toggleConsign();
                          setKindMenuOpen(false);
                        }}
                      >
                        <span className="dm-tool-menu-label"><Handshake size={16} aria-hidden />委託の予定<b className="dm-num">{consignCount}</b></span>
                        {consignOn ? <Check size={16} aria-hidden /> : <span aria-hidden />}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="dm-tool-menu-item"
                        onClick={() => {
                          setSearchOpen(true);
                          if (!settings.listOpen) updateSettings({ listOpen: true });
                          setKindMenuOpen(false);
                        }}
                      >
                        <span className="dm-tool-menu-label"><Search size={16} aria-hidden />名前・物件で探す</span>
                        <span aria-hidden />
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={!settings.listOpen}
                        className="dm-tool-menu-item"
                        onClick={() => {
                          updateSettings({ listOpen: !settings.listOpen });
                          setKindMenuOpen(false);
                        }}
                      >
                        <span className="dm-tool-menu-label"><PanelLeftClose size={16} aria-hidden />地図だけにする</span>
                        {!settings.listOpen ? <Check size={16} aria-hidden /> : <span aria-hidden />}
                      </button>
                      <div className="dm-tool-menu-h">出す人</div>
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={filter === 'all'}
                        className="dm-tool-menu-item"
                        onClick={() => {
                          setFilter('all');
                          setKindMenuOpen(false);
                        }}
                      >
                        <span className="dm-tool-menu-label">すべて<b className="dm-num">{people.length}</b></span>
                        {filter === 'all' ? <Check size={16} aria-hidden /> : <span aria-hidden />}
                      </button>
                      {STATUS_ORDER.filter(st => counts[st] > 0 || filter === st).map(st => (
                        <button
                          key={st}
                          type="button"
                          role="menuitemradio"
                          aria-checked={filter === st}
                          className="dm-tool-menu-item"
                          onClick={() => {
                            setFilter(filter === st ? 'all' : st);
                            setKindMenuOpen(false);
                          }}
                        >
                          <span className="dm-tool-menu-label"><StatusDot status={st} size={10} />{STATUS[st].label}<b className="dm-num">{counts[st]}</b></span>
                          {filter === st ? <Check size={16} aria-hidden /> : <span aria-hidden />}
                        </button>
                      ))}
                    </div>
                  </div>
                </>,
                document.querySelector('.m-shell') ?? document.body,
              )}
            </span>
          ) : (
            <>
          <span className="dm-tool-group">
              <button
                type="button"
                className="dm-tool"
                onClick={() => updateSettings({ listOpen: !settings.listOpen })}
                title={settings.listOpen ? '一覧を閉じて地図を広げる' : '一覧を開く'}
                aria-label={settings.listOpen ? '一覧を閉じる' : '一覧を開く'}
              >
                {settings.listOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
              </button>
            </span>
            <span className="dm-tool-group" ref={kindMenuRef}>
              <button
                type="button"
                className="dm-tool"
                aria-expanded={kindMenuOpen}
                aria-haspopup="menu"
                onClick={() => setKindMenuOpen(o => !o)}
                title={`地図の種類（いま: ${mapKindLabel(settings.kind, usingGoogle)}）`}
                aria-label="地図の種類"
              >
                <Layers size={16} />
              </button>
              {kindMenuOpen && (
                <div className="dm-tool-menu" role="menu" aria-label="地図の種類">
                  {MAP_KINDS.map(k => (
                    <button
                      key={k}
                      type="button"
                      role="menuitemradio"
                      aria-checked={settings.kind === k}
                      className="dm-tool-menu-item"
                      onClick={() => {
                        updateSettings({ kind: k });
                        setKindMenuOpen(false);
                      }}
                    >
                      <span>{mapKindLabel(k, usingGoogle)}</span>
                      {settings.kind === k ? <Check size={16} aria-hidden /> : <span aria-hidden />}
                    </button>
                  ))}
                </div>
              )}
            </span>
            <span className="dm-tool-group">
              <button
                type="button"
                className="dm-tool"
                aria-pressed={placesOpen}
                onClick={togglePlaces}
                title={placesOpen ? '拠点から近い FE を閉じる' : '拠点から近い FE（拠点を選ぶと、勤務中の人を近い順に出す）'}
                aria-label="拠点から近い FE"
              >
                <Pin size={16} />
              </button>
              <button
                type="button"
                className="dm-tool"
                aria-pressed={settings.weather}
                onClick={() => {
                  setRainAt(null);
                  updateSettings({ weather: !settings.weather });
                }}
                title={settings.weather ? '気象防災情報を隠す' : '気象防災情報（雨雲 5時間前〜5時間後・台風。気象庁）'}
                aria-label="気象防災情報"
              >
                <CloudRain size={16} />
              </button>
            </span>
            </>
          )}
          <span className="dm-tool-group">
            <button
              type="button"
              className="dm-tool"
              aria-pressed={follow}
              disabled={today !== realToday}
              onClick={() => setFollow(f => !f)}
              title={today !== realToday ? '追従は今日の地図だけで使えます' : follow ? '追従を止める' : '追従する（位置が届くたびに、選んだ人／選んでいなければ一覧の全員が入るよう地図を動かす）'}
              aria-label="追従"
            >
              <Crosshair size={16} />
            </button>
            <button type="button" className="dm-tool" onClick={() => fitAll()} title="一覧に出ている全員（位置と訪問先）が入るように表示" aria-label="全員を表示">
              <Expand size={16} />
            </button>
          </span>
          {!compact && (
            <span className="dm-tool-group" role="group" aria-label="地図に出す訪問先のピン">
              {(['open', 'done'] as const).map(k => (
                <button
                  key={k}
                  type="button"
                  className="dm-tool dm-tool-pins"
                  aria-pressed={pinFilter === k}
                  aria-label={`${PIN_FILTER_LABEL[k]}のピンだけにする`}
                  onClick={() => setPinFilter(pinFilter === k ? 'all' : k)}
                  title={pinFilter === k ? 'すべてのピンに戻す' : `${PIN_FILTER_LABEL[k]}のピンだけにする`}
                >
                  <MiniPin done={k === 'done'} />
                  <span className="dm-tool-text">{PIN_FILTER_LABEL[k]}</span>
                </button>
              ))}
            </span>
          )}
          {!compact && (
            <span className="dm-tool-group">
              <button
                type="button"
                className="dm-tool dm-tool-pins"
                aria-pressed={consignOn}
                aria-label="委託の予定も出す"
                onClick={toggleConsign}
                title={consignOn ? '委託の予定を隠す' : `委託の予定も一覧と地図に出す（この日 ${consignCount}件）`}
              >
                <Handshake size={16} aria-hidden />
                <span className="dm-tool-text">委託</span>
              </button>
            </span>
          )}
          {!compact && (
            <span className="dm-tool-group">
              <button
                type="button"
                className="dm-tool dm-tool-drop"
                aria-pressed={dropOn}
                onClick={toggleDrop}
                title={dropOn ? 'ピンを消して閉じる' : '地図を押すか、号機・住所を入れてピンを立てると、近い人が出ます'}
              >
                <MapPinPlus size={16} aria-hidden />
                ピンを立てる
              </button>
            </span>
          )}
        </div>
        {dropOn && (
          <section className="dm-places dm-drop" aria-label="ピンから近い人">
            <div className="dm-places-head">
              <MapPinPlus size={16} aria-hidden />
              <span className="dm-places-title">ピンから近い人</span>
              <button type="button" className="dm-tool" onClick={toggleDrop} title="ピンを消して閉じる" aria-label="ピンを消して閉じる">
                <X size={16} />
              </button>
            </div>
            <form
              className="dm-drop-search"
              onSubmit={e => {
                e.preventDefault();
                void searchDrop();
              }}
            >
              <input
                type="text"
                value={dropText}
                onChange={e => setDropText(e.target.value)}
                placeholder="号機か住所を入れる"
                aria-label="号機か住所を入れてピンを立てる"
                autoComplete="off"
                autoFocus
              />
              <button type="submit" className="dm-tool" disabled={dropBusy || !dropText.trim()} title="ここにピンを立てる（Enter）" aria-label="ここにピンを立てる">
                {dropBusy ? <Spinner size={16} label="探しています" /> : <Search size={16} />}
              </button>
            </form>
            <div className="dm-drop-body">
              {dropFound ? (
                dropFound.message ? (
                  <div className="dm-place-empty" role="status">{dropFound.message}</div>
                ) : (
                  <>
                    <div className="dm-place-near-title">どこにピンを立てますか</div>
                    {dropFound.places.map(p => (
                      <button key={`${p.address}-${p.ll.lat}-${p.ll.lng}`} type="button" className="dm-drop-candidate" onClick={() => dropAt(p)}>
                        {p.address}
                      </button>
                    ))}
                    {dropFound.more > 0 && (
                      <div className="dm-place-empty">ほかに <span className="dm-num">{dropFound.more.toLocaleString()}</span> 件。区・市から入れると絞れます</div>
                    )}
                  </>
                )
              ) : !dropPin ? (
                <div className="dm-place-empty">地図を押しても、ピンが立ちます</div>
              ) : (
                <>
                  {dropPlace?.name && <div className="dm-drop-name">{dropPlace.name}</div>}
                  <div className="dm-drop-addr">{dropPlace ? dropPlace.address : dropAddr?.key === dropKey ? dropAddr.text ?? '住所が分からない場所です' : ' '}</div>
                  {insertBase && insertBase.stops.some(s => s.ll) && (
                    <div className="dm-insert">
                      <div className="dm-insert-head">
                        <span className="dm-insert-name">{insertBase.person.name}</span>
                        {inserted && inserted !== 'begun' && (
                          <span className="dm-insert-add" title="ピンに寄ると増える移動の見込み（直線距離から。余裕の 10 分を含む。ピンでの作業時間は含まない）">
                            移動 <span className="dm-num">+{inserted.addMove}</span>分
                          </span>
                        )}
                        {insertNo != null && (
                          <button type="button" className="dm-tool" onClick={() => setInsertAfter(null)} title="もとの順路に戻す" aria-label="もとの順路に戻す">
                            <X size={16} />
                          </button>
                        )}
                      </div>
                      {inserted === 'begun' ? (
                        <div className="dm-insert-note" role="status"><span className="dm-num">{insertNo}</span> より後の訪問がもう進んでいるので、ここには入れられません</div>
                      ) : inserted ? (
                        <ol className="dm-insert-steps">
                          <li><span className={`dm-insert-no dm-num is-${inserted.prev.item.stage}`} style={{ background: STAGE_COLOR[inserted.prev.item.stage] }}>{inserted.prev.no}</span><span className="dm-insert-place">{inserted.prev.item.schedule.property_name || inserted.prev.item.schedule.unit_number}</span></li>
                          <li className="is-leg">約<span className="dm-num">{inserted.toPin}</span>分</li>
                          <li><span className="dm-insert-no is-pin"><MapPinIcon size={12} aria-hidden /></span><span className="dm-insert-place">{dropPlace?.name || 'ピンの場所'}</span></li>
                          {inserted.next && <li className="is-leg">約<span className="dm-num">{inserted.fromPin}</span>分</li>}
                          {inserted.next && <li><span className={`dm-insert-no dm-num is-${inserted.next.item.stage}`} style={{ background: STAGE_COLOR[inserted.next.item.stage] }}>{inserted.next.no}</span><span className="dm-insert-place">{inserted.next.item.schedule.property_name || inserted.next.item.schedule.unit_number}</span></li>}
                        </ol>
                      ) : (
                        <div className="dm-insert-note">地図の番号を押すと、そのあとにピンへ寄る順路が出ます</div>
                      )}
                    </div>
                  )}
                  <div className="dm-place-near-title">近い順（直線距離）</div>
                  {dropNear.length === 0 && <div className="dm-place-empty">位置や行く先が分かる人がいません</div>}
                  {dropNear.map(({ person, m, ll, visit }) => {
                    const time = visit ? normalizeTargetTime(visit.target_time) : '';
                    return (
                      <button
                        key={person.key}
                        type="button"
                        className="dm-place-fe"
                        onClick={() => {
                          setSelectedKey(person.key);
                          mapRef.current?.fit([dropPin, ll], 15);
                        }}
                        title={`${STATUS[person.status].label}・この人を地図で選ぶ`}
                      >
                        <StatusDot status={person.status} size={8} />
                        <span className="dm-place-fe-name">{person.name}</span>
                        <span className="dm-place-fe-dist">{formatDistance(m)}</span>
                        <span className="dm-drop-from">
                          {visit ? <>これから {time && <span className="dm-num">{time} </span>}{visit.property_name || visit.unit_number}</> : <>今の位置（<span className="dm-num">{jstHm(person.pos?.at ?? '')}</span>）</>}
                        </span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          </section>
        )}
        {placesOpen && (
          <section className="dm-places" aria-label="拠点から近い FE">
            <div className="dm-places-head">
              <Pin size={16} aria-hidden />
              <span className="dm-places-title">拠点から近い FE</span>
              <button type="button" className="dm-tool" onClick={() => setPlacesOpen(false)} title="閉じる" aria-label="閉じる">
                <X size={16} />
              </button>
            </div>
            <ul className="dm-places-list">
              {BRANCH_OFFICES.map(b => {
                const active = b.id === officeId;
                const known = !!branchPos(b.id);
                return (
                  <li key={b.id} className={`dm-place${active ? ' is-active' : ''}`}>
                    <button type="button" className="dm-place-main" onClick={() => selectOffice(b.id)} disabled={!known} aria-pressed={active} title={known ? `${b.address}\n地図でこの拠点を見る` : '拠点の位置を調べています'}>
                      <Crosshair size={16} aria-hidden />
                      <span className="dm-place-name">{b.name}</span>
                    </button>
                    {active && (
                      <div className="dm-place-near">
                        <div className="dm-place-near-title">近い順（直線距離・勤務中の人）</div>
                        {officeNearest.length === 0 ? (
                          <div className="dm-place-empty">勤務中で位置が分かる人がいません</div>
                        ) : (
                          officeNearest.map(({ person, m }) => {
                            return (
                              <button key={person.key} type="button" className="dm-place-fe" onClick={() => focus(person)} title={`${STATUS[person.status].label}・この人を地図で選ぶ`}>
                                <StatusDot status={person.status} size={8} />
                                <span className="dm-place-fe-name">{person.name}</span>
                                <span className="dm-place-fe-dist">{formatDistance(m)}</span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {cardPerson?.consign && (
          <div className="dm-card">
            <div className="dm-card-head">
              <StaffAvatar name={cardPerson.name} size={36} />
              <span className="dm-card-name">{cardPerson.name}</span>
              <span className="dm-consign-chip">委託</span>
            </div>
            <dl className="dm-card-rows">
              <div>
                <dt>予定</dt>
                <dd>
                  <span className="dm-card-progress">
                    <span className="dm-card-bar"><i style={{ width: `${cardPerson.totalCount ? (cardPerson.doneCount / cardPerson.totalCount) * 100 : 0}%` }} /></span>
                    <span><b className="dm-num">{cardPerson.doneCount}/{cardPerson.totalCount}</b> 完了</span>
                  </span>
                </dd>
              </div>
            </dl>
          </div>
        )}
        {cardPerson && !cardPerson.consign && cardDay && (() => {
          const st = STATUS[cardPerson.status];
          const last = cardDay.lastEvent;
          const active = activeVisitsOf(cardDay.visits);
          const total = active.length;
          const done = active.filter(v => v.stage === 'done').length;
          const nextVisit = nextVisitOf(active);
          const addr = cardPosKey ? addrByPos[cardPosKey] : undefined;
          return (
            <div className="dm-card" style={{ ['--c' as string]: st.color }}>
              <div className="dm-card-head">
                <StaffAvatar member={cardPerson.member} name={cardPerson.name} size={36} />
                <span className="dm-card-name">{cardPerson.name}</span>
                <span className="dm-status">
                  <StatusDot status={cardPerson.status} size={12} />
                  {st.label}
                </span>
              </div>
              <dl className="dm-card-rows">
                <div>
                  <dt>最終更新</dt>
                  <dd>{last ? <span><b className="dm-num">{jstHm(last.occurred_at)}</b> {FE_EVENT_LABELS[last.kind]}</span> : <span className="dm-muted">まだ記録なし</span>}</dd>
                </div>
                <div>
                  <dt>予定</dt>
                  <dd>
                    <span className="dm-card-progress">
                      <span className="dm-card-bar"><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></span>
                      <span><b className="dm-num">{done}/{total}</b> 完了</span>
                    </span>
                  </dd>
                </div>
                {(() => {
                  const tr = transportByKey.get(cardPerson.key);
                  if (!tr) return null;
                  return (
                    <div className="is-transport">
                      <dt>移動</dt>
                      <dd className="dm-card-transport">
                        <TransportBadge transport={tr} />
                        {!tr.manual && !tr.fixed && tr.kind !== 'train' && <span className="dm-muted">{tr.title}</span>}
                      </dd>
                    </div>
                  );
                })()}
                <div>
                  <dt>次の訪問</dt>
                  <dd>
                    {nextVisit ? (
                      <>
                        <span className="dm-num">{normalizeTargetTime(nextVisit.schedule.target_time) || '時間指定なし'} {nextVisit.schedule.unit_number}</span>
                        <span className="dm-card-prop">{nextVisit.schedule.property_name}</span>
                      </>
                    ) : (
                      <span className="dm-muted">なし</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>現在地</dt>
                  <dd>
                    {cardPerson.pos ? (
                      <>
                        <span>{addr ? addr : addr === null ? '住所を出せませんでした' : '住所を調べています'}</span>
                        <span className="dm-muted dm-num">{jstHm(cardPerson.pos.at)} の位置{isToday ? `（${formatElapsed(cardPerson.pos.at, nowMs)}前）` : ''}</span>
                      </>
                    ) : (
                      <span className="dm-muted">位置の記録なし</span>
                    )}
                  </dd>
                </div>
                {delays.has(cardPerson.key) && (
                  <div>
                    <dt>遅れ</dt>
                    <dd>
                      <span className={`dm-card-delay dm-num is-${delayTone(delays.get(cardPerson.key) ?? null)}`}>{formatDelay(delays.get(cardPerson.key) ?? null)}</span>
                    </dd>
                  </div>
                )}
                {alerts.has(cardPerson.key) && (
                  <div className="dm-card-alert">
                    <dt>注意</dt>
                    <dd>
                      <span>
                        <TriangleAlert size={12} aria-hidden /> {alerts.get(cardPerson.key)}
                      </span>
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          );
        })()}
        {(mapNote || settings.weather) && (
          <div className="dm-map-bl">
            {mapNote && <div className="dm-map-note">{mapNote}</div>}
            {settings.weather && (
              <DmWeatherPanel weather={weather} frame={rainFrame} onChangeAt={at => setRainAt(at === weather.now ? null : at)} onFocusTyphoon={focusTyphoon} />
            )}
          </div>
        )}
        {geoProgress && geoProgress.done < geoProgress.total && (
          <div className="dm-map-badge">
            <Clock size={12} />
            訪問先の位置を調べています <span className="dm-num">{geoProgress.done}/{geoProgress.total}</span>
          </div>
        )}
      </div>
    </div>
  );
};
