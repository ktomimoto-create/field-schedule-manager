import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { createDayWindow } from '../utils/dayWindow';
import { WindowedDay } from './WindowedDay';
import { cellWorkTypeNames } from '../utils/workTypeOptions';
import type { Schedule, Staff, WorkType, UserRole, Branch } from '../types';
import { getShortName, findStaffByName, toHalfWidth, normalizeTargetTime, splitCoWorkers, compareSchedules, cleanMetadata, isLrtSchedule, resolveScheduleBranch } from '../types';
import { findProfileInBranch, type ProfileCard } from '../utils/staffBranch';
import { isCancelledSchedule, isPendingTransfer } from '../utils/result';
import { orderFinishedFirstByStaff } from '../utils/finishedOrder';
import { cancelFieldsOf, hasCancelReason, readAssigneeInput } from '../utils/assigneeInput';
import { isAlsokName, tidyConsignName } from '../utils/consignNames';

/** 対応者のプルダウンの「キャンセル」 */
const CANCEL_OPTION = '__cancel__';
import { buildFcAutofillPatch } from '../utils/fcAutofill';
import { getFreeRowStaff, matchesStaffCourse } from '../utils/freeRowStaff';
import { applyHolidayDuty, fetchHolidayDuty, holidayCompanions, isOffDay, type HolidayDuty } from '../utils/holidayDuty';
import { getHolidaySet } from '../utils/holidays';
import { DIVISION_FILTER_OPTIONS, keepRowForDivision } from '../utils/remainingCount';

import { ChevronLeft, ChevronRight, Edit2, Plus, Search, Lock, LayoutList, Table2, ChevronDown, CalendarCheck, WrapText, ClipboardPaste, Check, Calendar as CalendarIcon, Megaphone, ArrowRightLeft, Undo2, Redo2 } from 'lucide-react';
import { CompactScheduleCard, StaffAvatar } from './ScheduleCards';
import { LeaveGroups } from './shared/LeaveGroups';
import { WorkKindCounts } from './shared/WorkKindCounts';
import { countWorkKinds } from '../utils/workKindCount';
import { leaveGroupsOf, leaveText } from '../utils/leavePeople';
import { StaffLaneBoard } from './StaffLaneBoard';
import { CopyTextButton, UnitNumberCell } from './shared/CopyTextButton';
import { copyDoneMessage, unitAndPropertyText } from '../utils/copyText';
import { BoxChip, FcPropertyName, FcRequestNumber, NameBadge, PersonBlockHead, PlaceChip, PrefChip, TypeChip, WorkTypeChip } from './shared/ScheduleCells';
import { personBlocks, type PersonBlock } from '../utils/personBlocks';
import { PersonBlockIcon } from './icons/PersonBlockIcon';
import { AddedBadge } from './shared/AddedBadge';
import { usePlaceLabel } from '../utils/usePlaceLabel';
import { currentTypeBoxOf, useTypeBox } from '../utils/useTypeBox';
import { typeBoxForExport } from '../utils/unitSpec';
import { Select } from './shared/Select';
import DatePicker from './shared/DatePicker';
import { useSheetSync } from '../hooks/useSheetSync';
import { SheetRemnantRow, SheetNoticeBar } from './shared/SheetSync';
import { useConfirm } from './shared/useConfirm';

// 予定の無い行（空き行）に貼り付けた、まだ作っていない予定。key は空き行の仮の id
type NewRowDraft = {
  key: string;
  date: string;
  /** 貼り付けた列（黄色の点線で出す） */
  fields: Partial<Schedule>;
  /** 作るときの対応者・コース・区分（空き行の人、または貼り付けた対応者） */
  base: Partial<Schedule>;
};
import { CellDiffList } from './shared/CellDiffList';
import { applyDraft, beforeOf, cellDiffs, conflictsOf, draftHas, effectiveChanges, emptyHistory, mergeDraft, pushHistory, redoStep, undoStep, type CellChange, type CellHistory } from '../utils/cellEdits';
import { dayRowSlot, remnantInsertAt } from '../utils/sheetSync';
import './CalendarView.css';

// ローカルタイムゾーン基準で YYYY-MM-DD 形式の日付文字列を生成する
const getLocalDateString = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

interface CellCoordinate {
  dateStr: string;
  rowIndex: number;
  field: keyof Schedule;
}

interface GroupedSchedule {
  key: string;
  work_type: string;
  target_time: string | null;
  property_name: string;
  staff_names: string[];
  items: Schedule[];
}

const groupFreeSpaceSchedules = (schedulesList: Schedule[]): GroupedSchedule[] => {
  const groups: Record<string, GroupedSchedule> = {};
  
  schedulesList.forEach(s => {
    const isHoliday = s.work_type === '休暇';
    const groupKey = isHoliday 
      ? (s.work_type || '休暇') 
      : `${s.work_type || '社内'}-${s.target_time || '指定なし'}-${s.property_name}`;
    
    if (!groups[groupKey]) {
      groups[groupKey] = {
        key: groupKey,
        work_type: s.work_type || '社内',
        target_time: s.target_time,
        property_name: s.property_name,
        staff_names: [],
        items: []
      };
    }
    
    const isAlreadyAdded = groups[groupKey].items.some(item => item.id === s.id);
    if (!isAlreadyAdded) {
      if (s.staff_name) {
        const shortName = getShortName(s.staff_name);
        if (shortName && !groups[groupKey].staff_names.includes(shortName)) {
          groups[groupKey].staff_names.push(shortName);
        }
      }
      groups[groupKey].items.push(s);
    }
  });
  
  return Object.values(groups);
};

const isTempSchedule = (sched: Schedule) => {
  return typeof sched.id === 'string' && sched.id.startsWith('temp-');
};

// 休日出勤表の覚え（拠点|から|まで → 表と、その中身の印）。画面を切り替えて戻ったとき、読み直しを待たずに使う
const holidayDutyCache = new Map<string, { duty: HolidayDuty; sig: string }>();
const holidayDutySignature = (d: HolidayDuty): string =>
  JSON.stringify([
    [...d.days].sort(),
    [...d.staffIdsByDate.entries()].map(([date, ids]) => [date, [...ids].sort((a, b) => a - b)]).sort(),
    [...d.companionsByDate.entries()].sort(),
  ]);

// 対象月の全週のデータを生成する (月曜日開始)
const getWeeksInMonth = (date: Date) => {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-indexed

  // 月の1日
  const firstDay = new Date(year, month, 1);
  // 月の末日
  const lastDay = new Date(year, month + 1, 0);

  // 第1週の月曜日を計算
  const firstDayOfWeek = firstDay.getDay();
  const firstWeekMondayDiff = firstDay.getDate() - firstDayOfWeek + (firstDayOfWeek === 0 ? -6 : 1);
  const startOfFirstWeek = new Date(year, month, firstWeekMondayDiff);

  // 最終週の日曜日を計算
  const lastDayOfWeek = lastDay.getDay();
  const lastWeekSundayDiff = lastDay.getDate() + (lastDayOfWeek === 0 ? 0 : 7 - lastDayOfWeek);
  const endOfLastWeek = new Date(year, month, lastWeekSundayDiff);

  // 週のリストを生成
  const weeksList = [];
  let currentWeekStart = new Date(startOfFirstWeek);

  while (currentWeekStart <= endOfLastWeek) {
    const weekDays = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(currentWeekStart);
      d.setDate(currentWeekStart.getDate() + i);
      const dateStr = getLocalDateString(d);
      return {
        date: d,
        dateStr,
        dayName: ['月', '火', '水', '木', '金', '土', '日'][i]
      };
    });
    weeksList.push(weekDays);
    
    // 次の週へ進む
    currentWeekStart.setDate(currentWeekStart.getDate() + 7);
  }

  return weeksList;
};

// 2025年〜2027年の日本の祝日・振替休日マップ
const JAPANESE_HOLIDAYS_MAP: Record<string, string> = {
  // 2025年
  '2025-01-01': '元日', '2025-01-13': '成人の日', '2025-02-11': '建国記念の日', '2025-02-23': '天皇誕生日', '2025-02-24': '振替休日',
  '2025-03-20': '春分の日', '2025-04-29': '昭和の日', '2025-05-03': '憲法記念日', '2025-05-04': 'みどりの日', '2025-05-05': 'こどもの日',
  '2025-05-06': '振替休日', '2025-07-21': '海の日', '2025-08-11': '山の日', '2025-09-15': '敬老の日', '2025-09-23': '秋分の日',
  '2025-10-13': 'スポーツの日', '2025-11-03': '文化の日', '2025-11-23': '勤労感謝の日', '2025-11-24': '振替休日',
  // 2026年
  '2026-01-01': '元日', '2026-01-12': '成人の日', '2026-02-11': '建国記念の日', '2026-02-23': '天皇誕生日', '2026-03-21': '春分の日',
  '2026-04-29': '昭和の日', '2026-05-03': '憲法記念日', '2026-05-04': 'みどりの日', '2026-05-05': 'こどもの日', '2026-05-06': '振替休日',
  '2026-07-20': '海の日', '2026-08-11': '山の日', '2026-09-21': '敬老の日', '2026-09-22': '国民の休日', '2026-09-23': '秋分の日',
  '2026-10-12': 'スポーツの日', '2026-11-03': '文化の日', '2026-11-23': '勤労感謝の日',
  // 2027年
  '2027-01-01': '元日', '2027-01-11': '成人の日', '2027-02-11': '建国記念の日', '2027-02-23': '天皇誕生日', '2027-03-21': '春分の日',
  '2027-03-22': '振替休日', '2027-04-29': '昭和の日', '2027-05-03': '憲法記念日', '2027-05-04': 'みどりの日', '2027-05-05': 'こどもの日',
  '2027-07-19': '海の日', '2027-08-11': '山の日', '2027-09-20': '敬老の日', '2027-09-23': '秋分の日', '2027-10-11': 'スポーツの日',
  '2027-11-03': '文化の日', '2027-11-23': '勤労感謝の日'
};

const parseTSV = (text: string): string[][] => {
  const result: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === '\t') {
        row.push(field);
        field = '';
      } else if (char === '\r') {
        if (nextChar === '\n') {
          i++;
        }
        row.push(field);
        result.push(row);
        row = [];
        field = '';
      } else if (char === '\n') {
        row.push(field);
        result.push(row);
        row = [];
        field = '';
      } else {
        field += char;
      }
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field);
    result.push(row);
  }

  return result
    .map(r => r.map(cell => cell.trim()))
    .filter(r => r.some(cell => cell !== ''));
};

// TSVコピー時にセル内改行・タブ・ダブルクォートを適切にエスケープするヘルパー
const formatTsvCell = (val: any): string => {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes('\t') || str.includes('\n') || str.includes('\r') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const NO_SCHEDULES: Schedule[] = [];

// コピーする 1 マスの中身。タイプ・BOX が空なら、画面に出ている物件マスタの値を入れる
const tsvCellOf = (s: Schedule, field: keyof Schedule): string =>
  formatTsvCell(field === 'type' || field === 'box' ? typeBoxForExport(s, currentTypeBoxOf(s))[field] : s[field]);

// インライン直接入力用の軽量コンポーネント (キー入力による親全体の再レンダリングを防止)
interface InlineInputProps {
  initialValue: string;
  field: keyof Schedule;
  workTypes: WorkType[];
  onSave: (val: string) => void;
  onCancel: () => void;
}

const InlineInput: React.FC<InlineInputProps> = ({
  initialValue,
  field,
  workTypes,
  onSave,
  onCancel
}) => {
  const [value, setValue] = React.useState(initialValue);
  // 保存・やめるは 1 回だけ（Enter で閉じたあとの blur でもう一度保存しない）
  const doneRef = React.useRef(false);
  const finish = (save: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (save) onSave(value); else onCancel();
  };

  if (field === 'work_type') {
    return (
      <Select
        className="inline-edit-select"
        value={value}
        onChange={setValue}
        onBlur={() => finish(true)}
        autoFocus
        placeholder={value}
        options={cellWorkTypeNames(workTypes, initialValue).map(name => ({ value: name, label: name }))}
        aria-label="種別"
      />
    );
  }

  return (
    <input
      type="text"
      className="inline-edit-input"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        // 行動予定表と同じ: Enter・Tab で確かめて保存、Esc でやめる
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
        }
      }}
      autoFocus
    />
  );
};

// 月間の表の 1 日分の列幅（px）。日の枠の幅はこの合計から決める（--day-table-width）。
// 枠を別の数字で持つと、列を広げたときに右端の備考が枠の外に出て切れる（2026-12-23）
const MONTH_COLS = [
  { key: 'request_number', width: 100 },
  { key: 'type', width: 80 }, // タイプのバッジが入る幅。行動予定表と同じ
  { key: 'box', width: 56 }, // 3 桁のバッジが入る幅。行動予定表と同じ
  { key: 'unit_number', width: 65 },
  { key: 'property_name', width: 222 }, // 物件名 200px ＋ コピーのボタン 22px（すき間を含む）
  { key: 'work_type', width: 105 }, // 「依頼者承認済」が入る幅
  { key: 'description', width: 250 },
  { key: 'target_time', width: 75 },
  { key: 'staff_name', width: 115 },
  { key: 'area', width: 104 }, // 「東久留米市」など 5 文字のバッジが入る幅
  { key: 'prefecture', width: 76 }, // 「神奈川」「和歌山」「鹿児島」のバッジが入る幅
  { key: 'transport', width: 65 },
  { key: 'co_worker', width: 112 }, // 顔付きの札。「AFC合同」など 5 文字の名前も入る幅
  { key: 'time_limit', width: 45 },
  { key: 'notes', width: 150 },
];
/** 人ごとにまとめる表示では、左に人の枠が付き、対応者・移動の列は隠れる */
const monthTableCols = (personBlockView: boolean) =>
  personBlockView
    ? [{ key: 'person', width: 140 }, ...MONTH_COLS.filter(c => c.key !== 'staff_name' && c.key !== 'transport')]
    : MONTH_COLS;

interface CalendarViewProps {
  /** エンジ名簿の全員（予定表のメンバーにいない人の顔に使う） */
  profiles?: ProfileCard[];
  /** 表示（カード一覧 / 表）。渡したときは画面の中の切替ボタンを出さない */
  viewMode?: 'card' | 'table';
  schedules: Schedule[];
  staff: Staff[];
  onOpenAddModal: (date: string, prefill?: { staffName?: string; targetTime?: string }) => void;
  onOpenEditModal: (schedule: Schedule) => void;
  onSave: (scheduleData: Partial<Schedule>) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  workTypes: WorkType[];
  onTransferSchedules?: (date: string) => Promise<void>;
  onOpenPasteImportModal: () => void;
  currentUserRole?: UserRole;
  currentUserName?: string;
  activeLocks?: Record<number, { userEmail: string; userName: string; startedAt: number; sessionId?: string; mode?: string }>;
  onLockSchedule?: (id: number | string, mode?: 'modal' | 'inline') => void;
  onUnlockSchedule?: () => void;
  zoomLevel?: number;
  /** シート取り込みの名残・お知らせを出すか（取り込みは東京だけなので、東京の画面のときだけ true） */
  sheetSyncEnabled?: boolean;
  /** コース番号が無くても、在籍中の現地対応者を毎日「フリー」の行で出すか（大阪の画面のときだけ true） */
  showAllStaffRows?: boolean;
  /** 休日出勤表を読む拠点（今の画面の拠点）。土日・祝日は出勤者だけをフリーの行で出し、同行だけの人を上の欄に出す */
  holidayDutyBranch?: Branch | null;
  /** 見るだけ（閲覧者）。セルの編集・貼り付け・削除・追加・右クリックのメニューを出さない */
  readOnly?: boolean;
}

const CalendarViewInner: React.FC<CalendarViewProps> = ({
  profiles = [],
  viewMode: viewModeProp,
  schedules,
  staff,
  onOpenAddModal,
  onOpenEditModal,
  onSave,
  onDelete,
  workTypes,
  onTransferSchedules,
  onOpenPasteImportModal,
  activeLocks = {},
  onLockSchedule,
  onUnlockSchedule,
  zoomLevel = 100,
  sheetSyncEnabled = false,
  showAllStaffRows = false,
  holidayDutyBranch = null,
  readOnly = false,
}) => {
  const [currentDate, setCurrentDate] = useState(new Date());
  // シート取り込みの名残・お知らせ（表示中の月の前後 1 週間）
  const sheetFrom = getLocalDateString(new Date(currentDate.getFullYear(), currentDate.getMonth(), 1 - 7));
  const sheetTo = getLocalDateString(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 7));
  const { remnantsByDate, notices: sheetNotices, resolve: resolveSheetNotice } = useSheetSync(sheetFrom, sheetTo, sheetSyncEnabled);
  // 休日出勤表（今の拠点）。読めない間（表を作る前・未ログインなど）は null のままにし、今までどおり全員を出す
  // 読んだ表は覚えておき、画面を切り替えて戻ったときはすぐに使う。5 分ごとの読み直しで中身が同じなら入れ替えない
  // （入れ替えると 1 か月分の表がまるごと描き直しになる。2026-12-23）
  const holidayDutyKey = holidayDutyBranch ? `${holidayDutyBranch}|${sheetFrom}|${sheetTo}` : '';
  const [holidayDuty, setHolidayDutyState] = useState<HolidayDuty | null>(() => holidayDutyCache.get(holidayDutyKey)?.duty ?? null);
  // 同じものを入れ直すだけでも React は 1 か月分の表を描く関数をもう一度呼ぶので、変わったときだけ入れる
  const holidayDutyRef = useRef(holidayDuty);
  useLayoutEffect(() => {
    holidayDutyRef.current = holidayDuty;
  }, [holidayDuty]);
  const setHolidayDuty = (d: HolidayDuty | null) => {
    if (holidayDutyRef.current !== d) setHolidayDutyState(d);
  };
  useEffect(() => {
    setHolidayDuty(holidayDutyCache.get(holidayDutyKey)?.duty ?? null);
    if (!holidayDutyBranch) return;
    let alive = true;
    const load = () => {
      fetchHolidayDuty(holidayDutyBranch, sheetFrom, sheetTo)
        .then(d => {
          const sig = holidayDutySignature(d);
          const prev = holidayDutyCache.get(holidayDutyKey);
          const next = prev && prev.sig === sig ? prev.duty : d;
          if (next !== prev?.duty) holidayDutyCache.set(holidayDutyKey, { duty: d, sig });
          if (alive) setHolidayDuty(next);
        })
        .catch(e => { console.warn('休日出勤表を読めませんでした', e); });
    };
    load();
    const t = window.setInterval(load, 5 * 60_000);
    return () => { alive = false; window.clearInterval(t); };
  }, [holidayDutyBranch, sheetFrom, sheetTo, holidayDutyKey]);

  // 全文表示モード状態管理（物件名・作業内容・備考などのテキストを折り返して全表示）
  const [showFullText, setShowFullText] = useState<boolean>(() => {
    return localStorage.getItem('field_app_calendar_full_text') === 'true';
  });

  React.useEffect(() => {
    localStorage.setItem('field_app_calendar_full_text', String(showFullText));
  }, [showFullText]);

  // 人ごとにまとめる表示（行動予定表と同じ。人は左端の 1 枠、予定はその中に並ぶ。対応者・移動の列は隠して人の枠に出す）。
  // 2026-12-22 上田さん「表は行動予定同様にまとめて表示できるようにして」
  const [personBlockView, setPersonBlockView] = useState<boolean>(() => {
    try { return localStorage.getItem('field_app_month_person_block') === '1'; } catch { return false; }
  });
  React.useEffect(() => {
    try { localStorage.setItem('field_app_month_person_block', personBlockView ? '1' : '0'); } catch { /* noop */ }
  }, [personBlockView]);

  // 月間予定表の表とカードの切り替え（カードは行動予定表のカード一覧と同じ、担当ごとに訪問を横に並べるレーン）。
  // 2026-12-22 上田さん「カード表示もあると尚良し」
  const [tableLayout, setTableLayout] = useState<'rows' | 'lanes'>(() => {
    try { return localStorage.getItem('field_app_month_table_layout') === 'lanes' ? 'lanes' : 'rows'; } catch { return 'rows'; }
  });
  React.useEffect(() => {
    try { localStorage.setItem('field_app_month_table_layout', tableLayout); } catch { /* noop */ }
  }, [tableLayout]);

  // カード表示で「空き」の名前を開いている日
  const [openFreeDays, setOpenFreeDays] = useState<Set<string>>(() => new Set());
  // 月カレンダー: 右の詳細に出している日と、詳細で開いている担当
  const [cardDay, setCardDay] = useState<string>(() => getLocalDateString(new Date()));
  const [openStaffKeys, setOpenStaffKeys] = useState<Set<string>>(() => new Set());
  const toggleStaffKey = (key: string) =>
    setOpenStaffKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const toggleFreeDay = (dateStr: string) =>
    setOpenFreeDays(prev => {
      const next = new Set(prev);
      if (next.has(dateStr)) next.delete(dateStr);
      else next.add(dateStr);
      return next;
    });

  // 表示の切替: カード一覧（既定）/ 表
  const [ownViewMode, setViewMode] = useState<'card' | 'table'>(() => {
    try {
      return localStorage.getItem('field_app_calendar_view_mode') === 'table' ? 'table' : 'card';
    } catch {
      return 'card';
    }
  });
  React.useEffect(() => {
    try { localStorage.setItem('field_app_calendar_view_mode', ownViewMode); } catch { /* noop */ }
  }, [ownViewMode]);
  const viewMode = viewModeProp ?? ownViewMode;
  const isLanes = viewMode === 'table' && tableLayout === 'lanes';


  // クイック追加用の状態変数
  const [activeAddFormDate, setActiveAddFormDate] = useState<string | null>(null);
  const [quickWorkType, setQuickWorkType] = useState('休暇');
  const [quickCustomWorkType, setQuickCustomWorkType] = useState('');
  const [quickStaffIds, setQuickStaffIds] = useState<number[]>([]);
  const [showStaffDropdown, setShowStaffDropdown] = useState<string | null>(null);
  const [quickTargetTime, setQuickTargetTime] = useState('');
  const [isQuickAdding, setIsQuickAdding] = useState(false);
  
  // グループ編集ポップアップ用
  const [activePopupGroup, setActivePopupGroup] = useState<GroupedSchedule | null>(null);
  const [activePopupDate, setActivePopupDate] = useState<string | null>(null);
  const [popupStaffIds, setPopupStaffIds] = useState<number[]>([]);
  const [popupTargetTime, setPopupTargetTime] = useState('');
  const [isPopupSubmitting, setIsPopupSubmitting] = useState(false);

  // === インライン編集・コピペ管理用のステート群 ===
  const [editingCell, setEditingCell] = useState<{ id: number | string; field: keyof Schedule } | null>(null);
  // セルの書き換えは行動予定表と同じく、確かめのポップを出してから保存し、Ctrl+Z / Ctrl+Y で戻す・やり直す
  const [confirm, confirmElement] = useConfirm();
  const cellHistoryRef = useRef<CellHistory>(emptyHistory());
  const [cellHistory, setCellHistoryState] = useState<CellHistory>(emptyHistory);
  const setCellHistory = (h: CellHistory) => { cellHistoryRef.current = h; setCellHistoryState(h); };
  const committingRef = useRef(false);
  // 貼り付けはすぐには保存しない。まだ保存していない分（下書き）として黄色の点線で出し、
  // そのセルを出るとき（ほかのセルや画面を押す・矢印キー・Enter）に確認のポップを出して「更新する」で保存する。Esc で取り消し（行動予定の表と同じ）。
  // 予定のある行は CellChange、予定の無い行（空き行）は作る予定の下書き
  const [draft, setDraftState] = useState<CellChange[]>([]);
  const draftRef = useRef<CellChange[]>([]);
  const setDraft = (next: CellChange[]) => { draftRef.current = next; setDraftState(next); };
  const [newDraft, setNewDraftState] = useState<NewRowDraft[]>([]);
  const newDraftRef = useRef<NewRowDraft[]>([]);
  const setNewDraft = (next: NewRowDraft[]) => { newDraftRef.current = next; setNewDraftState(next); };
  const hasDraft = () => draftRef.current.length > 0 || newDraftRef.current.length > 0;
  // 画面に出す行（まだ保存していない分を重ねる）。行の番号・id は変えない
  const shownRow = (s: Schedule | undefined): Schedule | undefined => {
    if (!s) return s;
    if (typeof s.id === 'number') return draft.length ? applyDraft(s, draft) : s;
    const n = newDraft.find(d => d.key === s.id);
    return n ? ({ ...s, ...n.base, ...n.fields, id: s.id } as Schedule) : s;
  };
  // まだ保存していないセルは黄色の点線
  const draftCls = (id: Schedule['id'], field: keyof Schedule): string => {
    if (typeof id === 'number') return draft.length && draftHas(draft, id, field) ? ' cell-draft' : '';
    const n = newDraft.find(d => d.key === id);
    return n && field in n.fields ? ' cell-draft' : '';
  };

  const startEditingCell = React.useCallback((id: number | string, field: keyof Schedule) => {
    // LRT の予定と、見るだけ（閲覧者）のときはセル編集せず、詳細画面を開く（空き行は何もしない）
    if ((typeof id === 'string' && id.startsWith('lrt:')) || (readOnly && typeof id === 'number')) {
      const target = schedules.find(s => s.id === id);
      if (target) onOpenEditModal(target);
      return;
    }
    if (typeof id === 'number' && onLockSchedule) {
      onLockSchedule(id, 'inline');
    }
    if (readOnly) return;
    setEditingCell({ id, field });
  }, [onLockSchedule, schedules, onOpenEditModal, readOnly]);

  const stopEditingCell = React.useCallback(() => {
    if (onUnlockSchedule) {
      onUnlockSchedule();
    }
    setEditingCell(null);
  }, [onUnlockSchedule]);

  // セルの編集中にほかの画面へ移ったときも、編集中の印を外す
  const releaseCellRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    releaseCellRef.current = editingCell && onUnlockSchedule ? onUnlockSchedule : null;
  }, [editingCell, onUnlockSchedule]);
  useEffect(() => () => releaseCellRef.current?.(), []);

  // 押したセル。見た目は選択の枠（calendarSelectionOverlay）が出すので、キー操作の処理が読むだけ。
  // 状態で持つと、セルを 1 つ押す・矢印キーで動くたびに表を描き直して重くなる（2026-12-23）
  const selectedCellRef = useRef<{ id: number | string; field: keyof Schedule } | null>(null);
  const setSelectedCell = (cell: { id: number | string; field: keyof Schedule } | null) => { selectedCellRef.current = cell; };

  // 選んでいる予定。見た目に使うのは月のカードだけなので、描き直すのはカードのときだけにする
  const selectedScheduleIdRef = useRef<number | string | null>(null);
  const [cardSelectedId, setCardSelectedId] = useState<number | string | null>(null);
  const setSelectedScheduleId = (id: number | string | null) => {
    selectedScheduleIdRef.current = id;
    if (viewMode === 'card') setCardSelectedId(id);
  };
  useEffect(() => { setCardSelectedId(selectedScheduleIdRef.current); }, [viewMode]);
  const [copiedSchedule, setCopiedSchedule] = useState<Schedule | null>(null);

  // === 複数行選択用のステート ===
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<number[]>([]);
  const lastSelectedScheduleIdRef = useRef<number | null>(null);
  const lastSelectRowEventTimestampRef = useRef<number>(0);

  // === 別日へ移動モーダル用のステート ===
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [targetMoveScheduleIds, setTargetMoveScheduleIds] = useState<number[]>([]);
  const [destinationDate, setDestinationDate] = useState('');
  const [keepAsCancelled, setKeepAsCancelled] = useState(true);
  const [isMoving, setIsMoving] = useState(false);
  const [isBulkOperating, setIsBulkOperating] = useState(false);

  // === 検索用のステートとRef ===
  const [searchQuery, setSearchQuery] = useState<string>('');
  // 区分の絞り込み（FTS だけ・委託だけなど。行動予定表の「区分で絞り込み」と同じ選択肢）
  const [filterDivision, setFilterDivision] = useState<string>('all');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Googleスプレッドシート完全同等: Selection Overlay アーキテクチャ (CalendarView)（遅延0ms・React再レンダリング0回）
  const calendarContainerRef = useRef<HTMLDivElement | null>(null);
  const calendarSelectionOverlayRef = useRef<HTMLDivElement | null>(null);
  const calendarCopyOverlayRef = useRef<HTMLDivElement | null>(null);

  // スクロールコンテナ参照および表示倍率変更時の中央位置維持（Center-anchored Zoom）用Ref
  const tableWrapperRef = useRef<HTMLDivElement | null>(null);
  const prevZoomRef = useRef<number>(zoomLevel);
  const lastScrollPosRef = useRef<{ left: number; top: number }>({ left: 0, top: 0 });
  const isZoomingRef = useRef<boolean>(false);

  const calendarSelectionRangeRef = useRef<{
    startDateStr: string;
    startRow: number;
    startField: keyof Schedule;
    endDateStr: string;
    endRow: number;
    endField: keyof Schedule;
    minRow: number;
    maxRow: number;
    minCol: number;
    maxCol: number;
  } | null>(null);

  const calendarCopiedRangeRef = useRef<{
    minCol: number;
    maxCol: number;
    minRow: number;
    maxRow: number;
  } | null>(null);

  const isSelectingRef = useRef<boolean>(false);
  const isDraggingRef = useRef<boolean>(false);
  const selectionStartCoordRef = useRef<CellCoordinate | null>(null);

  const [copyToast, setCopyToast] = useState<string | null>(null);
  const copyToastTimerRef = useRef<any>(null);

  // ペースト後の Undo（元に戻す）管理
  const [pasteToast, setPasteToast] = useState<{
    message: string;
  } | null>(null);
  const pasteToastTimerRef = useRef<any>(null);
  const lastPasteBackupRef = useRef<{
    overwrittenSchedules: Schedule[];
  } | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    schedule?: Schedule;
    dateStr?: string;
    staffId?: number;
    selectedIds?: number[];
  } | null>(null);

  // 右クリックで出せるものが 1 つも無い行（コピー中の予定が無いときのフリー・未定の空き）では、メニューの枠を出さない。
  // 空の枠だけの細いバーが出ていた（2026-12-28 上田さん）。未定の空きは貼り付ける人が決まらないので、コピー中でも出さない
  const openContextMenu = (menu: { x: number; y: number; schedule: Schedule; selectedIds: number[] }) => {
    const isEmptyRow = isTempSchedule(menu.schedule);
    const canPaste = !!copiedSchedule && !String(menu.schedule.id).startsWith('temp-unassigned-');
    setContextMenu(isEmptyRow && !canPaste ? null : menu);
  };

  // 週・日付の並びは「見ている月」だけで決まる。描画のたびに作り直すと、それに頼る useMemo（sortedSchedulesMap など）が
  // 毎回計算し直しになり、月間予定表の切り替え・再描画が重くなる（2026-12-23）ので、年月が変わったときだけ作る
  const viewYear = currentDate.getFullYear();
  const viewMonth = currentDate.getMonth();
  const weeks = React.useMemo(() => getWeeksInMonth(new Date(viewYear, viewMonth, 1)), [viewYear, viewMonth]);
  const calendarDates = React.useMemo(() => weeks.flatMap(week => week.map(d => d.dateStr)), [weeks]);
  // 表は、見えている日とそのまわりだけを描く（utils/dayWindow.ts）。開いたとき・月を替えたときは、これから見せる日のまわりを先に描く
  const datesAround = (target: string) => {
    const i = calendarDates.indexOf(target);
    return i < 0 ? calendarDates.slice(0, 2) : calendarDates.slice(Math.max(0, i - 1), i + 2);
  };
  const [dayWindow] = useState(() => createDayWindow(datesAround(getLocalDateString(currentDate))));
  useLayoutEffect(() => {
    dayWindow.show(datesAround(getLocalDateString(currentDate)));
  }, [calendarDates]);
  // エリアのバッジ（行動予定表と同じ。県別・エリアが空の予定は物件マスタの住所から読む）。表に出ている週の予定だけを見る
  const calendarSchedules = React.useMemo(() => {
    const calendarDateSet = new Set(calendarDates);
    return schedules.filter(s => calendarDateSet.has(s.date));
  }, [schedules, calendarDates]);
  const placeOf = usePlaceLabel(calendarSchedules);
  // タイプ・BOX が空の予定は、号機から物件マスタの値を出す（表のときだけ読む。カード・レーンには出していない）
  const typeBoxOf = useTypeBox(viewMode === 'table' && !isLanes ? calendarSchedules : NO_SCHEDULES);
  // 表示用に手を入れた行（キャンセルの担当を外したもの）から、元の予定に戻すため
  const scheduleById = React.useMemo(() => new Map(schedules.map(s => [String(s.id), s])), [schedules]);
  // 日付ごとの予定（月の表の 35 日 × 全件の filter を、描画のたびに繰り返さない）
  const schedulesByDate = React.useMemo(() => {
    const map = new Map<string, Schedule[]>();
    for (const s of calendarSchedules) {
      const list = map.get(s.date);
      if (list) list.push(s);
      else map.set(s.date, [s]);
    }
    return map;
  }, [calendarSchedules]);

  const FIELD_ORDER: (keyof Schedule)[] = [
    'request_number',
    'type',
    'box',
    'unit_number',
    'property_name',
    'work_type',
    'description',
    'target_time',
    'staff_name',
    'area',
    'prefecture',
    'transport',
    'co_worker',
    'time_limit',
    'notes'
  ];
  // 人ごとにまとめる表示で隠す列（人の枠に出すので）
  const isHiddenField = (f: keyof Schedule) => personBlockView && (f === 'staff_name' || f === 'transport');
  const hideCls = (f: keyof Schedule) => (isHiddenField(f) ? ' col-hidden' : '');

  const dateIndexMap = React.useMemo(() => {
    const map: Record<string, number> = {};
    calendarDates.forEach((d, idx) => { map[d] = idx; });
    return map;
  }, [calendarDates]);

  const fieldIndexMap = React.useMemo(() => {
    const map: Record<string, number> = {};
    FIELD_ORDER.forEach((f, idx) => { map[f] = idx; });
    return map;
  }, []);

  const getColAbsoluteIndex = React.useCallback((dateStr: string, field: keyof Schedule) => {
    const dateIdx = dateIndexMap[dateStr] ?? -1;
    const fieldIdx = fieldIndexMap[field] ?? -1;
    if (dateIdx === -1 || fieldIdx === -1) return -1;
    return dateIdx * FIELD_ORDER.length + fieldIdx;
  }, [dateIndexMap, fieldIndexMap]);

  const getCoordByAbsoluteCol = React.useCallback((absCol: number): { dateStr: string; field: keyof Schedule } | null => {
    if (absCol < 0) return null;
    const numFields = FIELD_ORDER.length;
    const dateIdx = Math.floor(absCol / numFields);
    const fieldIdx = absCol % numFields;
    if (dateIdx < 0 || dateIdx >= calendarDates.length) return null;
    const dateStr = calendarDates[dateIdx];
    const field = FIELD_ORDER[fieldIdx];
    if (!dateStr || !field) return null;
    return { dateStr, field };
  }, [calendarDates]);

  // 各日付ごとのソート・仮想行適用済みのスケジュールリストをキャッシュして再レンダリング時のもっさり感を完全に解消
  const sortedSchedulesMap = React.useMemo(() => {
    const map: Record<string, Schedule[]> = {};
    
    // 共通で利用するマスタ関連データをループ外で1回だけ評価
    const internalWorkTypes = workTypes
      .filter(t => t.is_internal === 1 && t.name !== '休暇')
      .map(t => t.name);

    const activeStaffs = getFreeRowStaff(staff, showAllStaffRows);
    const offDays = calendarDates.length > 0 ? getHolidaySet(calendarDates[0], calendarDates[calendarDates.length - 1]) : new Set<string>();

    calendarDates.forEach(targetDate => {
      const actualSchedules = schedulesByDate.get(targetDate) ?? [];

      const holidayStaffIds = new Set<number>();
      const holidayStaffNames = new Set<string>();
      const holidaySchedules: Schedule[] = [];
      
      actualSchedules.forEach(s => {
        const isHolidayType = s.work_type === '休暇';
        if (isHolidayType) {
          if (s.staff_id) holidayStaffIds.add(s.staff_id);
          if (s.staff_name) holidayStaffNames.add(s.staff_name.trim());
          holidaySchedules.push(s);
        }
      });

      const displaySchedules = actualSchedules.filter(s => {
        const isHolidayType = s.work_type === '休暇';
        const isInternalType = s.work_type && internalWorkTypes.includes(s.work_type);
        
        if (isHolidayType || isInternalType) return false;
        if (s.staff_id && holidayStaffIds.has(s.staff_id)) return false;
        if (s.staff_name && holidayStaffNames.has(s.staff_name.trim())) return false;
        
        // 同行でコース番号が振られていない人は別途の行追加は不要（除外）
        const isCoWorkerChild = s.notes && s.notes.includes('[__parent_id:');
        if (isCoWorkerChild) {
          const courseStr = String(s.course || '').trim();
          if (!courseStr) return false;
        }

        return true;
      });

      const blended = [...displaySchedules].map(s => {
        if (s.status === 'cancelled') {
          return {
            ...s,
            division: '未定',
            staff_id: null,
            staff_name: '',
            course: ''
          };
        }
        return s;
      });

      // 同日の他の予定に同行者として名前が入っている人（名簿の id）。人ごとに全部の予定の同行者を読み直さないよう、日ごとに 1 回だけ集める
      const coWorkerIdsOfDay = new Set<number>();
      displaySchedules.forEach(s => {
        if (s.status === 'cancelled' || !s.co_worker) return;
        splitCoWorkers(s.co_worker, staff).forEach(cwName => {
          const matched = findStaffByName(staff, cwName);
          if (matched) coWorkerIdsOfDay.add(matched.id);
        });
      });

      // 土日・祝日は、休日出勤表の外回りの出勤者だけ
      const dayStaffs = applyHolidayDuty(activeStaffs, targetDate, holidayDuty, isOffDay(targetDate, offDays));
      dayStaffs.forEach(stItem => {
        if (holidayStaffIds.has(stItem.id) || holidayStaffNames.has(stItem.name.trim())) {
          return;
        }

        const hasScheduleForThisCourse = displaySchedules.some(s => 
          s.status !== 'cancelled' && (
            matchesStaffCourse(stItem.default_course, s.course) ||
            (s.staff_id === stItem.id || (s.staff_name && s.staff_name.trim() === stItem.name.trim()))
          )
        );

        // 同日の他の予定に同行者として名前が入っているかを判定
        const isCoWorkerOnThisDay = coWorkerIdsOfDay.has(stItem.id);

        if (!hasScheduleForThisCourse && !isCoWorkerOnThisDay) {
          const courseNum = Number(stItem.default_course);
          let divisionVal = '';
          if (courseNum >= 1 && courseNum <= 26) {
            divisionVal = 'FTS';
          } else if (courseNum >= 90 && courseNum <= 95) {
            divisionVal = '委託';
          }
          
          blended.push({
            id: `temp-${stItem.name}-${targetDate}`,
            status: 'free',
            division: divisionVal,
            date: targetDate,
            staff_id: stItem.id,
            staff_name: stItem.name,
            course: stItem.default_course || '',
            work_type: 'フリー',
            type: '',
            property_name: '',
            box: '',
            unit_number: '',
            description: '',
            target_time: '',
            area: '',
            prefecture: '',
            transport: '',
            co_worker: '',
            request_number: '',
            time_limit: '',
            result: '',
            notes: '',
            disorder_type: null,
            level: null,
            level_3: null,
            created_at: '',
            updated_at: ''
          } as Schedule);
        }
      });

      for (let i = 0; i < 3; i++) {
        blended.push({
          id: `temp-unassigned-${i}-${targetDate}`,
          status: 'free',
          division: '未定',
          date: targetDate,
          staff_id: null,
          staff_name: '',
          course: '',
          work_type: '',
          type: '',
          property_name: '',
          box: '',
          unit_number: '',
          description: '',
          target_time: '',
          area: '',
          prefecture: '',
          transport: '',
          co_worker: '',
          request_number: '',
          time_limit: '',
          result: '',
          notes: '',
          disorder_type: null,
          level: null,
          level_3: null,
          created_at: '',
          updated_at: ''
        } as Schedule);
      }

      blended.sort(compareSchedules);
      // 担当者ごとに、終わった予定（完了・NG）を上へ・終わった時刻の早い順に（行動予定表の表と同じ。
      // 2026-12-22 上田さん「月間でもその人の予定では、上から終わった順にしてほしい」）
      const ordered = orderFinishedFirstByStaff(blended);

      // 区分の絞り込み（フリーの行を作ったあとで絞る。フリーかどうかは全部の予定で決める）
      map[targetDate] = filterDivision === 'all'
        ? ordered
        : ordered.filter(s => keepRowForDivision(s, filterDivision, internalWorkTypes, staff));
    });

    return map;
  }, [schedulesByDate, staff, workTypes, calendarDates, showAllStaffRows, holidayDuty, filterDivision]);

  // 薄いラッパー関数へ変更してキャッシュを参照
  const getSortedDaySchedules = (targetDate: string): Schedule[] => {
    return sortedSchedulesMap[targetDate] || [];
  };

  // Googleスプレッドシート完全同等: Selection Overlay 制御関数群 (CalendarView)
  const updateCalendarSelectionOverlayDom = (
    startDateStr: string,
    startRowIndex: number,
    startField: keyof Schedule,
    endDateStr: string,
    endRowIndex: number,
    endField: keyof Schedule
  ) => {
    if (!calendarContainerRef.current || !calendarSelectionOverlayRef.current) return;
    const container = calendarContainerRef.current;
    const overlay = calendarSelectionOverlayRef.current;

    const startTd = document.getElementById(`cell-${startDateStr}-${startRowIndex}-${startField}`);
    const endTd = document.getElementById(`cell-${endDateStr}-${endRowIndex}-${endField}`);

    if (!startTd || !endTd) {
      overlay.style.display = 'none';
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const startRect = startTd.getBoundingClientRect();
    const endRect = endTd.getBoundingClientRect();

    const scale = zoomLevel !== 100 ? (zoomLevel / 100) : 1;
    const left = (Math.min(startRect.left, endRect.left) - containerRect.left) / scale;
    const top = (Math.min(startRect.top, endRect.top) - containerRect.top) / scale;
    const right = (Math.max(startRect.right, endRect.right) - containerRect.left) / scale;
    const bottom = (Math.max(startRect.bottom, endRect.bottom) - containerRect.top) / scale;

    const width = right - left;
    const height = bottom - top;

    overlay.style.display = 'block';
    overlay.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    overlay.style.width = `${width}px`;
    overlay.style.height = `${height}px`;

    const isMultiCell = startDateStr !== endDateStr || startRowIndex !== endRowIndex || startField !== endField;
    if (isMultiCell) {
      overlay.classList.add('is-multi-cell');
    } else {
      overlay.classList.remove('is-multi-cell');
    }

    const startCol = getColAbsoluteIndex(startDateStr, startField);
    const endCol = getColAbsoluteIndex(endDateStr, endField);

    calendarSelectionRangeRef.current = {
      startDateStr,
      startRow: startRowIndex,
      startField,
      endDateStr,
      endRow: endRowIndex,
      endField,
      minRow: Math.min(startRowIndex, endRowIndex),
      maxRow: Math.max(startRowIndex, endRowIndex),
      minCol: Math.min(startCol, endCol),
      maxCol: Math.max(startCol, endCol),
    };
  };

  const updateCalendarCopyOverlayDom = () => {
    if (!calendarContainerRef.current || !calendarCopyOverlayRef.current) return;
    const container = calendarContainerRef.current;
    const overlay = calendarCopyOverlayRef.current;

    if (!calendarCopiedRangeRef.current) {
      overlay.style.display = 'none';
      return;
    }

    const { minCol, maxCol, minRow, maxRow } = calendarCopiedRangeRef.current;
    const startCoord = getCoordByAbsoluteCol(minCol);
    const endCoord = getCoordByAbsoluteCol(maxCol);

    if (!startCoord || !endCoord) {
      overlay.style.display = 'none';
      return;
    }

    const startTd = document.getElementById(`cell-${startCoord.dateStr}-${minRow}-${startCoord.field}`);
    const endTd = document.getElementById(`cell-${endCoord.dateStr}-${maxRow}-${endCoord.field}`);

    if (!startTd || !endTd) {
      overlay.style.display = 'none';
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const startRect = startTd.getBoundingClientRect();
    const endRect = endTd.getBoundingClientRect();

    const scale = zoomLevel !== 100 ? (zoomLevel / 100) : 1;
    const left = (Math.min(startRect.left, endRect.left) - containerRect.left) / scale;
    const top = (Math.min(startRect.top, endRect.top) - containerRect.top) / scale;
    const right = (Math.max(startRect.right, endRect.right) - containerRect.left) / scale;
    const bottom = (Math.max(startRect.bottom, endRect.bottom) - containerRect.top) / scale;

    overlay.style.display = 'block';
    overlay.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    overlay.style.width = `${right - left}px`;
    overlay.style.height = `${bottom - top}px`;
  };

  const clearCalendarSelectionOverlay = () => {
    if (calendarSelectionOverlayRef.current) {
      calendarSelectionOverlayRef.current.style.display = 'none';
    }
    calendarSelectionRangeRef.current = null;
  };

  // スクロールコンテナ監視および表示倍率変更時の中央位置維持（Center-anchored Zoom）
  useEffect(() => {
    const wrapper = tableWrapperRef.current;
    if (!wrapper) return;

    const handleScroll = () => {
      if (!isZoomingRef.current) {
        lastScrollPosRef.current = {
          left: wrapper.scrollLeft,
          top: wrapper.scrollTop,
        };
      }
    };

    wrapper.addEventListener('scroll', handleScroll, { passive: true });
    lastScrollPosRef.current = {
      left: wrapper.scrollLeft,
      top: wrapper.scrollTop,
    };

    return () => {
      wrapper.removeEventListener('scroll', handleScroll);
    };
  }, []);

  useLayoutEffect(() => {
    const wrapper = tableWrapperRef.current;
    const prevZoom = prevZoomRef.current;
    const newZoom = zoomLevel;
    prevZoomRef.current = newZoom;

    if (!wrapper || prevZoom === newZoom) return;

    isZoomingRef.current = true;

    // ズーム変更前のスクロール位置とクライアントサイズ
    const prevLeft = lastScrollPosRef.current.left;
    const prevTop = lastScrollPosRef.current.top;
    const clientW = wrapper.clientWidth;
    const clientH = wrapper.clientHeight;

    // 拡大縮小比率
    const ratio = newZoom / prevZoom;

    // ズーム前に画面中央にあったコンテンツ位置（未ズーム比率換算）を、ズーム後の画面中央に再配置
    const targetLeft = Math.max(0, (prevLeft + clientW / 2) * ratio - clientW / 2);
    const targetTop = Math.max(0, (prevTop + clientH / 2) * ratio - clientH / 2);

    // 1. 同期的に即時適用
    wrapper.scrollLeft = targetLeft;
    wrapper.scrollTop = targetTop;
    lastScrollPosRef.current = { left: targetLeft, top: targetTop };

    // 2. ブラウザのスタイル再計算・レイアウト確定後にも確実に再適用＆枠線再描画
    const animId = requestAnimationFrame(() => {
      if (tableWrapperRef.current) {
        tableWrapperRef.current.scrollLeft = targetLeft;
        tableWrapperRef.current.scrollTop = targetTop;
        lastScrollPosRef.current = { left: targetLeft, top: targetTop };
      }

      // 選択枠・コピー枠のDOMを新ズーム倍率に合わせて再描画
      if (calendarSelectionRangeRef.current) {
        const sel = calendarSelectionRangeRef.current;
        updateCalendarSelectionOverlayDom(
          sel.startDateStr,
          sel.startRow,
          sel.startField,
          sel.endDateStr,
          sel.endRow,
          sel.endField
        );
      }
      if (calendarCopiedRangeRef.current) {
        updateCalendarCopyOverlayDom();
      }

      // 少し遅延させてズーム完了フラグを戻す（ブラウザの惰性スクロールイベントによる位置誤認防止）
      setTimeout(() => {
        if (tableWrapperRef.current) {
          tableWrapperRef.current.scrollLeft = targetLeft;
          tableWrapperRef.current.scrollTop = targetTop;
          lastScrollPosRef.current = { left: targetLeft, top: targetTop };
        }
        isZoomingRef.current = false;
      }, 50);
    });

    return () => {
      cancelAnimationFrame(animId);
      isZoomingRef.current = false;
    };
  }, [zoomLevel]);

  // セル描画の超軽量化: クラス計算を全廃し、テーブル再描画コストを完全ゼロ化
  const getSelectionClassName = (_dateStr: string, _rowIndex: number, _field: keyof Schedule) => '';
  const isBottomRightSelectedCell = (_dateStrOrCol: string | number, _rowIndex: number, _field?: keyof Schedule) => false;

  const handleCellMouseDown = (
    e: React.MouseEvent,
    dateStr: string,
    rowIndex: number,
    field: keyof Schedule,
    scheduleId: number | string,
    schedule?: Schedule
  ) => {
    if (e.button !== 0) return; // 左クリックのみ
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || (e.target as HTMLElement).closest('button')) {
      return;
    }
    e.stopPropagation(); // tr 行選択イベントへの伝播を防止

    const targetSched = schedule || (typeof scheduleId === 'number' 
      ? schedules.find(s => s.id === scheduleId)
      : (sortedSchedulesMap[dateStr] || [])[rowIndex]);

    // ★Ctrl または Cmd + クリック時: 複数行選択（トグル）
    if (e.ctrlKey || e.metaKey) {
      if (targetSched && typeof targetSched.id === 'number') {
        handleSelectRow(e, targetSched);
      }
      return;
    }

    // ★Shift + クリック時: 範囲選択（セル矩形範囲 ＆ 複数行範囲選択）
    if (e.shiftKey) {
      const activeStart = selectionStartCoordRef.current || (calendarSelectionRangeRef.current ? {
        dateStr: calendarSelectionRangeRef.current.startDateStr,
        rowIndex: calendarSelectionRangeRef.current.startRow,
        field: calendarSelectionRangeRef.current.startField
      } : null);

      if (activeStart) {
        updateCalendarSelectionOverlayDom(
          activeStart.dateStr,
          activeStart.rowIndex,
          activeStart.field,
          dateStr,
          rowIndex,
          field
        );
      } else {
        updateCalendarSelectionOverlayDom(dateStr, rowIndex, field, dateStr, rowIndex, field);
      }

      if (targetSched && typeof targetSched.id === 'number') {
        handleSelectRow(e, targetSched);
      }
      return;
    }

    // 通常クリック時: 単一セル選択
    isSelectingRef.current = true;
    isDraggingRef.current = false;
    selectionStartCoordRef.current = { dateStr, rowIndex, field };

    // ★遅延0ms・React再レンダリング0回でオーバーレイを瞬間移動！
    updateCalendarSelectionOverlayDom(dateStr, rowIndex, field, dateStr, rowIndex, field);

    setSelectedCell({ id: scheduleId, field });
    if (typeof scheduleId === 'number') {
      lastSelectedScheduleIdRef.current = scheduleId;
    }
    if (selectedScheduleIds.length > 0) {
      setSelectedScheduleIds([]);
    }
  };

  // ドラッグ中はReactの再レンダリングを完全バイパスし、直接オーバーレイを更新！
  const handleCellMouseEnter = (dateStr: string, rowIndex: number, field: keyof Schedule) => {
    if (!isSelectingRef.current || !selectionStartCoordRef.current) return;
    
    // 起点セルと同じセルにマウスが入っただけならスキップ
    if (
      selectionStartCoordRef.current.dateStr === dateStr &&
      selectionStartCoordRef.current.rowIndex === rowIndex &&
      selectionStartCoordRef.current.field === field
    ) {
      return;
    }

    isDraggingRef.current = true;
    updateCalendarSelectionOverlayDom(
      selectionStartCoordRef.current.dateStr,
      selectionStartCoordRef.current.rowIndex,
      selectionStartCoordRef.current.field,
      dateStr,
      rowIndex,
      field
    );
  };

  // コピペ貼り付け処理
  const handlePaste = async (targetDate: string, targetStaffId: number) => {
    if (!copiedSchedule) return;
    const matchedStaff = staff.find(st => st.id === targetStaffId);
    
    // コピペ元の予定データ（一部除外・調整）
    const payload: Partial<Schedule> = {
      status: copiedSchedule.status || 'free',
      division: copiedSchedule.division,
      type: copiedSchedule.type,
      box: copiedSchedule.box,
      unit_number: copiedSchedule.unit_number,
      property_name: copiedSchedule.property_name,
      work_type: copiedSchedule.work_type,
      description: copiedSchedule.description,
      target_time: copiedSchedule.target_time,
      date: targetDate,
      staff_id: targetStaffId,
      staff_name: matchedStaff ? matchedStaff.name : copiedSchedule.staff_name,
      area: copiedSchedule.area,
      prefecture: copiedSchedule.prefecture,
      transport: copiedSchedule.transport,
      co_worker: copiedSchedule.co_worker,
      request_number: copiedSchedule.request_number,
      time_limit: copiedSchedule.time_limit,
      course: matchedStaff ? matchedStaff.default_course : copiedSchedule.course,
      result: '',
      notes: copiedSchedule.notes,
      disorder_type: copiedSchedule.disorder_type,
      level: copiedSchedule.level,
      level_3: copiedSchedule.level_3,
      is_transferred: 0 // 新規登録なので未移行
    };
    
    try {
      await onSave(payload);
    } catch (err) {
      console.error('Failed to paste schedule:', err);
      alert('貼り付けに失敗しました。');
    }
  };

  // 貼り付け直前の状態に復元する Undo 処理
  const handleUndoPaste = React.useCallback(async () => {
    if (!lastPasteBackupRef.current) return;
    const backup = lastPasteBackupRef.current;
    lastPasteBackupRef.current = null;
    setPasteToast(null);

    try {
      const promises: Promise<void>[] = [];
      for (const orig of backup.overwrittenSchedules) {
        promises.push(onSave(orig));
      }
      if (promises.length > 0) {
        await Promise.all(promises);
      }
      setCopyToast('↩️ 貼り付け前の状態に戻しました');
      if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
      copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2500);
    } catch (err) {
      console.error('Failed to undo paste:', err);
      alert('元に戻す処理に失敗しました。');
    }
  }, [onSave]);

  // 行選択ハンドラ（通常クリック、Ctrl+クリック、Shift+クリック）
  const handleSelectRow = (e: React.MouseEvent, schedule: Schedule) => {
    if (typeof schedule.id !== 'number') {
      setSelectedScheduleId(schedule.id);
      setSelectedScheduleIds([]);
      lastSelectedScheduleIdRef.current = null;
      return;
    }

    // 連続発火・二重発火（MouseDownとClickの重複）ガード
    const now = performance.now();
    if (now - lastSelectRowEventTimestampRef.current < 250) {
      return;
    }
    lastSelectRowEventTimestampRef.current = now;

    const clickedId = schedule.id;

    if (e.ctrlKey || e.metaKey) {
      // Ctrl + クリック: 個別トグル追加/解除
      setSelectedScheduleIds(prev => {
        // ★重要: 直前に通常クリックされた予定（lastSelectedScheduleIdRef）があり、
        // かつ現在の selectedScheduleIds が空（1件目の予定がまだ配列に入っていない）場合、
        // 1件目の予定もベースに含めて複数選択を開始する！
        let baseList = [...prev];
        if (
          baseList.length === 0 &&
          lastSelectedScheduleIdRef.current !== null &&
          lastSelectedScheduleIdRef.current !== clickedId
        ) {
          baseList = [lastSelectedScheduleIdRef.current];
        }

        const exists = baseList.includes(clickedId);
        const next = exists ? baseList.filter(id => id !== clickedId) : [...baseList, clickedId];
        setSelectedScheduleId(next.length > 0 ? next[next.length - 1] : null);
        lastSelectedScheduleIdRef.current = clickedId;
        return next;
      });
    } else if (e.shiftKey && lastSelectedScheduleIdRef.current !== null) {
      // Shift + クリック: 範囲選択（同じ日付のカレンダー内）
      const daySchedules = (sortedSchedulesMap[schedule.date] || []).filter(s => typeof s.id === 'number');
      const lastIdx = daySchedules.findIndex(s => s.id === lastSelectedScheduleIdRef.current);
      const currIdx = daySchedules.findIndex(s => s.id === clickedId);

      if (lastIdx !== -1 && currIdx !== -1) {
        const start = Math.min(lastIdx, currIdx);
        const end = Math.max(lastIdx, currIdx);
        const rangeIds = daySchedules.slice(start, end + 1).map(s => Number(s.id));
        setSelectedScheduleIds(prev => {
          const combined = new Set([...prev, ...rangeIds]);
          return Array.from(combined);
        });
        setSelectedScheduleId(clickedId);

        // ★Shift範囲選択時は、起点行から今回行までの全行をオーバーレイで一括同期
        const allDaySchedules = getSortedDaySchedules(schedule.date);
        const startRowIdx = allDaySchedules.findIndex(s => s.id === daySchedules[start].id);
        const endRowIdx = allDaySchedules.findIndex(s => s.id === daySchedules[end].id);
        if (startRowIdx !== -1 && endRowIdx !== -1) {
          updateCalendarSelectionOverlayDom(
            schedule.date, startRowIdx, FIELD_ORDER[0],
            schedule.date, endRowIdx, FIELD_ORDER[FIELD_ORDER.length - 1]
          );
        }
        return;
      } else {
        setSelectedScheduleIds([clickedId]);
        setSelectedScheduleId(clickedId);
        lastSelectedScheduleIdRef.current = clickedId;
      }
    } else {
      // 通常クリック: 単一選択（行選択状態の更新のみ行い、サイドバーは勝手に開かない）
      setSelectedScheduleIds([clickedId]);
      setSelectedScheduleId(clickedId);
      lastSelectedScheduleIdRef.current = clickedId;
    }

    // 行選択時はその行全体（0〜15列）をオーバーレイ枠として同期し、Ctrl+C で確実にその行がコピーされるようにする
    const daySchedules = getSortedDaySchedules(schedule.date);
    const rIdx = daySchedules.findIndex(s => s.id === schedule.id);
    if (rIdx !== -1) {
      updateCalendarSelectionOverlayDom(
        schedule.date, rIdx, FIELD_ORDER[0],
        schedule.date, rIdx, FIELD_ORDER[FIELD_ORDER.length - 1]
      );
    }
  };

  // 一括ステータス変更処理
  const handleBulkStatusChange = async (targetStatus: 'confirmed' | 'draft' | 'cancelled' | 'free', idsToUpdate?: number[]) => {
    const ids = idsToUpdate || selectedScheduleIds;
    if (ids.length === 0) return;

    setIsBulkOperating(true);
    try {
      for (const id of ids) {
        const sched = schedules.find(s => s.id === id);
        if (!sched) continue;

        if (targetStatus === 'cancelled') {
          await onSave({
            id,
            status: 'cancelled',
            division: '未定',
            staff_id: null,
            staff_name: '',
            course: ''
          });
        } else {
          await onSave({
            id,
            status: targetStatus
          });
        }
      }
      setSelectedScheduleIds([]);
      setSelectedScheduleId(null);
    } catch (err) {
      console.error('一括ステータス変更エラー:', err);
      alert('一括更新に失敗しました。');
    } finally {
      setIsBulkOperating(false);
    }
  };

  // 一括削除処理
  const handleBulkDelete = async (idsToDelete?: number[]) => {
    const ids = idsToDelete || selectedScheduleIds;
    if (ids.length === 0) return;

    if (!window.confirm(`選択した ${ids.length} 件の予定を削除してもよろしいですか？`)) {
      return;
    }

    setIsBulkOperating(true);
    try {
      for (const id of ids) {
        await onDelete(id);
      }
      setSelectedScheduleIds([]);
      setSelectedScheduleId(null);
    } catch (err) {
      console.error('一括削除エラー:', err);
      alert('一括削除に失敗しました。');
    } finally {
      setIsBulkOperating(false);
    }
  };

  // 別日へ移動モーダルを開く
  const handleOpenMoveModal = (ids?: number[]) => {
    const targetIds = ids && ids.length > 0 ? ids : selectedScheduleIds;
    if (targetIds.length === 0) return;

    const firstSched = schedules.find(s => targetIds.includes(Number(s.id)));
    let initialDate = '';
    if (firstSched && firstSched.date) {
      const d = new Date(firstSched.date);
      d.setDate(d.getDate() + 1);
      initialDate = getLocalDateString(d);
    } else {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      initialDate = getLocalDateString(tomorrow);
    }

    setTargetMoveScheduleIds(targetIds);
    setDestinationDate(initialDate);
    setKeepAsCancelled(true);
    setIsMoveModalOpen(true);
  };

  // 別日へ移動の実行処理
  const handleExecuteMove = async () => {
    if (!destinationDate) {
      alert('移動先の日付を選択してください。');
      return;
    }
    if (targetMoveScheduleIds.length === 0) return;

    setIsMoving(true);
    try {
      const targetSchedules = schedules.filter(s => targetMoveScheduleIds.includes(Number(s.id)));
      
      const [destY, destM, destD] = destinationDate.split('-').map(Number);
      
      for (const sched of targetSchedules) {
        if (keepAsCancelled) {
          // 移動先の日付表記 (例: 9/15へ移動、年が異なる場合は 2027/1/15へ移動)
          const schedY = sched.date ? Number(sched.date.split('-')[0]) : destY;
          const formattedDestDate = destY !== schedY
            ? `${destY}/${destM}/${destD}へ移動`
            : `${destM}/${destD}へ移動`;

          const originalNotes = (sched.notes || '').trim();
          // 既存の「〇/〇へ移動」表記を除去してクリーンな備考を抽出
          const cleanNotes = originalNotes
            .replace(/^(\d{4}\/)?\d{1,2}\/\d{1,2}へ移動(?:\s*\/\s*|\s+)?/, '')
            .trim();

          const updatedCancelledNotes = cleanNotes
            ? `${formattedDestDate} / ${cleanNotes}`
            : formattedDestDate;

          // 1. 元の予定をキャンセルとして更新（備考に移動先を明記）
          await onSave({
            id: sched.id,
            status: 'cancelled',
            division: '未定',
            staff_id: null,
            staff_name: '',
            course: '',
            notes: updatedCancelledNotes
          });

          // 2. 新しい日付に同じ内容で新規作成（備考は元の内容を引き継ぎ）
          await onSave({
            status: 'free',
            date: destinationDate,
            property_name: sched.property_name,
            unit_number: sched.unit_number,
            type: sched.type,
            box: sched.box,
            work_type: sched.work_type,
            description: sched.description,
            target_time: sched.target_time,
            staff_id: sched.staff_id,
            staff_name: sched.staff_name,
            area: sched.area,
            prefecture: sched.prefecture,
            transport: sched.transport,
            co_worker: sched.co_worker,
            request_number: sched.request_number,
            course: sched.course,
            division: sched.division,
            notes: cleanNotes || null,
            disorder_type: sched.disorder_type,
            level: sched.level,
            level_3: sched.level_3,
            is_transferred: 0
          });
        } else {
          // 日付のみを直接スライド移動
          await onSave({
            id: sched.id,
            date: destinationDate
          });
        }
      }

      setIsMoveModalOpen(false);
      setSelectedScheduleIds([]);
      setSelectedScheduleId(null);
    } catch (err) {
      console.error('別日へ移動エラー:', err);
      alert('別日への移動処理に失敗しました。');
    } finally {
      setIsMoving(false);
    }
  };

  // インライン直接編集保存処理
  const handleInlineSave = async (scheduleId: number | string, field: keyof Schedule, value: string) => {
    // 保存したときも、ほかの人に出している編集中の印を外す（外し忘れると、その人が帰ったあとも残る）
    stopEditingCell();
    const isTemp = typeof scheduleId === 'string' && scheduleId.startsWith('temp-');
    
    if (isTemp) {
      if (!value || value.trim() === '') {
        return;
      }
      // 対応者の欄には人の名前・キャンセル・空だけ（事由は予定のある行でキャンセルにして備考へ。utils/assigneeInput.ts）
      if (field === 'staff_name' && readAssigneeInput(value).kind === 'cancel') {
        alert('予定の無い行の対応者には、「12/25へ」などの事由やキャンセルは入れられません。');
        return;
      }
      const parts = String(scheduleId).split('-');
      const isUnassigned = String(scheduleId).startsWith('temp-unassigned-');
      const tempStaffName = isUnassigned ? '' : parts[1];
      const tempDate = isUnassigned ? parts.slice(3).join('-') : parts.slice(2).join('-');
      const matchedStaff = tempStaffName ? findStaffByName(staff, tempStaffName) : undefined;

      const finalPropertyName = field === 'property_name'
        ? (value.trim() || '（物件名未定）')
        : '（物件名未定）';

      const payload: Partial<Schedule> = {
        status: 'free',
        date: tempDate,
        staff_id: matchedStaff ? matchedStaff.id : null,
        staff_name: matchedStaff ? matchedStaff.name : '',
        course: matchedStaff ? (matchedStaff.default_course || '') : '',
        division: matchedStaff && matchedStaff.default_course && Number(matchedStaff.default_course) >= 90 ? '委託' : (matchedStaff ? 'FTS' : '未定'),
        work_type: 'フリー',
        property_name: finalPropertyName,
        is_transferred: 0,
        [field]: field === 'target_time' ? normalizeTargetTime(value) : (field === 'time_limit' ? toHalfWidth(value) : field === 'staff_name' ? tidyConsignName(value) : value)
      };

      // 依頼番号セルへの入力は FC 同期データから未入力項目を補完する
      if (field === 'request_number') {
        const patch = await buildFcAutofillPatch(value, payload);
        if (patch) Object.assign(payload, patch);
      }

      try {
        await onSave(payload);
      } catch (err) {
        console.error('Failed to create schedule via inline edit:', err);
        alert('登録に失敗しました。');
      }
    } else {
      let finalValue = value;
      const extraFields: Partial<Schedule> = {};

      if (field === 'target_time') {
        finalValue = normalizeTargetTime(value);
      } else if (field === 'time_limit') {
        finalValue = toHalfWidth(value);
      }

      // 対応者の欄に「12/25へ」などの事由や「キャンセル」を入れたら、キャンセルにして事由を備考の頭へ（2026-12-22 上田さん）
      const assigneeInput = field === 'staff_name' ? readAssigneeInput(value) : null;
      if (assigneeInput?.kind === 'cancel') {
        const original = schedules.find(s => s.id === Number(scheduleId));
        if (!hasCancelReason(assigneeInput.reason, original?.notes)) {
          alert('キャンセルにするときは、先に備考へキャンセルの事由を入れてください（対応者の欄に「12/25へ」のように事由を入れても、キャンセルにできます）。');
          return;
        }
        Object.assign(extraFields, cancelFieldsOf(assigneeInput.reason, original?.notes));
        finalValue = '';
      } else if (field === 'staff_name') {
        const trimmedName = value.trim();
        if (trimmedName !== '') {
          const matchedStaff = findStaffByName(staff, trimmedName);
          if (matchedStaff) {
            extraFields.staff_id = matchedStaff.id;
            finalValue = matchedStaff.name; // マスタの正式名称に上書き
            extraFields.course = matchedStaff.default_course || '';
            const cNum = Number(extraFields.course);
            if (extraFields.course !== '' && !isNaN(cNum)) {
              extraFields.division = (cNum >= 1 && cNum <= 26) ? 'FTS' : '委託';
            }
          } else {
            extraFields.staff_id = null;
            finalValue = tidyConsignName(trimmedName);
            extraFields.course = '';
            extraFields.division = isAlsokName(trimmedName) ? '委託' : '未定';
          }
        } else {
          extraFields.staff_id = null;
          finalValue = '';
          extraFields.course = '';
          extraFields.division = '未定';
        }
      }

      if (field === 'course') {
        const cNum = Number(value);
        if (value !== '' && !isNaN(cNum)) {
          extraFields.division = (cNum >= 1 && cNum <= 26) ? 'FTS' : '委託';
        } else {
          extraFields.division = '未定';
        }
      }

      if (field === 'notes') {
        const original = schedules.find(s => s.id === scheduleId);
        if (original && original.notes) {
          const matchParent = original.notes.match(/\[__parent_id:\d+__\]/);
          const matchNoSync = original.notes.includes('[__no_sync__]');
          let suffixes = '';
          if (matchParent) {
            suffixes += `\n\n${matchParent[0]}`;
          }
          if (matchNoSync) {
            suffixes += `\n\n[__no_sync__]`;
          }
          finalValue = `${value.trim()}${suffixes}`;
        }
      }

      const payload: Partial<Schedule> = {
        id: Number(scheduleId),
        [field]: finalValue,
        ...extraFields
      };

      // 依頼番号セルへの入力は FC 同期データから未入力項目を補完する
      if (field === 'request_number') {
        const original = schedules.find(s => s.id === Number(scheduleId));
        const patch = await buildFcAutofillPatch(finalValue, original || {});
        if (patch) Object.assign(payload, patch);
      }

      const original = schedules.find(s => s.id === Number(scheduleId));
      if (!original) return;
      const after: Partial<Schedule> = { ...payload };
      delete after.id;
      const change: CellChange = { id: Number(scheduleId), name: original.property_name || '（物件名なし）', before: beforeOf(original, after), after };
      // 貼り付けてまだ保存していない分があれば、一緒に確かめる（行動予定の表と同じ）
      if (cellDiffs(change.before, change.after).length === 0) return;
      await commitDraft([change], 'セルの書き換え');
    }
  };

  const flashToast = (msg: string) => {
    setCopyToast(msg);
    if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
    copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2500);
  };

  /** 号機・物件名のコピーのボタンを押したあと */
  const handleCopyDone = (text: string, ok: boolean) => flashToast(copyDoneMessage(text, ok));

  const countCells = (changes: CellChange[]) => changes.reduce((n, ch) => n + cellDiffs(ch.before, ch.after).length, 0);
  const monthDay = (d: string) => { const [, m, dd] = d.split('-'); return `${Number(m)}/${Number(dd)}`; };
  // 空き行に貼った分から作る予定（今までの貼り付けと同じ既定値）
  const createPayloadOf = (n: NewRowDraft): Partial<Schedule> => ({
    status: 'free', date: n.date, work_type: 'フリー', property_name: '（物件名未定）', is_transferred: 0,
    type: '', box: '', unit_number: '', description: '', target_time: '', area: '', prefecture: '',
    transport: '', co_worker: '', request_number: '', time_limit: '', notes: '',
    ...n.fields,
    ...n.base,
  });
  const createSummary = (n: NewRowDraft) => {
    const v = cleanMetadata(n.fields.property_name || n.fields.description || n.fields.request_number || '（物件名未定）');
    return v.length > 40 ? `${v.slice(0, 40)}…` : v;
  };

  // まだ保存していない分を確かめて保存する。extra はセルの中で書き換えた分（今の下書きに重ねる）
  const commitDraft = async (extra: CellChange[] = [], kind = '貼り付け') => {
    if (committingRef.current) return;
    const pending = hasDraft();
    const label = pending && extra.length > 0 ? '貼り付け・書き換え' : kind;
    const merged = extra.length ? mergeDraft(draftRef.current, extra) : draftRef.current;
    const changes = effectiveChanges(merged);
    const creates = newDraftRef.current;
    if (changes.length === 0 && creates.length === 0) {
      if (pending) { setDraft([]); setNewDraft([]); }
      return;
    }
    setDraft(merged);
    committingRef.current = true;
    try {
      const cells = countCells(changes);
      const ok = await confirm({
        title: changes.length
          ? `${cells} か所のセルを更新しますか？${creates.length ? `（新しい予定も ${creates.length} 件作ります）` : ''}`
          : `新しい予定を ${creates.length} 件作りますか？`,
        body: (
          <>
            {changes.length > 0 && <CellDiffList changes={changes} />}
            {creates.length > 0 && (
              <ul className="cell-diff-list">
                {creates.slice(0, 8).map(n => (
                  <li key={n.key}>
                    <span className="cell-diff-where">新しい予定・{monthDay(n.date)}・{n.base.staff_name || '担当なし'}</span>
                    <span className="cell-diff-values"><span className="cell-diff-to">{createSummary(n)}</span></span>
                  </li>
                ))}
                {creates.length > 8 && <li className="cell-diff-more">ほか {creates.length - 8} 件</li>}
              </ul>
            )}
          </>
        ),
        confirmLabel: '更新する',
        cancelLabel: `${label}を取り消す`,
        dismissOnBackdrop: false,
        wide: true,
      });
      if (!ok) {
        flashToast(`${label}を取り消しました`);
        return;
      }
      const saved: CellChange[] = [];
      const failed: string[] = [];
      for (const ch of changes) {
        try {
          await onSave({ id: ch.id, ...ch.after });
          saved.push(ch);
        } catch (err) {
          console.error('Failed to save cell change in CalendarView:', err);
          failed.push(ch.name);
        }
      }
      let made = 0;
      for (const n of creates) {
        try {
          await onSave(createPayloadOf(n));
          made++;
        } catch (err) {
          console.error('Failed to create schedule from paste in CalendarView:', err);
          failed.push(`${monthDay(n.date)} の新しい予定`);
        }
      }
      if (failed.length) alert(`保存できなかった予定があります：${failed.join('、')}`);
      if (saved.length) {
        setCellHistory(pushHistory(cellHistoryRef.current, { label, changes: saved }));
        // 予定全体の貼り付けの「元に戻す」より新しい変更になるので、Ctrl+Z はこの変更から戻す
        lastPasteBackupRef.current = null;
        setPasteToast(null);
      }
      if (!failed.length) {
        if (saved.length && made) flashToast(`更新しました（${label}・${cells} か所・新しい予定 ${made} 件）。セルの変更は Ctrl+Z で戻せます`);
        else if (saved.length) flashToast(`更新しました（${label}・${cells} か所）。Ctrl+Z で戻せます`);
        else flashToast(`新しい予定を ${made} 件作りました`);
      }
    } finally {
      setDraft([]);
      setNewDraft([]);
      committingRef.current = false;
    }
  };

  const discardDraft = () => {
    if (!hasDraft()) return;
    setDraft([]);
    setNewDraft([]);
    flashToast('貼り付けを取り消しました');
  };

  // 戻す・やり直す（セルの書き換え）。その後ほかで変わっていたら、上書きしてよいか確かめる（行動予定表と同じ）
  const runHistory = async (dir: 'undo' | 'redo') => {
    if (readOnly || committingRef.current) return;
    // 貼り付けたばかり（まだ保存していない）なら、Ctrl+Z はその貼り付けの取り消し
    if (dir === 'undo' && hasDraft()) {
      discardDraft();
      return;
    }
    // 予定全体の貼り付け（行のコピー）の直後なら、今までどおりその貼り付けを戻す
    if (dir === 'undo' && lastPasteBackupRef.current) {
      void handleUndoPaste();
      return;
    }
    const step = dir === 'undo' ? undoStep(cellHistoryRef.current) : redoStep(cellHistoryRef.current);
    if (!step) {
      flashToast(dir === 'undo' ? '戻せる変更はありません' : 'やり直せる変更はありません');
      return;
    }
    const verb = dir === 'undo' ? '元に戻す' : 'やり直す';
    const conflicts = conflictsOf(step.entry, schedules, dir);
    committingRef.current = true;
    try {
      if (conflicts.length) {
        const ok = await confirm({
          title: `${verb}前に確かめてください`,
          body: `${conflicts.map(c => c.name).join('、')} は、そのあとほかの操作で変わっています。${verb}と、その変更を上書きします。`,
          confirmLabel: verb,
        });
        if (!ok) return;
      }
      const failed: string[] = [];
      for (const ch of step.entry.changes) {
        try {
          await onSave({ id: ch.id, ...(dir === 'undo' ? ch.before : ch.after) });
        } catch (err) {
          console.error('Failed to save cell history in CalendarView:', err);
          failed.push(ch.name);
        }
      }
      if (failed.length) {
        alert(`保存できなかった予定があります：${failed.join('、')}`);
        return;
      }
      setCellHistory(step.history);
      const n = step.entry.changes.reduce((k, ch) => k + cellDiffs(ch.before, ch.after).length, 0);
      flashToast(`${dir === 'undo' ? '元に戻しました' : 'やり直しました'}（${step.entry.label}・${n} か所）`);
    } finally {
      committingRef.current = false;
    }
  };
  // キー操作（下の useEffect）からは、いつも今の画面の runHistory を呼ぶ
  const runHistoryRef = useRef(runHistory);
  const draftActionsRef = useRef({ commit: commitDraft, discard: discardDraft });
  useLayoutEffect(() => {
    runHistoryRef.current = runHistory;
    draftActionsRef.current = { commit: commitDraft, discard: discardDraft };
  });

  // その場所（日・行・列）が、まだ保存していないセルか
  const isDraftAt = (dateStr: string, rowIndex: number, field: keyof Schedule): boolean => {
    const s = getSortedDaySchedules(dateStr)[rowIndex];
    if (!s) return false;
    if (typeof s.id === 'number') return draftHas(draftRef.current, s.id, field);
    const n = newDraftRef.current.find(d => d.key === s.id);
    return !!n && field in n.fields;
  };

  // まだ保存していない分があるとき、そのセルの外を押したら確かめる（確認のポップ・書き換え中の欄・選択肢の中は除く）
  useEffect(() => {
    if (draft.length === 0 && newDraft.length === 0) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest('.cd-backdrop') || t.closest('.inline-edit-input') || t.closest('.inline-edit-select') || t.closest('[role="listbox"]')) return;
      const td = t.closest('td[id^="cell-"]');
      const m = td?.id.match(/^cell-(\d{4}-\d{2}-\d{2})-(\d+)-([a-z_0-9]+)$/);
      if (m && isDraftAt(m[1], Number(m[2]), m[3] as keyof Schedule)) return;
      void commitDraft();
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  });

  // 見えている日を見張る。選択・コピーの範囲の端の日は、画面の外でも残す（枠の位置をその日のセルから測るため）
  React.useEffect(() => {
    const root = tableWrapperRef.current;
    if (!root || viewMode !== 'table' || isLanes) return;
    return dayWindow.watch(root, () => {
      const keep: string[] = [];
      if (selectionStartCoordRef.current) keep.push(selectionStartCoordRef.current.dateStr);
      const sel = calendarSelectionRangeRef.current;
      if (sel) keep.push(sel.startDateStr, sel.endDateStr);
      const copied = calendarCopiedRangeRef.current;
      if (copied) {
        for (const c of [getCoordByAbsoluteCol(copied.minCol), getCoordByAbsoluteCol(copied.maxCol)]) if (c) keep.push(c.dateStr);
      }
      return keep;
    });
  }, [dayWindow, viewMode, isLanes, getCoordByAbsoluteCol]);

  // ドラッグのグローバル監視
  React.useEffect(() => {
    const handleMouseUpGlobal = () => {
      isSelectingRef.current = false;
      isDraggingRef.current = false;
    };
    window.addEventListener('mouseup', handleMouseUpGlobal);
    return () => {
      window.removeEventListener('mouseup', handleMouseUpGlobal);
    };
  }, []);

  React.useEffect(() => {
    const handleResize = () => {
      if (calendarSelectionRangeRef.current) {
        const { startDateStr, startRow, startField, endDateStr, endRow, endField } = calendarSelectionRangeRef.current;
        updateCalendarSelectionOverlayDom(startDateStr, startRow, startField, endDateStr, endRow, endField);
      }
      if (calendarCopiedRangeRef.current) {
        updateCalendarCopyOverlayDom();
      }
    };
    window.addEventListener('resize', handleResize);
    // 日の表を描いて行の高さが決まると、下の週の位置が動くことがある。選択の枠もついていくように測り直す
    const observer = typeof ResizeObserver !== 'undefined' && calendarContainerRef.current ? new ResizeObserver(handleResize) : null;
    if (observer && calendarContainerRef.current) observer.observe(calendarContainerRef.current);
    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [zoomLevel]);

  // キーボードショートカットおよびクリップボード貼り付けの監視
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 検索窓フォーカス中は、Enter/Esc/矢印移動のショートカットを通常通り動作させるか、それとも無視するか
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape' && e.target === searchInputRef.current) {
          searchInputRef.current.blur();
        }
        return;
      }

      if (editingCell) {
        return;
      }

      // 確かめのポップが開いているときは、表のキー操作をしない
      if (document.querySelector('.cd-backdrop')) {
        return;
      }

      // カード（レーン）のときは表のセルが無いので、表のキー操作はしない
      if (isLanes) {
        return;
      }

      // 見るだけ（閲覧者）: 消す・切り取り・元に戻すなど、中身を変えるキーは使わない（コピーと移動はできる）
      if (readOnly && (e.key === 'Delete' || e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && ['x', 'z', 'y', 'd'].includes(e.key.toLowerCase())))) {
        return;
      }

      // 貼り付けてまだ保存していない分: Esc で取り消し、Enter で確かめて保存（行動予定の表と同じ）
      if ((draftRef.current.length || newDraftRef.current.length) && e.key === 'Escape') {
        e.preventDefault();
        draftActionsRef.current.discard();
        return;
      }
      if ((draftRef.current.length || newDraftRef.current.length) && e.key === 'Enter') {
        e.preventDefault();
        void draftActionsRef.current.commit();
        return;
      }

      // スプレッドシート完全準拠: Escapeキーでコピー破線マーキー枠および選択枠を解除
      if (e.key === 'Escape') {
        if (calendarCopiedRangeRef.current || copiedSchedule) {
          calendarCopiedRangeRef.current = null;
          setCopiedSchedule(null);
          if (calendarCopyOverlayRef.current) {
            calendarCopyOverlayRef.current.style.display = 'none';
          }
          e.preventDefault();
          return;
        } else {
          clearCalendarSelectionOverlay();
          setSelectedCell(null);
          setSelectedScheduleId(null);
          setSelectedScheduleIds([]);
        }
      }

      // Ctrl + F
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (searchInputRef.current) {
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
        return;
      }

      // Ctrl + Z (元に戻す)。直前が貼り付けならその貼り付けを、ほかはセルの書き換えを戻す
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        void runHistoryRef.current('undo');
        return;
      }
      // Ctrl + Y / Ctrl + Shift + Z (やり直す)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        void runHistoryRef.current('redo');
        return;
      }

      // 矢印キー移動（0.001ms・React再レンダリング0回）
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (!calendarSelectionRangeRef.current) {
          // 選択セルがない場合、最初のセルを選択
          const firstDate = calendarDates[0];
          if (firstDate) {
            const daySchedules = getSortedDaySchedules(firstDate);
            if (daySchedules.length > 0) {
              const firstSched = daySchedules[0];
              setSelectedCell({ id: firstSched.id, field: FIELD_ORDER[0] });
              setSelectedScheduleId(firstSched.id);
              if (!dayWindow.has(firstDate)) flushSync(() => dayWindow.add(firstDate)); // 画面の外なら描いてから選ぶ
              updateCalendarSelectionOverlayDom(firstDate, 0, FIELD_ORDER[0], firstDate, 0, FIELD_ORDER[0]);
            }
          }
          return;
        }

        e.preventDefault();

        const curDateStr = calendarSelectionRangeRef.current.startDateStr;
        const curRowIndex = calendarSelectionRangeRef.current.startRow;
        const curField = calendarSelectionRangeRef.current.startField;

        const dateIdx = calendarDates.indexOf(curDateStr);
        const fieldIdx = FIELD_ORDER.indexOf(curField);

        let nextDateStr = curDateStr;
        let nextRowIndex = curRowIndex;
        let nextFieldIdx = fieldIdx;

        if (e.key === 'ArrowUp') {
          if (curRowIndex > 0) {
            nextRowIndex = curRowIndex - 1;
          }
        } else if (e.key === 'ArrowDown') {
          const daySchedules = getSortedDaySchedules(curDateStr);
          if (curRowIndex < daySchedules.length - 1) {
            nextRowIndex = curRowIndex + 1;
          }
        } else if (e.key === 'ArrowLeft') {
          if (fieldIdx > 0) {
            nextFieldIdx = fieldIdx - 1;
          } else if (dateIdx > 0) {
            nextDateStr = calendarDates[dateIdx - 1];
            nextFieldIdx = FIELD_ORDER.length - 1;
            const prevDaySchedules = getSortedDaySchedules(nextDateStr);
            if (nextRowIndex >= prevDaySchedules.length) {
              nextRowIndex = Math.max(0, prevDaySchedules.length - 1);
            }
          }
        } else if (e.key === 'ArrowRight') {
          if (fieldIdx < FIELD_ORDER.length - 1) {
            nextFieldIdx = fieldIdx + 1;
          } else if (dateIdx < calendarDates.length - 1) {
            nextDateStr = calendarDates[dateIdx + 1];
            nextFieldIdx = 0;
            const nextDaySchedules = getSortedDaySchedules(nextDateStr);
            if (nextRowIndex >= nextDaySchedules.length) {
              nextRowIndex = Math.max(0, nextDaySchedules.length - 1);
            }
          }
        }

        // 人ごとにまとめる表示で隠している列（対応者・移動）は飛ばす
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          const step = e.key === 'ArrowRight' ? 1 : -1;
          while (isHiddenField(FIELD_ORDER[nextFieldIdx]) && nextFieldIdx + step >= 0 && nextFieldIdx + step < FIELD_ORDER.length) nextFieldIdx += step;
        }

        if (nextDateStr === curDateStr && nextRowIndex === curRowIndex && nextFieldIdx === fieldIdx) {
          return;
        }

        const nextField = FIELD_ORDER[nextFieldIdx];
        const daySchedules = getSortedDaySchedules(nextDateStr);
        const sched = daySchedules[nextRowIndex];
        // 貼り付けてまだ保存していないセルから出るときは確かめる
        if ((draftRef.current.length || newDraftRef.current.length) && !isDraftAt(nextDateStr, nextRowIndex, nextField)) {
          void draftActionsRef.current.commit();
        }
        if (sched) {
          setSelectedCell({ id: sched.id, field: nextField });
          setSelectedScheduleId(sched.id);
          if (!dayWindow.has(nextDateStr)) flushSync(() => dayWindow.add(nextDateStr)); // 画面の外の日へ動くときは、描いてから選ぶ
          updateCalendarSelectionOverlayDom(nextDateStr, nextRowIndex, nextField, nextDateStr, nextRowIndex, nextField);

          // 自動スクロール処理（即時追従 behavior: 'auto' でキー連打時も遅延ゼロで動作）
          const cellId = `cell-${nextDateStr}-${nextRowIndex}-${nextField}`;
          const cellElem = document.getElementById(cellId);
          if (cellElem) {
            cellElem.scrollIntoView({
              behavior: 'auto',
              block: 'nearest',
              inline: 'nearest'
            });
          }
        }
        return;
      }

      // Enter・F2 での編集開始（行動予定表と同じ）
      if (e.key === 'Enter' || e.key === 'F2') {
        if (selectedCellRef.current && calendarSelectionRangeRef.current) {
          const daySchedules = getSortedDaySchedules(calendarSelectionRangeRef.current.startDateStr);
          const sched = daySchedules[calendarSelectionRangeRef.current.startRow];
          if (sched && !isTempSchedule(sched) && !isLrtSchedule(sched)) {
            e.preventDefault();
            const lock = typeof sched.id === 'number' ? activeLocks[sched.id] : undefined;
            if (lock) {
              alert(`現在、${lock.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
              return;
            }
            startEditingCell(selectedCellRef.current.id, selectedCellRef.current.field);
          }
        }
        return;
      }

      // Ctrl + C
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (calendarSelectionRangeRef.current) {
          const { minCol, maxCol, minRow, maxRow, startDateStr, endDateStr, startRow } = calendarSelectionRangeRef.current;

          const isSingleDay = startDateStr === endDateStr;
          const colDiff = maxCol - minCol;
          const isEntireRowSelected = isSingleDay && minRow === maxRow && colDiff === (FIELD_ORDER.length - 1) && (minCol % FIELD_ORDER.length === 0);

          if (isEntireRowSelected) {
            // 1行全体が選択されている場合：予定全体の複製モード
            const daySchedules = getSortedDaySchedules(startDateStr);
            const sched = daySchedules[startRow];
            if (sched && !isTempSchedule(sched)) {
              setCopiedSchedule(sched);
              calendarCopiedRangeRef.current = {
                minCol,
                maxCol,
                minRow,
                maxRow
              };
              updateCalendarCopyOverlayDom();

              setCopyToast('📋 予定全体をコピーしました');
              if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
              copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2000);

              const rowText = FIELD_ORDER.map(field => tsvCellOf(sched, field)).join('\t');
              navigator.clipboard.writeText(rowText).catch(err => {
                console.error('Failed to write to clipboard:', err);
              });
              e.preventDefault();
              return;
            }
          }

          // 一部セルのコピー（行全体のコピーは解除）
          setCopiedSchedule(null);
          calendarCopiedRangeRef.current = {
            minCol,
            maxCol,
            minRow,
            maxRow
          };
          updateCalendarCopyOverlayDom();

          const rCount = maxRow - minRow + 1;
          const cCount = maxCol - minCol + 1;
          const countDesc = (rCount > 1 || cCount > 1) ? ` (${rCount}行×${cCount}列)` : '';
          setCopyToast(`📋 クリップボードにコピーしました${countDesc}`);
          if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
          copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2000);

          let clipboardText = '';
          for (let r = minRow; r <= maxRow; r++) {
            let rowText = '';
            for (let c = minCol; c <= maxCol; c++) {
              const dateIdx = Math.floor(c / FIELD_ORDER.length);
              const fieldIdx = c % FIELD_ORDER.length;
              const dateStr = calendarDates[dateIdx];
              const field = FIELD_ORDER[fieldIdx];

              const daySchedules = getSortedDaySchedules(dateStr);
              const sched = daySchedules[r];

              const val = sched ? tsvCellOf(sched, field) : '';
              rowText += (rowText ? '\t' : '') + val;
            }
            clipboardText += (clipboardText ? '\n' : '') + rowText;
          }

          navigator.clipboard.writeText(clipboardText).catch(err => {
            console.error('Failed to write to clipboard:', err);
          });
          e.preventDefault();
          return;
        } else if (selectedScheduleIds.length > 0 || selectedScheduleIdRef.current) {
          // ★行クリック選択からの Ctrl+C コピー対応:
          // セル範囲選択がない場合でも、行選択されていればその予定全体を行データ（横1行TSV）としてコピーする
          const targetIds = selectedScheduleIds.length > 0
            ? selectedScheduleIds
            : (typeof selectedScheduleIdRef.current === 'number' ? [selectedScheduleIdRef.current] : []);

          let targetSchedules: Schedule[] = [];
          if (targetIds.length > 0) {
            targetSchedules = targetIds
              .map(id => schedules.find(s => s.id === id))
              .filter((s): s is Schedule => !!s && !isTempSchedule(s));
          } else if (typeof selectedScheduleIdRef.current === 'string') {
            for (const d of calendarDates) {
              const daySchedules = getSortedDaySchedules(d);
              const found = daySchedules.find(s => s.id === selectedScheduleIdRef.current);
              if (found) {
                targetSchedules = [found];
                break;
              }
            }
          }

          if (targetSchedules.length > 0) {
            const lines = targetSchedules.map(sched => {
              return FIELD_ORDER.map(field => tsvCellOf(sched, field)).join('\t');
            });
            const tsvText = lines.join('\n');

            navigator.clipboard.writeText(tsvText).catch(err => {
              console.error('Failed to write to clipboard:', err);
            });

            if (targetSchedules.length === 1) {
              setCopiedSchedule(targetSchedules[0]);
              setCopyToast('📋 予定全体をコピーしました');
            } else {
              setCopiedSchedule(null);
              setCopyToast(`📋 ${targetSchedules.length}件の予定をコピーしました`);
            }
            if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
            copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2000);

            e.preventDefault();
            return;
          }
        }
      }
    };

    const handlePasteEvent = async (e: ClipboardEvent) => {
      if (readOnly) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      const text = e.clipboardData?.getData('text/plain');

      if (text && text.trim() !== '') {
        e.preventDefault();

        let startCoord: { dateStr: string; rowIndex: number; field: keyof Schedule } | null = null;
        if (calendarSelectionRangeRef.current) {
          startCoord = {
            dateStr: calendarSelectionRangeRef.current.startDateStr,
            rowIndex: calendarSelectionRangeRef.current.startRow,
            field: calendarSelectionRangeRef.current.startField
          };
        } else if (selectedCellRef.current) {
          for (const dateStr of calendarDates) {
            const daySchedules = getSortedDaySchedules(dateStr);
            const rIdx = daySchedules.findIndex(s => s.id === selectedCellRef.current?.id);
            if (rIdx !== -1) {
              startCoord = { dateStr, rowIndex: rIdx, field: selectedCellRef.current.field };
              break;
            }
          }
        } else if (selectedScheduleIdRef.current) {
          for (const dateStr of calendarDates) {
            const daySchedules = getSortedDaySchedules(dateStr);
            const rIdx = daySchedules.findIndex(s => s.id === selectedScheduleIdRef.current);
            if (rIdx !== -1) {
              startCoord = { dateStr, rowIndex: rIdx, field: 'type' };
              break;
            }
          }
        }

        if (!startCoord) {
          alert('貼り付け先（セル）を選択してから貼り付けてください。');
          return;
        }

        let parsedRows = parseTSV(text);
        if (parsedRows.length === 0) return;

        // ★縦並びデータのスマート救済（横展開ガード）:
        // もしクリップボードの内容が「1列 × 10〜20行」の縦並びデータであり、
        // かつ各行に1つのセルしか入っていない場合：
        // （ブラウザの標準コピーや改行区切りで行コピーが縦になってしまったケース）
        // これを横1行の予定データ（1行 × N列）として自動変換して救済する！
        if (parsedRows.length >= 10 && parsedRows.length <= 20 && parsedRows.every(r => r.length === 1)) {
          const horizontalCols = parsedRows.map(r => r[0]);
          parsedRows = [horizontalCols];
        }

        // ★列ズレ根絶ガード（スマート整列）:
        // 貼り付けデータが1行全体（10列以上の予定データ）の場合、
        // 選択されたセルが途中（BOXや物件名など）であっても、必ずその行の先頭列（type）を起点として貼り付ける
        const maxColsInPaste = Math.max(...parsedRows.map(r => r.length));
        const isFullRowPaste = maxColsInPaste >= 10;
        const effectiveStartField = isFullRowPaste ? 'type' : startCoord.field;

        const startColAbs = getColAbsoluteIndex(startCoord.dateStr, effectiveStartField);
        const startRowIndex = startCoord.rowIndex;

        const rowUpdates: Record<string, {
          targetSched: Schedule;
          targetDateStr: string;
          targetRowIndex: number;
          isTargetTemp: boolean;
          updateFields: any;
          nextStaffId: number | null;
          nextStaffName: string;
          nextCourse: string | null;
          nextDivision: string | null;
          /** 対応者の列に事由・キャンセルが入っていた（キャンセルにして事由を備考へ） */
          cancel?: { reason: string | null };
        }> = {};

        try {
          for (let rOffset = 0; rOffset < parsedRows.length; rOffset++) {
            const cols = parsedRows[rOffset];
            const targetRowIndex = startRowIndex + rOffset;

            for (let cOffset = 0; cOffset < cols.length; cOffset++) {
              const val = cols[cOffset];
              const targetColAbs = startColAbs + cOffset;

              const dateIdx = Math.floor(targetColAbs / FIELD_ORDER.length);
              const fieldIdx = targetColAbs % FIELD_ORDER.length;

              if (dateIdx >= calendarDates.length) continue;
              const targetDateStr = calendarDates[dateIdx];
              const targetField = FIELD_ORDER[fieldIdx];

              const key = `${targetDateStr}-${targetRowIndex}`;

              if (!rowUpdates[key]) {
                const blended = getSortedDaySchedules(targetDateStr);
                let targetSched: Schedule | undefined = blended[targetRowIndex];

                if (!targetSched) {
                  targetSched = {
                    id: `temp-unassigned-extra-${targetRowIndex}-${targetDateStr}`,
                    status: 'free',
                    division: '未定',
                    date: targetDateStr,
                    staff_id: null,
                    staff_name: '',
                    course: '',
                    work_type: '',
                    property_name: ''
                  } as Schedule;
                }

                const isTargetTemp = typeof targetSched.id === 'string' && targetSched.id.startsWith('temp-');
                rowUpdates[key] = {
                  targetSched,
                  targetDateStr,
                  targetRowIndex,
                  isTargetTemp,
                  updateFields: {},
                  nextStaffId: isTargetTemp ? targetSched.staff_id : (targetSched.staff_id || null),
                  nextStaffName: isTargetTemp ? (targetSched.staff_name || '') : (targetSched.staff_name || ''),
                  nextCourse: isTargetTemp ? targetSched.course : (targetSched.course || null),
                  nextDivision: isTargetTemp ? targetSched.division : (targetSched.division || '未定')
                };
              }

              const rowData = rowUpdates[key];
              let finalVal = val;
              if (targetField === 'target_time') {
                finalVal = normalizeTargetTime(val);
              } else if (targetField === 'time_limit') {
                finalVal = toHalfWidth(val);
              }
              rowData.updateFields[targetField] = finalVal;

              if (targetField === 'staff_name' && readAssigneeInput(val).kind === 'cancel') {
                const inp = readAssigneeInput(val) as { kind: 'cancel'; reason: string | null };
                rowData.cancel = { reason: inp.reason };
                rowData.nextStaffId = null;
                rowData.nextStaffName = '';
                rowData.nextCourse = '';
                rowData.nextDivision = '未定';
                delete rowData.updateFields.staff_name;
              } else if (targetField === 'staff_name') {
                rowData.cancel = undefined;
                const trimmedName = val.trim();
                if (trimmedName !== '') {
                  const matchedStaff = findStaffByName(staff, trimmedName);
                  if (matchedStaff) {
                    rowData.nextStaffId = matchedStaff.id;
                    rowData.nextStaffName = matchedStaff.name;
                    rowData.nextCourse = matchedStaff.default_course || '';
                    const cNum = Number(rowData.nextCourse);
                    if (rowData.nextCourse !== '' && !isNaN(cNum)) {
                      rowData.nextDivision = (cNum >= 1 && cNum <= 26) ? 'FTS' : '委託';
                    }
                  } else {
                    rowData.nextStaffId = null;
                    rowData.nextStaffName = tidyConsignName(trimmedName);
                    rowData.nextCourse = '';
                    rowData.nextDivision = isAlsokName(trimmedName) ? '委託' : '未定';
                  }
                } else {
                  rowData.nextStaffId = null;
                  rowData.nextStaffName = '';
                  rowData.nextCourse = '';
                  rowData.nextDivision = '未定';
                }
                rowData.updateFields.staff_id = rowData.nextStaffId;
                rowData.updateFields.staff_name = rowData.nextStaffName;
                rowData.updateFields.course = rowData.nextCourse;
                rowData.updateFields.division = rowData.nextDivision;
              }

              if (targetField === 'course') {
                rowData.nextCourse = val;
                const cNum = Number(rowData.nextCourse);
                if (rowData.nextCourse !== '' && !isNaN(cNum)) {
                  rowData.nextDivision = (cNum >= 1 && cNum <= 26) ? 'FTS' : '委託';
                } else {
                  rowData.nextDivision = '未定';
                }
                rowData.updateFields.course = rowData.nextCourse;
                rowData.updateFields.division = rowData.nextDivision;
              }
            }
          }

          // 依頼番号が貼り付けられた行は FC 同期データから未入力項目を補完する
          for (const key of Object.keys(rowUpdates)) {
            const rowData = rowUpdates[key];
            const pastedRefno = rowData.updateFields.request_number;
            if (typeof pastedRefno === 'string' && pastedRefno.trim() !== '') {
              const current = {
                ...rowData.targetSched, ...rowData.updateFields, date: rowData.targetDateStr,
                staff_id: rowData.nextStaffId, staff_name: rowData.nextStaffName, division: rowData.nextDivision,
              };
              const patch = await buildFcAutofillPatch(pastedRefno, current);
              if (patch) Object.assign(rowData.updateFields, patch);
              // 依頼書の業者が対応者に入ったとき。空き行への貼り付けは、こちらの値で作る
              if (patch?.staff_name) {
                rowData.nextStaffName = patch.staff_name;
                rowData.nextDivision = patch.division ?? rowData.nextDivision;
              }
            }
          }

          // 対応者の列に事由・キャンセルが入っていた行は、キャンセルにして事由を備考の頭へ。事由がどこにも無ければキャンセルにしない
          const noReason: string[] = [];
          for (const key of Object.keys(rowUpdates)) {
            const rowData = rowUpdates[key];
            if (!rowData.cancel) continue;
            const notes = (rowData.updateFields.notes as string | undefined) ?? rowData.targetSched.notes;
            if (!hasCancelReason(rowData.cancel.reason, notes)) {
              noReason.push(rowData.targetSched.property_name || monthDay(rowData.targetDateStr));
              rowData.nextStaffId = rowData.targetSched.staff_id ?? null;
              rowData.nextStaffName = rowData.targetSched.staff_name || '';
              rowData.nextCourse = rowData.targetSched.course ?? null;
              rowData.nextDivision = rowData.targetSched.division ?? null;
              continue;
            }
            Object.assign(rowData.updateFields, cancelFieldsOf(rowData.cancel.reason, notes));
          }
          if (noReason.length) alert(`キャンセルの事由が無いので、次の予定はキャンセルにしませんでした：${noReason.join('、')}\n備考に事由を入れてから、もう一度入れてください。`);

          // すぐには保存しない。まだ保存していない分（黄色の点線）にして、セルを出るとき・Enter で確かめる（行動予定の表と同じ）。
          // 予定のある行はセルの変更、予定の無い行（空き行）は作る予定の下書きにする
          const added: CellChange[] = [];
          let creates = newDraftRef.current;
          for (const key of Object.keys(rowUpdates)) {
            const rowData = rowUpdates[key];
            if (rowData.isTargetTemp) {
              const tempKey = String(rowData.targetSched.id);
              const prev = creates.find(n => n.key === tempKey);
              const next: NewRowDraft = {
                key: tempKey,
                date: rowData.targetDateStr,
                fields: { ...(prev?.fields ?? {}), ...rowData.updateFields },
                base: { staff_id: rowData.nextStaffId, staff_name: rowData.nextStaffName, course: rowData.nextCourse, division: rowData.nextDivision },
              };
              creates = prev ? creates.map(n => (n.key === tempKey ? next : n)) : [...creates, next];
            } else {
              // 1 行全体の貼り付け（10 列以上）は、コピー元で空欄だった項目も含めて置き換える（古い値が残らないように）
              const cleanBase: Partial<Schedule> = isFullRowPaste ? {
                type: '', box: '', unit_number: '', property_name: '（物件名未定）', work_type: 'フリー', description: '',
                target_time: '', area: '', prefecture: '', transport: '', co_worker: '', request_number: '', time_limit: '', notes: '',
              } : {};
              const after: Partial<Schedule> = { ...cleanBase, ...rowData.updateFields };
              added.push({
                id: Number(rowData.targetSched.id),
                name: rowData.targetSched.property_name || '（物件名なし）',
                before: beforeOf(rowData.targetSched, after),
                after,
              });
            }
          }
          const next = effectiveChanges(mergeDraft(draftRef.current, added));
          setDraft(next);
          setNewDraft(creates);
          if (next.length === 0 && creates.length === 0) {
            flashToast('貼り付けても変わるセルはありませんでした');
            return;
          }
          flashToast('貼り付けました（まだ保存していません）。セルを出ると確認します。Esc で取り消し');
        } catch (err) {
          console.error('Failed to paste cells:', err);
          alert('貼り付けに失敗しました。');
        }
      } else if (copiedSchedule) {
        // クリップボードが空で、システム内コピーが存在する場合のみ予定全体を複製
        e.preventDefault();

        let startCoord: { dateStr: string; rowIndex: number; field: keyof Schedule } | null = calendarSelectionRangeRef.current ? {
          dateStr: calendarSelectionRangeRef.current.startDateStr,
          rowIndex: calendarSelectionRangeRef.current.startRow,
          field: calendarSelectionRangeRef.current.startField
        } : null;
        if (!startCoord && selectedCellRef.current) {
          for (const dateStr of calendarDates) {
            const daySchedules = getSortedDaySchedules(dateStr);
            const rIdx = daySchedules.findIndex(s => s.id === selectedCellRef.current?.id);
            if (rIdx !== -1) {
              startCoord = { dateStr, rowIndex: rIdx, field: selectedCellRef.current.field };
              break;
            }
          }
        } else if (!startCoord && selectedScheduleIdRef.current) {
          for (const dateStr of calendarDates) {
            const daySchedules = getSortedDaySchedules(dateStr);
            const rIdx = daySchedules.findIndex(s => s.id === selectedScheduleIdRef.current);
            if (rIdx !== -1) {
              startCoord = { dateStr, rowIndex: rIdx, field: 'type' };
              break;
            }
          }
        }

        if (startCoord) {
          const blended = getSortedDaySchedules(startCoord.dateStr);
          const targetSched = blended[startCoord.rowIndex];
          if (targetSched) {
            // 既存の実データが存在する場合は上書き警告
            if (!isTempSchedule(targetSched) && (targetSched.property_name || targetSched.staff_name)) {
              const confirmMsg = `⚠️ 【既存予定への上書き警告】\n貼り付け先に「${targetSched.property_name || '名称未設定'} (${targetSched.staff_name || '担当未設定'})」が存在します。\n上書きして貼り付けますか？\n（※誤って貼り付けた場合でも Ctrl+Z で元に戻せます）`;
              if (!window.confirm(confirmMsg)) {
                return;
              }
              lastPasteBackupRef.current = {
                overwrittenSchedules: [{ ...targetSched }]
              };
            }

            const matchedStaff = staff.find(st => st.id === targetSched.staff_id) || findStaffByName(staff, targetSched.staff_name);
            const tStaffId = matchedStaff ? matchedStaff.id : (targetSched.staff_id || 0);
            await handlePaste(startCoord.dateStr, tStaffId);

            setPasteToast({
              message: `📋 1件の予定を貼り付けました`
            });
            if (pasteToastTimerRef.current) clearTimeout(pasteToastTimerRef.current);
            pasteToastTimerRef.current = setTimeout(() => setPasteToast(null), 8000);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('paste', handlePasteEvent);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('paste', handlePasteEvent);
    };
    // 選んでいる行・見ている月・ロックなど、いつも最新の中身で動くように、描き直すたびに付け替える（条件を並べると漏れて、古い選択でコピーや削除をしてしまう）
  });

  // 右クリックのメニューは、メニューの外を押す・スクロールする・Esc で閉じる。
  // 表のセルは click を途中で止めるので、window の click では閉じなかった（2026-12-28 上田さん「右クリックもう一回押すまで消えない」）。先に届く capture で受ける
  const isContextMenuOpen = contextMenu !== null;
  React.useEffect(() => {
    if (!isContextMenuOpen) return;
    const closeOutside = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('.custom-context-menu')) return;
      setContextMenu(null);
    };
    const closeOnEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('mousedown', closeOutside, true);
    window.addEventListener('wheel', closeOutside, { capture: true, passive: true });
    window.addEventListener('keydown', closeOnEsc, true);
    return () => {
      window.removeEventListener('mousedown', closeOutside, true);
      window.removeEventListener('wheel', closeOutside, true);
      window.removeEventListener('keydown', closeOnEsc, true);
    };
  }, [isContextMenuOpen]);

  // 開いたときは、画面に出す前に今日の位置へ置く（月初を描いてから今日へ動かすと、見ない日の表まで描くことになる）
  useLayoutEffect(() => {
    if (viewMode !== 'table' || isLanes) return;
    document.getElementById(`day-block-${getLocalDateString(currentDate)}`)?.scrollIntoView({ behavior: 'instant', block: 'start', inline: 'center' });
  }, []);

  // currentDate が変更された際（今日ボタンや日付指定ジャンプ時）に、該当する日のカラムまで自動スクロールする
  React.useEffect(() => {
    const dateStr = getLocalDateString(currentDate);
    const settleCleanups: (() => void)[] = [];
    const timer = setTimeout(() => {
      const element = document.getElementById(`day-block-${dateStr}`);
      if (element) {
        // 遠い日へなめらかに流すと、通り道の日を次々に描いて重くなるので、画面 1 枚半より遠いときは一度に飛ぶ
        const box = tableWrapperRef.current?.getBoundingClientRect();
        const at = element.getBoundingClientRect();
        const isFar = !!box && (Math.abs(at.left - box.left) > box.width * 1.5 || Math.abs(at.top - box.top) > box.height * 1.5);
        element.scrollIntoView({ behavior: isFar ? 'instant' : 'smooth', block: 'start', inline: 'center' });
        // 画面の外の日は仮の高さで置いている（CalendarView.css の .day-table-column）ので、通り道の日を描いたぶん行き先がずれることがある。
        // スクロールが止まったら行き先を測り直し、ずれていればもう一度なめらかに合わせる（2026-12-23）
        const wrapper = tableWrapperRef.current;
        if (wrapper && 'onscrollend' in window) {
          let tries = 0;
          const settle = () => {
            const left = wrapper.scrollLeft;
            const top = wrapper.scrollTop;
            // 一瞬だけ行き先へ飛ばして位置を読み、すぐ戻す（同じ処理の中なので画面には出ない）
            element.scrollIntoView({ behavior: 'instant', block: 'start', inline: 'center' });
            const goalLeft = wrapper.scrollLeft;
            const goalTop = wrapper.scrollTop;
            wrapper.scrollLeft = left;
            wrapper.scrollTop = top;
            tries += 1;
            if (Math.abs(goalLeft - left) <= 2 && Math.abs(goalTop - top) <= 2) return;
            if (tries < 3) wrapper.addEventListener('scrollend', settle, { once: true });
            wrapper.scrollTo({ left: goalLeft, top: goalTop, behavior: 'smooth' });
          };
          wrapper.addEventListener('scrollend', settle, { once: true });
          settleCleanups.push(() => wrapper.removeEventListener('scrollend', settle));
        }
        // ハイライト効果を適用
        element.classList.add('jump-highlight');
        setTimeout(() => {
          element.classList.remove('jump-highlight');
        }, 1500);
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      settleCleanups.forEach(f => f());
    };
  }, [currentDate]);



  const handlePrevMonth = () => {
    const d = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1);
    setCurrentDate(d);
  };

  const handleNextMonth = () => {
    const d = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1);
    setCurrentDate(d);
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const renderEditableCell = (
    schedule: Schedule,
    rowIndex: number,
    field: keyof Schedule,
    className: string,
    title?: string,
    style?: React.CSSProperties
  ) => {
    const isEditing = editingCell?.id === schedule.id && editingCell?.field === field;
    const schedId = schedule.id;

    // 検索一致判定
    const cellValueStr = schedule[field] ? cleanMetadata(schedule[field]).toLowerCase() : '';
    const isCellSearchMatch = searchQuery && cellValueStr.includes(searchQuery.toLowerCase());
    const searchMatchClass = isCellSearchMatch ? 'cell-search-match' : '';

    const cellId = `cell-${schedule.date}-${rowIndex}-${field}`;
    const isLockedByOther = typeof schedId === 'number' && Boolean(activeLocks[schedId]);
    const lockInfo = typeof schedId === 'number' ? activeLocks[schedId] : undefined;

    if (isEditing) {
      return (
        <td id={cellId} className={className} style={style}>
          <InlineInput
            initialValue={field === 'target_time' ? normalizeTargetTime(cleanMetadata(schedule[field])) : (field === 'time_limit' ? toHalfWidth(cleanMetadata(schedule[field])) : cleanMetadata(schedule[field]))}
            field={field}
            workTypes={workTypes}
            onSave={(val) => handleInlineSave(schedId, field, val)}
            onCancel={() => stopEditingCell()}
          />
        </td>
      );
    }

    const value = schedule[field];
    const selectionClass = getSelectionClassName(schedule.date, rowIndex, field);
    const cellClass = `${className} ${selectionClass} ${searchMatchClass}${draftCls(schedule.id, field)}`;
    
    if (field === 'staff_name') {
      const matchedStaff = staff.find(st => st.id === schedule.staff_id) || findStaffByName(staff, value as string | null | undefined);
      const avatarUrl = matchedStaff?.avatar_url;
      const isUnassigned = !value;

      return (
        <td 
          id={cellId}
          className={cellClass} 
          style={{ ...style, padding: '0.35rem 0.35rem' }}
          title={title ? cleanMetadata(title) : (matchedStaff?.name || cleanMetadata(value))}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => handleCellMouseDown(e, schedule.date, rowIndex, field, schedId, schedule)}
          onMouseEnter={() => handleCellMouseEnter(schedule.date, rowIndex, field)}
          onDoubleClick={() => {
            if (isLockedByOther) {
              alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
              return;
            }
            startEditingCell(schedId, field);
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', width: '100%' }}>
            {avatarUrl ? (
              <img 
                src={avatarUrl} 
                alt={cleanMetadata(value)} 
                style={{ width: '22px', height: '22px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} 
              />
            ) : !isUnassigned ? (
              <div style={{ 
                width: '22px', 
                height: '22px', 
                borderRadius: '50%', 
                backgroundColor: 'var(--primary, #4f46e5)', 
                color: 'white', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center', 
                fontSize: String(value || '').trim().match(/^(FE|SF|FR)/i) ? '0.52rem' : '0.65rem', 
                fontWeight: 'bold',
                flexShrink: 0
              }}>
                {(() => {
                  const str = String(value || '').trim();
                  const match = str.match(/^(FE|SF|FR)/i);
                  if (match) return match[1].toUpperCase();
                  return getShortName(cleanMetadata(value)).substring(0, 1);
                })()}
              </div>
            ) : null}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
              {getShortName(cleanMetadata(value || ''))}
            </span>
            {isLockedByOther && (
              <span className="editing-lock-badge" title={`${lockInfo?.userName} さんが編集中`} style={{ marginLeft: '2px', padding: '1px 3px' }}>
                <Lock size={9} style={{ marginRight: '1px' }} />
                編集中
              </span>
            )}
          </div>
          {!readOnly && isBottomRightSelectedCell(schedule.date, rowIndex, field) && (
            <div className="cell-fill-handle" />
          )}
        </td>
      );
    }
    
    if (field === 'property_name') {
      const isTemp = typeof schedId === 'string' && (schedId.startsWith('temp-') || schedId.startsWith('dummy-'));
      const isCoWorkerSched = schedule.notes && schedule.notes.includes('[__parent_id:');

      return (
        <td 
          id={cellId}
          className={cellClass} 
          style={style}
          title={title ? cleanMetadata(title) : undefined}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => handleCellMouseDown(e, schedule.date, rowIndex, field, schedId, schedule)}
          onMouseEnter={() => handleCellMouseEnter(schedule.date, rowIndex, field)}
          onDoubleClick={() => {
            if (isLockedByOther) {
              alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
              return;
            }
            startEditingCell(schedId, field);
          }}
        >
          <div className="property-cell-wrapper" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', overflow: 'hidden', flex: 1 }}>
              {isCoWorkerSched && (
                <span className="co-worker-badge" style={{
                  backgroundColor: 'rgba(139, 92, 246, 0.15)',
                  color: '#7c3aed',
                  border: '1px solid rgba(139, 92, 246, 0.3)',
                  fontSize: '0.68rem',
                  padding: '1px 4px',
                  borderRadius: '3px',
                  fontWeight: 'bold',
                  whiteSpace: 'nowrap',
                  flexShrink: 0
                }}>
                  同行
                </span>
              )}
              {isLockedByOther && (
                <span className="editing-lock-badge" title={`${lockInfo?.userName} さんが編集中`}>
                  <Lock size={10} style={{ marginRight: '2px', verticalAlign: 'middle' }} />
                  {getShortName(lockInfo?.userName || '')}編集中
                </span>
              )}
              <span className="property-cell-text cell-clamp-3 is-tight" style={{ flex: 1 }}>
                <FcPropertyName propertyName={cleanMetadata(value)} unitNumber={schedule.unit_number} isLrt={isLrtSchedule(schedule)} />
              </span>
            </div>
            {/* 追加のバッジは行動予定表と同じく物件名の枠の外（右）に */}
            <AddedBadge schedule={schedule} />
            <CopyTextButton text={unitAndPropertyText(schedule.unit_number, schedule.property_name)} what={schedule.unit_number ? '号機と物件名' : '物件名'} onDone={handleCopyDone} />
            {!isTemp && (
              <button
                type="button"
                className="cell-edit-modal-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  if (isLockedByOther && !readOnly) {
                    alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
                    return;
                  }
                  onOpenEditModal(schedule);
                }}
                title={readOnly ? '詳細を開く' : isLockedByOther ? `${lockInfo?.userName} さんが編集中` : "予定を編集"}
              >
                {isLockedByOther ? <Lock size={12} style={{ color: '#ef4444' }} /> : <Edit2 size={12} />}
              </button>
            )}
          </div>
          {!readOnly && isBottomRightSelectedCell(schedule.date, rowIndex, field) && (
            <div className="cell-fill-handle" />
          )}
        </td>
      );
    }

    // タイプ・BOX・種別・依頼番号・エリアは、行動予定表と同じバッジ・リンクで出す（2026-12-22 上田さん「行動予定表をベースに」）
    if (field === 'type' || field === 'box' || field === 'work_type' || field === 'request_number' || field === 'area' || field === 'prefecture') {
      const isChip = field !== 'request_number';
      const place = field === 'area' || field === 'prefecture' ? placeOf(schedule) : null;
      return (
        <td
          id={cellId}
          className={`${cellClass}${isChip ? ' chip-cell' : ''}`}
          style={style}
          title={title ? cleanMetadata(title) : undefined}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => handleCellMouseDown(e, schedule.date, rowIndex, field, schedId, schedule)}
          onMouseEnter={() => handleCellMouseEnter(schedule.date, rowIndex, field)}
          onDoubleClick={() => {
            if (isLockedByOther) {
              alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
              return;
            }
            startEditingCell(schedId, field);
          }}
        >
          {field === 'type' ? (
            <TypeChip value={typeBoxOf(schedule)} />
          ) : field === 'box' ? (
            <BoxChip value={typeBoxOf(schedule)} />
          ) : field === 'work_type' ? (
            <WorkTypeChip workType={cleanMetadata(value)} />
          ) : field === 'request_number' ? (
            <FcRequestNumber requestNumber={cleanMetadata(value)} unitNumber={schedule.unit_number} />
          ) : field === 'prefecture' && place?.prefLabel ? (
            <PrefChip place={place} />
          ) : field === 'area' && place ? (
            <PlaceChip place={place} />
          ) : (
            cleanMetadata(value)
          )}
          {!readOnly && isBottomRightSelectedCell(schedule.date, rowIndex, field) && (
            <div className="cell-fill-handle" />
          )}
        </td>
      );
    }

    if (field === 'co_worker') {
      const coWorkersStr = (value as string) || '';
      const coWorkersList = splitCoWorkers(coWorkersStr, staff);

      return (
        <td 
          id={cellId}
          className={cellClass} 
          style={style}
          title={title ? cleanMetadata(title) : undefined}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => handleCellMouseDown(e, schedule.date, rowIndex, field, schedId, schedule)}
          onMouseEnter={() => handleCellMouseEnter(schedule.date, rowIndex, field)}
          onDoubleClick={() => {
            if (isLockedByOther) {
              alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
              return;
            }
            startEditingCell(schedId, field);
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '100%', flexWrap: 'wrap', containerType: 'inline-size' }}>
            {/* 同行者も対応者と同じ顔付きの札（行動予定表と同じ）。列に入らない長い名前は文字を小さくして、切らずに出す */}
            {coWorkersList.map((stName, idx) => (
              <NameBadge key={idx} name={stName} member={findStaffByName(staff, stName)} fitReservePx={46} />
            ))}
          </div>
          {!readOnly && isBottomRightSelectedCell(schedule.date, rowIndex, field) && (
            <div className="cell-fill-handle" />
          )}
        </td>
      );
    }

    return (
      <td 
        id={cellId}
        className={cellClass} 
        style={style}
        title={title ? cleanMetadata(title) : undefined}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => handleCellMouseDown(e, schedule.date, rowIndex, field, schedId, schedule)}
        onMouseEnter={() => handleCellMouseEnter(schedule.date, rowIndex, field)}
        onDoubleClick={() => {
          if (field === 'staff_id' || field === 'division') {
            return;
          }
          if (isLockedByOther) {
            alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
            return;
          }
          startEditingCell(schedId, field);
        }}
      >
        {field === 'target_time' ? (
          // 「10:00or13:00」のような長い指定も、セルの中で折り返して読めるようにする（行の高さを変えないよう 2 行まで。全文はマウスを合わせると出る）
          <div className="cell-clamp-2 cell-break-anywhere">{normalizeTargetTime(cleanMetadata(value))}</div>
        ) : field === 'time_limit' ? (
          <div className="cell-clamp-2 cell-break-anywhere">{toHalfWidth(cleanMetadata(value))}</div>
        ) : field === 'transport' ? (
          <div className="cell-clamp-3 is-tight">{cleanMetadata(value)}</div>
        ) : field === 'description' ? (
          <div className="cell-clamp-3">{cleanMetadata(value)}</div>
        ) : field === 'notes' ? (
          <div className="cell-clamp-3 is-tight">{cleanMetadata(value)}</div>
        ) : field === 'unit_number' ? (
          <UnitNumberCell unitNumber={cleanMetadata(value)} onCopied={handleCopyDone} />
        ) : (
          cleanMetadata(value)
        )}
        {!readOnly && isBottomRightSelectedCell(schedule.date, rowIndex, field) && (
          <div className="cell-fill-handle" />
        )}
      </td>
    );
  };

  const handleQuickAdd = async (dateStr: string) => {
    if (quickStaffIds.length === 0) {
      alert('担当者を1人以上選択してください。');
      return;
    }

    if (isQuickAdding) return;
    setIsQuickAdding(true);

    const workTypeVal = quickWorkType === 'その他' 
      ? (quickCustomWorkType.trim() || 'その他') 
      : quickWorkType;

    const isHoliday = workTypeVal === '休暇';
    const propertyName = isHoliday ? '（休暇）' : '（社内用務）';

    try {
      const uniqueStaffIds = Array.from(new Set(quickStaffIds));

      for (const staffId of uniqueStaffIds) {
        const matchedStaff = staff.find(st => st.id === staffId);
        if (!matchedStaff) continue;

        const payload: Partial<Schedule> = {
          status: 'confirmed',
          date: dateStr,
          work_type: workTypeVal,
          staff_id: matchedStaff.id,
          staff_name: matchedStaff.name,
          target_time: normalizeTargetTime(quickTargetTime.trim()) || (isHoliday ? '終日' : '指定なし'),
          property_name: propertyName,
          course: matchedStaff.default_course || null,
          division: matchedStaff.default_course && Number(matchedStaff.default_course) >= 90 ? '委託' : 'FTS'
        };
        await onSave(payload);
      }

      setActiveAddFormDate(null);
      setQuickStaffIds([]);
      setShowStaffDropdown(null);
      setQuickCustomWorkType('');
    } catch (err) {
      console.error('Failed to quick add schedules:', err);
      alert('簡易登録に失敗しました。');
    } finally {
      setIsQuickAdding(false);
    }
  };

  const handleBadgeClick = (dateStr: string, group: GroupedSchedule) => {
    // 常にその場でポップアップを表示する（詳細モーダルは開かない）
    const isSameGroup = activePopupGroup?.key === group.key && activePopupDate === dateStr;
    if (isSameGroup) {
      setActivePopupGroup(null);
      setActivePopupDate(null);
    } else {
      setActivePopupGroup(group);
      setActivePopupDate(dateStr);
      
      // アサインされているスタッフIDリストをコピー
      const assignedIds = group.items
        .map(item => item.staff_id)
        .filter((id): id is number => id !== null);
      setPopupStaffIds(assignedIds);
      setPopupTargetTime(group.items[0]?.target_time || '');
    }
  };

  const handleUpdateGroupedSchedules = async (dateStr: string, group: GroupedSchedule) => {
    if (isPopupSubmitting) return;
    setIsPopupSubmitting(true);

    try {
      const isHoliday = group.work_type === '休暇';
      const propertyName = isHoliday ? '（休暇）' : '（社内用務）';

      // 1. 元アサインされていたスタッフのIDリスト
      const originalStaffIds = group.items
        .map(item => item.staff_id)
        .filter((id): id is number => id !== null);

      // 2. 削除対象のレコード (元のIDにあって、選択されたIDにないもの)
      const idsToDelete = originalStaffIds.filter(id => !popupStaffIds.includes(id));
      const itemsToDelete = group.items.filter(item => item.staff_id !== null && idsToDelete.includes(item.staff_id));

      // 3. 新規登録対象のスタッフ (選択されたIDにあって、元のIDにないもの)
      const idsToAdd = popupStaffIds.filter(id => !originalStaffIds.includes(id));

      // 4. 更新対象のレコード (元にも新しいリストにもあって、時間/備考が変更されたもの)
      const originalTime = group.items[0]?.target_time || '';
      const isTimeChanged = popupTargetTime.trim() !== originalTime.trim();
      const idsToUpdate = originalStaffIds.filter(id => popupStaffIds.includes(id));
      const itemsToUpdate = group.items.filter(item => item.staff_id !== null && idsToUpdate.includes(item.staff_id));

      // --- 削除の実行 ---
      for (const item of itemsToDelete) {
        if (item.id) {
          await onDelete(Number(item.id));
        }
      }

      // --- 新規登録の実行 ---
      for (const staffId of idsToAdd) {
        const matchedStaff = staff.find(st => st.id === staffId);
        if (!matchedStaff) continue;

        const payload: Partial<Schedule> = {
          status: 'confirmed',
          date: dateStr,
          work_type: group.work_type,
          staff_id: matchedStaff.id,
          staff_name: matchedStaff.name,
          target_time: normalizeTargetTime(popupTargetTime.trim()) || (isHoliday ? '終日' : '指定なし'),
          property_name: propertyName,
          course: matchedStaff.default_course || null,
          division: matchedStaff.default_course && Number(matchedStaff.default_course) >= 90 ? '委託' : 'FTS'
        };
        await onSave(payload);
      }

      // --- 時間更新の実行 (変更があった場合のみ) ---
      if (isTimeChanged) {
        for (const item of itemsToUpdate) {
          const payload: Partial<Schedule> = {
            ...item,
            target_time: normalizeTargetTime(popupTargetTime.trim()) || (isHoliday ? '終日' : '指定なし'),
          };
          await onSave(payload);
        }
      }

      // 完了したらポップアップを閉じる
      setActivePopupGroup(null);
      setActivePopupDate(null);
    } catch (err) {
      console.error('Failed to update grouped schedules:', err);
      alert('予定の更新に失敗しました。');
    } finally {
      setIsPopupSubmitting(false);
    }
  };

  const handleDeleteAllGroupedSchedules = async (group: GroupedSchedule) => {
    if (isPopupSubmitting) return;
    setIsPopupSubmitting(true);

    try {
      for (const item of group.items) {
        if (item.id) {
          await onDelete(Number(item.id));
        }
      }
      setActivePopupGroup(null);
      setActivePopupDate(null);
    } catch (err) {
      console.error('Failed to delete all grouped schedules:', err);
      alert('予定の削除に失敗しました。');
    } finally {
      setIsPopupSubmitting(false);
    }
  };

  const formatJapaneseMonth = () => {
    return `${currentDate.getFullYear()}年 ${currentDate.getMonth() + 1}月`;
  };

  const getPrevMonthName = () => {
    const d = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1);
    return `${d.getMonth() + 1}月`;
  };

  const getNextMonthName = () => {
    const d = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1);
    return `${d.getMonth() + 1}月`;
  };

  // 月カレンダーの右の詳細（週の描画の中で、選んだ日のときに組み立てる）
  let cardPanel: React.ReactNode = null;

  // 人ごとにまとめる表示の枠。名残の行（シート取り込みの移動済み・キャンセル）は枠の境目に入るよう、入る位置で枠を分ける
  const monthBlocksOf = (rows: Schedule[], cutAt: number | null): PersonBlock[] => {
    const out: PersonBlock[] = [];
    for (const b of personBlocks(rows)) {
      if (cutAt !== null && cutAt > b.start && cutAt < b.start + b.size) {
        out.push({ ...b, size: cutAt - b.start });
        out.push({ ...b, start: cutAt, size: b.start + b.size - cutAt });
      } else {
        out.push(b);
      }
    }
    return out;
  };

  // 人ごとにまとめる表示の、左端の人の枠（顔写真と名前・区分・予定の追加・件数・移動・回るエリア）。見出しは行動予定表と同じ部品
  const renderMonthPersonCell = (b: PersonBlock, rows: Schedule[], dateStr: string, todayClass: string) => {
    const member = b.staffId !== null ? staff.find(st => st.id === b.staffId) : undefined;
    const name = member?.name || b.name;
    const inBlock = rows.slice(b.start, b.start + b.size);
    // フリー・未定の空き行（仮の行）は数えない
    const real = inBlock.filter(s => !isTempSchedule(s));
    const live = real.filter(s => s.status !== 'cancelled');
    // キャンセルの予定は、月間の表で区分を「未定」に置き換えているので、キャンセルの枠には区分を出さない
    const divisions = b.kind === 'cancel' ? [] : [...new Set(inBlock.map(s => (s.division || '').trim()).filter(Boolean))];
    const transports = [...new Set(live.map(s => (s.transport || '').trim()).filter(Boolean))];
    const places = new Map<string, React.ReactNode>();
    for (const s of live) {
      const tone = placeOf(s);
      if (!tone) continue;
      const key = `${tone.prefLabel}|${tone.areaLabel}`;
      if (!places.has(key)) places.set(key, <PlaceChip place={tone} />);
    }
    const canAdd = !readOnly && (b.kind === 'staff' || b.kind === 'name') && !!name;
    return (
      <td rowSpan={b.size} className={`person-block-cell is-${b.kind} ${todayClass}`}>
        <div className="person-block-inner">
          <PersonBlockHead
            member={member}
            name={name}
            kind={b.kind}
            divisions={divisions}
            transports={transports.map(t => <span key={t} className="auto-transport is-manual" title={`移動: ${t}`}>{t}</span>)}
            full
            onAdd={canAdd ? () => onOpenAddModal(dateStr, { staffName: name }) : undefined}
          />
          {real.length > 0 && (
            <span className="person-block-sub" title={b.kind === 'cancel' ? 'キャンセルの予定の件数' : 'この日の予定の件数'}>
              <span className="person-block-num">{real.length}</span>件
            </span>
          )}
          {places.size > 0 && (
            <div className="person-block-places" aria-label="回るエリア">
              {[...places.entries()].map(([k, node]) => <React.Fragment key={k}>{node}</React.Fragment>)}
            </div>
          )}
        </div>
      </td>
    );
  };

  // 見出しの件数の札: 見ている月の予定と、そのうち行動予定へまだ移していない件数。
  // 数え方は日ごとの「行動予定へ移行（N件）」と同じ（休暇・社内予定・休みの人の予定・コース番号の無い同行は数えない。未移行にはキャンセルも数えない。区分の絞り込みに従う）
  const monthHeadCounts = (() => {
    const ym = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
    const internalTypes = workTypes.filter(t => t.is_internal === 1 && t.name !== '休暇').map(t => t.name);
    const inMonth = schedules.filter(s => typeof s.date === 'string' && s.date.startsWith(ym));
    const offIds = new Map<string, Set<number>>();
    const offNames = new Map<string, Set<string>>();
    for (const s of inMonth) {
      if (s.work_type !== '休暇') continue;
      if (s.staff_id) (offIds.get(s.date) ?? offIds.set(s.date, new Set()).get(s.date)!).add(s.staff_id);
      if (s.staff_name) (offNames.get(s.date) ?? offNames.set(s.date, new Set()).get(s.date)!).add(s.staff_name.trim());
    }
    let total = 0;
    let untransferred = 0;
    const counted: Schedule[] = [];
    for (const s of inMonth) {
      if (s.work_type === '休暇' || (s.work_type && internalTypes.includes(s.work_type))) continue;
      if (!keepRowForDivision(s, filterDivision, internalTypes, staff)) continue;
      if (s.staff_id && offIds.get(s.date)?.has(s.staff_id)) continue;
      if (s.staff_name && offNames.get(s.date)?.has(s.staff_name.trim())) continue;
      if (s.notes && s.notes.includes('[__parent_id:') && !String(s.course || '').trim()) continue;
      total++;
      counted.push(s);
      if (isPendingTransfer(s)) untransferred++;
    }
    return { total, untransferred, kinds: countWorkKinds(counted) };
  })();

  return (
    <div className="matrix-board-container card">
      {/* 見出し: 行動予定表（GridView）と同じ 2 段の作り。1 段目に題名・月の移動・予定を追加・件数の札、2 段目に絞り込み・検索と表示の切り替え（2026-12-22 上田さん「見出しをもっとリッチに」） */}
      <div className="matrix-header month-head">
        <div className="month-head-top">
          <div className="month-head-left">
            <span className="month-head-icon" aria-hidden="true"><Table2 size={18} /></span>
            <h2 className="month-head-title">月間予定表</h2>
            <div className="date-nav-controls month-head-nav" role="group" aria-label="月の移動">
              <button type="button" className="btn btn-secondary btn-sm-nav" onClick={handlePrevMonth} title={`${getPrevMonthName()}へ`} aria-label={`${getPrevMonthName()}へ`}>
                <ChevronLeft size={16} />
              </button>
              <DatePicker
                value={getLocalDateString(currentDate)}
                onChange={v => {
                  if (v) setCurrentDate(new Date(`${v}T00:00:00`));
                }}
                noClear
                trigger={
                  <span className="current-date-display month-head-month">
                    <CalendarIcon size={16} style={{ marginRight: '6px' }} />
                    {formatJapaneseMonth()}
                  </span>
                }
                triggerClassName="grid-date-trigger"
                title="日付を指定して移動"
                aria-label="日付を指定して移動"
              />
              <button type="button" className="btn btn-secondary btn-sm-nav" onClick={handleNextMonth} title={`${getNextMonthName()}へ`} aria-label={`${getNextMonthName()}へ`}>
                <ChevronRight size={16} />
              </button>
              <button type="button" className="btn btn-secondary btn-sm-nav btn-today-icon" onClick={handleToday} title="今日へ" aria-label="今日へ">
                <CalendarCheck size={16} />
              </button>
              {!readOnly && (
                <button
                  type="button"
                  className="btn btn-primary btn-add-schedule btn-add-inline"
                  onClick={() => onOpenAddModal(getLocalDateString(currentDate))}
                  title="新規予定を追加"
                >
                  <Plus size={16} />
                  予定を追加
                </button>
              )}
            </div>
          </div>
          <div className="month-head-right">
            <WorkKindCounts count={monthHeadCounts.kinds} scope="今月" />
            <div className="month-count" title="見ている月の予定の件数（休暇・社内予定・休みの人の予定は数えない。区分の絞り込みに従う）">
              <CalendarIcon size={16} className="month-count-icon" aria-hidden="true" />
              <span className="month-count-title">今月の予定</span>
              <span className="month-count-num">{monthHeadCounts.total}</span>
              <span className="month-count-unit">件</span>
            </div>
            <div className={`month-count is-transfer${monthHeadCounts.untransferred === 0 ? ' is-zero' : ''}`} title="そのうち、まだ行動予定へ移行していない予定の件数">
              <ArrowRightLeft size={16} className="month-count-icon" aria-hidden="true" />
              <span className="month-count-title">行動予定へ未移行</span>
              <span className="month-count-num">{monthHeadCounts.untransferred}</span>
              <span className="month-count-unit">件</span>
            </div>
          </div>
        </div>
        <div className="matrix-controls month-head-bottom">
          <div className="month-head-filters">
            <Select
              className="form-control calendar-division-select"
              value={filterDivision}
              onChange={setFilterDivision}
              options={DIVISION_FILTER_OPTIONS}
              aria-label="区分で絞り込み"
            />
            <div className="calendar-search-wrapper">
              <Search size={14} className="calendar-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="calendar-search-input"
                placeholder="検索 (Ctrl+F)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="calendar-search-clear-btn"
                  onClick={() => setSearchQuery('')}
                  title="検索をクリア"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
          <div className="month-head-tools">
            {!viewModeProp && (
            <div className="view-mode-switch" role="group" aria-label="表示の切替">
              <button type="button" className={`view-mode-btn ${viewMode === 'card' ? 'active' : ''}`} onClick={() => setViewMode('card')} title="カード一覧で表示" aria-pressed={viewMode === 'card'}>
                <LayoutList size={16} />
              </button>
              <button type="button" className={`view-mode-btn ${viewMode === 'table' ? 'active' : ''}`} onClick={() => setViewMode('table')} title="表で表示" aria-pressed={viewMode === 'table'}>
                <Table2 size={16} />
              </button>
            </div>
            )}
            {/* 表とカードの切り替え（行動予定表と同じアイコン。月間予定表のときだけ） */}
            {viewMode === 'table' && (
            <div className="view-mode-switch" role="group" aria-label="表とカードの切替">
              <button type="button" className={`view-mode-btn ${tableLayout === 'rows' ? 'active' : ''}`} onClick={() => setTableLayout('rows')} title="表で表示" aria-label="表" aria-pressed={tableLayout === 'rows'}>
                <Table2 size={16} />
              </button>
              <button type="button" className={`view-mode-btn ${tableLayout === 'lanes' ? 'active' : ''}`} onClick={() => setTableLayout('lanes')} title="カードで表示（担当ごとに訪問を横に並べる）" aria-label="カード" aria-pressed={tableLayout === 'lanes'}>
                <LayoutList size={16} />
              </button>
            </div>
            )}
            {/* 人ごとにまとめる（行動予定表と同じボタン。表のときだけ。カードのときは場所だけ取っておく） */}
            {viewMode === 'table' && (
              <button
                type="button"
                className={`cal-icon-btn ${personBlockView ? 'active' : ''}${isLanes ? ' is-placeholder' : ''}`}
                disabled={isLanes}
                tabIndex={isLanes ? -1 : 0}
                onClick={() => setPersonBlockView(v => !v)}
                title={personBlockView ? '人ごとにまとめて表示中（押すと 1 行ずつの表示に戻す）' : '人ごとにまとめて表示する（人は左端の 1 枠、予定はその中に並ぶ）'}
                aria-label="人ごとにまとめる"
                aria-pressed={personBlockView}
              >
                <PersonBlockIcon size={16} />
              </button>
            )}
            {/* 全文表示（表のときだけ。位置がずれないよう、カードでも場所は取っておく） */}
            <button
              type="button"
              className={`cal-icon-btn ${showFullText ? 'active' : ''}${viewMode !== 'table' || isLanes ? ' is-placeholder' : ''}`}
              disabled={viewMode !== 'table' || isLanes}
              tabIndex={viewMode !== 'table' || isLanes ? -1 : 0}
              onClick={() => setShowFullText(!showFullText)}
              title={showFullText ? '全文表示中（押すと 2〜3 行の表示に戻す）' : '物件名・作業内容・備考を折り返して全文表示する'}
              aria-label="全文表示"
              aria-pressed={showFullText}
            >
              <WrapText size={16} />
            </button>
            {/* セルの変更を戻す・やり直す（行動予定の表と同じ。表のときだけ。位置がずれないよう、カードでも場所は取っておく） */}
            {!readOnly && (
              <>
                <button
                  type="button"
                  className={`cal-icon-btn${viewMode !== 'table' || isLanes ? ' is-placeholder' : ''}`}
                  onClick={() => { void runHistory('undo'); }}
                  disabled={viewMode !== 'table' || isLanes || (!draft.length && !newDraft.length && !pasteToast && cellHistory.past.length === 0)}
                  tabIndex={viewMode !== 'table' || isLanes ? -1 : 0}
                  title={draft.length || newDraft.length
                    ? '貼り付けを取り消す（Ctrl+Z）'
                    : cellHistory.past.length
                      ? `元に戻す（Ctrl+Z）：${cellHistory.past[cellHistory.past.length - 1].label}`
                      : '元に戻す（Ctrl+Z）：戻せる変更はありません'}
                  aria-label="元に戻す"
                >
                  <Undo2 size={16} />
                </button>
                <button
                  type="button"
                  className={`cal-icon-btn${viewMode !== 'table' || isLanes ? ' is-placeholder' : ''}`}
                  onClick={() => { void runHistory('redo'); }}
                  disabled={viewMode !== 'table' || isLanes || cellHistory.future.length === 0}
                  tabIndex={viewMode !== 'table' || isLanes ? -1 : 0}
                  title={cellHistory.future.length
                    ? `やり直す（Ctrl+Y）：${cellHistory.future[0].label}`
                    : 'やり直す（Ctrl+Y）：やり直せる変更はありません'}
                  aria-label="やり直す"
                >
                  <Redo2 size={16} />
                </button>
              </>
            )}
            {!readOnly && (
            <button
              type="button"
              className="cal-icon-btn"
              onClick={onOpenPasteImportModal}
              title="Excel やスプレッドシートからコピーした予定を貼り付け"
              aria-label="スプレッドシートから貼り付け"
            >
              <ClipboardPaste size={16} />
            </button>
            )}
          </div>
        </div>
      </div>

      <div ref={tableWrapperRef} className="matrix-table-wrapper">
        <div
          ref={calendarContainerRef}
          className={`matrix-table-zoom-inner calendar-zoom-inner${viewMode === 'card' ? ' is-card' : ''}`}
          style={zoomLevel !== 100 ? {
            zoom: `${zoomLevel}%`,
            minHeight: `calc(100% / ${zoomLevel / 100})`,
            width: viewMode === 'card' ? '100%' : 'max-content',
            display: 'flex',
            flexDirection: 'column',
          } : {
            width: viewMode === 'card' ? '100%' : 'max-content',
            minHeight: '100%',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Selection Overlay (遅延0ms・完全スプレッドシート浮遊レイヤー) */}
          <div
            ref={calendarSelectionOverlayRef}
            id="calendar-selection-overlay"
            className="calendar-selection-overlay"
          >
            <div className="calendar-selection-overlay-handle" />
          </div>

          {/* Copy Overlay (破線アニメーション枠) */}
          <div
            ref={calendarCopyOverlayRef}
            id="calendar-copy-overlay"
            className="calendar-copy-overlay"
          />

        <SheetNoticeBar
          notices={sheetNotices}
          onResolve={(id) => {
            resolveSheetNotice(id).catch(e => {
              console.warn('お知らせの確認を記録できませんでした', e);
              alert('確認の記録に失敗しました。時間をおいてもう一度お試しください。');
            });
          }}
        />
        <div className={viewMode === 'card' ? 'month-layout' : 'weeks-plain'}>
        <div className={viewMode === 'card' ? 'month-weeks' : 'weeks-plain'}>
        {viewMode === 'card' && (
          <div className="month-weekday-head">
            {['月', '火', '水', '木', '金', '土', '日'].map((w, i) => (
              <span key={w} className={i === 5 ? 'is-sat' : i === 6 ? 'is-sun' : ''}>{w}</span>
            ))}
          </div>
        )}
        {weeks.map((weekDays, weekIndex) => {
          // 各曜日のスケジュール配列と休みスケジュールの配列を取得
          const parsedDaysData = weekDays.map(day => {
            const actualSchedules = schedulesByDate.get(day.dateStr) ?? [];

            // その日に「休み」または「公休」が登録されているスタッフのIDと名前を収集、休み予定レコード自体も保存
            const holidayStaffIds = new Set<number>();
            const holidayStaffNames = new Set<string>();
            const holidaySchedules: Schedule[] = [];
            actualSchedules.forEach(s => {
              const isHolidayType = s.work_type === '休暇';
              if (isHolidayType) {
                if (s.staff_id) holidayStaffIds.add(s.staff_id);
                if (s.staff_name) holidayStaffNames.add(s.staff_name.trim());
                holidaySchedules.push(s);
              }
            });

            // 社内予定（マスタから is_internal === 1 のものを動的に取得。休暇は既に holidaySchedules で抽出しているため重複を防ぐために除外）
            const internalWorkTypes = workTypes
              .filter(t => t.is_internal === 1 && t.name !== '休暇')
              .map(t => t.name);
            const internalSchedules = actualSchedules.filter(s => 
              s.work_type && internalWorkTypes.includes(s.work_type)
            );

            // フリースペースに表示する全予定
            const freeSpaceSchedules = [...holidaySchedules, ...internalSchedules];

            // グループ化して格納
            const groupedFreeSpaceSchedules = groupFreeSpaceSchedules(freeSpaceSchedules);

            // 共通関数からソート済みのスケジュール一覧（仮想行含む）を取得
            const blended = getSortedDaySchedules(day.dateStr);

            // 移行状態集計用に実スケジュールのみを抽出
            const displaySchedules = actualSchedules.filter(s => {
              const isHolidayType = s.work_type === '休暇';
              const isInternalType = s.work_type && internalWorkTypes.includes(s.work_type);
              
              if (isHolidayType || isInternalType) return false;
              if (!keepRowForDivision(s, filterDivision, internalWorkTypes, staff)) return false;
              if (s.staff_id && holidayStaffIds.has(s.staff_id)) return false;
              if (s.staff_name && holidayStaffNames.has(s.staff_name.trim())) return false;
              
              // 同行でコース番号が振られていない人は除外
              const isCoWorkerChild = s.notes && s.notes.includes('[__parent_id:');
              if (isCoWorkerChild) {
                const courseStr = String(s.course || '').trim();
                if (!courseStr) return false;
              }

              return true;
            });

            const hasRealSchedules = displaySchedules.length > 0;
            const unprocessedCount = displaySchedules.filter(isPendingTransfer).length;
            const transferredCount = displaySchedules.filter(s => s.is_transferred === 1).length;
            const hasUnprocessedTransfer = unprocessedCount > 0;
            // キャンセルだけの日は何も移していないので「移行済み」と出さない
            const isAllTransferred = transferredCount > 0 && !hasUnprocessedTransfer;
            const isPartiallyTransferred = transferredCount > 0 && hasUnprocessedTransfer;

            return {
              schedules: blended,
              freeSpaceSchedules: groupedFreeSpaceSchedules,
              hasRealSchedules,
              kindCounts: countWorkKinds(displaySchedules),
              hasUnprocessedTransfer,
              isAllTransferred,
              unprocessedCount,
              transferredCount,
              isPartiallyTransferred
            };
          });


          // 最多の予定行数を求める (デフォルトで32名いるため、最低でも32行)。名残（灰色の行）も行として数える
          const maxRows = Math.max(...parsedDaysData.map((d, i) => d.schedules.length + (remnantsByDate[weekDays[i].dateStr]?.length ?? 0)), 32);
          
          const startDate = weekDays[0].date;
          const endDate = weekDays[6].date;
          const weekLabel = `第 ${weekIndex + 1} 週目 (${startDate.getMonth() + 1}/${startDate.getDate()} 〜 ${endDate.getMonth() + 1}/${endDate.getDate()})`;

          return (
            <div key={weekIndex} className="week-table-block" style={{ marginBottom: weekIndex === weeks.length - 1 ? '0' : '2.5rem' }}>
              <div className="week-title-badge">
                <span>{weekLabel}</span>
              </div>
              <div className="week-days-container">
                {weekDays.map((day, dayIndex) => {
                  const { 
                    schedules: daySchedules, 
                    freeSpaceSchedules, 
                    kindCounts,
                    hasRealSchedules,
                    hasUnprocessedTransfer, 
                    isAllTransferred,
                    unprocessedCount,
                    isPartiallyTransferred 
                  } = parsedDaysData[dayIndex];
                  const isToday = getLocalDateString(new Date()) === day.dateStr;
                  const dayOfWeekNum = day.date.getDay(); // 0: 日曜日, 6: 土曜日, 1-5: 平日
                  const holidayName = JAPANESE_HOLIDAYS_MAP[day.dateStr];
                  const isDayHoliday = !!holidayName;

                  let dayClass = 'weekday-column';
                  if (dayOfWeekNum === 6) dayClass = 'saturday-column';
                  if (dayOfWeekNum === 0 || isDayHoliday) dayClass = 'sunday-column';

                  const dayHeaderContent = (
                              <div className="day-header-content-super" style={{ 
                                display: 'flex', 
                                alignItems: 'center', 
                                justifyContent: 'center', 
                                gap: '12px',
                                padding: '4px 12px',
                                width: '100%',
                                minHeight: '38px',
                                boxSizing: 'border-box'
                              }}>
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                                  <span className="day-date-super" style={{ fontSize: '1.05rem', color: 'var(--text-primary)', fontWeight: 'bold', fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>{day.date.getMonth() + 1}/{day.date.getDate()}</span>
                                  <span className="day-name-super" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, lineHeight: 1.3 }}>
                                    {day.dayName}曜日{holidayName ? `・${holidayName}` : ''}
                                  </span>
                                </div>
                                {hasRealSchedules && <WorkKindCounts count={kindCounts} scope={`${day.date.getMonth() + 1}/${day.date.getDate()}`} small />}
                                <div className="transfer-action-area" style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  flexShrink: 0
                                }}>
                                  {isAllTransferred && (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'rgba(22, 163, 74, 0.15)', color: '#16a34a', padding: '2px 8px', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                      ✓ 移行済み
                                    </span>
                                  )}
                                  {hasUnprocessedTransfer && onTransferSchedules && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const confirmMsg = isPartiallyTransferred
                                          ? `${day.dateStr} の未反映の予定 (${unprocessedCount}件) を行動予定表に追加移行しますか？`
                                          : `${day.dateStr} の予定 (${unprocessedCount}件) をすべて行動予定表に移行しますか？`;
                                        if (window.confirm(confirmMsg)) {
                                          onTransferSchedules(day.dateStr);
                                        }
                                      }}
                                      className="btn btn-primary"
                                      style={{ 
                                        padding: '3px 10px', 
                                        fontSize: '0.75rem', 
                                        height: '24px', 
                                        lineHeight: 1,
                                        whiteSpace: 'nowrap',
                                        backgroundColor: isPartiallyTransferred ? '#ea580c' : 'var(--primary)',
                                        borderColor: isPartiallyTransferred ? '#ea580c' : 'var(--primary)'
                                      }}
                                    >
                                      {isPartiallyTransferred ? `未反映分を移行 (${unprocessedCount}件)` : `行動予定へ移行 (${unprocessedCount}件)`}
                                    </button>
                                  )}
                                </div>
                              </div>
                  );
                  const freeSpaceContent = (
                              <div className="freespace-content-wrapper">
                                {holidayCompanions(holidayDuty, day.dateStr).length > 0 && (
                                  <div className="freespace-badge-container">
                                    <span className="freespace-badge badge-companion" title="休日出勤表の外回りで、同行で出勤する人">
                                      同行：{holidayCompanions(holidayDuty, day.dateStr).join('・')}
                                    </span>
                                  </div>
                                )}
                                {freeSpaceSchedules.map((group: GroupedSchedule) => {
                                  const isHoliday = group.work_type === '休暇';
                                  const badgeClass = isHoliday ? 'badge-holiday' : 'badge-internal';
                                  
                                  const showPropName = group.property_name && !['（社内用務）', '（休暇）'].includes(group.property_name);
                                  // 行動予定表の公休・全体事項と同じく、人は顔（写真が無ければ頭文字）＋名前で出し、社内予定にはメガホンを付ける（2026-12-22 上田さん）
                                  // メンバーにいない人（シートの「近藤」など）は、予定の拠点のエンジ名簿で 1 人に絞れれば顔写真を出す（行動予定表の公休と同じ）
                                  const groupBranch = resolveScheduleBranch(group.items[0]);
                                  const people = group.staff_names.map(n => {
                                    const member = findStaffByName(staff, n);
                                    return { name: n, member, faceUrl: member ? undefined : findProfileInBranch(profiles, n, groupBranch)?.avatar_url };
                                  });
                                  // 公休の人は行動予定と同じ部品（外勤・内勤の枠、社員番号順）で出す
                                  const leaveGroups = isHoliday ? leaveGroupsOf(group.items, staff, profiles) : [];
                                  const kindLabel = isHoliday ? group.work_type : `${group.work_type}${group.target_time ? ` ${group.target_time}` : ''}`;

                                  return (
                                    <div key={group.key} className="freespace-badge-container">
                                      {leaveGroups.length > 0 ? (
                                      <button
                                        type="button"
                                        className="leave-groups-btn"
                                        style={readOnly ? { cursor: 'default' } : undefined}
                                        onClick={() => { if (!readOnly) handleBadgeClick(day.dateStr, group); }}
                                      >
                                        <span className="leave-groups-title" title={readOnly ? undefined : 'クリックして公休を編集・取消'}>公休：</span>
                                        <LeaveGroups groups={leaveGroups} />
                                      </button>
                                      ) : (
                                      <button
                                        type="button"
                                        className={`freespace-badge ${badgeClass}`}
                                        onClick={() => { if (!readOnly) handleBadgeClick(day.dateStr, group); }}
                                        title={readOnly ? undefined : 'クリックして予定を編集・取消'}
                                      >
                                        {!isHoliday && <Megaphone size={12} className="freespace-badge-icon" aria-hidden="true" />}
                                        <span className="freespace-badge-kind">{kindLabel}{people.length > 0 || showPropName ? '：' : ''}</span>
                                        {people.map(({ name, member, faceUrl }) => (
                                          <span key={name} className="freespace-badge-person">
                                            <StaffAvatar member={member} name={name} size={16} faceUrl={faceUrl} />
                                            {getShortName(name)}
                                          </span>
                                        ))}
                                        {showPropName && <span className="freespace-badge-desc">{group.property_name}</span>}
                                      </button>
                                      )}

                                      {/* 簡易編集ポップアップ */}
                                      {activePopupGroup && activePopupGroup.key === group.key && activePopupDate === day.dateStr && (
                                        <div className="freespace-edit-popup" onClick={(e) => e.stopPropagation()}>
                                          <div className="popup-arrow"></div>
                                          <p className="popup-title">「{activePopupGroup.work_type}」の予定を編集</p>
                                          
                                          {/* 時間/備考の入力 */}
                                          <div className="popup-form-group">
                                            <label className="popup-input-label">時間/備考</label>
                                            <input
                                              type="text"
                                              className="quick-form-control popup-input-time-field"
                                              placeholder="例: 終日, 10:00〜"
                                              value={popupTargetTime}
                                              onChange={(e) => setPopupTargetTime(e.target.value)}
                                              disabled={isPopupSubmitting}
                                            />
                                          </div>
                                          
                                          {/* スタッフのチェックボックスリスト */}
                                          <div className="popup-form-group">
                                            <label className="popup-input-label">担当者 (複数可)</label>
                                            <div className="popup-checkboxes-list">
                                              {staff.filter(st => st.is_active !== 0).map(st => {
                                                const isChecked = popupStaffIds.includes(st.id);
                                                return (
                                                  <label key={st.id} className="popup-checkbox-item">
                                                    <input
                                                      type="checkbox"
                                                      checked={isChecked}
                                                      onChange={() => {
                                                        if (isChecked) {
                                                          setPopupStaffIds(popupStaffIds.filter(id => id !== st.id));
                                                        } else {
                                                          setPopupStaffIds([...popupStaffIds, st.id]);
                                                        }
                                                      }}
                                                      disabled={isPopupSubmitting}
                                                    />
                                                    <span>{getShortName(st.name)}</span>
                                                  </label>
                                                );
                                              })}
                                            </div>
                                          </div>

                                          {/* 操作ボタン */}
                                          <div className="popup-actions-row">
                                            <button
                                              type="button"
                                              className="btn-quick-action btn-quick-submit"
                                              onClick={() => handleUpdateGroupedSchedules(day.dateStr, activePopupGroup)}
                                              disabled={isPopupSubmitting}
                                            >
                                              {isPopupSubmitting ? '更新中...' : '更新'}
                                            </button>
                                            <button
                                              type="button"
                                              className="btn-quick-action btn-quick-cancel"
                                              onClick={() => {
                                                setActivePopupGroup(null);
                                                setActivePopupDate(null);
                                              }}
                                              disabled={isPopupSubmitting}
                                            >
                                              キャンセル
                                            </button>
                                          </div>

                                          <div className="popup-divider"></div>

                                          <button
                                            type="button"
                                            className="popup-delete-btn"
                                            onClick={() => {
                                              if (window.confirm('この予定をすべて削除しますか？')) {
                                                handleDeleteAllGroupedSchedules(activePopupGroup);
                                              }
                                            }}
                                            disabled={isPopupSubmitting}
                                          >
                                            予定を完全に削除
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}

                                {/* クイック追加ボタンと簡易入力フォーム */}
                                {activeAddFormDate === day.dateStr ? (
                                  <div className="quick-add-form-inline" onClick={(e) => e.stopPropagation()}>
                                    <div style={{ width: '100%', fontSize: '0.72rem', fontWeight: 'bold', color: 'var(--text-secondary)', marginBottom: '6px', textAlign: 'left', borderBottom: '1px solid var(--border-cell)', paddingBottom: '3px', whiteSpace: 'nowrap' }}>休暇・社内予定の簡易登録</div>
                                    <Select
                                      className="quick-form-control quick-select-worktype"
                                      value={quickWorkType}
                                      onChange={setQuickWorkType}
                                      placeholder={quickWorkType}
                                      options={[
                                        ...workTypes.filter(t => t.is_internal === 1).map(t => ({ value: t.name, label: t.name })),
                                        { value: 'その他', label: 'その他（自由入力）' },
                                      ]}
                                      aria-label="予定の種別"
                                    />

                                    {quickWorkType === 'その他' && (
                                      <input
                                        type="text"
                                        className="quick-form-control"
                                        placeholder="予定名を入力"
                                        value={quickCustomWorkType}
                                        onChange={(e) => setQuickCustomWorkType(e.target.value)}
                                        style={{ width: '110px' }}
                                        autoFocus
                                      />
                                    )}

                                    {/* 複数選択チェックドロップダウン */}
                                    <div className="quick-staff-select-container">
                                      <button
                                        type="button"
                                        className="quick-form-control quick-select-staff-trigger"
                                        onClick={() => setShowStaffDropdown(showStaffDropdown === day.dateStr ? null : day.dateStr)}
                                      >
                                        {quickStaffIds.length === 0 
                                          ? '- 担当者(複数可) -' 
                                          : `${quickStaffIds.length}名選択中`
                                        }
                                      </button>
                                      
                                      {showStaffDropdown === day.dateStr && (
                                        <div className="quick-staff-dropdown-menu">
                                          <div className="dropdown-actions">
                                            <button 
                                              type="button" 
                                              className="dropdown-action-btn"
                                              onClick={() => {
                                                const activeIds = staff.filter(st => st.is_active !== 0).map(st => st.id);
                                                setQuickStaffIds(activeIds);
                                              }}
                                            >
                                              全選択
                                            </button>
                                            <button 
                                              type="button" 
                                              className="dropdown-action-btn"
                                              onClick={() => setQuickStaffIds([])}
                                            >
                                              クリア
                                            </button>
                                          </div>
                                          <div className="dropdown-items-list">
                                            {staff.filter(st => st.is_active !== 0).map(st => {
                                              const isChecked = quickStaffIds.includes(st.id);
                                              return (
                                                <label key={st.id} className="dropdown-checkbox-item">
                                                  <input
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    onChange={() => {
                                                      if (isChecked) {
                                                        setQuickStaffIds(quickStaffIds.filter(id => id !== st.id));
                                                      } else {
                                                        setQuickStaffIds([...quickStaffIds, st.id]);
                                                      }
                                                    }}
                                                  />
                                                  <span>{getShortName(st.name)}</span>
                                                </label>
                                              );
                                            })}
                                          </div>
                                          <button 
                                            type="button" 
                                            className="dropdown-ok-btn"
                                            onClick={() => setShowStaffDropdown(null)}
                                          >
                                            決定
                                          </button>
                                        </div>
                                      )}
                                    </div>

                                    <input
                                      type="text"
                                      className="quick-form-control quick-input-time"
                                      placeholder="時間/備考 (例: 終日, 10:00〜)"
                                      value={quickTargetTime}
                                      onChange={(e) => setQuickTargetTime(e.target.value)}
                                    />

                                    <button
                                      type="button"
                                      className="btn-quick-action btn-quick-submit"
                                      onClick={() => handleQuickAdd(day.dateStr)}
                                    >
                                      登録
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-quick-action btn-quick-cancel"
                                      onClick={() => {
                                        setActiveAddFormDate(null);
                                        setQuickCustomWorkType('');
                                        setShowStaffDropdown(null);
                                      }}
                                    >
                                      キャンセル
                                    </button>
                                  </div>
                                ) : readOnly ? null : (
                                  <button
                                    type="button"
                                    className="btn-quick-add-trigger"
                                    onClick={() => {
                                      setQuickWorkType(workTypes.filter(t => t.is_internal === 1)[0]?.name || '休暇');
                                      setQuickStaffIds([]);
                                      setQuickTargetTime('');
                                      setQuickCustomWorkType('');
                                      setActiveAddFormDate(day.dateStr);
                                    }}
                                  >
                                    ＋ 休暇・社内予定を追加
                                  </button>
                                )}
                              </div>
                  );

                  if (viewMode === 'card') {
                    const realSchedules = daySchedules.filter(s => !isTempSchedule(s));
                    const liveSchedules = realSchedules.filter(s => s.status !== 'cancelled');
                    const freeStaffSchedules = daySchedules.filter(s => isTempSchedule(s) && !String(s.id).startsWith('temp-unassigned-'));
                    const q = searchQuery.toLowerCase();
                    const busyCount = new Set(
                      liveSchedules.filter(s => s.staff_id || s.staff_name).map(s => (s.staff_id ? `id-${s.staff_id}` : `n-${s.staff_name}`))
                    ).size;
                    const freeCount = freeStaffSchedules.length;
                    const capTotal = busyCount + freeCount;
                    const leaveGroups = leaveGroupsOf(
                      freeSpaceSchedules.filter((g: GroupedSchedule) => g.work_type === '休暇').flatMap((g: GroupedSchedule) => g.items),
                      staff, profiles,
                    );
                    const holidayNames = leaveGroups.flatMap(g => g.people.map(p => p.name));
                    const isOtherMonth = day.date.getMonth() !== currentDate.getMonth();
                    const isSelectedDay = cardDay === day.dateStr;
                    const matchCount = q ? realSchedules.filter(s => [s.property_name, s.staff_name, s.unit_number].some(v => v && v.toLowerCase().includes(q))).length : 0;

                    if (isSelectedDay) {
                      // 担当ごとにまとめる（並びは予定の並びのまま）
                      const groups: { key: string; name: string; member?: Staff; items: Schedule[] }[] = [];
                      for (const sch of realSchedules) {
                        const member = staff.find(st => st.id === sch.staff_id);
                        const key = member ? `id-${member.id}` : `n-${sch.staff_name || '未設定'}`;
                        let g = groups.find(x => x.key === key);
                        if (!g) {
                          g = { key, name: member ? member.name : sch.staff_name || '未設定', member, items: [] };
                          groups.push(g);
                        }
                        g.items.push(sch);
                      }
                      const isFreeOpen = openFreeDays.has(day.dateStr);
                      cardPanel = (
                        <div className={`month-panel-inner ${dayClass}`}>
                          <div className="month-panel-head">
                            {dayHeaderContent}
                          </div>
                          <div className="day-capacity" title={`予定あり ${busyCount}人 / 空き ${freeCount}人`}>
                            <span className="day-capacity-bar">
                              <i style={{ width: `${capTotal ? (busyCount / capTotal) * 100 : 0}%` }} />
                            </span>
                            <span className="day-capacity-text">
                              予定あり <b className="day-capacity-num">{busyCount}</b>人
                              <span className="day-capacity-sep">／</span>
                              空き <b className="day-capacity-num is-free">{freeCount}</b>人
                              <span className="day-capacity-sep">／</span>
                              <b className="day-capacity-num">{liveSchedules.length}</b>件
                            </span>
                          </div>
                          <div className="matrix-freespace-header day-card-freespace">{freeSpaceContent}</div>
                          {!readOnly && (
                          <button type="button" className="month-panel-add" onClick={() => onOpenAddModal(day.dateStr)}>
                            <Plus size={16} />
                            この日に予定を追加
                          </button>
                          )}
                          <div className="month-panel-list">
                            {groups.length === 0 && <div className="day-card-empty">予定なし</div>}
                            {groups.map(g => {
                              const openKey = `${day.dateStr}|${g.key}`;
                              const isOpen = openStaffKeys.has(openKey);
                              const live = g.items.filter(x => x.status !== 'cancelled').length;
                              const firstTime = g.items.map(x => normalizeTargetTime(x.target_time)).find(Boolean);
                              return (
                                <div key={g.key} className={`month-staff${isOpen ? ' is-open' : ''}`}>
                                  <button type="button" className="month-staff-row" onClick={() => toggleStaffKey(openKey)} aria-expanded={isOpen}>
                                    <StaffAvatar member={g.member} name={g.name} size={26} />
                                    <span className="month-staff-name">{g.member ? getShortName(g.name) : g.name}</span>
                                    <span className="month-staff-first">{firstTime || ''}</span>
                                    <span className="month-staff-count"><b>{live}</b>件</span>
                                    <ChevronDown size={16} className="month-staff-chevron" />
                                  </button>
                                  {isOpen && (
                                    <div className="month-staff-cards">
                                      {g.items.map(schedule => {
                                        const isMatch = q ? [schedule.property_name, schedule.staff_name, schedule.unit_number].some(v => v && v.toLowerCase().includes(q)) : false;
                                        return (
                                          <CompactScheduleCard
                                            key={schedule.id}
                                            schedule={schedule}
                                            staff={staff}
                                            selected={typeof schedule.id === 'number' && (selectedScheduleIds.includes(schedule.id) || cardSelectedId === schedule.id)}
                                            searchState={q ? (isMatch ? 'match' : 'no-match') : ''}
                                            lock={typeof schedule.id === 'number' ? activeLocks[schedule.id] : undefined}
                                            onClick={(e) => {
                                              if (e.ctrlKey || e.shiftKey || e.metaKey) {
                                                handleSelectRow(e, schedule);
                                              } else {
                                                setSelectedScheduleIds([]);
                                                setSelectedScheduleId(schedule.id);
                                                lastSelectedScheduleIdRef.current = typeof schedule.id === 'number' ? schedule.id : null;
                                              }
                                            }}
                                            onEdit={() => onOpenEditModal(schedule)}
                                            onContextMenu={(e) => {
                                              e.preventDefault();
                                              const menuWidth = 240;
                                              const menuHeight = 360;
                                              const x = e.clientX + menuWidth > window.innerWidth ? Math.max(0, window.innerWidth - menuWidth - 10) : e.clientX;
                                              const y = e.clientY + menuHeight > window.innerHeight ? Math.max(0, window.innerHeight - menuHeight - 10) : e.clientY;
                                              let currentSelectedIds: number[] = [];
                                              if (selectedScheduleIds.length > 1 && typeof schedule.id === 'number' && selectedScheduleIds.includes(schedule.id)) {
                                                currentSelectedIds = selectedScheduleIds;
                                              } else {
                                                currentSelectedIds = typeof schedule.id === 'number' ? [schedule.id] : [];
                                                setSelectedScheduleIds([]);
                                                setSelectedScheduleId(schedule.id);
                                                lastSelectedScheduleIdRef.current = typeof schedule.id === 'number' ? schedule.id : null;
                                              }
                                              openContextMenu({ x, y, schedule, selectedIds: currentSelectedIds });
                                            }}
                                          />
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {freeStaffSchedules.length > 0 && (
                              <div className={`day-card-free${isFreeOpen ? ' is-open' : ''}`}>
                                <button type="button" className="day-card-free-toggle" onClick={() => toggleFreeDay(day.dateStr)} aria-expanded={isFreeOpen} title={isFreeOpen ? '空いている人を閉じる' : readOnly ? '空いている人を見る' : '空いている人を見る（押すとその人の予定を追加）'}>
                                  <span>空いている人</span>
                                  <b className="day-capacity-num is-free">{freeCount}</b>
                                  <span>人</span>
                                  <ChevronDown size={16} className="day-card-free-chevron" />
                                </button>
                                {isFreeOpen && (
                                  <span className="day-card-free-names">
                                    {freeStaffSchedules.map(s => (
                                      <button key={s.id} type="button" className="day-card-free-chip" title={readOnly ? undefined : `${s.staff_name} さんの予定を追加`} onClick={() => { if (!readOnly) onOpenAddModal(day.dateStr, { staffName: s.staff_name || '' }); }}>
                                        {getShortName(s.staff_name || '')}
                                      </button>
                                    ))}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <button
                        type="button"
                        key={day.dateStr}
                        id={`day-block-${day.dateStr}`}
                        className={`month-cell ${dayClass}${isToday ? ' is-today' : ''}${isSelectedDay ? ' is-selected' : ''}${isOtherMonth ? ' is-other-month' : ''}${q && matchCount === 0 ? ' is-dim' : ''}`}
                        onClick={() => setCardDay(day.dateStr)}
                        aria-pressed={isSelectedDay}
                        title={`${day.date.getMonth() + 1}/${day.date.getDate()} の予定を右に表示`}
                      >
                        <span className="month-cell-top">
                          <span className="month-cell-date">{day.date.getDate()}</span>
                          {holidayName && <span className="month-cell-holiday">{holidayName}</span>}
                          {isAllTransferred && <span className="month-cell-flag is-done" title="行動予定表へ移行済み"><Check size={12} /></span>}
                          {hasUnprocessedTransfer && <span className="month-cell-flag is-pending" title={`未移行 ${unprocessedCount}件`}>{unprocessedCount}</span>}
                        </span>
                        <span className="month-cell-count">
                          {liveSchedules.length > 0 ? <><b>{liveSchedules.length}</b>件</> : <span className="month-cell-none">予定なし</span>}
                          {q && matchCount > 0 && <span className="month-cell-match">該当 {matchCount}</span>}
                        </span>
                        <span className="month-cell-bar" title={`予定あり ${busyCount}人 / 空き ${freeCount}人`}>
                          <i style={{ width: `${capTotal ? (busyCount / capTotal) * 100 : 0}%` }} />
                        </span>
                        {holidayNames.length > 0 && (
                          <span className="month-cell-off" title={`公休: ${leaveText(leaveGroups)}`}>
                            休 {holidayNames.slice(0, 3).join('・')}{holidayNames.length > 3 ? ` 他${holidayNames.length - 3}` : ''}
                          </span>
                        )}
                      </button>
                    );
                  }
                  if (isLanes) {
                    // カード: 行動予定表のカード一覧と同じレーン。表の仮の行（フリー・未定の空き）は出さず、
                    // キャンセルの予定も出さない（行動予定表のカードと同じ。2026-12-22 上田さん「なんでキャンセルしたのが表示されるの？」）
                    const laneSchedules = daySchedules
                      .filter(s => !isTempSchedule(s))
                      .map(s => scheduleById.get(String(s.id)) ?? s)
                      .filter(s => !isCancelledSchedule(s));
                    return (
                      <div
                        key={day.dateStr}
                        id={`day-block-${day.dateStr}`}
                        className={`day-column-block month-lane-day ${isToday ? 'today-column' : ''} ${dayClass}`}
                      >
                        <div className={`matrix-day-header-super month-lane-head ${isToday ? 'today-header' : ''}`}>{dayHeaderContent}</div>
                        <div className="matrix-freespace-header month-lane-free">{freeSpaceContent}</div>
                        <StaffLaneBoard
                          schedules={laneSchedules}
                          staff={staff}
                          canEdit={!readOnly}
                          activeLocks={activeLocks}
                          onOpenEditModal={onOpenEditModal}
                          onAddForStaff={readOnly ? undefined : (staffName, targetTime) => onOpenAddModal(day.dateStr, { staffName, targetTime })}
                          placeOf={placeOf}
                        />
                      </div>
                    );
                  }
                  const dayRemnantCount = remnantsByDate[day.dateStr]?.length ?? 0;
                  const dayBlocks = personBlockView ? monthBlocksOf(daySchedules, dayRemnantCount > 0 ? remnantInsertAt(daySchedules) : null) : [];
                  const blockAt = new Map(dayBlocks.map(b => [b.start, b]));
                  const blockEnds = new Set(dayBlocks.map(b => b.start + b.size - 1));
                  const dayCols = monthTableCols(personBlockView);
                  const colCount = dayCols.length;
                  return (
                    <WindowedDay
                      key={day.dateStr}
                      dayWindow={dayWindow}
                      date={day.dateStr}
                      pinned={activeAddFormDate === day.dateStr || (editingCell !== null && daySchedules.some(s => s.id === editingCell.id))}
                      sig={`${maxRows}|${showFullText}|${personBlockView}`}
                      estimatedHeight={146 + maxRows * 58}
                      className={`day-column-block day-table-column ${isToday ? 'today-column' : ''} ${dayClass}`}
                      style={{
                        '--day-table-width': `${dayCols.reduce((sum, c) => sum + c.width, 0)}px`,
                        // 画面の外の日は並べ方の計算を後回しにする（CalendarView.css の .day-table-column）。それまでの仮の高さ（見出し＋行数 × 58px）
                        '--day-est-height': `${146 + maxRows * 58}px`,
                      } as React.CSSProperties}
                    >
                      {() => (
                      <table className={`day-calendar-table ${showFullText ? 'show-full-text' : ''}${personBlockView ? ' person-block-mode' : ''}`}>
                        <colgroup>
                          {dayCols.map(c => <col key={c.key} style={{ width: `${c.width}px` }} />)}
                        </colgroup>
                        <thead>
                          {/* 1段目ヘッダー: 各曜日の大結合ヘッダー */}
                          <tr>
                            <th 
                              colSpan={colCount} 
                              className={`matrix-day-header-super ${isToday ? 'today-header' : ''}`}
                            >
                                {dayHeaderContent}
                            </th>
                          </tr>
                          {/* 1.5段目ヘッダー: フリースペース (常に表示) */}
                          <tr>
                            <th colSpan={colCount} className="matrix-freespace-header">
                                {freeSpaceContent}
                            </th>
                          </tr>
                          {/* 2段目ヘッダー: 各項目ヘッダー */}
                          <tr>
                            {personBlockView && <th className="person-block-th">対応者</th>}
                            <th>依頼番号</th>
                            <th>タイプ</th>
                            <th>BOX</th>
                            <th>号機</th>
                            <th>物件名</th>
                            <th>種別</th>
                            <th>作業内容</th>
                            <th>時間</th>
                            <th className={hideCls('staff_name').trim() || undefined}>対応者</th>
                            <th>エリア</th>
                            <th>県別</th>
                            <th className={hideCls('transport').trim() || undefined}>移動</th>
                            <th>同行者</th>
                            <th>TIME</th>
                            <th>備考</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from({ length: maxRows }).map((_, visualIndex) => {
                            // 名残（移動済み・キャンセル・戻し）は、実際の予定のすぐ下（未定の空き行・キャンセルの予定より上）に灰色で出す。
                            // rowIndex は予定の並びの番号のまま（選択・貼り付けはこの番号を使う）
                            const dayRemnants = remnantsByDate[day.dateStr] ?? [];
                            const slot = dayRowSlot(visualIndex, remnantInsertAt(daySchedules), daySchedules.length, dayRemnants.length);
                            const rowIndex = slot.kind === 'schedule' ? slot.index : visualIndex - dayRemnants.length;
                            if (slot.kind === 'remnant') {
                              return (
                                <SheetRemnantRow
                                  key={`remnant-${dayRemnants[slot.index].id}`}
                                  item={dayRemnants[slot.index]}
                                  fields={FIELD_ORDER.filter(f => !isHiddenField(f)) as string[]}
                                  cellClassName={isToday ? 'today-td' : ''}
                                  leading={personBlockView ? <td className={`sheet-remnant-cell ${isToday ? 'today-td' : ''}`} /> : undefined}
                                />
                              );
                            }
                            const schedule = shownRow(daySchedules[rowIndex]);
                            if (schedule) {
                              const staffMember = staff.find(st => st.id === schedule.staff_id);
                               const isCancelled = schedule.status === 'cancelled';
                               const isDraft = schedule.status === 'draft';
                               const isConfirmedVal = isConfirmed(schedule.status);
                               
                               let statusClass = 'row-cell-free';
                               if (isConfirmedVal) statusClass = 'row-cell-confirmed';
                               if (isDraft) statusClass = 'row-cell-draft';
                               if (isCancelled) statusClass = 'row-cell-cancelled';

                               // 検索一致判定
                               const isSearchMatch = searchQuery ? (
                                 (schedule.property_name && schedule.property_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
                                 (schedule.staff_name && schedule.staff_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
                                 (schedule.unit_number && schedule.unit_number.toLowerCase().includes(searchQuery.toLowerCase()))
                               ) : false;

                               let searchClass = '';
                               if (searchQuery) {
                                 searchClass = isSearchMatch ? 'row-search-match' : 'row-search-no-match';
                               }

                              const isSelected = typeof schedule.id === 'number' && selectedScheduleIds.includes(schedule.id);
                              const isLocked = typeof schedule.id === 'number' && Boolean(activeLocks[schedule.id]);

                              return (
                                <tr 
                                  key={rowIndex} 
                                  title={isLrtSchedule(schedule) ? 'LRT（工事進行管理）の予定です。ダブルクリックで詳細を開きます' : undefined}
                                  className={`parallel-calendar-row ${isLrtSchedule(schedule) ? 'lrt-row' : ''} ${isSelected ? 'selected-row' : ''} ${isLocked ? 'locked-by-other-row' : ''} ${searchClass}${blockEnds.has(rowIndex) ? ' person-block-end' : ''}`}
                                  onClick={(e) => {
                                    // Ctrl または Shift キーが押されている時のみ、複数行一括操作用の行選択を発火
                                    if (e.ctrlKey || e.shiftKey || e.metaKey) {
                                      handleSelectRow(e, schedule);
                                    }
                                  }}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    const menuWidth = 240;
                                    const menuHeight = 360;
                                    
                                    let x = e.clientX;
                                    let y = e.clientY;
                                    
                                    if (x + menuWidth > window.innerWidth) {
                                      x = Math.max(0, window.innerWidth - menuWidth - 10);
                                    }
                                    if (y + menuHeight > window.innerHeight) {
                                      y = Math.max(0, window.innerHeight - menuHeight - 10);
                                    }

                                    let currentSelectedIds: number[] = [];
                                    if (selectedScheduleIds.length > 1 && typeof schedule.id === 'number' && selectedScheduleIds.includes(schedule.id)) {
                                      currentSelectedIds = selectedScheduleIds;
                                    } else {
                                      currentSelectedIds = typeof schedule.id === 'number' ? [schedule.id] : [];
                                      setSelectedScheduleIds([]);
                                      setSelectedScheduleId(schedule.id);
                                      lastSelectedScheduleIdRef.current = typeof schedule.id === 'number' ? schedule.id : null;
                                    }

                                    openContextMenu({
                                      x,
                                      y,
                                      schedule,
                                      selectedIds: currentSelectedIds
                                    });
                                  }}
                                >
                                  {blockAt.has(rowIndex) && renderMonthPersonCell(blockAt.get(rowIndex)!, daySchedules, day.dateStr, isToday ? 'today-td' : '')}
                                  {renderEditableCell(schedule, rowIndex, 'request_number', `${statusClass} first-status-cell ${isToday ? 'today-td' : ''}`)}
                                  {renderEditableCell(schedule, rowIndex, 'type', `${statusClass} ${isToday ? 'today-td' : ''}`)}
                                  {renderEditableCell(schedule, rowIndex, 'box', `${statusClass} ${isToday ? 'today-td' : ''}`)}
                                  {renderEditableCell(schedule, rowIndex, 'unit_number', `${statusClass} ${isToday ? 'today-td' : ''}`)}
                                  {renderEditableCell(schedule, rowIndex, 'property_name', `${statusClass} ${isToday ? 'today-td' : ''} font-bold-cell`, schedule.property_name)}
                                  {renderEditableCell(schedule, rowIndex, 'work_type', `${statusClass} ${isToday ? 'today-td' : ''}`)}
                                  {renderEditableCell(schedule, rowIndex, 'description', `${statusClass} ${isToday ? 'today-td' : ''}`, schedule.description || '')}
                                  {renderEditableCell(schedule, rowIndex, 'target_time', `${statusClass} ${isToday ? 'today-td' : ''} time-limit-cell`, normalizeTargetTime(cleanMetadata(schedule.target_time)) || undefined, {
                                    color: schedule.target_time === '必ず' ? 'var(--danger)' : 'inherit',
                                    fontWeight: schedule.target_time === '必ず' ? 'bold' : 'normal'
                                  })}
                                  {editingCell?.id === schedule.id && editingCell?.field === 'staff_name' ? (
                                    <td id={`cell-${day.dateStr}-${rowIndex}-staff_name`} className={`${statusClass} ${isToday ? 'today-td' : ''}${hideCls('staff_name')}`}>
                                      <Select
                                        className="inline-edit-select"
                                        value={String(schedule.staff_id || '')}
                                        placeholder={schedule.staff_name || '- 未設定 -'}
                                        aria-label="担当者"
                                        onChange={async (v) => {
                                          // 「キャンセル」: 担当を外してキャンセルにする。事由は備考にあるものを使う（無ければ先に備考へ。2026-12-22 上田さん）
                                          if (v === CANCEL_OPTION) {
                                            stopEditingCell();
                                            if (typeof schedule.id !== 'number') return;
                                            if (!hasCancelReason(null, schedule.notes)) {
                                              alert('キャンセルにするときは、先に備考へキャンセルの事由（「12/25へ」など）を入れてください。');
                                              return;
                                            }
                                            await commitDraft([{
                                              id: schedule.id,
                                              name: schedule.property_name || '（物件名なし）',
                                              before: beforeOf(schedule, cancelFieldsOf(null, schedule.notes)),
                                              after: cancelFieldsOf(null, schedule.notes),
                                            }], 'キャンセルへの変更');
                                            return;
                                          }
                                          const nextStaffId = v ? Number(v) : null;
                                          const nextStaff = staff.find(st => st.id === nextStaffId);
                                          
                                          // 選択されたスタッフのデフォルトコースと区分を自動決定
                                          const courseVal = nextStaff ? (nextStaff.default_course || '') : '';
                                          const courseNum = Number(courseVal);
                                          let divisionVal = '未定';
                                          if (courseVal !== '' && !isNaN(courseNum)) {
                                            if (courseNum >= 1 && courseNum <= 26) {
                                              divisionVal = 'FTS';
                                            } else {
                                              divisionVal = '委託';
                                            }
                                          }

                                          stopEditingCell();

                                          // 保存処理の呼び出し
                                          const isTemp = typeof schedule.id === 'string' && schedule.id.startsWith('temp-');
                                          if (isTemp) {
                                            const parts = String(schedule.id).split('-');
                                            const isUnassigned = String(schedule.id).startsWith('temp-unassigned-');
                                            const tempDate = isUnassigned ? parts.slice(3).join('-') : parts.slice(2).join('-');

                                            const payload: Partial<Schedule> = {
                                              status: 'confirmed',
                                              date: tempDate,
                                              staff_id: nextStaffId,
                                              staff_name: nextStaff ? nextStaff.name : '',
                                              course: courseVal,
                                              division: divisionVal,
                                              work_type: 'フリー',
                                              property_name: '（物件名未定）',
                                              is_transferred: 0
                                            };
                                            await onSave(payload);
                                          } else {
                                            const payload: Partial<Schedule> = {
                                              id: Number(schedule.id),
                                              staff_id: nextStaffId,
                                              staff_name: nextStaff ? nextStaff.name : '',
                                              course: courseVal,
                                              division: divisionVal
                                            };
                                            await onSave(payload);
                                          }
                                        }}
                                        onBlur={() => stopEditingCell()}
                                        autoFocus
                                        options={[
                                          { value: '', label: '- 未設定 -' },
                                          // 予定のある行だけ。対応者の欄に入れられるのは、人・キャンセル・未設定だけ
                                          ...(typeof schedule.id === 'number' && schedule.status !== 'cancelled' ? [{ value: CANCEL_OPTION, label: 'キャンセル' }] : []),
                                          ...staff.filter(st => st.is_active !== 0).map(st => ({ value: String(st.id), label: getShortName(st.name) })),
                                        ]}
                                      />
                                    </td>
                                  ) : (
                                    (() => {
                                      const isStaffNameMatch = searchQuery && schedule.staff_name && schedule.staff_name.toLowerCase().includes(searchQuery.toLowerCase());
                                      const staffSearchClass = isStaffNameMatch ? 'cell-search-match' : '';
                                      const isStaffLocked = typeof schedule.id === 'number' && Boolean(activeLocks[schedule.id]);
                                      return (
                                        <td 
                                          id={`cell-${day.dateStr}-${rowIndex}-staff_name`}
                                          className={`${statusClass} ${isToday ? 'today-td' : ''} ${getSelectionClassName(day.dateStr, rowIndex, 'staff_name')} ${staffSearchClass}${hideCls('staff_name')}${draftCls(schedule.id, 'staff_name')}`}
                                          style={{ padding: '0.35rem 0.35rem' }}
                                          title={staffMember ? staffMember.name : (schedule.staff_name || undefined)}
                                          onClick={(e) => e.stopPropagation()}
                                          onMouseDown={(e) => handleCellMouseDown(e, day.dateStr, rowIndex, 'staff_name', schedule.id, schedule)}
                                          onMouseEnter={() => handleCellMouseEnter(day.dateStr, rowIndex, 'staff_name')}
                                          onDoubleClick={() => {
                                            if (isStaffLocked) {
                                              const lockInfo = activeLocks[Number(schedule.id)];
                                              alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
                                              return;
                                            }
                                            startEditingCell(schedule.id, 'staff_name');
                                          }}
                                        >
                                          {/* 対応者は行動予定表と同じ顔付きの札。長い名前は列に入るよう文字を小さくする */}
                                          {staffMember ? (
                                            <div style={{ display: 'flex', alignItems: 'center', width: '100%', containerType: 'inline-size' }}>
                                              <NameBadge name={staffMember.name} member={staffMember} fitReservePx={46} />
                                            </div>
                                          ) : (
                                            schedule.staff_name ? (
                                              <div style={{ display: 'flex', alignItems: 'center', width: '100%', containerType: 'inline-size' }}>
                                                {/* 名簿に無い協力会社など（トーヨー・ソシオ・ALSOK大阪…）も、行動予定表と同じ頭文字の丸付きの札（2026-12-22 上田さん「月間では協力会社はアイコンない」） */}
                                                <NameBadge name={schedule.staff_name} fitReservePx={46} />
                                              </div>
                                            ) : (
                                              <span style={{ color: '#94a3b8', fontStyle: 'italic', fontSize: '0.85rem' }}>未設定</span>
                                            )
                                          )}
                                        </td>
                                      );
                                    })()
                                  )}
                                  {renderEditableCell(schedule, rowIndex, 'area', `${statusClass} ${isToday ? 'today-td' : ''}`)}
                                  {renderEditableCell(schedule, rowIndex, 'prefecture', `${statusClass} ${isToday ? 'today-td' : ''}`)}
                                  {renderEditableCell(schedule, rowIndex, 'transport', `${statusClass} ${isToday ? 'today-td' : ''}${hideCls('transport')}`)}
                                  {renderEditableCell(schedule, rowIndex, 'co_worker', `${statusClass} ${isToday ? 'today-td' : ''}`)}
                                  {renderEditableCell(schedule, rowIndex, 'time_limit', `${statusClass} ${isToday ? 'today-td' : ''}`, toHalfWidth(cleanMetadata(schedule.time_limit)) || undefined)}
                                  {renderEditableCell(schedule, rowIndex, 'notes', `${statusClass} ${isToday ? 'today-td' : ''} text-muted-cell`, schedule.notes || '')}
                                </tr>
                              );
                            } else {
                              return (
                                <tr 
                                  key={rowIndex} 
                                  className="parallel-calendar-row"
                                  onClick={() => {
                                    setSelectedScheduleIds([]);
                                    setSelectedScheduleId(null);
                                  }}
                                >
                                  {personBlockView && <td className={`empty-cell ${isToday ? 'today-td' : ''}`}></td>}
                                  {FIELD_ORDER.map(f => (
                                    <td key={f} className={`empty-cell ${isToday ? 'today-td' : ''}${hideCls(f)}`}></td>
                                  ))}
                                </tr>
                              );
                            }
                          })}
                        </tbody>
                      </table>
                      )}
                    </WindowedDay>
                  );
                })}
              </div>
            </div>
          );

        })}
        </div>
        {viewMode === 'card' && <aside className="month-day-panel">{cardPanel}</aside>}
        </div>
        </div>
      </div>

      {/* 簡易コンテキストメニュー */}
      {contextMenu && !readOnly && (
        <div 
          className="custom-context-menu" 
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.selectedIds && contextMenu.selectedIds.length > 1 ? (
            <>
              <div className="custom-context-menu-header">
                {contextMenu.selectedIds.length}件を選択中
              </div>
              <button 
                type="button" 
                onClick={() => {
                  const ids = contextMenu.selectedIds;
                  setContextMenu(null);
                  handleBulkStatusChange('confirmed', ids);
                }}
                style={{ color: '#10b981', fontWeight: 600 }}
              >
                まとめて【確定】に変更
              </button>
              <button 
                type="button" 
                onClick={() => {
                  const ids = contextMenu.selectedIds;
                  setContextMenu(null);
                  handleBulkStatusChange('draft', ids);
                }}
                style={{ color: '#eab308', fontWeight: 600 }}
              >
                まとめて【仮】に変更
              </button>
              <button 
                type="button" 
                onClick={() => {
                  const ids = contextMenu.selectedIds;
                  setContextMenu(null);
                  handleBulkStatusChange('cancelled', ids);
                }}
                style={{ color: '#94a3b8' }}
              >
                まとめて【キャンセル】に変更
              </button>
              <button 
                type="button" 
                onClick={() => {
                  const ids = contextMenu.selectedIds;
                  setContextMenu(null);
                  handleOpenMoveModal(ids);
                }}
              >
                別日へ移動
              </button>
              <div className="popup-divider" style={{ margin: '4px 0' }}></div>
              <button 
                type="button" 
                className="delete-menu-item"
                onClick={() => {
                  const ids = contextMenu.selectedIds;
                  setContextMenu(null);
                  handleBulkDelete(ids);
                }}
              >
                まとめて削除
              </button>
            </>
          ) : contextMenu.schedule && isLrtSchedule(contextMenu.schedule) ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onOpenEditModal(contextMenu.schedule!);
                  setContextMenu(null);
                }}
              >
                詳細を開く
              </button>
              <button
                type="button"
                onClick={() => {
                  const sched = contextMenu.schedule!;
                  setContextMenu(null);
                  const rowText = FIELD_ORDER.map(field => tsvCellOf(sched, field)).join('	');
                  navigator.clipboard.writeText(rowText).catch(err => {
                    console.error('Failed to write to clipboard:', err);
                  });
                  setCopyToast('📋 予定をコピーしました');
                  if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
                  copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2000);
                }}
              >
                予定をコピー
              </button>
              <div className="popup-divider" style={{ margin: '4px 0' }}></div>
              <div style={{ padding: '4px 12px', fontSize: '0.75rem', opacity: 0.7 }}>
                LRT の予定は予定表では変更できません
              </div>
            </>
          ) : contextMenu.schedule && !isTempSchedule(contextMenu.schedule) ? (
            <>
              <button 
                type="button" 
                onClick={() => {
                  const sched = contextMenu.schedule!;
                  setCopiedSchedule(sched);
                  setSelectedScheduleId(sched.id);
                  setContextMenu(null);

                  const rowText = FIELD_ORDER.map(field => tsvCellOf(sched, field)).join('\t');
                  navigator.clipboard.writeText(rowText).catch(err => {
                    console.error('Failed to write to clipboard:', err);
                  });
                  setCopyToast('📋 予定をコピーしました');
                  if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
                  copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2000);
                }}
              >
                コピー
              </button>
              <button 
                type="button" 
                onClick={() => {
                  onOpenEditModal(contextMenu.schedule!);
                  setContextMenu(null);
                }}
              >
                編集
              </button>
              <button 
                type="button" 
                onClick={() => {
                  const id = contextMenu.schedule!.id;
                  setContextMenu(null);
                  if (typeof id === 'number') {
                    handleOpenMoveModal([id]);
                  }
                }}
              >
                別日へ移動
              </button>
              {contextMenu.schedule.status !== 'free' && (
                <button 
                  type="button" 
                  onClick={async () => {
                    setContextMenu(null);
                    await onSave({
                      id: contextMenu.schedule!.id,
                      status: 'free'
                    });
                  }}
                >
                  【フリー】に変更
                </button>
              )}
              {contextMenu.schedule.status !== 'confirmed' && (
                <button 
                  type="button" 
                  onClick={async () => {
                    setContextMenu(null);
                    await onSave({
                      id: contextMenu.schedule!.id,
                      status: 'confirmed'
                    });
                  }}
                  style={{ color: '#10b981', fontWeight: 600 }}
                >
                  【確定】に変更
                </button>
              )}
              {contextMenu.schedule.status !== 'draft' && (
                <button 
                  type="button" 
                  onClick={async () => {
                    setContextMenu(null);
                    await onSave({
                      id: contextMenu.schedule!.id,
                      status: 'draft'
                    });
                  }}
                  style={{ color: '#eab308', fontWeight: 600 }}
                >
                  【仮】に変更
                </button>
              )}
              {contextMenu.schedule.status !== 'cancelled' && (
                <button 
                  type="button" 
                  onClick={async () => {
                    setContextMenu(null);
                    await onSave({
                      id: contextMenu.schedule!.id,
                      status: 'cancelled',
                      division: '未定',
                      staff_id: null,
                      staff_name: '',
                      course: ''
                    });
                  }}
                  style={{ color: '#94a3b8' }}
                >
                  【キャンセル】に変更
                </button>
              )}
              <button 
                type="button" 
                className="delete-menu-item"
                onClick={() => {
                  if (window.confirm('この予定を削除しますか？')) {
                    if (typeof contextMenu.schedule!.id === 'number') {
                      onDelete(contextMenu.schedule!.id);
                    }
                  }
                  setContextMenu(null);
                }}
              >
                削除
              </button>
            </>
          ) : (
            copiedSchedule && (
              <button 
                type="button" 
                onClick={() => {
                  let tDate = contextMenu.dateStr;
                  let tStaffId = contextMenu.staffId;
                  
                  if (contextMenu.schedule && isTempSchedule(contextMenu.schedule)) {
                    const parts = String(contextMenu.schedule.id).split('-');
                    const tempStaffName = parts[1];
                    tDate = parts.slice(2).join('-');
                    const matchedStaff = findStaffByName(staff, tempStaffName);
                    if (matchedStaff) {
                      tStaffId = matchedStaff.id;
                    }
                  }
                  
                  if (tDate && tStaffId) {
                    handlePaste(tDate, tStaffId);
                  }
                  setContextMenu(null);
                }}
              >
                コピーした予定を貼り付け
              </button>
            )
          )}
        </div>
      )}

      {/* コピー中インジケーターバー */}
      {copiedSchedule && (
        <div className="copy-indicator-bar">
          <span className="copy-indicator-text">
            コピー中: <strong>{copiedSchedule.property_name || '名称未設定'}</strong> ({copiedSchedule.work_type})
          </span>
          <button 
            type="button" 
            className="btn btn-secondary btn-xs" 
            onClick={() => setCopiedSchedule(null)}
          >
            解除
          </button>
        </div>
      )}

      {/* 複数選択時の画面下部フローティング一括操作バー */}
      {selectedScheduleIds.length > 1 && (
        <div className="bulk-action-floating-bar">
          <div className="bulk-action-info">
            <span className="bulk-action-badge">{selectedScheduleIds.length}</span> 件選択中
          </div>
          <div className="bulk-action-buttons">
            <button
              type="button"
              className="btn btn-sm btn-bulk-status btn-bulk-confirmed"
              onClick={() => handleBulkStatusChange('confirmed')}
              disabled={isBulkOperating}
              title="選択した予定をすべて確定にします"
            >
              一括【確定】
            </button>
            <button
              type="button"
              className="btn btn-sm btn-bulk-status btn-bulk-draft"
              onClick={() => handleBulkStatusChange('draft')}
              disabled={isBulkOperating}
              title="選択した予定をすべて仮にします"
            >
              一括【仮】
            </button>
            <button
              type="button"
              className="btn btn-sm btn-bulk-status btn-bulk-cancelled"
              onClick={() => handleBulkStatusChange('cancelled')}
              disabled={isBulkOperating}
              title="選択した予定をすべてキャンセルにします"
            >
              一括【キャンセル】
            </button>
            <button
              type="button"
              className="btn btn-sm btn-bulk-primary"
              onClick={() => handleOpenMoveModal()}
              disabled={isBulkOperating}
              title="選択した予定を別の日付に移動または振替します"
            >
              別日へ移動
            </button>
            <button
              type="button"
              className="btn btn-sm btn-bulk-danger"
              onClick={() => handleBulkDelete()}
              disabled={isBulkOperating}
              title="選択した予定を削除します"
            >
              一括削除
            </button>
            <button
              type="button"
              className="btn btn-sm btn-bulk-clear"
              onClick={() => {
                setSelectedScheduleIds([]);
                setSelectedScheduleId(null);
              }}
              disabled={isBulkOperating}
            >
              選択解除
            </button>
          </div>
        </div>
      )}

      {/* 「別日へ移動」モーダルダイアログ */}
      {isMoveModalOpen && (
        <div className="move-modal-overlay" onClick={() => !isMoving && setIsMoveModalOpen(false)}>
          <div className="move-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="move-modal-header">
              <h3>別日へ移動</h3>
              <button
                type="button"
                className="btn-close"
                onClick={() => setIsMoveModalOpen(false)}
                disabled={isMoving}
              >
                ✕
              </button>
            </div>
            
            <div className="move-modal-body">
              <div className="move-modal-info">
                対象予定: <strong>{targetMoveScheduleIds.length}件</strong>
              </div>

              {/* 対象予定のサマリー一覧 */}
              <div className="move-target-list">
                {schedules
                  .filter(s => targetMoveScheduleIds.includes(Number(s.id)))
                  .map(s => (
                    <div key={s.id} className="move-target-item">
                      <span className="move-target-date">{s.date}</span>
                      <span className="move-target-name">{s.property_name || '物件未設定'}</span>
                      <span className="move-target-type">{s.work_type}</span>
                      {s.staff_name && <span className="move-target-staff">{getShortName(s.staff_name)}</span>}
                    </div>
                  ))}
              </div>

              {/* 移動先日付 */}
              <div className="form-group" style={{ marginTop: '16px' }}>
                <label className="form-label" style={{ fontWeight: 'bold' }}>
                  移動先の日付 <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <DatePicker
                  value={destinationDate}
                  onChange={setDestinationDate}
                  disabled={isMoving}
                  noClear
                  aria-label="移動先の日付"
                />
              </div>

              {/* 移動モード（キャンセル残し振替 or 日付直接変更） */}
              <div className="move-option-box" style={{ marginTop: '14px' }}>
                <label className="checkbox-label" style={{ cursor: 'pointer', display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <input
                    type="checkbox"
                    checked={keepAsCancelled}
                    onChange={(e) => setKeepAsCancelled(e.target.checked)}
                    disabled={isMoving}
                    style={{ marginTop: '3px' }}
                  />
                  <div>
                    <span style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>
                      元の予定を【キャンセル】として残す（振替・履歴保持）
                    </span>
                    <p style={{ margin: '4px 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {keepAsCancelled
                        ? '※ 元の予定はステータス「キャンセル」となり、備考欄に「〇/〇へ移動」が自動記録されます。移動先の日付に同一内容の新しい予定（フリー状態）が作成されます。'
                        : '※ 元の予定の日付が直接変更されます（履歴は残りません）。'}
                    </p>
                  </div>
                </label>
              </div>
            </div>

            <div className="move-modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setIsMoveModalOpen(false)}
                disabled={isMoving}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleExecuteMove}
                disabled={isMoving || !destinationDate}
              >
                {isMoving ? '移動処理中...' : '別日へ移動を実行'}
              </button>
            </div>
          </div>
        </div>
      )}


      {confirmElement}

      {/* スプレッドシート風コピートースト通知 */}
      {copyToast && (
        <div className="spreadsheet-copy-toast">
          <span>{copyToast}</span>
        </div>
      )}

      {/* 貼り付け後のUndo（元に戻す）トースト通知 */}
      {pasteToast && (
        <div 
          className="spreadsheet-copy-toast spreadsheet-paste-toast"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            backgroundColor: '#1e293b',
            color: '#ffffff',
            padding: '10px 18px',
            borderRadius: '8px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
            zIndex: 9999,
            border: '1px solid #334155'
          }}
        >
          <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>{pasteToast.message}</span>
          <button
            type="button"
            onClick={handleUndoPaste}
            style={{
              backgroundColor: '#3b82f6',
              color: '#ffffff',
              border: 'none',
              borderRadius: '4px',
              padding: '5px 12px',
              fontSize: '0.82rem',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              transition: 'all 0.15s ease'
            }}
            onMouseOver={(e) => (e.currentTarget.style.backgroundColor = '#2563eb')}
            onMouseOut={(e) => (e.currentTarget.style.backgroundColor = '#3b82f6')}
          >
            ↩️ 元に戻す (Ctrl+Z)
          </button>
        </div>
      )}
    </div>
  );
};

// 月間予定表は 1 か月分（約 3,700 行・5 万セル）を描くので、渡したものが変わらないときは描き直さない（2026-12-23）
export const CalendarView = React.memo(CalendarViewInner);

function isConfirmed(status: string) {
  return status === 'confirmed';
}
