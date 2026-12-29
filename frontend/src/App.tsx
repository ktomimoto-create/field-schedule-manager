import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import type { Schedule, Staff, WorkType, UserRole, Branch } from './types';
import { GridView } from './components/GridView';
import { CalendarView } from './components/CalendarView';
import { FeActionView } from './components/FeActionView';
import { DynamicsMapView } from './components/DynamicsMapView';
import { AlcoholView } from './components/AlcoholView';
import { MobileShell } from './components/mobile/MobileShell';
import { AreaFocus } from './components/shared/AreaFocus';
import { TokyoIcon, OsakaIcon } from './components/BranchIcons';
import { loadSandboxDay, sandboxImportEnabled } from './utils/sandboxImport';
import { feEventsApi, listFeEvents, listLatestPositions, subscribeSandboxFeEvents, jstDate, FE_EVENT_LABELS, type FeEvent, type FePosition } from './utils/feEvents';
import { createFeEventsReader } from './utils/feEventsReader';
import type { StatusHistoryItem } from './components/ProgressMenu';
import type { Progress } from './utils/scheduleDisplay';
import { MasterManagementView } from './components/MasterManagementView';
import { AnalyticsView } from './components/AnalyticsView';
import { ScheduleModal } from './components/ScheduleModal';
import { LrtDetailModal } from './components/LrtDetailModal';
import { PasteImportModal } from './components/PasteImportModal';
import { HelpGuideModal } from './components/HelpGuideModal';
import { WhatsNewModal } from './components/shared/WhatsNewModal';
import { RELEASE_SEEN_KEY, hasUnseenRelease, latestReleaseId } from './data/releaseNotes';
import { CalendarDays, ListChecks, RefreshCw, AlertCircle, Settings, Sun, Moon, BarChart3, HelpCircle, ZoomIn, ZoomOut, Smartphone, LayoutList, Table2, Grid3x3, MapPinned, Wine, Download, FlaskConical, Check, Megaphone, Lock, Sparkles } from 'lucide-react';
import { HeaderMoreMenu, type HeaderMoreItem } from './components/shared/HeaderMoreMenu';
import { ViewTabs, type ViewTabItem } from './components/shared/ViewTabs';
import { useViewport } from './hooks/useViewport';
import { supabase } from './supabaseClient';
import { resolveAddress } from './utils/addressResolver';
import { getShortName, findStaffByName, canManageSchedules, canViewSchedules, roleLabel, normalizeRole, BRANCH_NAMES, resolveScheduleBranch, resolveStaffBranch, isLrtSchedule } from './types';
import { makeProfileMatcher, opensInOsaka, staffBranchFromProfiles, type ProfileCard } from './utils/staffBranch';
import { todayJst } from './utils/timeline/dates';
import { fieldWorkTypeNames } from './utils/workTypeOptions';
import { applyLrtOrders, fetchLrtSchedules, LrtLoadError, lrtFetchRange, saveLrtOrders, syncLrtDoneTimes, toLrtOrders, toLrtSchedules, type LrtExternalSchedule } from './utils/lrtSchedules';
import './App.css';
import { Spinner, SpinnerBlock } from './components/shared/Spinner';
import { fetchAllRows } from './utils/fetchAllRows';
import { SCHEDULE_SELECT, createScheduleSync, toSchedule, type ScheduleRow } from './utils/scheduleSync';
import { readScheduleVersions, readSchedulesByIds } from './utils/scheduleSyncApi';
import { keepIfSame } from './utils/keepIfSame';
import { requireSession } from './utils/requireSession';
import { loadStaffDirectory } from './utils/staffDirectory';
import { fillPrefectureFromArea } from './utils/fillPrefecture';
import { isPendingTransfer, markCancelledCoWorkerChildren, revertFromCancelFields } from './utils/result';
import { fetchAddressesByUnit } from './utils/geocode';
import { AskPanel } from './components/ask/AskPanel';
import { DayScreen } from './components/day/DayScreen';
import { MonthView } from './components/month/MonthView';
import { NotificationToast } from './components/shared/NotificationToast';
import { useConfirm } from './components/shared/useConfirm';
import { PushCard } from './components/mobile/PushCard';
import { usePush } from './hooks/usePush';
import { pushSendBack, stopPush } from './utils/push';
import { WaypointLogo } from './components/shared/WaypointLogo';
import { withTimeout } from './utils/withTimeout';
import { DayCloseMonth } from './components/month/DayCloseMonth';
import { LrtErrorBar } from './components/shared/LrtErrorBar';
import { DayCloseReminderBar } from './components/shared/DayCloseReminderBar';
import { useDayCloseOverdue } from './hooks/useDayCloseOverdue';
import { NewVersionBar } from './components/shared/NewVersionBar';
import { useNewVersion } from './hooks/useNewVersion';
import type { ProgressNotice } from './utils/timeline/notification';
import { hasSendBackColumns, sendBackFixedPatch, sendBackPatch } from './utils/sendBack';
import { closeDay, reopenDay, listDayCloses, scheduleDayClose, findDayClose, DAY_CLOSED_MESSAGE, DAY_CLOSED_MESSAGE_ADMIN, type DayClose } from './utils/dayClose';
import { notesWithBranch } from './utils/branchNotes';
import { NotificationBadge } from './components/shared/NotificationBadge';
import { OnlinePeople } from './components/shared/OnlinePeople';
import { groupOnline } from './utils/onlinePeople';
import { presenceByEmail } from './utils/presenceState';
import { usePresenceState } from './hooks/usePresenceState';
import { useOnlinePresence } from './hooks/useOnlinePresence';
import { useRealtimeNotifications } from './hooks/useRealtimeNotifications';
import { resetIdleClock, useIdleLogout } from './hooks/useIdleLogout';
import { microsoftLoginParams } from './sessionGate/loginPrompt';
import { staleLockIds, type EditLock } from './utils/editLocks';
import { useLastSeenHeartbeat } from './hooks/useLastSeenHeartbeat';
import './styles/timeline.css';
import './styles/icon-text-align.css';
import './styles/ios-top.css';



// 上のアイコン: action=行動予定 / month=月間予定 / map=動態マップ（＋ fe=FE画面）
type AppTab = 'action' | 'month' | 'map' | 'fe' | 'alcohol' | 'master_management' | 'analytics';
// 行動予定・月間予定の中の表示は、アイコンの下のタブで切り替える
// gantt=DayScreen（PC はガント・携帯はカード）、card / timeline / table=予定表（GridView）
type DayViewKey = 'gantt' | 'card' | 'table';
// calendar / heatmap=MonthView、card / table=月間予定表（CalendarView）
// 月のマス目（'card'）は 2026-12-22 にタブから外した（上田さん「表、カレンダー、ヒートマップ、完了確定と置いて」）
type MonthViewKey = 'table' | 'calendar' | 'heatmap' | 'closes';

// 予定完了確定で止めたときの知らせを続けて出さないための時刻（画面の描き直しと関係ないのでモジュールに置く）
const dayCloseDeny = { lastAt: 0 };

const LOAD_ERROR = 'データの取得に失敗しました。Supabaseの接続設定を確認してください。';
// 予定の取りこぼしが無いかの照らし合わせと、名簿の読み直しの間隔
const CATCH_UP_MS = 10 * 60_000;

const readStored = <K extends string>(key: string, allowed: readonly K[], fallback: K): K => {
  try {
    const v = localStorage.getItem(key);
    if (v && (allowed as readonly string[]).includes(v)) return v as K;
  } catch { /* 保存できない環境では既定 */ }
  return fallback;
};

function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('action');
  // FE 画面の「予定の詳細」から表を開いたとき（最初は自分の予定だけにする）。ほかの画面へ移ったら戻す
  const [openedFromFe, setOpenedFromFe] = useState(false);
  useEffect(() => {
    if (activeTab !== 'action') setOpenedFromFe(false);
  }, [activeTab]);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('theme') as 'light' | 'dark') || 'light';
  });

  // 拠点区分（東京: 東日本 / 大阪: 西日本）の状態管理
  const [currentBranch, setCurrentBranch] = useState<Branch>(() => {
    const saved = localStorage.getItem('field_app_current_branch');
    if (saved === 'tokyo' || saved === 'osaka') return saved;
    return 'tokyo';
  });

  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);

  // LRT（工事進行管理）から読み込んだ予定（表示専用。DB・お試しモードの保存には混ぜない）
  const [lrtRaw, setLrtRaw] = useState<LrtExternalSchedule[]>([]);
  // LRT の完了時刻（key → ISO）。sql/lrt_done_times.sql
  const [lrtDoneTimes, setLrtDoneTimes] = useState<Record<string, string>>({});
  // LRT の予定を読めなかった理由（status: HTTP の番号。通信できなかったときは null）
  const [lrtError, setLrtError] = useState<{ status: number | null; message: string } | null>(null);
  const lrtSchedules = useMemo(() => toLrtSchedules(lrtRaw, staff, lrtDoneTimes), [lrtRaw, staff, lrtDoneTimes]);

  // 選択拠点に応じたスケジュールおよびスタッフの抽出（東京と大阪の完全分離）
  // 県別が空の予定は、号機の物件マスタの住所 → エリアの順に県別を入れて表示する（DB は書き換えない）
  const [prefByUnit, setPrefByUnit] = useState<Record<string, string>>({});
  const prefLookedUpUnits = useRef<Set<string>>(new Set());
  useEffect(() => {
    const namesByUnit: Record<string, string> = {};
    for (const s of schedules) {
      const unit = (s.unit_number || '').trim();
      if (!unit || (s.prefecture || '').trim() || prefLookedUpUnits.current.has(unit)) continue;
      namesByUnit[unit] = s.property_name || '';
    }
    const units = Object.keys(namesByUnit);
    if (units.length === 0) return;
    units.forEach(u => prefLookedUpUnits.current.add(u));
    fetchAddressesByUnit(units, namesByUnit)
      .then(addresses => {
        const found: Record<string, string> = {};
        for (const [unit, address] of Object.entries(addresses)) {
          const { prefecture } = resolveAddress(address);
          if (prefecture) found[unit] = prefecture;
        }
        if (Object.keys(found).length > 0) setPrefByUnit(prev => ({ ...prev, ...found }));
      })
      .catch(() => units.forEach(u => prefLookedUpUnits.current.delete(u)));
  }, [schedules]);
  // 表示用: 都道府県を補い、親がキャンセルの同行者の子予定はキャンセル扱いにする（その人の行動予定・ガントに出さない）
  const displaySchedules = useMemo(
    () => markCancelledCoWorkerChildren(fillPrefectureFromArea(schedules, prefByUnit)),
    [schedules, prefByUnit],
  );

  const branchSchedules = useMemo(() => {
    return displaySchedules.filter(s => resolveScheduleBranch(s) === currentBranch);
  }, [displaySchedules, currentBranch]);

  // LRT の予定も入れた一覧（表示する画面だけに渡す。保存・取り込み・分析には混ぜない）
  const schedulesWithLrt = useMemo(() => [...displaySchedules, ...lrtSchedules], [displaySchedules, lrtSchedules]);
  const branchSchedulesWithLrt = useMemo(() => {
    return schedulesWithLrt.filter(s => resolveScheduleBranch(s) === currentBranch);
  }, [schedulesWithLrt, currentBranch]);

  const branchStaff = useMemo(() => {
    // 閲覧者は予定の担当にならないので、予定表の担当者の一覧（フリーの行・候補）には入れない
    return staff.filter(st => resolveStaffBranch(st) === currentBranch && normalizeRole(st.role) !== 'viewer');
  }, [staff, currentBranch]);

  const transferredSchedules = useMemo(() => branchSchedulesWithLrt.filter(s => s.is_transferred === 1), [branchSchedulesWithLrt]);

  const handleSwitchBranch = (branch: Branch) => {
    setCurrentBranch(branch);
    localStorage.setItem('field_app_current_branch', branch);
  };

  // ログインユーザーのアバター表示用: talkscript-flow profiles のメール→avatar_url 対応表
  // （Azure ログインの user_metadata には写真URLが入らず、staff 未登録の管理側ユーザーもいるため）
  const [profileAvatarByEmail, setProfileAvatarByEmail] = useState<Record<string, string>>({});
  // エンジ名簿の全員（予定表のメンバーにいない人の顔・情報カードに使う）
  const [profileCards, setProfileCards] = useState<ProfileCard[]>([]);
  const [workTypes, setWorkTypes] = useState<WorkType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // お試しモード（サンドボックス）状態管理: 他者の操作が干渉せず本番DBに影響しないローカル環境
  const [isSandboxMode, setIsSandboxMode] = useState<boolean>(() => {
    return localStorage.getItem('field_app_sandbox_mode') === 'true';
  });

  // FE のボタン記録（出発・到着・作業完了など）。直近 8 日分を持ち、本番は 20 秒ごとに取り直す（FE動態と同じ間隔）
  const [feEvents, setFeEvents] = useState<FeEvent[]>([]);
  const [feUnavailable, setFeUnavailable] = useState(false);
  const [fePositions, setFePositions] = useState<FePosition[]>([]);

  // 見ている日（予定表・当日行動予定表・動態マップで共通。画面を切り替えても同じ日を見続ける）。
  // 同じタブの中だけ覚える（日付が変わった翌日に開き直したら今日に戻す）
  const [viewDate, setViewDate] = useState<string>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('field_app_view_date') || 'null') as { date: string; savedOn: string } | null;
      if (saved && saved.savedOn === jstDate()) return saved.date;
    } catch { /* noop */ }
    return jstDate();
  });
  useEffect(() => {
    try { sessionStorage.setItem('field_app_view_date', JSON.stringify({ date: viewDate, savedOn: jstDate() })); } catch { /* noop */ }
  }, [viewDate]);
  const [feReader] = useState(() => createFeEventsReader(feEventsApi));
  const refreshFeEvents = useCallback(async () => {
    const to = jstDate(new Date(Date.now() + 86400_000));
    const from = jstDate(new Date(Date.now() - 7 * 86400_000));
    if (isSandboxMode) {
      const { events, unavailable } = await listFeEvents(from, to, true);
      setFeEvents(events);
      setFeUnavailable(unavailable);
      setFePositions(await listLatestPositions(true));
      return;
    }
    // 本番は変わったときだけ読む（utils/feEventsReader.ts）。変わっていなければ同じ物が返り、描き直しも起きない
    const snap = await feReader.refresh(from, jstDate(), to);
    setFeEvents(snap.events);
    setFeUnavailable(snap.unavailable);
    setFePositions(snap.positions);
  }, [isSandboxMode, feReader]);
  const [user, setUser] = useState<any>(null);
  // 購読などの目印は id にする。user は、画面に戻るたびの知らせ（SIGNED_IN）で中身が同じでも新しい物になる
  const userId: string | undefined = user?.id;
  useEffect(() => {
    if (!userId) return;
    const first = setTimeout(() => void refreshFeEvents(), 0);
    if (isSandboxMode) {
      const unsubscribe = subscribeSandboxFeEvents(() => void refreshFeEvents());
      return () => {
        clearTimeout(first);
        unsubscribe();
      };
    }
    // 見えていないタブでは読まない。戻ってきたらすぐ読む
    const poll = () => { if (!document.hidden) void refreshFeEvents(); };
    const t = setInterval(poll, 20_000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [refreshFeEvents, isSandboxMode, userId]);

  // 同期保存（コピペ等）時の採番競合防止用の一時プール (キー: "YYYY-MM-DD", 値: 使用済みコースのSet)
  const tempUsedCoursesRef = useRef<Record<string, Set<number>>>({});

  // 予定は変わった分だけ読んで差し替える（utils/scheduleSync.ts）。全件を読むのは開いたときと「データを更新」のとき
  const reloadAllRef = useRef<() => void>(() => undefined);
  const [scheduleSync] = useState(() => createScheduleSync({
    readByIds: readSchedulesByIds,
    readVersions: readScheduleVersions,
    update: (updater, rows) => {
      setSchedules(updater);
      // 一覧に載ったコース番号は、一時プールから外す
      for (const r of rows) tempUsedCoursesRef.current[r.date]?.delete(Number(r.course));
    },
    reloadAll: () => reloadAllRef.current(),
  }));

  // お試しモードの開始 / 終了
  const handleToggleSandboxMode = async (enable: boolean) => {
    if (enable) {
      // 現在の予定データをクローンしてお試し用ストレージへ保存
      const clone = JSON.parse(JSON.stringify(schedules));
      localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(clone));
      localStorage.setItem('field_app_sandbox_mode', 'true');
      setIsSandboxMode(true);
    } else {
      const confirmExit = window.confirm(
        "「お試しモード」を終了して本番モードに戻ります。\n\n※お試しモード中に行った追加・変更・削除等の操作は本番データベースには反映されません。\nよろしいですか？"
      );
      if (!confirmExit) return;
      localStorage.removeItem('field_app_sandbox_mode');
      setIsSandboxMode(false);
      // この時点の isSandboxMode はまだ true なので、本番を読むことを明示する
      await fetchData(false, false);
    }
  };

  // お試しデータのリセット（最新本番データで再同期）
  // 開発用: お試しモードに、見ている日の行動予定表（スプレッドシートの実データ）を読み込む
  const handleLoadSandboxDay = async () => {
    const rows = await loadSandboxDay(viewDate, staff);
    if (!rows) {
      alert(`${viewDate} の行動予定表のデータがありません。
frontend/public/_sandbox/${viewDate}.json を置いてください。`);
      return;
    }
    setSchedules(prev => {
      const next = [...prev.filter(s => !(s.date === viewDate && s.is_transferred === 1)), ...rows];
      localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(next));
      return next;
    });
  };

  // 開発用: お試しモードで、見ている日の予定表が空なら、行動予定表のデータ（あれば）を自動で読み込む（日ごとに 1 回）
  const autoLoadedDaysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!sandboxImportEnabled || !isSandboxMode || staff.length === 0 || loading) return;
    if (autoLoadedDaysRef.current.has(viewDate)) return;
    if (schedules.some(s => s.date === viewDate && s.is_transferred === 1)) return;
    autoLoadedDaysRef.current.add(viewDate);
    void loadSandboxDay(viewDate, staff).then(rows => {
      if (!rows) return;
      setSchedules(prev => {
        const next = [...prev.filter(s => !(s.date === viewDate && s.is_transferred === 1)), ...rows];
        localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(next));
        return next;
      });
    });
  }, [isSandboxMode, viewDate, staff, schedules, loading]);

  const handleResetSandboxData = async () => {
    const confirmReset = window.confirm(
      "現在のお試しデータを破棄し、最新の本番データ状態でリセットしますか？\n（本番データには一切影響しません）"
    );
    if (!confirmReset) return;

    try {
      setLoading(true);
      const { data: latestSchedules, error: schedError } = await fetchAllRows((from, to) =>
        supabase.from('schedules').select('*').order('id').range(from, to)
      );
      if (schedError) throw schedError;
      const mapped: Schedule[] = (latestSchedules || []).map((s: any) => ({
        ...s,
        id: Number(s.id),
        staff_id: s.staff_id ? Number(s.staff_id) : null
      }));
      setSchedules(mapped);
      localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(mapped));
      alert("お試しデータを最新の本番データでリセットしました。");
    } catch (err: any) {
      alert("リセットに失敗しました: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  // コピペインポートからのサンドボックスデータ反映
  const handleSandboxImport = (imported: Schedule[]) => {
    setSchedules(imported);
    localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(imported));
  };


  useEffect(() => {
    if (theme === 'dark') {
      document.body.classList.add('dark-theme');
    } else {
      document.body.classList.remove('dark-theme');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  // ログアウト・ログインし直したら、FE 画面から開いた印は戻す（次の人の表が「自分の予定だけ」で始まらないように）
  useEffect(() => {
    setOpenedFromFe(false);
  }, [user?.id]);
  const [showUserMenu, setShowUserMenu] = useState(false);
  // 2 時間操作が無くてログアウトしたとき、ログイン画面でそう知らせる
  const [idleLoggedOut, setIdleLoggedOut] = useState(false);
  // アカウントのメニューは、外を押すか Esc で閉じる
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const lastViewerDenyRef = useRef(0);
  useEffect(() => {
    if (!showUserMenu) return;
    const onDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setShowUserMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowUserMenu(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showUserMenu]);
  const [currentUserRole, setCurrentUserRole] = useState<UserRole>('staff');
  // ロールを決めたログイン（user.id）。決まるまでは null
  const [roleReadyFor, setRoleReadyFor] = useState<string | null>(null);

  // 予定完了確定（sql/day_close.sql）。確定した日・拠点の予定は、確定を取り消すまで誰も変更できない（管理者も同じ。DB のトリガーでも止める）。
  // 表がまだ無い（SQL を流す前）あいだは unavailable で、確定のボタンを出さない
  const [dayCloses, setDayCloses] = useState<DayClose[]>([]);
  const [dayCloseUnavailable, setDayCloseUnavailable] = useState(true);
  const refreshDayCloses = useCallback(async () => {
    const from = jstDate(new Date(Date.now() - 400 * 86400_000));
    const { closes, unavailable } = await listDayCloses(from, isSandboxMode);
    setDayCloses(closes);
    setDayCloseUnavailable(unavailable);
  }, [isSandboxMode]);
  useEffect(() => {
    if (!userId) return;
    const first = setTimeout(() => void refreshDayCloses(), 0);
    if (isSandboxMode) return () => clearTimeout(first);
    const channel = supabase
      .channel('day-closes-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fsm_day_closes' }, () => void refreshDayCloses())
      .subscribe();
    const t = setInterval(() => void refreshDayCloses(), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      supabase.removeChannel(channel);
    };
  }, [refreshDayCloses, isSandboxMode, userId]);
  // 確定した日・拠点の予定を変えようとしたら止める。管理者も、確定を取り消してからでないと変えられない
  // （知らせは 3 秒に 1 回まで。時刻はモジュールの変数に持つ）
  const blockedByDayClose = (...items: (Pick<Schedule, 'date' | 'branch' | 'notes'> | null | undefined)[]): boolean => {
    if (!items.some(s => scheduleDayClose(dayCloses, s))) return false;
    const now = Date.now();
    if (now - dayCloseDeny.lastAt > 3000) {
      dayCloseDeny.lastAt = now;
      alert(canManageSchedules(currentUserRole) ? DAY_CLOSED_MESSAGE_ADMIN : DAY_CLOSED_MESSAGE);
    }
    return true;
  };
  const [isHelpGuideOpen, setIsHelpGuideOpen] = useState(false);
  // 「AIに頼む」の窓と、そこで作りかけの予定（予定表に「ここに入る」と出す）
  const [askOpen, setAskOpen] = useState(false);
  const [askGhost, setAskGhost] = useState<Schedule | null>(null);
  // 更新のお知らせ。見たいちばん新しい id をこの端末に残し、それより新しいお知らせがあれば顔写真とメニューに印を付ける
  const [releaseSeenId, setReleaseSeenId] = useState<string | null>(() => localStorage.getItem(RELEASE_SEEN_KEY));
  const [whatsNew, setWhatsNew] = useState<{ seenBefore: string | null } | null>(null);
  const releaseUnseen = hasUnseenRelease(releaseSeenId);
  const openWhatsNew = () => {
    // 「新着」の印は、開く前に見ていた id で決める（開いた時点で既読にする）
    setWhatsNew({ seenBefore: releaseSeenId });
    const latest = latestReleaseId();
    if (latest) {
      localStorage.setItem(RELEASE_SEEN_KEY, latest);
      setReleaseSeenId(latest);
    }
  };

  // グローバルショートカットキー: 「?」キーで操作ガイド・ヘルプを開閉
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // 入力フォームにフォーカス中はスキップ
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setIsHelpGuideOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);
  const [currentStaffId, setCurrentStaffId] = useState<number | null>(null);


  // 行動予定タブの日付と、ヒートマップから飛んできたときの担当
  const { isMobile } = useViewport();
  const [confirmApp, confirmAppElement] = useConfirm();
  // 差し戻しのスマホの通知。デモログインとお試しモードでは使わない（本番の宛先に登録・送信しない）
  const isDemoUser = typeof user?.id === 'string' && user.id.startsWith('demo-');
  const push = usePush(isMobile && user && !isDemoUser && !isSandboxMode ? (user.email || '').toLowerCase().trim() : '');
  // スマホの画面（MobileShell）は黒が基本なので、予定の追加・日付の選択などの PC と共通の画面もダーク表示にする
  useEffect(() => {
    if (isMobile) document.body.classList.add('dark-theme');
    else if (theme !== 'dark') document.body.classList.remove('dark-theme');
  }, [isMobile, theme]);
  const [dayView, setDayView] = useState<DayViewKey>(() => {
    // 「時間軸」はタブから「カード」の中の切り替えへ移した。前に時間軸を開いていた人は、カードを時間軸で開く
    try {
      if (localStorage.getItem('field_app_day_view') === 'timeline') {
        localStorage.setItem('field_app_card_time_axis', '1');
        return 'card';
      }
    } catch { /* 保存できない環境では既定 */ }
    return readStored('field_app_day_view', ['gantt', 'card', 'table'] as const, 'gantt');
  });
  const [monthView, setMonthView] = useState<MonthViewKey>(() => readStored('field_app_month_view', ['table', 'calendar', 'heatmap', 'closes'] as const, 'table'));
  useEffect(() => {
    try { localStorage.setItem('field_app_day_view', dayView); } catch { /* noop */ }
  }, [dayView]);
  useEffect(() => {
    try { localStorage.setItem('field_app_month_view', monthView); } catch { /* noop */ }
  }, [monthView]);
  const [dayFocusStaffId, setDayFocusStaffId] = useState<number | null>(null);

  // ユーザーとスタッフマスタの突合でロール・IDを自動決定
  useEffect(() => {
    // ロールを決めたログインを覚える（決まる前の既定 'staff' で、スマホの作業者向けの開き方をしないように）
    const applyRole = (role: UserRole) => { setCurrentUserRole(role); setRoleReadyFor(user?.id ?? null); };
    if (user && staff.length > 0) {
      if (user.id === 'demo-admin-id') {
        applyRole('developer');
        setCurrentStaffId(8); // 佐藤さん (管理者)
        return;
      }
      if (user.id === 'demo-manager-id') {
        applyRole('manager');
        setCurrentStaffId(null); // 配車担当（スタッフ行なし）
        return;
      }
      if (user.id === 'demo-user-id') {
        applyRole('staff');
        setCurrentStaffId(4); // 神崎さん (一般ユーザー)
        return;
      }

      const loginEmail = (user.email || '').toLowerCase().trim();

      // 開発者ホワイトリスト（マスタ突合例外時やキャッシュ遅延時の多層防護ガード）
      const developerEmails = [
        'k_tomimoto@fts.co.jp',
        'k_ueda@fts.co.jp',
        'h_kurokawa@fts.co.jp'
      ];
      if (developerEmails.includes(loginEmail)) {
        applyRole('developer');
        const matched = staff.find(s => s.email && s.email.toLowerCase().trim() === loginEmail);
        setCurrentStaffId(matched ? matched.id : null);

        // 名簿の拠点が西の人（黒川様など）は、東京・大阪を選んだことがなければ大阪で開く
        if (opensInOsaka(matched, loginEmail) && !localStorage.getItem('field_app_current_branch')) {
          setCurrentBranch('osaka');
          localStorage.setItem('field_app_current_branch', 'osaka');
        }
        return;
      }

      const matched = staff.find(s => s.email && s.email.toLowerCase().trim() === loginEmail);
      if (matched) {
        applyRole(normalizeRole(matched.role));
        // 閲覧者は自分の予定を持たない（自分の予定として結果を変えられないようにする）
        setCurrentStaffId(normalizeRole(matched.role) === 'viewer' ? null : matched.id);
        // 作業者は自分の所属拠点に固定（東京／大阪は選べない）
        if (!canManageSchedules(normalizeRole(matched.role))) setCurrentBranch(resolveStaffBranch(matched));
        // 予定管理者も、名簿の拠点が西なら（大阪の事務の方・池尻様など）、東京・大阪を選んだことがなければ大阪で開く
        else if (opensInOsaka(matched, loginEmail) && !localStorage.getItem('field_app_current_branch')) {
          setCurrentBranch('osaka');
          localStorage.setItem('field_app_current_branch', 'osaka');
        }
      } else {
        applyRole('staff');
        setCurrentStaffId(null);
      }
    } else {
      setCurrentUserRole('staff');
      setCurrentStaffId(null);
    }
  }, [user, staff]);

  // スマホで入った現地対応者は、最初は FE画面（出発・到着・作業完了を押すカード）で開く。
  // 横に広い表から始めない。開いたあとに「行動予定（表）」へ切り替えるのは自由（ログインごとに 1 回だけ。2026-12-21 上田さん）
  const phoneLandingFor = useRef<string | null>(null);
  useEffect(() => {
    if (!roleReadyFor || phoneLandingFor.current === roleReadyFor) return;
    phoneLandingFor.current = roleReadyFor;
    if (isMobile && !canViewSchedules(currentUserRole)) setActiveTab('fe');
  }, [roleReadyFor, currentUserRole, isMobile]);
  // 月間予定は予定管理者・閲覧者ならスマホでも見られる（現地対応者はもともと見られない。2026-12-21 上田さん）

  useEffect(() => {
    // 現地対応者は「行動予定」と FE画面だけ（他のタブは出さない）
    if (!canViewSchedules(currentUserRole)) {
      if (activeTab !== 'action' && activeTab !== 'fe') setActiveTab('action');
      return;
    }
    // 閲覧者は FE画面（記録する画面）を使わない
    if (currentUserRole === 'viewer' && activeTab === 'fe') {
      setActiveTab('action');
      return;
    }
    if (currentUserRole !== 'developer' && activeTab === 'master_management') {
      setActiveTab('action');
      return;
    }
    // アルコールチェックは予定管理者・開発者だけ（個人の記録のため。閲覧者にも出さない）
    if (!canManageSchedules(currentUserRole) && activeTab === 'alcohol') {
      setActiveTab('action');
    }
  }, [currentUserRole, activeTab]);

  useEffect(() => {
    // 現在のセッションを取得
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setUser(session.user);
      }
    });

    // 認証状態の変化を購読
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setUser(session.user);
      } else {
        setUser(null);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // LRT の予定を読み込む（ログイン中だけ。5分ごとと「再読み込み」で読み直す）
  const [lrtReloadKey, setLrtReloadKey] = useState(0);
  const loadLrtSchedules = useCallback(() => setLrtReloadKey(k => k + 1), []);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const load = () => {
      const { from, to } = lrtFetchRange();
      fetchLrtSchedules(from, to)
        .then(items => {
          if (cancelled) return;
          setLrtRaw(items);
          setLrtError(null);
          // 完了時刻（SQL を流す前・失敗しても予定はそのまま出す）
          syncLrtDoneTimes(items, todayJst())
            .then(times => { if (!cancelled) setLrtDoneTimes(times); })
            .catch((e: unknown) => console.warn('[LRT 完了時刻]', e));
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          console.warn('[LRT]', e);
          setLrtError({
            status: e instanceof LrtLoadError ? e.status : null,
            message: e instanceof Error ? e.message : 'LRT の予定を読み込めませんでした',
          });
        });
    };
    load();
    const timer = window.setInterval(load, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user?.id, lrtReloadKey]);

  const handleLogin = async () => {
    const proceed = window.confirm(
      "Microsoftログインを開始します。\n\n※Supabase側でのAzure AD (Entra ID) 連携設定が完了していない場合、エラー画面へ遷移して元の画面が消えてしまう（リダイレクトされる）可能性があります。\n続行しますか？\n(手軽な動作確認には「デモログイン」をお使いください)"
    );
    if (!proceed) return;

    // ログインし直したら操作の時計を戻す（前回の古い時刻のまま、入った直後に出されないように）
    resetIdleClock();
    setIdleLoggedOut(false);
    try {
      // 社外では、ブラウザに Microsoft のログインが残っていても、本人確認をもう一度求める
      const queryParams = await microsoftLoginParams(() => supabase.rpc('auth_network_place' as never));
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'azure',
        options: {
          scopes: 'openid profile email offline_access',
          // ログイン後に今開いている場所へ戻す（ローカルの dev から本番の URL へ飛ばされないように）。
          // Supabase Auth の Redirect URLs に無い URL のときは、Supabase が Site URL（本番）へ戻す
          redirectTo: window.location.origin,
          queryParams,
        }
      });
      if (error) throw error;
    } catch (err: any) {
      alert('ログインに失敗しました: ' + err.message);
    }
  };

  const handleDemoAdminLogin = () => {
    resetIdleClock();
    setIdleLoggedOut(false);
    setUser({
      id: 'demo-admin-id',
      email: 'sato@example.com',
      user_metadata: {
        full_name: '佐藤（開発者デモ）',
        avatar_url: 'https://bvhfmwrjrrqrpqvlzkyd.supabase.co/storage/v1/object/public/avatars/000644_1771487704318.png'
      }
    });
  };

  const handleDemoManagerLogin = () => {
    resetIdleClock();
    setIdleLoggedOut(false);
    setUser({
      id: 'demo-manager-id',
      email: 'haishablock@example.com',
      user_metadata: {
        full_name: '配車担当（予定管理者デモ）'
      }
    });
  };

  const handleDemoUserLogin = () => {
    resetIdleClock();
    setIdleLoggedOut(false);
    setUser({
      id: 'demo-user-id',
      email: 'kanzaki@example.com',
      user_metadata: {
        full_name: '神崎（一般作業者デモ）',
        avatar_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=100&h=100&q=80'
      }
    });
  };

  const handleDemoOsakaLogin = () => {
    resetIdleClock();
    setIdleLoggedOut(false);
    setUser({
      id: 'demo-osaka-id',
      email: 'h_kurokawa@fts.co.jp',
      user_metadata: {
        full_name: '黒川（大阪支店・開発者デモ）',
        avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=100&h=100&q=80'
      }
    });
    setCurrentBranch('osaka');
    localStorage.setItem('field_app_current_branch', 'osaka');
  };

  // keepPush: 2 時間操作が無くて出たときは、通知は止めない（現地では画面を見ていない時間が長く、止めると差し戻しに気づけない）
  const logout = async (keepPush: boolean) => {
    try {
      if (user && (user.id === 'demo-user-id' || user.id === 'demo-admin-id' || user.id === 'demo-manager-id' || user.id === 'demo-osaka-id')) {
        setUser(null);
        setShowUserMenu(false);
        return;
      }
      // 自分で押したログアウトは、この端末への通知も止める（次に使う人に届かないように）。3 秒で切り上げる
      if (!keepPush) await withTimeout(stopPush(), 3_000, '通知の停止').catch(() => undefined);
      // この端末だけログアウトする。既定（global）だと、ほかの端末（スマホ・別の PC）のログインも
      // サーバー側で消え、そちらでは LRT の読み込みが 401 になる（2026-12-22）
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
      setUser(null);
      setShowUserMenu(false);
    } catch (err: any) {
      alert('ログアウトに失敗しました: ' + err.message);
    }
  };
  const handleLogout = () => logout(false);

  // 操作が無いまま 2 時間たったらログアウトする（PC・スマホとも）
  useIdleLogout(!!user, () => {
    setIdleLoggedOut(true);
    void logout(true);
  });

  // 監査ログ保存ヘルパー
  const saveAuditLog = async (scheduleId: number | null, action: string, propertyName: string, details: string) => {
    try {
      await supabase.from('audit_logs').insert([
        {
          schedule_id: scheduleId,
          action,
          property_name: propertyName,
          details,
          changed_by: user?.email || 'system'
        }
      ]);
    } catch (err) {
      console.error('Failed to save audit log:', err);
    }
  };

  const handleUpdateScheduleResult = async (
    scheduleId: number | string, 
    resultValue: string,
    startedAt?: string | null,
    completedAt?: string | null,
    reportNotes?: string | null,
    statusValue?: string,
    notesValue?: string
  ) => {
    if (blockedByDayClose(schedules.find(s => String(s.id) === String(scheduleId)))) return;
    if (String(scheduleId).startsWith('lrt:')) {
      alert('この予定は LRT（工事進行管理）から読み込んだものなので、予定表では変更できません。\n変更は LRT で行ってください。');
      return;
    }
    try {
      const getEditorName = () => {
        if (!user) return 'system';
        const metaName = user.user_metadata?.full_name || user.user_metadata?.name;
        if (metaName) return metaName;
        const matched = staff.find(st => st.email?.toLowerCase().trim() === user.email?.toLowerCase().trim());
        return matched ? matched.name : (user.email || 'system');
      };
      const editorName = getEditorName();

      const idVal = typeof scheduleId === 'string' ? Number(scheduleId) : scheduleId;
      // キャンセルの予定を未対応に戻したときは、区分を未定にし対応者・同行者・移動・コースを外す（utils/result.ts）
      const revertFields = revertFromCancelFields(schedules.find(s => String(s.id) === String(scheduleId)), resultValue);

      // お試しモード時はローカルのschedules配列のみ更新し、本番DBには書き込まない
      if (isSandboxMode) {
        setSchedules(prev => {
          const updated = prev.map(s => {
            if (s.id === idVal) {
              const u: Schedule = {
                ...s,
                result: resultValue,
                updated_by: editorName
              };
              // 結果が変わったら管理者確認を消す（本番は sql/admin_check.sql のトリガーが消す）
              if ((s.result || '') !== resultValue) {
                u.admin_checked_by = null;
                u.admin_checked_at = null;
              }
              if (startedAt !== undefined) u.started_at = startedAt || undefined;
              if (completedAt !== undefined) u.completed_at = completedAt || undefined;
              if (reportNotes !== undefined) u.report_notes = reportNotes || undefined;
              if (statusValue !== undefined) u.status = statusValue as Schedule['status'];
              if (notesValue !== undefined) u.notes = notesValue;
              if (revertFields) Object.assign(u, revertFields);
              return u;
            }
            return s;
          });
          localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(updated));
          return updated;
        });
        return;
      }

      const payload: any = { result: resultValue, updated_by: editorName };
      if (startedAt !== undefined) payload.started_at = startedAt;
      if (completedAt !== undefined) payload.completed_at = completedAt;
      if (reportNotes !== undefined) payload.report_notes = reportNotes;
      // 結果を「キャンセル」にしたときは予定もキャンセル、キャンセルから戻したときは確定に戻す
      if (statusValue !== undefined) payload.status = statusValue;
      // キャンセルの事由を足した備考
      if (notesValue !== undefined) payload.notes = notesValue;
      if (revertFields) Object.assign(payload, revertFields);

      const { error: patchError } = await withTimeout(
        supabase.from('schedules').update(payload).eq('id', idVal),
        15_000,
        '結果の更新'
      );

      if (patchError) {
        throw new Error('結果の更新に失敗しました。');
      }

      // 履歴ログの保存
      const targetSched = schedules.find(s => s.id === idVal);
      // 書き込みが済んだら待たない（履歴と再取得は遅くても現地の操作を止めない。Realtime も再取得する）
      void saveAuditLog(
        idVal,
        'update_result',
        targetSched ? targetSched.property_name : '',
        `予定の結果を更新しました: ${resultValue}`
      );

      void scheduleSync.syncNow([idVal]);
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
      throw err;
    }
  };

  // 管理者確認（対応者が完了・NG にした予定を、管理者が見て「確認した」にする。取り消しもできる）
  const handleAdminCheck = async (scheduleId: number | string, checked: boolean) => {
    if (String(scheduleId).startsWith('lrt:')) return; // LRT の予定は予定表の DB に無い
    const idVal = typeof scheduleId === 'string' ? Number(scheduleId) : scheduleId;
    if (blockedByDayClose(schedules.find(s => s.id === idVal))) return;
    const metaName = user?.user_metadata?.full_name || user?.user_metadata?.name;
    const matched = staff.find(st => st.email?.toLowerCase().trim() === user?.email?.toLowerCase().trim());
    const by = metaName || matched?.name || user?.email || '管理者';
    const patch = checked
      ? { admin_checked_by: by, admin_checked_at: new Date().toISOString() }
      : { admin_checked_by: null, admin_checked_at: null };
    if (isSandboxMode) {
      setSchedules(prev => {
        const updated = prev.map(s => (s.id === idVal ? { ...s, ...patch } : s));
        localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(updated));
        return updated;
      });
      return;
    }
    try {
      const { error: patchError } = await withTimeout(
        supabase.from('schedules').update(patch).eq('id', idVal),
        15_000,
        '管理者確認'
      );
      if (patchError) throw new Error('管理者確認を保存できませんでした。');
      const target = schedules.find(s => s.id === idVal);
      void saveAuditLog(
        idVal,
        'update_result',
        target ? target.property_name : '',
        checked ? `管理者確認をしました（${by}）` : '管理者確認を取り消しました'
      );
      void scheduleSync.syncNow([idVal]);
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    }
  };

  // 差し戻し（utils/sendBack.ts・sql/send_back.sql）。管理者がコメントを付けて対応者へ返し、対応者が「直しました」で管理者の未確認に戻す
  const saveSendBack = async (scheduleId: number | string, patch: Partial<Schedule>, label: string, auditText: string): Promise<boolean> => {
    if (String(scheduleId).startsWith('lrt:')) return false; // LRT の予定は予定表の DB に無い
    const idVal = typeof scheduleId === 'string' ? Number(scheduleId) : scheduleId;
    const target = schedules.find(s => s.id === idVal);
    if (blockedByDayClose(target)) return false;
    if (isSandboxMode) {
      setSchedules(prev => {
        const updated = prev.map(s => (s.id === idVal ? { ...s, ...patch } : s));
        localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(updated));
        return updated;
      });
      return true;
    }
    try {
      const { error: patchError } = await withTimeout(
        supabase.from('schedules').update(patch).eq('id', idVal),
        15_000,
        label
      );
      if (patchError) throw new Error(`${label}を保存できませんでした。`);
      void saveAuditLog(idVal, 'update_result', target ? target.property_name : '', auditText);
      void scheduleSync.syncNow([idVal]);
      return true;
    } catch (err) {
      alert(err instanceof Error ? err.message : 'エラーが発生しました。');
      return false;
    }
  };
  // 差し戻したら、対応者のスマホに通知する。届かなかったときだけ、声をかけてもらうように出す
  const notifySendBack = async (scheduleId: number) => {
    const sent = await pushSendBack(scheduleId);
    if (sent === 'delivered' || sent === 'not-ready') return;
    const who = getShortName(schedules.find(s => s.id === scheduleId)?.staff_name || '') || '対応者';
    void confirmApp({
      title: `${who}さんに通知できていません`,
      body: sent === 'none' ? 'スマホの通知を入れていない人です。電話などで伝えてください。' : '通知を送れませんでした。電話などで伝えてください。',
      confirmLabel: '閉じる',
      noticeOnly: true,
    });
  };
  const handleSendBack = async (scheduleId: number | string, comment: string) => {
    const saved = await saveSendBack(scheduleId, sendBackPatch(selfEditorName, comment, new Date().toISOString()), '差し戻し', `差し戻しました（${selfEditorName}）: ${comment.trim()}`);
    if (saved && !isSandboxMode && !isDemoUser) void notifySendBack(Number(scheduleId));
  };
  const handleSendBackFixed = async (scheduleId: number | string, reply: string) => {
    await saveSendBack(scheduleId, sendBackFixedPatch(selfEditorName, reply, new Date().toISOString()), '「直しました」', `差し戻しを直しました（${selfEditorName}）${reply.trim() ? `: ${reply.trim()}` : ''}`);
  };
  // DB に列が無いあいだ（sql/send_back.sql を流す前）は「差し戻す」を出さない
  const sendBackReady = useMemo(() => isSandboxMode || hasSendBackColumns(schedules), [isSandboxMode, schedules]);

  // まとめて管理者確認（表の「管理者 未確認」の完了・NG のまとめて確認）。1 回の更新で全部に付ける
  const handleAdminCheckMany = async (scheduleIds: (number | string)[]) => {
    const ids = scheduleIds
      .filter(id => !String(id).startsWith('lrt:'))
      .map(id => (typeof id === 'string' ? Number(id) : id))
      .filter(id => Number.isFinite(id));
    if (ids.length === 0) return;
    if (blockedByDayClose(...ids.map(id => schedules.find(s => s.id === id)))) return;
    const metaName = user?.user_metadata?.full_name || user?.user_metadata?.name;
    const matched = staff.find(st => st.email?.toLowerCase().trim() === user?.email?.toLowerCase().trim());
    const by = metaName || matched?.name || user?.email || '管理者';
    const patch = { admin_checked_by: by, admin_checked_at: new Date().toISOString() };
    const idSet = new Set(ids);
    if (isSandboxMode) {
      setSchedules(prev => {
        const updated = prev.map(s => (typeof s.id === 'number' && idSet.has(s.id) ? { ...s, ...patch } : s));
        localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(updated));
        return updated;
      });
      return;
    }
    try {
      const { error: patchError } = await withTimeout(
        supabase.from('schedules').update(patch).in('id', ids),
        15_000,
        '管理者確認（まとめて）'
      );
      if (patchError) throw new Error('管理者確認を保存できませんでした。');
      for (const id of ids) {
        const target = schedules.find(s => s.id === id);
        void saveAuditLog(id, 'update_result', target ? target.property_name : '', `管理者確認をしました（${by}・まとめて確認）`);
      }
      void scheduleSync.syncNow(ids);
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    }
  };

  // 対応状況を変える（管理側・カードの右クリック）。結果・開始・完了の時刻を合わせて直し、変更履歴に残す
  const SANDBOX_STATUS_HISTORY_KEY = 'field_app_sandbox_status_history';
  const handleSetProgress = async (s: Schedule, p: Progress) => {
    if (blockedByDayClose(s)) return;
    if (isLrtSchedule(s)) {
      alert('この予定は LRT（工事進行管理）から読み込んだものなので、予定表では変更できません。\n変更は LRT で行ってください。');
      return;
    }
    const d = new Date();
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const label = { todo: '未着手', working: '対応中', done: '完了' }[p];
    if (p === 'done') await handleUpdateScheduleResult(s.id, '完了', s.started_at || hm, hm);
    else if (p === 'working') await handleUpdateScheduleResult(s.id, '作業中', s.started_at || hm, null);
    else await handleUpdateScheduleResult(s.id, '', null, null);
    if (isSandboxMode) {
      try {
        const all = JSON.parse(localStorage.getItem(SANDBOX_STATUS_HISTORY_KEY) || '{}') as Record<string, StatusHistoryItem[]>;
        const by = user?.user_metadata?.full_name || user?.user_metadata?.name || staff.find(st => st.id === currentStaffId)?.name || '管理者';
        all[String(s.id)] = [{ at: d.toISOString(), by, text: `対応状況を「${label}」に変更` }, ...(all[String(s.id)] || [])];
        localStorage.setItem(SANDBOX_STATUS_HISTORY_KEY, JSON.stringify(all));
      } catch { /* 履歴が残せなくても状況の変更は済んでいる */ }
    }
  };
  // そのカードの変更履歴（結果の変更＋FE のボタン記録）。新しい順
  const loadStatusHistory = async (s: Schedule): Promise<StatusHistoryItem[]> => {
    const nameOf = (emailOrName: string) => staff.find(st => st.email?.toLowerCase().trim() === emailOrName.toLowerCase().trim())?.name || emailOrName;
    const items: StatusHistoryItem[] = [];
    if (isSandboxMode) {
      try {
        const all = JSON.parse(localStorage.getItem(SANDBOX_STATUS_HISTORY_KEY) || '{}') as Record<string, StatusHistoryItem[]>;
        items.push(...(all[String(s.id)] || []));
      } catch { /* noop */ }
    } else if (typeof s.id === 'number') {
      const { data } = await supabase
        .from('audit_logs')
        .select('timestamp, details, changed_by, action')
        .eq('schedule_id', s.id)
        .order('timestamp', { ascending: false })
        .limit(30);
      for (const row of (data || []) as { timestamp: string; details: string; changed_by: string; action: string }[]) {
        items.push({ at: row.timestamp, by: nameOf(row.changed_by || ''), text: (row.details || row.action || '').replace('予定の結果を更新しました: ', '結果を「').replace(/^(結果を「.*)$/, '$1」に変更').replace('結果を「」に変更', '結果を空欄に変更') });
      }
    }
    for (const e of feEvents.filter(x => x.schedule_id === s.id)) {
      items.push({ at: e.occurred_at, by: `${staff.find(st => st.id === e.staff_id)?.name || 'FE'}（FE画面）`, text: FE_EVENT_LABELS[e.kind] });
    }
    return items.sort((a, b) => b.at.localeCompare(a.at));
  };

  const handleReorderSchedules = async (allOrders: { id: number | string; sort_order: number }[]) => {
    // LRT の予定の順番は LRT 側に保存する（予定表の DB には LRT の予定が無いため）。
    // 予定表の予定と同じ番号の付け方なので、障害などの予定と混ぜて並べられる
    const lrtOrders = toLrtOrders(allOrders.filter(o => String(o.id).startsWith('lrt:')), lrtSchedules);
    const orders = allOrders.filter(o => !String(o.id).startsWith('lrt:'));
    if (blockedByDayClose(...orders.map(o => schedules.find(s => String(s.id) === String(o.id))))) return;
    if (lrtOrders.length > 0) {
      setLrtRaw(prev => applyLrtOrders(prev, lrtOrders));
      if (!isSandboxMode) {
        try {
          await saveLrtOrders(lrtOrders);
        } catch (err: any) {
          alert(err.message || 'LRT の予定の並び順を保存できませんでした。');
          loadLrtSchedules();
        }
      }
    }
    if (orders.length === 0) return;
    try {
      // お試しモード時はローカルのschedules配列のみ更新
      if (isSandboxMode) {
        setSchedules(prev => {
          const orderMap = new Map<string, number>(orders.map(o => [String(o.id), o.sort_order]));
          const updated = prev.map(s => {
            const key = String(s.id);
            if (orderMap.has(key)) {
              return { ...s, sort_order: orderMap.get(key)! };
            }
            return s;
          });
          localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(updated));
          return updated;
        });
        return;
      }

      const promises = orders.map(async (item) => {
        const idVal = typeof item.id === 'string' ? Number(item.id) : item.id;
        return supabase.from('schedules').update({ sort_order: item.sort_order }).eq('id', idVal);
      });

      const results = await Promise.all(promises);
      const hasError = results.some(r => r.error);

      if (hasError) {
        throw new Error('並び順の更新に失敗しました。');
      }

      await scheduleSync.syncNow(orders.map(o => Number(o.id)));
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    }
  };

  const handleTransferSchedules = async (dateStr: string) => {
    if (blockedByDayClose({ date: dateStr, branch: currentBranch, notes: '' } as Pick<Schedule, 'date' | 'branch' | 'notes'>)) return;
    try {
      // 対象日付かつ現在の拠点に属する未移行予定を抽出。移す前にキャンセルになった予定（親がキャンセルの同行者の子予定も）は移さない
      const targetBranchSchedules = displaySchedules.filter(
        s => s.date === dateStr && resolveScheduleBranch(s) === currentBranch && isPendingTransfer(s)
      );

      if (targetBranchSchedules.length === 0) {
        alert(`${BRANCH_NAMES[currentBranch]} の ${dateStr} に移行対象の予定はありません。`);
        return;
      }

      const targetIds = targetBranchSchedules.map(s => s.id);

      // お試しモード時はローカルのschedules配列のみ更新
      if (isSandboxMode) {
        setSchedules(prev => {
          const idSet = new Set(targetIds);
          const updated = prev.map(s => idSet.has(s.id) ? { ...s, is_transferred: 1 } : s);
          localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(updated));
          return updated;
        });
        return;
      }

      const { error: transferError } = await supabase
        .from('schedules')
        .update({ is_transferred: 1 })
        .in('id', targetIds);

      if (transferError) {
        throw new Error('予定の移行に失敗しました。');
      }

      await saveAuditLog(
        null,
        'transfer',
        `日付: ${dateStr} (${BRANCH_NAMES[currentBranch]})`,
        `${dateStr} の予定 (${BRANCH_NAMES[currentBranch]} ${targetIds.length}件) を行動予定表へ移行しました。`
      );

      await scheduleSync.syncNow(targetIds.map(Number));
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    }
  };

  // モーダル状態
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedSchedule, setSelectedSchedule] = useState<Schedule | null>(null);
  // 現地対応者がカードから開いたときは見るだけ
  const [modalReadOnly, setModalReadOnly] = useState(false);

  // 画面表示サイズ（ズーム倍率: 80%, 90%, 100%, 110%, 125%）
  const [zoomLevel, setZoomLevel] = useState<number>(() => {
    const saved = localStorage.getItem('field_app_zoom_level');
    return saved ? Number(saved) : 100;
  });

  useEffect(() => {
    localStorage.setItem('field_app_zoom_level', String(zoomLevel));
    // ヘッダーを100%固定するため、html全体のzoomは常に解除
    document.documentElement.style.zoom = '';
  }, [zoomLevel]);


  const handleZoomIn = () => {
    const levels = [80, 90, 100, 110, 125];
    const next = levels.find(lvl => lvl > zoomLevel);
    if (next) setZoomLevel(next);
  };

  const handleZoomOut = () => {
    const levels = [80, 90, 100, 110, 125];
    const prev = [...levels].reverse().find(lvl => lvl < zoomLevel);
    if (prev) setZoomLevel(prev);
  };

  const handleResetZoom = () => {
    setZoomLevel(100);
  };

  // ブラウザタブごとの一意なクライアントセッションID（別タブや同一アカウントでのテストでも確実に排他制御が動作するようにする）
  const tabSessionIdRef = useRef<string>(
    'tab-' + Math.random().toString(36).substring(2, 9) + '-' + Date.now().toString(36)
  );

  // 同時編集排他ロック状態（キー: scheduleId, 値: 編集者情報）
  const [activeLocks, setActiveLocks] = useState<Record<number, EditLock>>({});
  const presenceChannelRef = useRef<any>(null);
  const currentLockedRef = useRef<{ id: number; mode: 'modal' | 'inline' } | null>(null);

  // 編集ロックのブロードキャスト送信ヘルパー
  const handleLockSchedule = useCallback((schedId: number | string, mode: 'modal' | 'inline' = 'modal') => {
    const numId = typeof schedId === 'string' ? Number(schedId) : schedId;
    if (isNaN(numId)) return;

    currentLockedRef.current = { id: numId, mode };
    if (presenceChannelRef.current && user) {
      const currentUserName = user.user_metadata?.full_name || staff.find(s => s.email && s.email.toLowerCase() === (user.email || '').toLowerCase())?.name || user.email || 'ユーザー';
      presenceChannelRef.current.track({
        scheduleId: numId,
        sessionId: tabSessionIdRef.current,
        userEmail: user.email,
        userName: currentUserName,
        startedAt: Date.now(),
        mode,
      }).catch((err: any) => console.warn('Presence track error:', err));
    }
  }, [user, staff]);

  // 編集ロックの解除ヘルパー
  const handleUnlockSchedule = useCallback(() => {
    currentLockedRef.current = null;
    if (presenceChannelRef.current) {
      presenceChannelRef.current.untrack().catch((err: any) => console.warn('Presence untrack error:', err));
    }
  }, []);

  useEffect(() => {
    // ユーザー未ログイン時は排他制御をリセット
    if (!user) {
      setActiveLocks({});
      return;
    }

    // お試しモード時も専用チャンネル名（schedules-presence-sandbox）で排他制御を完全に稼働させる！
    const channelName = isSandboxMode ? 'schedules-presence-sandbox' : 'schedules-presence';
    const channel = supabase.channel(channelName, {
      config: {
        presence: {
          key: tabSessionIdRef.current,
        },
      },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const locks: Record<number, EditLock> = {};
        const seenNow = Date.now();
        const mySessionId = tabSessionIdRef.current;

        Object.values(state).forEach((presences: any) => {
          if (Array.isArray(presences)) {
            presences.forEach((p) => {
              if (p && p.scheduleId) {
                const schedIdNum = Number(p.scheduleId);
                // 自身のタブ以外の presence を他者ロックとして認識（同一アカウントで別ブラウザ/別タブを開いたテストでも確実にロックが表示される！）
                if (p.sessionId !== mySessionId) {
                  locks[schedIdNum] = {
                    sessionId: p.sessionId,
                    userEmail: p.userEmail,
                    userName: p.userName || '他ユーザー',
                    startedAt: p.startedAt || Date.now(),
                    mode: p.mode || 'modal',
                    seenAt: seenNow,
                  };
                }
              }
            });
          }
        });
        // 中身が同じなら前のものを使い続ける（新しい入れ物にすると、ロックを受け取る表がまるごと描き直しになる）
        setActiveLocks(prev => {
          for (const [id, l] of Object.entries(locks)) {
            const before = prev[Number(id)];
            if (before && before.sessionId === l.sessionId) l.seenAt = before.seenAt;
          }
          return JSON.stringify(prev) === JSON.stringify(locks) ? prev : locks;
        });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          presenceChannelRef.current = channel;
          // チャンネル接続完了時に既に編集中の対象があれば即時 track
          if (currentLockedRef.current && user) {
            const cur = currentLockedRef.current;
            const currentUserName = user.user_metadata?.full_name || staff.find(s => s.email && s.email.toLowerCase() === (user.email || '').toLowerCase())?.name || user.email || 'ユーザー';
            channel.track({
              scheduleId: cur.id,
              sessionId: tabSessionIdRef.current,
              userEmail: user.email,
              userName: currentUserName,
              startedAt: Date.now(),
              mode: cur.mode,
            }).catch((err: any) => console.warn('Presence initial track error:', err));
          }
        }
      });

    return () => {
      channel.unsubscribe();
      presenceChannelRef.current = null;
    };
  }, [user, isSandboxMode, staff]);

  // いま Waypoint を開いている人（東・西に分けて顔を出す。2026-12-21 上田さん）。
  // 編集ロック（schedules-presence）とは別のチャンネルで、開いている間ずっと自分を送る。お試しモードでも本物の人なので同じチャンネル
  // 15 分操作が無ければ退席中、30 分でオフライン（2026-12-23 上田さん）。名簿にいる人の名前は見る側が名簿から出す
  const myPresence = usePresenceState(!!user?.email);
  const [onlineTabKey] = useState(() => `tab-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`);
  const onlinePresences = useOnlinePresence(user?.email, user?.user_metadata?.full_name || user?.email || '', onlineTabKey, myPresence);
  // 開いている間、最後に開いていた時刻を記録する（マスタ管理の最終ログイン。デモのログインは記録しない）
  useLastSeenHeartbeat(!!user && !String(user.id).startsWith('demo-'));
  // 開いたままの画面に、新しい版が出たことを知らせる（押すまで更新しない）
  const newVersion = useNewVersion(!!user);
  const presenceMap = useMemo(() => (user?.email && onlinePresences ? presenceByEmail(onlinePresences) : null), [onlinePresences, user?.email]);
  // もう開いていない人の「編集中」の印は出さない（2026-12-29 上田さん「渡部いないのに編集中になってる」）。
  // 印があるときだけ、10 秒おきに確かめ直す
  const [lockCheckAt, setLockCheckAt] = useState(() => Date.now());
  const hasLocks = Object.keys(activeLocks).length > 0;
  useEffect(() => {
    if (!hasLocks) return;
    const timer = window.setInterval(() => setLockCheckAt(Date.now()), 10 * 1000);
    return () => window.clearInterval(timer);
  }, [hasLocks]);
  const staleLockKey = staleLockIds(activeLocks, presenceMap, lockCheckAt).join(',');
  const liveLocks = useMemo(() => {
    if (!staleLockKey) return activeLocks;
    const stale = new Set(staleLockKey.split(','));
    return Object.fromEntries(Object.entries(activeLocks).filter(([id]) => !stale.has(id))) as Record<number, EditLock>;
  }, [activeLocks, staleLockKey]);
  // ログアウトしたあとは前の一覧を出さない
  const onlineGroups = useMemo(() => groupOnline((user?.email && onlinePresences) || [], staff, user?.email), [onlinePresences, staff, user?.email]);

  // モーダル開閉に合わせて編集ロックをブロードキャスト / 解除
  useEffect(() => {
    // 見るだけで開いたときは編集中の印を送らない（管理側の編集を止めないため）
    if (isModalOpen && !modalReadOnly && selectedSchedule && typeof selectedSchedule.id === 'number') {
      handleLockSchedule(selectedSchedule.id, 'modal');
    } else if ((!isModalOpen || modalReadOnly) && currentLockedRef.current?.mode === 'modal') {
      handleUnlockSchedule();
    }
  }, [isModalOpen, modalReadOnly, selectedSchedule, handleLockSchedule, handleUnlockSchedule]);

  // 名簿・作業種別と、社員名簿の顔写真・部署。中身が同じなら入れ替えない（名簿を受け取る画面がまるごと描き直しになるため）
  const loadMasters = async () => {
    await requireSession();
    const [staffRes, workTypesRes, profiles] = await Promise.all([
      supabase.from('staff').select('*'),
      supabase.from('work_types').select('*').order('sort_order', { ascending: true }),
      loadStaffDirectory()
    ]);
    if (staffRes.error || workTypesRes.error) {
      throw new Error(LOAD_ERROR);
    }

    // 外部プロフィール情報のマップ作成（エラー時は単にスキップ）
    const profilesMapByEmail = new Map<string, string>();
    const profilesMapByEmpCode = new Map<string, string>();
    // 拠点（東／西）はエンジ名簿の部署で決める（大阪・福岡・広島が付く部署＝西、エンジニアリング事業部＝東）。
    // 社員番号 → メール → 氏名の順で照合する（utils/staffBranch.ts）
    const matchProfile = makeProfileMatcher(profiles);
    profiles.forEach(p => {
      if (p.avatar_url) {
        if (p.email) {
          profilesMapByEmail.set(p.email.toLowerCase().trim(), p.avatar_url);
        }
        if (p.employee_id) {
          profilesMapByEmpCode.set(String(p.employee_id).trim(), p.avatar_url);
        }
      }
    });
    const avatars = Object.fromEntries(profilesMapByEmail);
    setProfileAvatarByEmail(prev => keepIfSame(prev, avatars));
    setProfileCards(prev => keepIfSame<ProfileCard[]>(prev, profiles));

    const staffData: Staff[] = (staffRes.data || []).map((st: any) => {
      const staffEmail = st.email ? st.email.toLowerCase().trim() : '';
      const empCode = st.employee_code ? String(st.employee_code).trim() : '';
      
      let matchedAvatar = undefined;
      if (empCode) {
        matchedAvatar = profilesMapByEmpCode.get(empCode);
      }
      if (!matchedAvatar && staffEmail) {
        matchedAvatar = profilesMapByEmail.get(staffEmail);
      }

      const matchedBranch = staffBranchFromProfiles(st, matchProfile);
      // 人の情報カード（表の対応者・同行者などにカーソルを乗せたとき）に出す名簿の情報
      const prof = matchProfile(st) as { display_name?: string | null; department?: string | null; section?: string | null; telephone?: string | null } | undefined;
      const txt = (v: string | null | undefined) => (v && v.trim() ? v.trim() : undefined);

      return {
        ...st,
        id: Number(st.id),
        avatar_url: matchedAvatar || undefined,
        ...(matchedBranch ? { branch: matchedBranch } : {}),
        full_name: txt(prof?.display_name),
        department: txt(prof?.department),
        section: txt(prof?.section),
        telephone: txt(prof?.telephone),
      };
    });

    const workTypesData: WorkType[] = (workTypesRes.data || []).map((t: any) => ({
      ...t,
      id: Number(t.id)
    }));

    // スタッフをデフォルトコースの数値昇順でソート
    const sortedStaffData = [...staffData].sort((a, b) => {
      const aCourse = a.default_course ? parseInt(a.default_course, 10) : NaN;
      const bCourse = b.default_course ? parseInt(b.default_course, 10) : NaN;
      
      const aIsNan = isNaN(aCourse);
      const bIsNan = isNaN(bCourse);
      
      if (aIsNan && bIsNan) {
        const aVal = a.default_course || '';
        const bVal = b.default_course || '';
        return aVal.localeCompare(bVal);
      }
      if (aIsNan) return 1;
      if (bIsNan) return -1;
      
      return aCourse - bCourse;
    });

    setStaff(prev => keepIfSame(prev, sortedStaffData));
    setWorkTypes(prev => keepIfSame(prev, workTypesData));
  };

  // 全件を読む（開いたとき・「データを更新」・名簿を直したあと）。ふだんの変更は scheduleSync が変わった分だけ読む
  const fetchData = async (silent = false, sandbox = isSandboxMode) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const started = scheduleSync.beginFull();
      const [schedulesRes] = await Promise.all([
        fetchAllRows<ScheduleRow>((from, to) => supabase.from('schedules').select(SCHEDULE_SELECT).order('id').range(from, to).returns<ScheduleRow[]>()),
        loadMasters()
      ]);

      if (schedulesRes.error) {
        throw new Error(LOAD_ERROR);
      }

      const schedulesData: Schedule[] = schedulesRes.data.map(toSchedule);

      if (sandbox) {
        const saved = localStorage.getItem('field_app_sandbox_schedules');
        if (saved) {
          try {
            setSchedules(JSON.parse(saved));
          } catch (e) {
            setSchedules(schedulesData);
            localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(schedulesData));
          }
        } else {
          setSchedules(schedulesData);
          localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(schedulesData));
        }
      } else {
        scheduleSync.finishFull(started, schedulesRes.data);
      }
      // データ更新完了に伴い、一時プールをクリア
      tempUsedCoursesRef.current = {};

    } catch (err: any) {
      console.error(err);
      setError(err.message || '通信エラーが発生しました。');
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  const loadMastersRef = useRef(loadMasters);
  const firstLoadRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    reloadAllRef.current = () => void fetchData(true);
    loadMastersRef.current = loadMasters;
    firstLoadRef.current = () => void fetchData();
  });
  // 予定・名簿はログインしてから読む（ログイン前は何も読まない）
  useEffect(() => {
    if (userId) firstLoadRef.current();
  }, [userId]);

  // 他ユーザーの変更をリアルタイム反映:
  // schedules の INSERT/UPDATE/DELETE を購読し、変わった予定だけを読んで差し替える。
  // 知らせを取りこぼすことがある（通信が切れていた間・つなぎ始めの数秒）ので、つながったとき・画面に戻ったとき・10 分ごとに
  // 版だけを照らし合わせる。名簿と作業種別は知らせが来ないので、戻ったときと 10 分ごとに読む。
  // ※お試しモード中は他者の変更を受信せず、完全なローカル環境を維持する。
  useEffect(() => {
    if (!userId || isSandboxMode) return;
    scheduleSync.setActive(true);
    const catchUp = () => {
      void scheduleSync.check();
      loadMastersRef.current().catch(() => undefined); // 読めなければ今の名簿のまま。次の回で読む
    };
    const channel = supabase
      .channel('schedules-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'schedules' }, payload => {
        const id = Number((payload.new as { id?: number }).id ?? (payload.old as { id?: number }).id);
        if (Number.isFinite(id)) scheduleSync.queue(id);
        else void scheduleSync.check();
      })
      // 変更の知らせが実際に届き始めた合図（SUBSCRIBED より数秒遅い）
      .on('system', {}, (payload: { extension?: string; status?: string }) => {
        if (payload.extension === 'postgres_changes' && payload.status === 'ok') void scheduleSync.check();
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') void scheduleSync.check();
      });
    let hiddenAt = document.hidden ? Date.now() : 0;
    const onVisible = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= 60_000) catchUp();
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => { if (!document.hidden) catchUp(); }, CATCH_UP_MS);
    return () => {
      scheduleSync.setActive(false);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [userId, isSandboxMode, scheduleSync]);

  const [lrtDetailSchedule, setLrtDetailSchedule] = useState<Schedule | null>(null);

  // 新規予定を開く。prefill は表・カードの人の列から開いたときの人と時刻
  const [addPrefill, setAddPrefill] = useState<{ staffName?: string; targetTime?: string } | null>(null);
  const handleOpenAddModal = (dateStr: string, prefill?: { staffName?: string; targetTime?: string }) => {
    if (blockedByDayClose({ date: dateStr, branch: currentBranch, notes: '' } as Pick<Schedule, 'date' | 'branch' | 'notes'>)) return;
    setAddPrefill(prefill ?? null);
    setSelectedSchedule(null);
    setSelectedDate(dateStr);
    setModalReadOnly(false);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (schedule: Schedule) => {
    // LRT の予定は予定表では直せないので、見るだけの詳細画面を開く（そこから LRT へも行ける）
    if (isLrtSchedule(schedule)) {
      setLrtDetailSchedule(schedule);
      return;
    }
    // 親がキャンセルの同行者の子予定は表示だけキャンセル扱いにしているので、保存で書かないよう元の状態に戻す
    const stored = schedules.find(x => String(x.id) === String(schedule.id));
    if (stored && stored.status !== schedule.status) schedule = { ...schedule, status: stored.status };
    setSelectedSchedule(schedule);
    setSelectedDate(schedule.date);
    setModalReadOnly(false);
    setIsModalOpen(true);
  };

  const handleOpenDetailModal = (schedule: Schedule) => {
    // LRT の予定は予定表では直せないので、見るだけの詳細画面を開く（そこから LRT へも行ける）
    if (isLrtSchedule(schedule)) {
      setLrtDetailSchedule(schedule);
      return;
    }
    setSelectedSchedule(schedule);
    setSelectedDate(schedule.date);
    setModalReadOnly(true);
    setIsModalOpen(true);
  };

  // 現地の開始・完了の通知（管理側・本番モードのときだけ）。自分の名前は updated_by に入る名前と同じ決め方にする
  const selfEditorName = user
    ? user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      staff.find(st => st.email?.toLowerCase().trim() === (user.email || '').toLowerCase().trim())?.name ||
      user.email ||
      'system'
    : '';
  // ログインした人の写真（ヘッダーのアカウントと同じ探し方: Microsoft の写真 → 社員名簿の写真 → スタッフの写真）
  const selfAvatarUrl: string | undefined = (() => {
    if (!user) return undefined;
    const loginEmail = (user.email || '').toLowerCase().trim();
    const fromProfile = loginEmail
      ? profileAvatarByEmail[loginEmail] || staff.find(s => s.email && s.email.toLowerCase().trim() === loginEmail)?.avatar_url
      : undefined;
    return user.user_metadata?.avatar_url || user.user_metadata?.picture || fromProfile || staff.find(s => s.id === currentStaffId)?.avatar_url || undefined;
  })();
  // 予定完了確定の押し忘れ（翌営業日 10:00 を過ぎても確定していない日・今の拠点）。表の上の帯と通知に使う（2026-12-22）
  const dayCloseOverdue = useDayCloseOverdue(dayCloseUnavailable ? null : dayCloses, displaySchedules, currentBranch);
  // 完了確定していない日の表へ（確定のボタンは表の右上）
  const openDayToClose = (date: string, branch: Branch) => {
    setViewDate(date);
    if (branch !== currentBranch) handleSwitchBranch(branch);
    setDayView('table');
    setActiveTab('action');
  };
  const notifications = useRealtimeNotifications({
    enabled: Boolean(user) && !isSandboxMode && canManageSchedules(currentUserRole),
    branch: currentBranch,
    schedules,
    staff,
    selfName: selfEditorName,
    onOpenNotice: id => handleOpenNotice(id),
    dayCloseOverdue,
    onOpenDay: (date, branch) => openDayToClose(date, branch),
  });
  // 予定完了確定・取り消し（今見ている拠点のその日）。確かめのポップは表の側で出す
  const handleCloseDay = async (date: string) => {
    try {
      const name = user?.user_metadata?.full_name || user?.user_metadata?.name || staff.find(s => s.id === currentStaffId)?.name || '管理者';
      await closeDay(date, currentBranch, isSandboxMode, name);
      await refreshDayCloses();
    } catch (e) {
      alert(e instanceof Error ? e.message : '予定完了確定ができませんでした');
    }
  };
  const handleReopenDay = async (date: string) => {
    try {
      await reopenDay(date, currentBranch, isSandboxMode);
      await refreshDayCloses();
    } catch (e) {
      alert(e instanceof Error ? e.message : '確定を取り消せませんでした');
    }
  };

  // 通知を押したら、編集画面ではなく、行動予定の「表」でその予定の「結果」のセルに選択を合わせる（2026-12-18 上田さん）。
  // そのまま結果を押す・管理者確認ができるように。日付はその予定の日に移す
  const [focusRequest, setFocusRequest] = useState<{ id: number; seq: number } | null>(null);
  const handleOpenNotice = (scheduleId: number, notice?: ProgressNotice) => {
    if (notice?.kind === 'dayclose') {
      if (notice.date) openDayToClose(notice.date, notice.branch ?? currentBranch);
      return;
    }
    const target = schedules.find(s => Number(s.id) === scheduleId);
    if (!target) return;
    if (isModalOpen) {
      if (!modalReadOnly && !window.confirm('編集中の予定を閉じて、通知の予定へ移りますか？')) return;
      setIsModalOpen(false);
    }
    setActiveTab('action');
    if (canManageDay) setDayView('table');
    if (target.date) setViewDate(target.date);
    setFocusRequest({ id: scheduleId, seq: Date.now() });
  };

  // 同行者の子予定（備考に親の id を持つ）の id
  const childIdsOf = (parentId: number) => schedules.filter(s => s.notes?.includes(`[__parent_id:${parentId}__]`)).map(s => Number(s.id));

  /** 保存して、その予定の id を返す（止めて保存しなかったときは null） */
  const saveScheduleForId = async (scheduleData: Partial<Schedule>): Promise<number | null> => {
    {
      const before = scheduleData.id != null ? schedules.find(s => String(s.id) === String(scheduleData.id)) : undefined;
      const after = {
        date: scheduleData.date ?? before?.date ?? '',
        branch: scheduleData.branch ?? before?.branch,
        notes: scheduleData.notes ?? before?.notes ?? '',
      } as Pick<Schedule, 'date' | 'branch' | 'notes'>;
      if (blockedByDayClose(before, after)) return null;
    }
    // LRT の予定（id が "lrt:..."、または画面側で Number() されて NaN になったもの）は保存しない
    if (
      (typeof scheduleData.id === 'string' && scheduleData.id.startsWith('lrt:')) ||
      (typeof scheduleData.id === 'number' && Number.isNaN(scheduleData.id))
    ) {
      alert('この予定は LRT（工事進行管理）から読み込んだものなので、予定表では変更できません。\n変更は LRT で行ってください。');
      return null;
    }
    const isEdit = !!scheduleData.id;

    try {
      let res;
      const payload = { ...scheduleData };
      // LRT の予定をコピーして作った予定でも、表示用の項目は DB に送らない
      delete payload.source;
      delete payload.lrt_url;
      delete payload.lrt_detail;
      delete (payload as any).created_at;
      delete (payload as any).updated_at;

      // 登録者・最終更新者の自動記録
      const getEditorName = () => {
        if (!user) return 'system';
        const metaName = user.user_metadata?.full_name || user.user_metadata?.name;
        if (metaName) return metaName;
        const matched = staff.find(st => st.email?.toLowerCase().trim() === user.email?.toLowerCase().trim());
        return matched ? matched.name : (user.email || 'system');
      };
      const editorName = getEditorName();

      if (isEdit) {
        payload.updated_by = editorName;
      } else {
        payload.created_by = editorName;
        payload.updated_by = editorName;
      }

      // 拠点メタデータの安全な付与（[__branch:osaka__] または [__branch:tokyo__]）
      // 編集時は元の拠点を尊重し、新規作成時は現在の選択拠点（currentBranch）を割り当てる
      let targetBranch: Branch = currentBranch;
      const existingSchedule = isEdit ? schedules.find(s => s.id === Number(scheduleData.id)) : undefined;
      if (existingSchedule) {
        targetBranch = resolveScheduleBranch(existingSchedule);
      }
      // 表の貼り付けなど notes を送らない部分更新では、今の備考を残す（空として扱うと備考が消える）
      payload.notes = notesWithBranch(scheduleData, existingSchedule, targetBranch);

      // DBにbranchカラムが存在しない場合のPGRST204エラー回避
      delete (payload as any).branch;

      // FTSのスタッフで、かつコース番号が未設定の場合、27以降の空き番号を自動採番
      const matchedStaff = payload.staff_id 
        ? staff.find(st => st.id === Number(payload.staff_id)) 
        : null;

      const isFtsOrOfficeWorker = matchedStaff && (
        !matchedStaff.default_course || 
        matchedStaff.default_course.trim() === '' ||
        (Number(matchedStaff.default_course) >= 1 && Number(matchedStaff.default_course) <= 26) ||
        (Number(matchedStaff.default_course) >= 27 && Number(matchedStaff.default_course) <= 89)
      );

      if (isFtsOrOfficeWorker && (!payload.course || String(payload.course).trim() === '')) {
        payload.division = 'FTS';
        const targetDate = payload.date;
        if (targetDate) {
          // その日の一時的な使用済みプールを初期化
          if (!tempUsedCoursesRef.current[targetDate]) {
            tempUsedCoursesRef.current[targetDate] = new Set<number>();
          }
          const tempUsed = tempUsedCoursesRef.current[targetDate];

          // 状態(schedules)から既存のFTS予定で使用されているコース番号をスキャン
          const daySchedules = schedules.filter(s => s.date === targetDate && s.division === 'FTS');
          const usedCourses = new Set<number>();
          daySchedules.forEach(s => {
            if (s.course) {
              const cNum = parseInt(s.course, 10);
              if (!isNaN(cNum)) usedCourses.add(cNum);
            }
          });

          // スタッフのデフォルトコース（1〜26）もスキャン
          staff.forEach(st => {
            if (st.default_course) {
              const cNum = parseInt(st.default_course, 10);
              if (!isNaN(cNum) && cNum >= 1 && cNum <= 26) {
                usedCourses.add(cNum);
              }
            }
          });

          // 27から順に空き番号を探す（状態の使用済み + 一時プールの使用済み）
          let autoCourse = 27;
          while (usedCourses.has(autoCourse) || tempUsed.has(autoCourse)) {
            autoCourse++;
          }

          // 一時プールにマーク
          tempUsed.add(autoCourse);

          payload.course = String(autoCourse);
        }
      }


      // 号機 (unit_number) が指定されている場合、物件マスタから自動補完
      if (payload.unit_number && payload.unit_number.trim() !== '') {
        let currentPropertyName = payload.property_name;
        let currentArea = payload.area;
        let currentPrefecture = payload.prefecture;

        if (isEdit) {
          const existing = schedules.find(s => s.id === Number(scheduleData.id));
          if (existing) {
            if (currentPropertyName === undefined) currentPropertyName = existing.property_name;
            if (currentArea === undefined) currentArea = existing.area;
            if (currentPrefecture === undefined) currentPrefecture = existing.prefecture;
          }
        }

        const needsNameAutoFill = !currentPropertyName || currentPropertyName.trim() === '' || currentPropertyName === '（物件名未定）';
        const needsAreaAutoFill = !currentArea || currentArea.trim() === '';
        const needsPrefAutoFill = !currentPrefecture || currentPrefecture.trim() === '';

        if (needsNameAutoFill || needsAreaAutoFill || needsPrefAutoFill) {
          const { data: propData, error: propError } = await supabase
            .from('properties')
            .select('*')
            .eq('unit_number', payload.unit_number.trim())
            .limit(1);

          if (!propError && propData && propData.length > 0) {
            const prop = propData[0];
            
            if (needsNameAutoFill) {
              payload.property_name = prop.property_name;
            }
            
            if (prop.address) {
              const { prefecture, area } = resolveAddress(prop.address);
              if (needsPrefAutoFill && prefecture) {
                payload.prefecture = prefecture;
              }
              if (needsAreaAutoFill && area) {
                payload.area = area;
              }
            }
          }
        }
      }

      // お試しモード時はローカル配列のみ更新（本番SupabaseへのINSERT/UPDATEは行わない）
      if (isSandboxMode) {
        const idVal = isEdit ? Number(payload.id) : (
          Math.max(...schedules.map(s => typeof s.id === 'number' ? s.id : 0), 10000) + 1 + Math.floor(Math.random() * 100)
        );
        setSchedules(prev => {
          const existingRec = isEdit ? prev.find(s => s.id === idVal) : null;
          const nowIso = new Date().toISOString();

          const recordToSave: Schedule = {
            ...(existingRec || {}),
            ...payload,
            id: idVal,
            branch: targetBranch,
            created_by: existingRec?.created_by || editorName,
            updated_by: editorName,
            created_at: existingRec?.created_at || nowIso,
            updated_at: nowIso
          } as Schedule;

          let updatedList = [...prev];
          if (isEdit) {
            // 以前のこの予定に関連付けられていた同行子予定を削除
            updatedList = updatedList.filter(s => !(s.notes && s.notes.includes(`[__parent_id:${idVal}__]`)));
            const idx = updatedList.findIndex(s => s.id === idVal);
            if (idx >= 0) {
              updatedList[idx] = recordToSave;
            } else {
              updatedList.push(recordToSave);
            }
          } else {
            updatedList.push(recordToSave);
          }

          // 同行予定の自動同期処理
          const parentNotes = recordToSave.notes || '';
          const hasNoSync = parentNotes.includes('[__no_sync__]');
          const coWorkersStr = recordToSave.co_worker || '';
          if (!hasNoSync && coWorkersStr.trim() !== '') {
            const names = coWorkersStr.split(/[,、]/).map((n: string) => n.trim()).filter((n: string) => n !== '');
            for (let cIdx = 0; cIdx < names.length; cIdx++) {
              const name = names[cIdx];
              const matchedCoWorker = findStaffByName(staff, name);
              if (matchedCoWorker) {
                const defaultCourse = (matchedCoWorker.default_course || '').trim();
                // コース番号が振られていない同行者は別途の行追加は不要
                if (!defaultCourse) {
                  continue;
                }

                const courseNum = Number(defaultCourse);
                let coWorkerDivision = '委託';
                if (defaultCourse !== '' && !isNaN(courseNum) && courseNum >= 1 && courseNum <= 26) {
                  coWorkerDivision = 'FTS';
                }

                const parentName = recordToSave.staff_name || '';
                const otherCoWorkers = names.filter(n => {
                  const cleanedN = n.trim();
                  return cleanedN !== name && cleanedN !== matchedCoWorker.name;
                });
                const childCoWorkers = [parentName, ...otherCoWorkers].filter(Boolean).join(', ');

                const childPayload: Schedule = {
                  ...recordToSave,
                  id: idVal * 1000 + cIdx + 1,
                  division: coWorkerDivision,
                  staff_id: matchedCoWorker.id,
                  staff_name: matchedCoWorker.name,
                  co_worker: childCoWorkers || null,
                  course: defaultCourse || null,
                  notes: `${recordToSave.notes || ''}\n\n[__parent_id:${idVal}__]`,
                  created_by: editorName,
                  updated_by: editorName,
                  created_at: nowIso,
                  updated_at: nowIso
                };
                updatedList.push(childPayload);
              }
            }
          }

          localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(updatedList));
          return updatedList;
        });
        return idVal;
      }

      let savedId: number | null = null;
      let finalParentRecord: any = null;
      if (isEdit) {
        const idVal = Number(payload.id);
        delete payload.id;
        res = await supabase.from('schedules').update(payload).eq('id', idVal).select();
        if (!res.error && res.data && res.data.length > 0) {
          savedId = res.data[0].id;
          finalParentRecord = res.data[0];
        }
      } else {
        delete payload.id;
        res = await supabase.from('schedules').insert([payload]).select();
        if (!res.error && res.data && res.data.length > 0) {
          savedId = res.data[0].id;
          finalParentRecord = res.data[0];
        }
      }

      if (res.error) {
        throw new Error('予定の保存に失敗しました。');
      }

      // 同行予定の自動同期処理（メタデータ方式）
      const touchedIds: number[] = savedId ? [Number(savedId), ...childIdsOf(Number(savedId))] : [];
      if (savedId && finalParentRecord) {
        // 1. 以前のこの予定に関連付けられていた同行子予定を一括削除
        await supabase
          .from('schedules')
          .delete()
          .like('notes', `%[__parent_id:${savedId}__]%`);

        // 2. 新しい同行者リストに基づいて子予定を同期生成
        const parentNotes = finalParentRecord.notes || '';
        const hasNoSync = parentNotes.includes('[__no_sync__]');

        const coWorkersStr = finalParentRecord.co_worker || '';
        if (!hasNoSync && coWorkersStr.trim() !== '') {
          // カンマまたは全角カンマや読点で分割してトリム
          const names = coWorkersStr.split(/[,、]/).map((n: string) => n.trim()).filter((n: string) => n !== '');
          const newCoWorkerSchedules: any[] = [];

          for (const name of names) {
            const matchedCoWorker = findStaffByName(staff, name);
            if (matchedCoWorker) {
              const defaultCourse = (matchedCoWorker.default_course || '').trim();
              // コース番号が振られていない同行者は別途の行追加は不要
              if (!defaultCourse) {
                continue;
              }

              // コース番号に基づいて区分を判定（1〜26はFTS、それ以外または未設定は委託）
              const courseNum = Number(defaultCourse);
              let coWorkerDivision = '委託';
              if (defaultCourse !== '' && !isNaN(courseNum) && courseNum >= 1 && courseNum <= 26) {
                coWorkerDivision = 'FTS';
              }

              // 同行者の項目（co_worker）の組み立て: 「親の対応者 ＋ 自分以外の他の同行者」
              const parentName = finalParentRecord.staff_name || '';
              const otherCoWorkers = names.filter((n: string) => {
                const cleanedN = n.trim();
                return cleanedN !== name && cleanedN !== matchedCoWorker.name;
              });
              const childCoWorkers = [parentName, ...otherCoWorkers].filter(Boolean).join(', ');

              // 子の予定レコードを作成
              const childPayload = {
                status: finalParentRecord.status,
                division: coWorkerDivision,
                type: finalParentRecord.type || null,
                box: finalParentRecord.box || null,
                unit_number: finalParentRecord.unit_number || null,
                // 物件名は親と完全に同一にする
                property_name: finalParentRecord.property_name,
                work_type: finalParentRecord.work_type || null,
                description: finalParentRecord.description || null,
                target_time: finalParentRecord.target_time || null,
                date: finalParentRecord.date,
                staff_id: matchedCoWorker.id,
                staff_name: matchedCoWorker.name,
                co_worker: childCoWorkers || null,
                course: defaultCourse || null,
                notes: `${finalParentRecord.notes || ''}\n\n[__parent_id:${savedId}__]`,
                is_transferred: finalParentRecord.is_transferred ?? 0
              };
              newCoWorkerSchedules.push(childPayload);
            }
          }

          if (newCoWorkerSchedules.length > 0) {
            const { data: children } = await supabase.from('schedules').insert(newCoWorkerSchedules).select('id');
            touchedIds.push(...(children || []).map(c => Number(c.id)));
          }
        }
      }

      // 履歴ログの保存
      await saveAuditLog(
        isEdit ? Number(scheduleData.id) : null,
        isEdit ? 'update' : 'create',
        scheduleData.property_name || '',
        isEdit ? `予定を更新しました: ${JSON.stringify(payload)}` : `予定を新規作成しました: ${JSON.stringify(payload)}`
      );

      await scheduleSync.syncNow(touchedIds);
      return savedId;
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
      throw err;
    }
  };
  const handleSaveSchedule = async (scheduleData: Partial<Schedule>): Promise<void> => {
    await saveScheduleForId(scheduleData);
  };

  const handleDeleteSchedule = async (id: number) => {
    if (blockedByDayClose(schedules.find(s => Number(s.id) === Number(id)))) return;
    if (String(id).startsWith('lrt:') || Number.isNaN(id)) {
      alert('この予定は LRT（工事進行管理）から読み込んだものなので、予定表では変更できません。\n変更は LRT で行ってください。');
      return;
    }
    try {
      // お試しモード時はローカル配列のみ更新
      if (isSandboxMode) {
        setSchedules(prev => {
          const updated = prev.filter(s => s.id !== id && !(s.notes && s.notes.includes(`[__parent_id:${id}__]`)));
          localStorage.setItem('field_app_sandbox_schedules', JSON.stringify(updated));
          return updated;
        });
        return;
      }

      const targetSched = schedules.find(s => s.id === id);
      
      // 子レコード（同行予定）の削除
      await supabase
        .from('schedules')
        .delete()
        .like('notes', `%[__parent_id:${id}__]%`);

      const res = await supabase.from('schedules').delete().eq('id', id);

      if (res.error) {
        throw new Error('予定の削除に失敗しました。');
      }

      // 履歴ログの保存
      await saveAuditLog(
        id,
        'delete',
        targetSched ? targetSched.property_name : '',
        '予定を削除しました。'
      );

      await scheduleSync.syncNow([id, ...childIdsOf(id)]);
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
      throw err;
    }
  };

  const handleClearAllSchedules = async () => {
    try {
      // お試しモード時はローカル配列のみ全削除
      if (isSandboxMode) {
        setSchedules([]);
        localStorage.setItem('field_app_sandbox_schedules', JSON.stringify([]));
        return;
      }

      const res = await supabase.from('schedules').delete().neq('id', -1);

      if (res.error) {
        throw new Error(res.error.message || '予定の全削除に失敗しました。');
      }

      // 履歴ログの保存
      await saveAuditLog(
        null,
        'clear_all',
        '全スケジュール',
        'すべてのスケジュールデータを一括削除しました。'
      );

      await fetchData(false);
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
      throw err;
    }
  };

  // 行動予定・月間予定の表示の切り替えタブ
  // 作業者は「表」だけ（切り替えは出さない。自分の予定は FE 画面で進める）。
  // 予定管理者の PC はガントを出さず「カード／表」のスイッチ（全員の 1 日はカードの時間軸で見る）。前にガントを開いていた人はカードで開く。
  // 予定管理者の携帯は「自分の予定」（同じ gantt の枠で出す DayScreen のカード）も残す
  const canManageDay = canManageSchedules(currentUserRole);
  const canViewAll = canViewSchedules(currentUserRole);
  const showAsk = !!user && canManageDay && askOpen;
  const isViewer = currentUserRole === 'viewer';
  // 「自分の予定」は管理者の PC 幅と閲覧者には出さない（閲覧者は自分の予定を持たない）
  const hideGantt = (canManageDay && !isMobile) || isViewer;
  const shownDayView: DayViewKey = !canViewAll ? 'table' : hideGantt && dayView === 'gantt' ? 'card' : dayView;
  const dayViewItems: ViewTabItem<DayViewKey>[] = [
    ...(hideGantt
      ? []
      : [{ key: 'gantt' as const, icon: <ListChecks size={16} />, label: '自分の予定', title: '自分の予定を進む順にカードで見る（開始・完了を押せる）' }]),
    { key: 'card', icon: <LayoutList size={16} />, label: 'カード', title: '担当ごとに訪問を横に並べる（中のボタンで時間軸に切り替え）' },
    { key: 'table', icon: <Table2 size={16} />, label: '表', title: '表で見る・編集する' },
  ];
  const monthViewItems: ViewTabItem<MonthViewKey>[] = [
    { key: 'table', icon: <Table2 size={16} />, label: '表', title: '表で見る・編集する' },
    { key: 'calendar', icon: <CalendarDays size={16} />, label: 'カレンダー', title: '担当×日で予定の中身を見る' },
    { key: 'heatmap', icon: <Grid3x3 size={16} />, label: 'ヒートマップ', title: '人ごとの混み具合を見る' },
    { key: 'closes', icon: <Lock size={16} />, label: '完了確定', title: '日ごと・拠点ごとに、予定完了確定したかを見る', badge: canManageDay ? dayCloseOverdue.length : undefined },
  ];

  // 携帯幅のヘッダーで「⋯」に入れる操作（PC 幅ではヘッダーに並ぶボタンと同じもの）
  const headerMoreItems: HeaderMoreItem[] = [
    { key: 'refresh', icon: <RefreshCw size={16} />, label: 'データを更新', onSelect: () => fetchData(false) },
    {
      key: 'sandbox',
      icon: <FlaskConical size={16} />,
      label: isSandboxMode ? 'お試しモードを終了' : 'お試しモード',
      onSelect: () => handleToggleSandboxMode(!isSandboxMode),
      active: isSandboxMode,
    },
    ...(canViewAll
      ? [
          {
            key: 'analytics',
            icon: <BarChart3 size={16} />,
            label: '集計分析',
            onSelect: () => setActiveTab('analytics'),
            active: activeTab === 'analytics',
          },
        ]
      : []),
  ];

  // 閲覧者は見るだけ。直す操作は画面に渡す入口でまとめて止める（画面側でもボタンを出さない）
  const viewerGuard = <F extends (...args: never[]) => unknown>(fn: F): F => {
    if (!isViewer) return fn;
    return ((() => {
      const now = Date.now();
      if (now - lastViewerDenyRef.current > 3000) {
        lastViewerDenyRef.current = now;
        alert('閲覧者の権限では予定を変更できません。');
      }
      return Promise.resolve();
    }) as unknown) as F;
  };
  const ro = {
    handleSaveSchedule: viewerGuard(handleSaveSchedule),
    handleDeleteSchedule: viewerGuard(handleDeleteSchedule),
    handleUpdateScheduleResult: viewerGuard(handleUpdateScheduleResult),
    handleAdminCheck: viewerGuard(handleAdminCheck),
    handleAdminCheckMany: viewerGuard(handleAdminCheckMany),
    handleSendBack: viewerGuard(handleSendBack),
    handleSendBackFixed: viewerGuard(handleSendBackFixed),
    handleReorderSchedules: viewerGuard(handleReorderSchedules),
    handleSetProgress: viewerGuard(handleSetProgress),
    handleTransferSchedules: viewerGuard(handleTransferSchedules),
    handleOpenAddModal: viewerGuard(handleOpenAddModal),
    handleLockSchedule: viewerGuard(handleLockSchedule),
    handleSandboxImport: viewerGuard(handleSandboxImport),
    // 閲覧者が予定を開くと、見るだけの詳細を出す。完了確定した日の予定も、確定を取り消すまでは誰でも見るだけ
    handleOpenEditModal: isViewer
      ? handleOpenDetailModal
      : (s: Schedule) => (scheduleDayClose(dayCloses, s) ? handleOpenDetailModal(s) : handleOpenEditModal(s)),
    openPasteImport: viewerGuard(() => setIsImportOpen(true)),
  };
  // 画面に渡す操作は、描画のたびに新しい関数になる。そのままだと月間予定表など大きい画面が、
  // 関係のない更新（FE の記録の取り直し・オンラインの人の出入りなど）のたびにまるごと描き直しになって重い（2026-12-23）。
  // 中身はいつも最新の ro を呼ぶ、形の変わらない入口にして渡す
  const roLatestRef = useRef(ro);
  useLayoutEffect(() => {
    roLatestRef.current = ro;
  });
  const callLatestRo = useCallback(
    (key: keyof typeof ro, args: unknown[]) => (roLatestRef.current[key] as (...a: unknown[]) => unknown)(...args),
    [],
  );
  const [stableRo] = useState(() => {
    const out = {} as Record<string, unknown>;
    for (const key of Object.keys(ro) as (keyof typeof ro)[]) {
      out[key] = (...args: unknown[]) => callLatestRo(key, args);
    }
    return out as typeof ro;
  });

  // 動態マップと FE画面は、PC の画面とスマホ専用の画面（MobileShell）の両方で使う
  const renderMapView = () => (
    <DynamicsMapView
      compact={isMobile}
      schedules={branchSchedulesWithLrt}
      staff={branchStaff}
      feEvents={feEvents}
      fePositions={fePositions}
      isSandbox={isSandboxMode}
      date={viewDate}
      onDateChange={setViewDate}
      currentUserRole={currentUserRole}
      currentStaffId={currentStaffId}
      onOpenEditModal={ro.handleOpenEditModal}
      onUpdateResult={ro.handleUpdateScheduleResult}
      onReorder={ro.handleReorderSchedules}
    />
  );
  const renderFeView = () => (
    <FeActionView
      schedules={schedulesWithLrt}
      onOpenLrt={setLrtDetailSchedule}
      staff={staff}
      currentStaffId={currentStaffId}
      isSandbox={isSandboxMode}
      isDemoLogin={typeof user?.id === 'string' && user.id.startsWith('demo-')}
      feEvents={feEvents}
      feUnavailable={feUnavailable}
      onRecorded={() => void refreshFeEvents()}
      onUpdateResult={(id, result, startedAt, completedAt) => ro.handleUpdateScheduleResult(id, result, startedAt, completedAt)}
      onSendBackFixed={ro.handleSendBackFixed}
      pushCard={isMobile ? <PushCard push={push} /> : undefined}
      onReorder={ro.handleReorderSchedules}
      closedFor={(s: Schedule) => !!scheduleDayClose(dayCloses, s)}
      onOpenSchedules={() => {
        // 今日の予定を表で開く（最初は自分の予定だけ）
        setOpenedFromFe(true);
        if (canManageDay) setDayView('table');
        setActiveTab('action');
      }}
    />
  );

  return (
    <div className={`app-container${showAsk && !isMobile ? ' is-ask-open' : ''}`}>
      {/* 未ログイン時のログインゲートウェイ */}
      {!user ? (
        <div className="login-gateway-container app-top-clear">
          <div className="login-card">
            <div className="login-brand">
              <WaypointLogo size={44} />
              <h2>Waypoint</h2>
            </div>
            <p className="login-brand-sub">現地対応予定・行動管理システム</p>
            {idleLoggedOut
              ? <p className="login-idle-note" role="status">2 時間操作が無かったため、ログアウトしました</p>
              : <p className="login-subtitle">続行するにはサインインしてください</p>}
            
            <button className="btn btn-primary btn-login-main" onClick={handleLogin}>
              {/* Microsoft のロゴ（4色の四角） */}
              <svg className="ms-logo" width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
                <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
                <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
              </svg>
              Microsoft アカウントでログイン
            </button>

            {/* デモログインは開発の画面（npm run dev）だけ。公開している画面には出さない */}
            {import.meta.env.DEV && (<>
            <div className="demo-login-divider">
              <span>またはデモ環境でテスト</span>
            </div>

            <div className="demo-login-buttons">
              <button className="btn btn-secondary" onClick={handleDemoAdminLogin}>
                開発者権限でデモログイン
              </button>
              <button className="btn btn-secondary" onClick={handleDemoManagerLogin}>
                予定管理者でデモログイン
              </button>
              <button className="btn btn-secondary" onClick={handleDemoUserLogin}>
                一般作業者でデモログイン
              </button>
              <button className="btn btn-secondary" onClick={handleDemoOsakaLogin} style={{ borderColor: '#f97316' }}>
                <OsakaIcon size={16} />
                黒川（大阪支店デモ）
              </button>
            </div>
            </>)}
          </div>
        </div>
      ) : (
        <>
          {isMobile && newVersion.show && <NewVersionBar floating onReload={() => window.location.reload()} onLater={newVersion.later} />}
          {isMobile ? (
            // スマホは専用の画面（iOS のリキッドグラス風）。PC の画面（ヘッダー・表など）は出さない（2026-12-21 上田さん）
            <MobileShell
              role={currentUserRole}
              branch={currentBranch}
              onSwitchBranch={handleSwitchBranch}
              date={viewDate}
              onDateChange={setViewDate}
              daySchedules={transferredSchedules}
              monthSchedules={branchSchedulesWithLrt}
              allSchedules={schedulesWithLrt}
              staff={branchStaff}
              profiles={profileCards}
              currentStaffId={currentStaffId}
              notifications={notifications.items}
              unread={notifications.unread}
              onMarkAllRead={notifications.markAllRead}
              onUpdateResult={ro.handleUpdateScheduleResult}
              onAdminCheck={canManageDay ? ro.handleAdminCheck : undefined}
              onSendBack={canManageDay && sendBackReady ? ro.handleSendBack : undefined}
              onOpenAdd={canManageDay ? () => ro.handleOpenAddModal(viewDate) : undefined}
              onOpenAsk={canManageDay ? () => setAskOpen(true) : undefined}
              onOpenSchedule={ro.handleOpenEditModal}
              closedFor={(s: Schedule) => !!scheduleDayClose(dayCloses, s)}
              onRefresh={() => fetchData(false)}
              onLogout={handleLogout}
              push={push}
              userName={selfEditorName}
              userAvatar={selfAvatarUrl}
              sandbox={isSandboxMode}
              onToggleSandbox={() => handleToggleSandboxMode(!isSandboxMode)}
              mapView={renderMapView()}
              feView={renderFeView()}
            />
          ) : (
          <>
          {/* 上の帯（新しい版・お試しモード）。「AIに頼む」を開いたときの並びが 1 行目＝帯、2 行目＝見出しなので、1 つにまとめる */}
          <div className="app-top-bars">
            {newVersion.show && <NewVersionBar onReload={() => window.location.reload()} onLater={newVersion.later} />}
            {/* お試しモード中バナー */}
            {isSandboxMode && (
              <div className="sandbox-banner">
                <div className="sandbox-banner-content">
                  <span className="sandbox-badge"><FlaskConical size={12} /> お試しモード中</span>
                  <span>本番データには一切影響しません。予定の追加・変更・削除・ドラッグ移動など自由にお試しいただけます。</span>
                </div>
                <div className="sandbox-banner-actions">
                  {sandboxImportEnabled && (
                    <button className="sandbox-btn-reset" onClick={handleLoadSandboxDay} title="見ている日の行動予定表（スプレッドシートの実データ）をお試しモードに読み込みます（開発用）">
                      <Download size={13} />
                      行動予定表を読み込む
                    </button>
                  )}
                  <button className="sandbox-btn-reset" onClick={handleResetSandboxData} title="最新の本番データ状態でリセットします">
                    <RefreshCw size={13} />
                    お試しデータをリセット
                  </button>
                  <button className="sandbox-btn-exit" onClick={() => handleToggleSandboxMode(false)} title="本番モードに戻ります">
                    本番モードに戻る
                  </button>
                </div>
              </div>
            )}
          </div>

          <header>
            <div className="logo-section">
              <WaypointLogo size={26} className="app-logo" />
              <h1 title="Waypoint｜現地対応予定・行動管理システム">Waypoint</h1>
              <span className="app-subtitle">現地対応予定・行動管理</span>
              <span className="badge badge-dev">
                {`${roleLabel(currentUserRole)}環境`}
              </span>

            </div>

            {/* 切り替えタブ（広い画面では画面の中央線上に置く）と、その右の FE画面ボタン。
                作業者は FE画面と行動予定（表）だけなので、2 つをアイコンのスイッチで切り替える */}
            <div className="header-center">
            {!canViewAll ? (
              <div className="header-switch">
                <ViewTabs
                  ariaLabel="画面の切り替え"
                  iconOnly
                  value={activeTab === 'fe' ? 'fe' : 'action'}
                  onChange={key => { setDayFocusStaffId(null); setActiveTab(key); }}
                  items={[
                    { key: 'fe' as const, icon: <Smartphone size={18} />, label: 'FE画面', title: '出発・到着・作業完了を押して記録' },
                    { key: 'action' as const, icon: <Table2 size={18} />, label: '行動予定', title: '今日の予定を表で見る（最初は自分の予定だけ）' },
                  ]}
                />
              </div>
            ) : (
            <>
            <div className="nav-tabs">
              <button
                className={`tab-btn tab-icon-only tab-action ${activeTab === 'action' ? 'active' : ''}`}
                onClick={() => { setDayFocusStaffId(null); setActiveTab('action'); }}
                title="行動予定"
                aria-label="行動予定"
              >
                <ListChecks size={18} />
              </button>
              {canViewAll && (
                <button
                  className={`tab-btn tab-icon-only tab-month ${activeTab === 'month' ? 'active' : ''}`}
                  onClick={() => setActiveTab('month')}
                  title="月間予定"
                  aria-label="月間予定"
                >
                  <CalendarDays size={18} />
                </button>
              )}
              {canViewAll && (
                <button
                  className={`tab-btn tab-icon-only tab-map ${activeTab === 'map' ? 'active' : ''}`}
                  onClick={() => setActiveTab('map')}
                  title="動態マップ"
                  aria-label="動態マップ"
                >
                  <MapPinned size={18} />
                </button>
              )}
              {canManageDay && (
                <button
                  className={`tab-btn tab-icon-only tab-alcohol ${activeTab === 'alcohol' ? 'active' : ''}`}
                  onClick={() => setActiveTab('alcohol')}
                  title="アルコールチェック"
                  aria-label="アルコールチェック"
                >
                  <Wine size={18} />
                </button>
              )}
            </div>

            {/* FE のスマホ画面（切り替えタブとは別のアイコンボタン）。閲覧者には出さない */}
            {!isViewer && (
            <button
              type="button"
              className={`btn-fe-screen ${activeTab === 'fe' ? 'active' : ''}`}
              onClick={() => setActiveTab('fe')}
              title="FE画面（出発・到着・作業完了を押して記録）"
              aria-label="FE画面"
              aria-pressed={activeTab === 'fe'}
            >
              <Smartphone size={18} />
            </button>
            )}
            </>
            )}
            </div>

            <div className="header-actions">
              {canManageDay && (
                <button
                  type="button"
                  className="btn-ask"
                  onClick={() => setAskOpen(v => !v)}
                  title="AIに頼む（話しかけて予定を足す）"
                  aria-label="AIに頼む"
                  aria-expanded={showAsk}
                >
                  <Sparkles size={16} />
                  <span>AIに頼む</span>
                </button>
              )}
              {/* グループ1: 作業・表示操作 */}
              <button className="btn btn-secondary header-desktop-only" onClick={() => fetchData(false)} title="データを更新">
                <RefreshCw size={16} />
              </button>

              {/* お試しモード切り替えトグルボタン */}
              <button
                type="button"
                className={`btn-sandbox-toggle header-desktop-only ${isSandboxMode ? 'active' : ''}`}
                onClick={() => handleToggleSandboxMode(!isSandboxMode)}
                title={isSandboxMode ? 'お試しモードを終了して本番モードに戻る' : '本番データに影響しないお試しモードを開始する'}
              >
                <FlaskConical size={16} />
                <span>{isSandboxMode ? 'お試し中' : 'お試しモード'}</span>
              </button>

              {/* 画面表示サイズ（ズーム）コントロール */}
              <div className="zoom-controller header-desktop-only" title="画面表示サイズ変更（文字・表全体の拡大縮小）">
                <button
                  type="button"
                  className="btn-zoom"
                  onClick={handleZoomOut}
                  disabled={zoomLevel <= 80}
                  title="縮小 (最小80%)"
                >
                  <ZoomOut size={14} />
                </button>
                <button
                  type="button"
                  className="btn-zoom-value"
                  onClick={handleResetZoom}
                  title="クリックで標準(100%)にリセット"
                >
                  {zoomLevel}%
                </button>
                <button
                  type="button"
                  className="btn-zoom"
                  onClick={handleZoomIn}
                  disabled={zoomLevel >= 125}
                  title="拡大 (最大125%)"
                >
                  <ZoomIn size={14} />
                </button>
              </div>

              <div className="header-divider header-desktop-only"></div>

              {/* グループ2: 業務・マスタ管理 */}
              {canManageSchedules(currentUserRole) && !isSandboxMode && (
                <NotificationBadge
                  items={notifications.items}
                  unread={notifications.unread}
                  onOpen={handleOpenNotice}
                  onMarkAllRead={notifications.markAllRead}
                />
              )}
              {canViewAll && (
                <button
                  className={`btn header-desktop-only ${activeTab === 'analytics' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setActiveTab('analytics')}
                  title="集計分析を開く"
                >
                  <BarChart3 size={16} />
                </button>
              )}



              {/* 携帯幅: 上のボタンを隠し、この「⋯」にまとめる */}
              <HeaderMoreMenu items={headerMoreItems} />

              {/* アカウント表示エリア */}
              {/* Azure (Entra ID) ログインは user_metadata に写真URLを返さないため、
                  スタッフ一覧と同じく talkscript-flow profiles 由来の avatar_url にメールで突合する */}
              <div className="user-profile-section" ref={userMenuRef}>
                <div 
                  className="user-profile-trigger" 
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  title={`アカウント: ${user.user_metadata?.full_name || user.email}`}
                  aria-expanded={showUserMenu}
                >
                  {(() => {
                    const loginEmail = (user.email || '').toLowerCase().trim();
                    const matchedProfileAvatar = loginEmail
                      ? profileAvatarByEmail[loginEmail] ||
                        staff.find(s => s.email && s.email.toLowerCase().trim() === loginEmail)?.avatar_url
                      : undefined;
                    const avatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture || matchedProfileAvatar;
                    return avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={user.user_metadata?.full_name || 'User'}
                      className="user-avatar"
                    />
                  ) : (
                    <div className="user-avatar-fallback">
                      {user.user_metadata?.full_name ? user.user_metadata.full_name.substring(0, 1) : 'U'}
                    </div>
                  );
                  })()}
                  {releaseUnseen && <span className="avatar-news-dot" title="まだ見ていない更新のお知らせがあります" />}
                  <span className={`avatar-branch-badge is-${currentBranch}`} title={currentBranch === 'tokyo' ? '東京（東日本）の管理画面' : '大阪（西日本）の管理画面'}>
                    {currentBranch === 'tokyo' ? <TokyoIcon size={10} /> : <OsakaIcon size={10} />}
                  </span>
                  {showUserMenu && (
                    <div className="user-menu-dropdown">
                      <div className="user-menu-info">
                        <div className="user-menu-name-row">
                          <p className="user-menu-name">{user.user_metadata?.full_name || 'ユーザー'}</p>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={theme === 'dark'}
                            className={`theme-switch${theme === 'dark' ? ' is-dark' : ''}`}
                            onClick={e => {
                              e.stopPropagation();
                              setTheme(theme === 'light' ? 'dark' : 'light');
                            }}
                            title={theme === 'light' ? 'ダークモードにする' : 'ライトモードにする'}
                            aria-label="ダークモード"
                          >
                            <span className="theme-switch-knob">{theme === 'dark' ? <Moon size={12} /> : <Sun size={12} />}</span>
                          </button>
                        </div>
                        <p className="user-menu-email">{user.email}</p>
                        <p className="user-menu-role">権限: {roleLabel(currentUserRole)}</p>
                      </div>
                      {/* 東京／大阪の切り替えは予定管理者だけ。作業者は所属拠点に固定 */}
                      {canManageSchedules(currentUserRole) && (
                      <>
                      <div className="user-menu-divider"></div>
                      <div className="user-menu-section-title">管理画面</div>
                      {(['tokyo', 'osaka'] as const).map(b => (
                        <button
                          key={b}
                          type="button"
                          className={`user-menu-item branch-option is-${b}${currentBranch === b ? ' is-active' : ''}`}
                          onClick={e => {
                            e.stopPropagation();
                            handleSwitchBranch(b);
                            setShowUserMenu(false);
                          }}
                          aria-pressed={currentBranch === b}
                        >
                          {b === 'tokyo' ? <TokyoIcon size={16} /> : <OsakaIcon size={16} />}
                          <span>{b === 'tokyo' ? '東京（東日本）' : '大阪（西日本）'}</span>
                          {currentBranch === b && <Check size={16} className="branch-option-check" />}
                        </button>
                      ))}
                      </>
                      )}
                      <div className="user-menu-divider"></div>
                      {currentUserRole === 'developer' && (
                        <button
                          type="button"
                          className={`user-menu-item menu-action${activeTab === 'master_management' ? ' is-active' : ''}`}
                          onClick={e => {
                            e.stopPropagation();
                            setActiveTab('master_management');
                            setShowUserMenu(false);
                          }}
                        >
                          <Settings size={16} />
                          <span>設定（マスタ管理）</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="user-menu-item menu-action"
                        onClick={e => {
                          e.stopPropagation();
                          openWhatsNew();
                          setShowUserMenu(false);
                        }}
                      >
                        <Megaphone size={16} />
                        <span>更新のお知らせ</span>
                        {releaseUnseen && <span className="menu-news-dot" aria-label="新着あり" />}
                      </button>
                      <button
                        type="button"
                        className="user-menu-item menu-action"
                        onClick={e => {
                          e.stopPropagation();
                          setIsHelpGuideOpen(true);
                          setShowUserMenu(false);
                        }}
                      >
                        <HelpCircle size={16} />
                        <span>操作ガイド</span>
                        <kbd className="menu-kbd">?</kbd>
                      </button>
                      <div className="user-menu-divider"></div>
                      <button className="user-menu-item logout-btn" onClick={handleLogout}>
                        ログアウト
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

          </header>

          <main className="main-content">
            {loading && schedules.length === 0 ? (
              <SpinnerBlock />
            ) : error ? (
              <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem', padding: '3rem', textAlign: 'center' }}>
                <AlertCircle size={48} style={{ color: 'var(--danger)' }} />
                <h3 style={{ fontSize: '1.25rem', fontWeight: 600 }}>接続エラー</h3>
                <p style={{ color: 'var(--text-secondary)', maxWidth: '400px' }}>{error}</p>
                <button className="btn btn-primary" onClick={() => fetchData(false)}>
                  再試行する
                </button>
              </div>
            ) : (
              <div
                className="main-view-container"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  flex: 1,
                  minHeight: 0,
                  height: '100%',
                  boxSizing: 'border-box',
                }}
              >
                {loading && (
                  <div className="loading-overlay">
                    <Spinner size={32} />
                  </div>
                )}
                {activeTab === 'action' && canViewAll && (
                  // 表示の切り替えの右（本日の残件数の上）に、いまオンラインの人を東・西に分けて出す
                  <div className="day-view-bar">
                    <ViewTabs
                      ariaLabel="行動予定の表示"
                      items={dayViewItems}
                      value={shownDayView}
                      onChange={setDayView}
                      iconOnly
                    />
                    <OnlinePeople groups={onlineGroups} branch={currentBranch} />
                  </div>
                )}
                {/* 通知の帯は表示の切り替えの下にまとめて並べる（LRT が上、完了確定していない日が下） */}
                {lrtError && (
                  <LrtErrorBar error={lrtError} onReload={loadLrtSchedules} onRelogin={() => void handleLogout()} />
                )}
                {activeTab === 'action' && canManageDay && (
                  <DayCloseReminderBar
                    days={dayCloseOverdue}
                    onJump={openDayToClose}
                    onOpenList={() => {
                      setMonthView('closes');
                      setActiveTab('month');
                    }}
                  />
                )}
                {activeTab === 'month' && canViewAll && (
                  <ViewTabs
                    ariaLabel="月間予定の表示"
                    items={monthViewItems}
                    value={monthView}
                    onChange={setMonthView}
                  />
                )}
                {activeTab === 'action' && shownDayView === 'gantt' && (
                  <DayScreen
                    schedules={transferredSchedules}
                    staff={branchStaff}
                    profiles={profileCards}
                    role={currentUserRole}
                    currentStaffId={currentStaffId}
                    date={viewDate}
                    onDateChange={(d) => {
                      setViewDate(d);
                      setDayFocusStaffId(null);
                    }}
                    focusStaffId={dayFocusStaffId}
                    onOpenEdit={ro.handleOpenEditModal}
                    onOpenDetail={handleOpenDetailModal}
                    onUpdateResult={ro.handleUpdateScheduleResult}
                    feEvents={feEvents}
                  />
                )}
                {canViewAll && activeTab === 'month' && (monthView === 'calendar' || monthView === 'heatmap') && (
                  <MonthView
                    mode={monthView}
                    schedules={branchSchedulesWithLrt}
                    staff={branchStaff}
                    onOpenAdd={stableRo.handleOpenAddModal}
                    onOpenEdit={stableRo.handleOpenEditModal}
                    onTransfer={stableRo.handleTransferSchedules}
                    onOpenPasteImport={stableRo.openPasteImport}
                    readOnly={isViewer}
                    onJumpToDay={(d, staffId) => {
                      setViewDate(d);
                      setDayFocusStaffId(staffId);
                      setDayView('gantt');
                      setActiveTab('action');
                    }}
                  />
                )}
                {activeTab === 'action' && shownDayView !== 'gantt' && (
                  <GridView
                    profiles={profileCards}
                    viewMode={shownDayView}
                    initialMyScheduleOnly={!canViewAll || openedFromFe}
                    feEvents={feEvents}
                    onUpdateResult={ro.handleUpdateScheduleResult}
                    onAdminCheck={ro.handleAdminCheck}
                    onAdminCheckMany={ro.handleAdminCheckMany}
                    onSendBack={canManageDay && sendBackReady ? ro.handleSendBack : undefined}
                    onFocusSchedule={handleOpenNotice}
                    onReorder={ro.handleReorderSchedules}
                    onSetProgress={ro.handleSetProgress}
                    loadStatusHistory={loadStatusHistory}
                    viewDate={viewDate}
                    onViewDateChange={setViewDate}
                    focusRequest={focusRequest}
                    ghost={showAsk ? askGhost : null}
                    dayClose={dayCloseUnavailable ? undefined : findDayClose(dayCloses, viewDate, currentBranch)}
                    onCloseDay={!dayCloseUnavailable && canManageDay ? handleCloseDay : undefined}
                    onReopenDay={!dayCloseUnavailable && canManageDay ? handleReopenDay : undefined}
                    schedules={transferredSchedules}
                    staff={branchStaff}
                    workTypes={workTypes}
                    onOpenAddModal={ro.handleOpenAddModal}
                    onOpenEditModal={ro.handleOpenEditModal}
                    onSave={ro.handleSaveSchedule}
                    onDelete={ro.handleDeleteSchedule}
                    currentUserRole={currentUserRole}
                    currentStaffId={currentStaffId}
                    currentUserName={user?.user_metadata?.full_name || user?.user_metadata?.name || staff.find(s => s.id === currentStaffId)?.name || '担当者'}
                    activeLocks={liveLocks}
                    onLockSchedule={ro.handleLockSchedule}
                    onUnlockSchedule={handleUnlockSchedule}
                    zoomLevel={zoomLevel}
                  />
                )}
                {canViewAll && activeTab === 'map' && (
                  renderMapView()
                )}
                {canManageDay && activeTab === 'alcohol' && <AlcoholView isSandbox={isSandboxMode} staff={staff} />}
                {activeTab === 'fe' && (
                  renderFeView()
                )}
                {canViewAll && activeTab === 'month' && monthView === 'closes' && (
                  <DayCloseMonth
                    closes={dayCloses}
                    schedules={displaySchedules}
                    today={jstDate()}
                    initialMonth={viewDate.slice(0, 7)}
                    unavailable={dayCloseUnavailable}
                    onJumpToDay={(d, b) => {
                      setViewDate(d);
                      if (b !== currentBranch) handleSwitchBranch(b);
                      if (canManageDay) setDayView('table');
                      setActiveTab('action');
                    }}
                  />
                )}
                {canViewAll && activeTab === 'month' && monthView === 'table' && (
                  <CalendarView
                    profiles={profileCards}
                    viewMode="table"
                    schedules={branchSchedulesWithLrt}
                    staff={branchStaff}
                    onOpenAddModal={stableRo.handleOpenAddModal}
                    onOpenEditModal={stableRo.handleOpenEditModal}
                    onSave={stableRo.handleSaveSchedule}
                    onDelete={stableRo.handleDeleteSchedule}
                    workTypes={workTypes}
                    onTransferSchedules={stableRo.handleTransferSchedules}
                    onOpenPasteImportModal={stableRo.openPasteImport}
                    currentUserRole={currentUserRole}
                    currentUserName={user?.user_metadata?.full_name || user?.user_metadata?.name || staff.find(s => s.id === currentStaffId)?.name || '担当者'}
                    activeLocks={liveLocks}
                    onLockSchedule={stableRo.handleLockSchedule}
                    onUnlockSchedule={handleUnlockSchedule}
                    zoomLevel={zoomLevel}
                    sheetSyncEnabled={currentBranch === 'tokyo'}
                    showAllStaffRows={currentBranch === 'osaka'}
                    holidayDutyBranch={currentBranch}
                    readOnly={isViewer}
                  />
                )}
                {currentUserRole === 'developer' && activeTab === 'master_management' && (
                  <MasterManagementView
                    currentUserRole={currentUserRole}
                    staff={staff}
                    workTypes={workTypes}
                    onRefresh={() => fetchData(false)}
                    onClearSchedules={handleClearAllSchedules}
                    presence={presenceMap}
                  />
                )}
                {canViewAll && activeTab === 'analytics' && (
                  <AnalyticsView
                    schedules={branchSchedules}
                    staff={branchStaff}
                  />
                )}
              </div>
            )}
          </main>
          </>
          )}


          {canManageDay && (
            <AskPanel
              open={showAsk}
              onClose={() => setAskOpen(false)}
              staff={branchStaff}
              schedules={branchSchedulesWithLrt}
              branch={currentBranch}
              feEvents={feEvents}
              workTypes={fieldWorkTypeNames(workTypes)}
              viewDate={viewDate}
              onViewDate={setViewDate}
              onGhost={setAskGhost}
              onAdd={saveScheduleForId}
              onUndo={ro.handleDeleteSchedule}
              isClosed={d => !!scheduleDayClose(dayCloses, { date: d, branch: currentBranch, notes: '' } as Pick<Schedule, 'date' | 'branch' | 'notes'>)}
              transferred={activeTab === 'month' && !isMobile ? 0 : 1}
            />
          )}
          <AreaFocus enabled={activeTab === 'action' || activeTab === 'month'} />
          <ScheduleModal
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            staff={branchStaff}
            schedules={branchSchedulesWithLrt}
            branch={currentBranch}
            feEvents={feEvents}
            selectedDate={selectedDate}
            selectedSchedule={selectedSchedule}
            onSave={ro.handleSaveSchedule}
            onDelete={ro.handleDeleteSchedule}
            workTypes={workTypes}
            currentUserEmail={user?.email || 'system'}
            currentUserName={user?.user_metadata?.full_name || user?.user_metadata?.name || staff.find(s => s.email && s.email.toLowerCase() === (user?.email || '').toLowerCase())?.name || ''}
            defaultTransferred={activeTab === 'month' ? 0 : 1}
            lockedBy={selectedSchedule && typeof selectedSchedule.id === 'number' ? liveLocks[selectedSchedule.id] ?? null : null}
            readOnly={modalReadOnly || isViewer}
            currentUserRole={currentUserRole}
            prefill={selectedSchedule ? null : addPrefill}
          />

          <LrtDetailModal schedule={lrtDetailSchedule} onClose={() => setLrtDetailSchedule(null)} />

          <PasteImportModal
            isOpen={isImportOpen}
            onClose={() => setIsImportOpen(false)}
            onImportSuccess={() => fetchData(false)}
            staff={branchStaff}
            userEmail={user?.email || 'system'}
            isSandboxMode={isSandboxMode}
            existingSchedules={branchSchedules}
            onSandboxImport={ro.handleSandboxImport}
            currentBranch={currentBranch}
          />

          {confirmAppElement}
          <NotificationToast
            key={notifications.latest?.id ?? 'none'}
            notice={isModalOpen || isImportOpen || isHelpGuideOpen ? null : notifications.latest}
            onOpen={handleOpenNotice}
            onCheck={id => void ro.handleAdminCheck(id, true)}
            onClose={notifications.dismissLatest}
          />

          <HelpGuideModal
            isOpen={isHelpGuideOpen}
            onClose={() => setIsHelpGuideOpen(false)}
          />

          <WhatsNewModal
            isOpen={!!whatsNew}
            seenId={whatsNew?.seenBefore ?? null}
            onClose={() => setWhatsNew(null)}
          />


        </>
      )}
    </div>
  );
}

export default App;

