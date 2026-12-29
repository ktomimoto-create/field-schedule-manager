import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { parsePastedText, toClipboardText } from '../utils/gridClipboard';
import { personDayCount } from '../utils/personDay';
import { PersonHover } from './shared/PersonHover';
import XLSX from 'xlsx-js-style';
import type { Schedule, Staff, UserRole, WorkType } from '../types';
import { getShortName, cleanMetadata, splitCoWorkers, canManageSchedules, normalizeTargetTime, compareSchedules, toHalfWidth, findStaffByName, isLrtSchedule, resolveStaffBranch, resolveScheduleBranch } from '../types';
import { transportOf, useVehicleDay, type DayTransport } from '../utils/vehicleDay';
import { buildFcAutofillPatch } from '../utils/fcAutofill';
import { isPersonalLeave } from '../utils/leave';
import { findProfileInBranch, type ProfileCard } from '../utils/staffBranch';
import { datesBetween, excelDateSerial, presetRange, rangeFileLabel, type RangePreset } from '../utils/excelRange';

import { Plus, IdCard, Route, ChevronLeft, ChevronRight, Calendar as CalendarIcon, Filter, CheckCircle2, XCircle, Ban, Download, Printer, Lock, ArrowUpDown, RotateCcw, Edit2, LayoutList, ChartGantt, Table2, UserRound, UserCheck, CalendarCheck, WrapText, Handshake, Megaphone, CalendarDays, CheckCheck, Navigation, Wrench, Car, Bike, TrainFront, Undo2, Redo2, LockOpen, AlertTriangle, ChevronsUp, ChevronsDown, CornerDownRight, CornerUpLeft } from 'lucide-react';
import { PersonBlockIcon } from './icons/PersonBlockIcon';
import { UNASSIGNED_ALERT_MINUTES, formatElapsed, unassignedMinutes } from '../utils/unassignedAlert';
import { PrintPreviewModal } from './PrintPreviewModal';
import { StaffLaneBoard } from './StaffLaneBoard';
import { StaffAvatar } from './ScheduleCards';
import { StaffTimelineBoard } from './StaffTimelineBoard';
import { useDayPlanContext } from '../utils/dayPlan';
import { TimelineView } from './TimelineView';
import type { StatusHistoryItem } from './ProgressMenu';
import { type Progress } from '../utils/scheduleDisplay';
import { usePlaceLabel } from '../utils/usePlaceLabel';
import { currentTypeBoxOf, loadTypeBox, useTypeBox } from '../utils/useTypeBox';
import { typeBoxForExport } from '../utils/unitSpec';
import { orderPlaces } from '../utils/areaOrder';
import { areaKeyOf, useAreaPositions } from '../utils/areaPositions';
import { distanceM } from '../utils/feEvents';
import { rowToneClass } from '../utils/rowTone';
import { stageOf, stageSince, STAGE_TEXT } from '../utils/stage';
import { progressSegments } from '../utils/progressSegments';
import { isFinishedSchedule } from '../utils/finishedOrder';
import { SegmentProgressBar } from './shared/SegmentProgressBar';
import { nowHmJst } from '../utils/timeline/dates';
import { jstDate, type FeEvent } from '../utils/feEvents';
import { Select } from './shared/Select';
import { AddedBadge } from './shared/AddedBadge';
import { CopyTextButton, UnitNumberCell } from './shared/CopyTextButton';
import { copyDoneMessage, unitAndPropertyText } from '../utils/copyText';
import { BoxChip, DivisionChip, FcPropertyName, FcRequestNumber, NameBadge, PersonBlockHead, PlaceChip, TypeChip, WorkTypeChip } from './shared/ScheduleCells';
import { countRemaining, DIVISION_FILTER_OPTIONS, isConsignment, matchesDivisionFilter } from '../utils/remainingCount';
import { isOutsourceStaff } from '../utils/laneOrder';
import { isGhost } from '../utils/askDraft';
import { adminCheckTime, needsAdminCheck, uncheckedByResult } from '../utils/adminCheck';
import { todayJst } from '../utils/timeline/dates';
import { dayNoticesOf, isOfficeNotice, noticesByPerson, type PersonNotice } from '../utils/dayNotices';
import DatePicker from './shared/DatePicker';
import { CellDiffList } from './shared/CellDiffList';
import { ResultMenu } from './shared/ResultMenu';
import { RefnoPicker } from './shared/RefnoPicker';
import { useConfirm } from './shared/useConfirm';
import { resultConfirmOptions } from './shared/resultConfirm';
import { SendBackChip } from './shared/SendBackChip';
import { SendBackNote } from './shared/SendBackNote';
import { sendBackOptions } from './shared/sendBackConfirm';
import { canSendBack, sendBackState, sendBackTime, splitSendBacks } from '../utils/sendBack';
import { appendCancelReason, hideAssigneesIfCancelled, isCancelledSchedule, isResultClosed, resultChange, resultLabel, type ResultChoice } from '../utils/result';
import { gatherByStaff, orderByDivisionTier, orderFinishedFirstByStaff, orderStaffByEmployeeCode } from '../utils/finishedOrder';
import { fitColumnWidths, type FitColumn } from '../utils/fitColumns';
import { prependTimeRest, splitTargetTime } from '../utils/targetTimeSplit';
import { tidyConsignName } from '../utils/consignNames';
import { vendorMismatch } from '../utils/fcVendor';
import { useFcVendors } from '../hooks/useFcVendors';
import { blockRenameTargets, personBlocks, type PersonBlock } from '../utils/personBlocks';
import { fcRequestUrl } from '../utils/fcLink';
import { completedByOf, useResultAudits } from '../utils/completedBy';
import {
  applyDraft, beforeOf, cellDiffs, conflictsOf, draftHas, effectiveChanges, emptyHistory, FIELD_LABELS,
  editableText, isInlineEditableField, keepNoteMarkers, mergeDraft, pushHistory, redoStep, undoStep, type CellChange, type CellHistory,
} from '../utils/cellEdits';
import { dayCloseHm, DAY_CLOSED_MESSAGE_ADMIN, type DayClose } from '../utils/dayClose';
import { leaveGroupsOf } from '../utils/leavePeople';
import { LeaveGroups } from './shared/LeaveGroups';
import { WorkKindCounts } from './shared/WorkKindCounts';
import { countWorkKinds } from '../utils/workKindCount';
import './GridView.css';

/** 公休・全体事項の人の顔（写真が無ければ頭文字）。対応者・同行者と同じ見た目 */
const StaffFace: React.FC<{ name: string; avatarUrl?: string | null }> = ({ name, avatarUrl }) =>
  avatarUrl ? (
    <img src={avatarUrl} alt={name} style={{ width: '18px', height: '18px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
  ) : (
    <span style={{ width: '18px', height: '18px', borderRadius: '50%', backgroundColor: 'var(--primary, #4f46e5)', color: 'white', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.6rem', fontWeight: 'bold', flexShrink: 0 }}>
      {name.substring(0, 1)}
    </span>
  );

// 結果の色分け（完了＝緑、NG＝橙、キャンセル＝灰、未対応＝枠だけ）
const resultTone = (result: string | null | undefined): 'done' | 'ng' | 'cancel' | 'todo' => {
  const r = (result || '').trim();
  return r === '完了' ? 'done' : r === 'NG' ? 'ng' : r === 'キャンセル' ? 'cancel' : 'todo';
};



// 人ごとにまとめる表示で隠す列（区分・対応者・移動。人の枠に出す）
const BLOCK_HIDDEN_COLS = new Set([0, 9, 11]);

const GRID_COLUMNS: (keyof Schedule)[] = [
  'division',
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
  'transport',
  'co_worker',
  'result',
  'notes'
];

// 1 つの変更（payload）で、時間から備考へ移した文字（貼り付けで同じ行の備考があとから来ても消えないように覚える）
const timeRestOf = new WeakMap<object, string>();

// 表の列。base は広い画面での幅（今までの幅）、min は画面が狭いときにこれより細くしない幅（px）
// min は札（タイプ・種別・エリア・移動・同行者）や「16:00迄」が欠けない幅を実際に測って決めた。区分〜備考の min の合計は 1,224px で、
// 横幅 1,280px ほどの画面（表の枠 1,224px）でも横スクロールが出ない（2026-12-22）
type GridColKey = 'person' | 'division' | 'refno' | 'type' | 'box' | 'unit' | 'property' | 'kind' | 'work' | 'time' | 'staff' | 'area' | 'move' | 'co' | 'result' | 'memo';
const GRID_COLS: Record<GridColKey, FitColumn> = {
  person: { base: 188, min: 156 }, // base は広い画面で「姓名・FTS・車両・＋」が 1 段に並ぶ幅、min は長い会社名（半角 10px）と＋が 1 段に並ぶ幅
  division: { base: 42, min: 40 },
  refno: { base: 100, min: 84 },
  type: { base: 80, min: 78 }, // 「WMKOP」など 5 文字が札に入る幅
  box: { base: 56, min: 54 },
  unit: { base: 70, min: 66 }, // 6 桁の番号の右に、コピーのボタンの場所を空けておく幅
  property: { base: 240, min: 104 },
  kind: { base: 104, min: 102 }, // 「依頼者承認済」が札に入る幅
  work: { base: 369, min: 110 },
  time: { base: 68, min: 58 },
  staff: { base: 146, min: 132 }, // 姓名の札の右に＋（20px）の場所を空けておく幅（2026-12-23 上田さん「+が人のバッチに被ってる」）
  area: { base: 96, min: 94 },
  move: { base: 96, min: 96 },
  co: { base: 104, min: 62 }, // 3 文字の名字（小野木）が顔写真付きの札に収まる幅（2026-12-25 上田さん「同行者見切れてる」）
  result: { base: 128, min: 112 },
  memo: { base: 130, min: 40 },
};

interface GridViewProps {
  /** エンジ名簿の全員（予定表のメンバーにいない人の顔・情報カードに使う） */
  profiles?: ProfileCard[];
  /** 見ている日・拠点の予定完了確定（確定していなければ null、DB の準備がまだなら undefined） */
  dayClose?: DayClose | null;
  /** 予定完了確定・取り消し（予定管理者だけ渡す） */
  onCloseDay?: (date: string) => Promise<void>;
  onReopenDay?: (date: string) => Promise<void>;
  /** 通知などから「この予定の結果のセルへ」移る依頼（seq が変わるたびに 1 回だけ移る。表のときだけ） */
  focusRequest?: { id: number; seq: number } | null;
  /** 「AIに頼む」で作りかけの予定。カード・時間軸に「ここに入る」と出す（保存前） */
  ghost?: Schedule | null;
  /** 表示（カード一覧 / 時間軸 / 表）。渡したときは画面の中の切替ボタンを出さない */
  viewMode?: 'card' | 'timeline' | 'table';
  /** 開いたときに「自分の予定だけ」にする（作業者・FE 画面の「予定の詳細」から開いたとき） */
  initialMyScheduleOnly?: boolean;
  schedules: Schedule[];
  staff: Staff[];
  workTypes?: WorkType[];
  onOpenAddModal: (date: string, prefill?: { staffName?: string; targetTime?: string }) => void;
  onOpenEditModal: (schedule: Schedule) => void;
  onSave: (scheduleData: Partial<Schedule>) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
  currentUserRole: UserRole;
  currentStaffId: number | null;
  currentUserName?: string;
  activeLocks?: Record<number, { userEmail: string; userName: string; startedAt: number; sessionId?: string; mode?: string }>;
  onLockSchedule?: (id: number | string, mode?: 'modal' | 'inline') => void;
  onUnlockSchedule?: () => void;
  zoomLevel?: number;
  feEvents?: FeEvent[];
  /** 見ている日（画面を切り替えても同じ日を見続けるため App で持つ） */
  viewDate?: string;
  /** FC の依頼書の業者と対応者を見比べるか（業者は西日本の分だけなので、大阪の画面のときだけ true） */
  compareFcVendor?: boolean;
  onViewDateChange?: (date: string) => void;
  /** 「担当ごと」表示（旧 当日行動予定表）で使う: 結果の報告・並べ替え */
  onUpdateResult?: (scheduleId: number | string, resultValue: string, startedAt?: string | null, completedAt?: string | null, reportNotes?: string | null, statusValue?: string, notesValue?: string) => Promise<void>;
  /** 管理者確認（完了・NG の予定を管理者が見て「確認した」にする。false で取り消し） */
  onAdminCheck?: (scheduleId: number | string, checked: boolean) => Promise<void>;
  /** まとめて管理者確認をする（未確認の完了・NG を一度に） */
  onAdminCheckMany?: (scheduleIds: (number | string)[]) => Promise<void>;
  /** 差し戻す（コメントを付けて対応者へ返す）。予定管理者で、DB に列があるときだけ渡す */
  onSendBack?: (scheduleId: number | string, comment: string) => Promise<void>;
  /** その予定の日の表へ移り、結果の欄に合わせる（差し戻しの一覧から） */
  onFocusSchedule?: (scheduleId: number) => void;
  onReorder?: (orders: { id: number | string; sort_order: number }[]) => Promise<void>;
  /** 対応状況の切替（管理側・カードの右クリック）と、そのカードの変更履歴 */
  onSetProgress?: (s: Schedule, p: Progress) => Promise<void>;
  loadStatusHistory?: (s: Schedule) => Promise<StatusHistoryItem[]>;
}

export const GridView: React.FC<GridViewProps> = ({
  profiles = [],
  viewMode: viewModeProp,
  focusRequest,
  ghost,
  dayClose,
  onCloseDay,
  onReopenDay,
  initialMyScheduleOnly = false,
  schedules,
  staff,
  onOpenAddModal,
  onOpenEditModal: onOpenEditModalProp,
  onSave,
  currentUserRole,
  currentStaffId,
  activeLocks = {},
  onLockSchedule: _onLockSchedule,
  onUnlockSchedule: _onUnlockSchedule,
  zoomLevel = 100,
  feEvents = [],
  viewDate,
  compareFcVendor = false,
  onViewDateChange,
  onUpdateResult,
  onAdminCheck,
  onAdminCheckMany,
  onSendBack,
  onFocusSchedule,
  onReorder,
  onSetProgress,
  loadStatusHistory,
}) => {
  // 表で空に見せている欄（キャンセルの予定の対応者・同行者など）を、開いた画面で保存して消さないよう、元の予定を渡す
  const onOpenEditModal = (sch: Schedule) =>
    onOpenEditModalProp(schedules.find(x => String(x.id) === String(sch.id)) ?? sch);
  const [localDate, setLocalDate] = useState<string>(() => jstDate());
  const selectedDate = viewDate ?? localDate;
  const setSelectedDate = (d: string) => {
    setLocalDate(d);
    onViewDateChange?.(d);
  };


  // 予定表の 1 行を Excel の 1 行に
  const excelRowOf = (s: Schedule): (string | number)[] => {
    const staffMember = staff.find(st => st.id === s.staff_id);
    const { type, box } = typeBoxForExport(s, currentTypeBoxOf(s));
    return [
      s.division || '',
      type,
      box,
      s.unit_number || '',
      s.property_name || '',
      s.work_type || '',
      s.description || '',
      s.target_time || '',
      getShortName(staffMember ? staffMember.name : s.staff_name || ''),
      s.area || '',
      s.transport || '',
      s.co_worker ? s.co_worker.split(/[,、]/).map(name => getShortName(name.trim())).filter(Boolean).join(', ') : '',
      s.request_number || '',
      s.result || '未対応',
      cleanMetadata(s.notes)
    ];
  };

  /**
   * 期間の予定表を Excel に出す（2026-12-22 上田さん「Excelダウンロードって、期間指定で一括で取れるようになりません？」）。
   * - 1 日だけなら、今までと同じ形（日付の列なし。貼り戻しに使うため）
   * - 複数日なら、1 枚のシートの左端に「日付」の列を足し、日付順・日ごとに表と同じ並べ方で並べる
   * - 表で選んでいる絞り込み（担当者・状況・区分など）はそのまま効かせる
   * 戻り値は出した行の数（0 なら出していない）
   */
  const exportRangeToExcel = async (from: string, to: string): Promise<number> => {
    const days = datesBetween(from, to);
    // 表に出していない日の分も、タイプ・BOX を物件マスタから読んでから出す
    const daySet = new Set(days);
    await loadTypeBox(schedules.filter(s => daySet.has(s.date)));
    const multi = days.length > 1;
    const headers = [
      ...(multi ? ['日付'] : []),
      '区分', 'タイプ', 'BOX', '号機', '物件名', '種別', '作業内容', '時間', '対応者', 'エリア', '移動', '同行者', '依頼番号', '結果', '備考'
    ];

    // LRT（工事進行管理）の予定は予定表のデータではないので Excel には出さない（貼り戻して重複しないように）
    const rows: (string | number)[][] = [];
    const byDate = schedulesByDateIn(days);
    for (const d of days) {
      // 表に出ている日は、表と同じ並び（手で並べ替えた順も）のまま
      const dayList = d === selectedDate ? sortedSchedules : sortForTable(cleanseForTable(byDate.get(d) ?? []));
      for (const s of dayList) {
        if (isLrtSchedule(s)) continue;
        rows.push(multi ? [excelDateSerial(d), ...excelRowOf(s)] : excelRowOf(s));
      }
    }

    if (rows.length === 0) {
      alert(multi ? 'この期間の予定（データ）はありません。' : '現在表示されている予定（データ）はありません。');
      return 0;
    }

    // ワークブックとワークシートの初期化
    const wb = XLSX.utils.book_new();
    const wsData = [headers, ...rows];
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    // 列幅の設定 (wch: 文字数単位)
    const colWidths = [
      ...(multi ? [{ wch: 14 }] : []), // 日付
      { wch: 8 },  // 区分
      { wch: 8 },  // タイプ
      { wch: 8 },  // BOX
      { wch: 10 }, // 号機
      { wch: 30 }, // 物件名
      { wch: 10 }, // 種別
      { wch: 60 }, // 作業内容
      { wch: 12 }, // 時間
      { wch: 12 }, // 対応者
      { wch: 12 }, // エリア
      { wch: 8 },  // 移動
      { wch: 12 }, // 同行者
      { wch: 15 }, // 依頼番号
      { wch: 10 }, // 結果
      { wch: 30 }  // 備考
    ];
    ws['!cols'] = colWidths;
    if (multi) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: headers.length - 1 } }) };

    // セルのスタイル設定（游ゴシック、上揃え、折り返し表示 wrapText）
    const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
    for (let r = range.s.r; r <= range.e.r; ++r) {
      for (let c = range.s.c; c <= range.e.c; ++c) {
        const cellRef = XLSX.utils.encode_cell({ r, c });
        if (!ws[cellRef]) continue;
        
        // デフォルトスタイル
        ws[cellRef].s = {
          alignment: {
            vertical: 'top',
            wrapText: true
          },
          font: {
            name: '游ゴシック',
            size: 10
          }
        };

        // ヘッダー行 (r === 0) のスタイル (淡い緑色の背景)
        if (r === 0) {
          ws[cellRef].s = {
            fill: {
              fgColor: { rgb: 'E2EFDA' } // 淡い緑
            },
            font: {
              name: '游ゴシック',
              size: 10,
              bold: true
            },
            alignment: {
              vertical: 'center',
              horizontal: 'center',
              wrapText: true
            },
            border: {
              top: { style: 'thin', color: { rgb: '000000' } },
              bottom: { style: 'thin', color: { rgb: '000000' } },
              left: { style: 'thin', color: { rgb: '000000' } },
              right: { style: 'thin', color: { rgb: '000000' } }
            }
          };
        } else {
          // データ行の上下左右すべての格子状の罫線（はっきりした極細実線）
          ws[cellRef].s.border = {
            top: { style: 'thin', color: { rgb: '595959' } },
            bottom: { style: 'thin', color: { rgb: '595959' } },
            left: { style: 'thin', color: { rgb: '595959' } },
            right: { style: 'thin', color: { rgb: '595959' } }
          };
          // 日付の列は Excel の日付（曜日つきの表示。並べ替え・絞り込みが日付として効く）
          if (multi && c === 0) {
            ws[cellRef].t = 'n';
            ws[cellRef].z = '[$-411]yyyy/m/d(aaa)';
            ws[cellRef].s.numFmt = '[$-411]yyyy/m/d(aaa)';
            ws[cellRef].s.alignment = { vertical: 'top', horizontal: 'center' };
          }
        }
      }
    }

    XLSX.utils.book_append_sheet(wb, ws, '予定表');
    
    const staffName = filterStaff !== 'all' 
      ? (staff.find(st => st.id === Number(filterStaff))?.name || '担当者')
      : '全体';
    XLSX.writeFile(wb, `${rangeFileLabel(from, to)}_${staffName}_予定表.xlsx`);
    return rows.length;
  };

  // 期間を選ぶ小さな窓（「Excelで開く」を押すと開く）
  const [excelRangeOpen, setExcelRangeOpen] = useState(false);
  const [excelBusy, setExcelBusy] = useState(false);
  const [excelFrom, setExcelFrom] = useState(selectedDate);
  const [excelTo, setExcelTo] = useState(selectedDate);
  const excelRangeRef = useRef<HTMLDivElement | null>(null);
  const openExcelRange = () => {
    setExcelFrom(selectedDate);
    setExcelTo(selectedDate);
    setExcelRangeOpen(true);
  };
  useEffect(() => {
    if (!excelRangeOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!excelRangeRef.current || !t || excelRangeRef.current.contains(t)) return;
      // 日付選びのカレンダーは body に出るので、そこを押しても閉じない
      if (t instanceof Element && t.closest('.dp-popup')) return;
      setExcelRangeOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setExcelRangeOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [excelRangeOpen]);

  const [showFullText, setShowFullText] = useState(false);
  // 人ごとにまとめる表示（人は左端の 1 枠、予定はその枠の中に並ぶ。2026-12-21 上田さん）。この端末に覚える
  const [personBlockView, setPersonBlockView] = useState<boolean>(() => {
    try { return localStorage.getItem('field_app_grid_person_block') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('field_app_grid_person_block', personBlockView ? '1' : '0'); } catch { /* noop */ }
  }, [personBlockView]);
  // 表の人の並び: 社員番号順（既定）かコース順か。この端末に覚える（2026-12-22 上田さん「社員番号かコースかで並び替えられるようにしたい（デフォルトは社員番号）」）
  const [staffOrder, setStaffOrder] = useState<'code' | 'course'>(() => {
    try { return localStorage.getItem('field_app_grid_staff_order') === 'course' ? 'course' : 'code'; } catch { return 'code'; }
  });
  useEffect(() => {
    try { localStorage.setItem('field_app_grid_staff_order', staffOrder); } catch { /* noop */ }
  }, [staffOrder]);
  const [myScheduleOnly, setMyScheduleOnly] = useState(initialMyScheduleOnly);
  // 権限の読み込みが終わって作業者／管理者が分かったとき・FE 画面から開いたときに、既定の絞り込みを付け直す
  useEffect(() => {
    setMyScheduleOnly(initialMyScheduleOnly);
  }, [initialMyScheduleOnly]);
  const [filterStaff, setFilterStaff] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  // 区分（FTS・委託・未定）の絞り込み。組み合わせは 1 つのプルダウンから選ぶ（バッジを増やさない）
  const [filterDivision, setFilterDivision] = useState<string>('all');
  // カード表示・ガント（時間軸）の区分は表とは別に持ち、最初は FTS だけ
  // （2026-12-18 上田さん「ガントはデフォルトFTSのみでOK」「カード表示もFTSデフォルトでOK」）。カードとガントは同じ値を使う
  const [boardDivision, setBoardDivision] = useState<string>('fts');
  const [isPrintPreviewOpen, setIsPrintPreviewOpen] = useState(false);

  // 表示の切替: カード一覧（既定）/ 時間軸 / 表
  const [ownViewMode, setViewMode] = useState<'card' | 'timeline' | 'table'>(() => {
    try {
      const saved = localStorage.getItem('field_app_grid_view_mode');
      if (saved === 'card' || saved === 'timeline' || saved === 'table') return saved;
    } catch { /* 保存できない環境では既定のカード */ }
    return 'card';
  });
  useEffect(() => {
    try { localStorage.setItem('field_app_grid_view_mode', ownViewMode); } catch { /* noop */ }
  }, [ownViewMode]);
  const viewMode = viewModeProp ?? ownViewMode;
  // カード表示の中で、訪問を時刻の位置に置く（時間軸）か、順番どおりに詰めて並べるかを切り替える
  const [cardTimeAxis, setCardTimeAxis] = useState(() => {
    try { return localStorage.getItem('field_app_card_time_axis') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('field_app_card_time_axis', cardTimeAxis ? '1' : '0'); } catch { /* noop */ }
  }, [cardTimeAxis]);
  // 時間軸は予定管理者だけ。作業者には出さない（時刻の位置に置かれると縛られているように感じるため）
  const canTimeAxis = canManageSchedules(currentUserRole);
  const showTimeAxis = canTimeAxis && cardTimeAxis;
  // カード・ガント（表以外）を出しているか。区分の絞り込みは表とは別の値を使う
  const isBoard = viewMode !== 'table';
  const activeDivision = isBoard ? boardDivision : filterDivision;
  const setActiveDivision = isBoard ? setBoardDivision : setFilterDivision;

  // 切り替えは流れるように: 同じ予定のカードを、前の位置・幅から新しい位置・幅へ滑らせる（FLIP）。
  // 行・見出し・カードの大きさは両方の表示でそろえてあるので、動くのはカードの位置だけになる
  const cardsWrapRef = useRef<HTMLDivElement>(null);
  const morphFrom = useRef<Map<string, DOMRect> | null>(null);
  const toggleCardTimeAxis = () => {
    const wrap = cardsWrapRef.current;
    if (wrap && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const from = new Map<string, DOMRect>();
      wrap.querySelectorAll<HTMLElement>('.lane-card[data-sid]').forEach(el => from.set(el.dataset.sid!, el.getBoundingClientRect()));
      morphFrom.current = from;
    }
    setCardTimeAxis(v => !v);
  };
  useLayoutEffect(() => {
    const from = morphFrom.current;
    morphFrom.current = null;
    const wrap = cardsWrapRef.current;
    if (!from || !wrap) return;
    wrap.classList.add('is-view-morph');
    const view = wrap.getBoundingClientRect();
    const near = (r: DOMRect) => r.bottom > view.top - 200 && r.top < view.bottom + 200;
    const ease = 'cubic-bezier(0.32, 0.72, 0, 1)'; // iOS の画面遷移に近い、素早く出てなめらかに止まる動き
    wrap.querySelectorAll<HTMLElement>('.lane-card[data-sid]').forEach(el => {
      const to = el.getBoundingClientRect();
      const at = from.get(el.dataset.sid!);
      if (!at) {
        if (near(to)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
        return;
      }
      if (!near(at) && !near(to)) return;
      // 位置（transform）だけを動かす。カードの大きさは両方の表示でそろえてあり、幅を動かすと毎コマ組み直しになってかくつく
      el.animate(
        [{ transform: `translate(${at.left - to.left}px, ${at.top - to.top}px)` }, { transform: 'translate(0, 0)' }],
        { duration: 460, easing: ease },
      );
    });
    const t = window.setTimeout(() => wrap.classList.remove('is-view-morph'), 700);
    return () => window.clearTimeout(t);
  }, [cardTimeAxis]);
  // スマホ（幅 768px 以下）では、自分の予定を担当ごとのカードで出す
  const [isPhone, setIsPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = () => setIsPhone(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const phoneMine = isPhone && currentStaffId !== null;
  // 絞り込みの段と公休・全体事項の段を閉じて、予定を広く見せる（2026-12-23 上田さん「画面小さいときに、予定を主で見たいので閉じれるようにしたい」）。
  // 日付・残件数の段は残す。この端末に覚える。スマホは別の並びなので使わない
  const [toolbarClosedPref, setToolbarClosedPref] = useState<boolean>(() => {
    try { return localStorage.getItem('field_app_grid_toolbar_closed') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('field_app_grid_toolbar_closed', toolbarClosedPref ? '1' : '0'); } catch { /* noop */ }
  }, [toolbarClosedPref]);
  const toolbarClosed = toolbarClosedPref && !isPhone;

  const changeDate = (days: number) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + days);
    setSelectedDate(d.toISOString().split('T')[0]);
  };

  const setToday = () => {
    setSelectedDate(jstDate());
  };

  const daySchedules = schedules.filter(
    s => s.date === selectedDate && !isPersonalLeave(s)
  );
  
  // 残件数: キャンセルは数えない。委託は既定では数えず、切り替えで数える（端末ごとに覚える）
  const [countConsignment, setCountConsignment] = useState<boolean>(() => {
    try { return localStorage.getItem('field_app_remaining_include_consignment') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('field_app_remaining_include_consignment', countConsignment ? '1' : '0'); } catch { /* noop */ }
  }, [countConsignment]);
  const { remaining: remainingCount, total: remainingTotal } = countRemaining(daySchedules, countConsignment);
  // 障害・工事の件数。委託を数えるかは残件数の切り替えに合わせる
  const kindCounts = countWorkKinds(countConsignment ? daySchedules : daySchedules.filter(s => !isConsignment(s)));
  // 管理者 未確認（完了・NG にされて、まだ管理者が確認していない予定）。押すと未確認だけに絞る
  const today = todayJst();
  // FTS の予定で担当が決まらないまま 10 分たったものを目立たせるため、今の時刻を 30 秒ごとに進める（2026-12-21 上田さん）
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);
  // その日の車・バイクの使い方（Fun-navi）。「移動」が空の予定に、東京の FTS の人だけ自動で出す（2026-12-18 上田さん）。
  // 委託（名簿の委託・区分が委託の予定）は Fun-navi では分からないので出さない（同じ苗字の社員の車を取り違えていた）
  const vehicleUses = useVehicleDay(selectedDate, staff);
  const fcVendors = useFcVendors(selectedDate, compareFcVendor && viewMode === 'table');
  const autoTransportOf = (s: Schedule): DayTransport | null => {
    if ((s.transport || '').trim()) return null;
    if (isConsignment(s)) return null;
    const st = staff.find(x => x.id === s.staff_id);
    if (!st || resolveStaffBranch(st) !== 'tokyo' || isOutsourceStaff(st)) return null;
    return transportOf(st.name, vehicleUses, s.date || selectedDate, today);
  };
  // エリアのバッジ（カードと同じ、県ごとの色の丸・枠・薄い地。utils/placeTone.ts）。2026-12-21 上田さん「エリアはカードの時の色と合わせて」
  // 県別・エリアが空の予定（大阪などの委託。住所からエリアを読むのが関東だけのため保存されていない）は、カードと同じく
  // 物件マスタ・LRT の住所から出す（読むだけ。2026-12-21 上田さん「ALSOKの予定って依頼番号で引いてるのにエリア出てこないの？」）
  const placeOf = usePlaceLabel(schedules);
  // タイプ・BOX が空の予定は、号機から物件マスタの値を出す（見ている日だけ読む）
  const typeBoxOf = useTypeBox(daySchedules);
  const placeChipOf = (s: Schedule): React.ReactNode => {
    const place = placeOf(s);
    return place ? <PlaceChip place={place} /> : null;
  };
  // 移動のバッジ（手で入れた「移動」はそのまま、空なら Fun-navi から自動）。人ごとにまとめる表示では人の枠のバーの下に出す
  const transportBadgeOf = (s: Schedule): { key: string; node: React.ReactNode } | null => {
    const manual = (s.transport || '').trim();
    if (manual) return { key: `m:${manual}`, node: <span className="auto-transport is-manual" title={`移動: ${manual}`}>{manual}</span> };
    const t = autoTransportOf(s);
    if (!t) return null;
    const Icon = t.kind === 'car' ? Car : t.kind === 'bike' ? Bike : TrainFront;
    return {
      key: `a:${t.kind}:${t.label}`,
      node: (
        <span className={`auto-transport is-${t.kind}`} title={t.fixed ? t.title : `${t.title}（Fun-navi から自動）`}>
          <Icon size={12} aria-hidden />
          {t.label}
        </span>
      ),
    };
  };
  // 完了と NG に分けて数え、それぞれで絞り込み・まとめて確認ができる（2026-12-18 上田さん）
  const { done: uncheckedDone, ng: uncheckedNg } = uncheckedByResult(daySchedules, today);
  // 差し戻し（見ている日だけでなく全部の日。次の日に直したものを見落とさないように）
  const { waiting: sentBackWaiting, fixed: sentBackFixed } = splitSendBacks(schedules);
  const [uncheckedFilter, setUncheckedFilter] = useState<'' | '完了' | 'NG'>('');
  useEffect(() => {
    if (uncheckedFilter === '完了' && uncheckedDone.length === 0) setUncheckedFilter('');
    if (uncheckedFilter === 'NG' && uncheckedNg.length === 0) setUncheckedFilter('');
  }, [uncheckedFilter, uncheckedDone.length, uncheckedNg.length]);
  const [bulkChecking, setBulkChecking] = useState(false);
  // 未確認の完了（または NG）をまとめて確認する。中身を確認のポップで見せてから
  const handleBulkCheck = async (kind: '完了' | 'NG') => {
    if (!onAdminCheckMany || bulkChecking) return;
    const targets = kind === '完了' ? uncheckedDone : uncheckedNg;
    if (targets.length === 0) return;
    const shown = targets.slice(0, 8);
    const ok = await confirm({
      title: `${kind} ${targets.length} 件をまとめて確認しますか？`,
      body: (
        <div className="bulk-check-body">
          <ul className="bulk-check-list">
            {shown.map(t => (
              <li key={t.id}>
                <span className="bulk-check-name">{t.property_name || '（物件名なし）'}</span>
                <span className="bulk-check-staff">{getShortName(t.staff_name || '')}</span>
              </li>
            ))}
          </ul>
          {targets.length > shown.length && <div className="bulk-check-more">ほか {targets.length - shown.length} 件</div>}
          <div className="bulk-check-note">{selectedDate.replace(/-/g, '/')} の分だけです。確認した人と時刻が付き、行の色が{kind === '完了' ? '緑' : '赤'}に変わります。</div>
        </div>
      ),
      confirmLabel: 'まとめて確認',
    });
    if (!ok) return;
    setBulkChecking(true);
    try {
      await onAdminCheckMany(targets.map(t => t.id));
      if (uncheckedFilter === kind) setUncheckedFilter('');
    } finally {
      setBulkChecking(false);
    }
  };

  // 本日の公休（外勤・内勤に分けて社員番号順。utils/leavePeople.ts）
  const leaveGroups = leaveGroupsOf(schedules.filter(s => s.date === selectedDate), staff, profiles);

  // 全体事項: 行動予定表の 1 行目の社内予定（「吉沼：営業」→「営業対応：吉沼」、「賞与授与式 9:00（本社3F）」）。表には出さず、公休の右に出す
  const dayNotices = dayNoticesOf(
    schedules.filter(s => s.date === selectedDate),
    s => {
      const st = staff.find(x => x.id === s.staff_id) ?? findStaffByName(staff, s.staff_name);
      return getShortName(st ? st.name : s.staff_name || '');
    }
  );

  // 人の名前にカーソルを乗せたときの情報カード（その日の件数は、休暇・全体事項を除いた予定で数える）
  const personDayLabel = (() => {
    const [, m, d] = selectedDate.split('-');
    return m && d ? `${Number(m)}/${Number(d)}` : undefined;
  })();
  const personHoverProps = (member: Staff | undefined, name: string, profile?: ProfileCard) => ({
    member,
    profile,
    name,
    dateLabel: personDayLabel,
    getCount: () => personDayCount(
      schedules.filter(s => s.date === selectedDate && !isPersonalLeave(s) && !isOfficeNotice(s)),
      staff, member, name,
    ),
  });

  // 表の絞り込み（日付以外）。期間の Excel にも同じものを効かせる（2026-12-22 上田さん「今の絞り込みを効かせる」）
  const passesTableFilters = (s: Schedule): boolean => {
    // 人の付いていない「休暇」は、休みではなくふつうの予定として出す（utils/leave.ts）
    if (isPersonalLeave(s) || isOfficeNotice(s)) {
      return false;
    }
    if (myScheduleOnly && currentStaffId !== null) {
      if (s.staff_id !== currentStaffId) {
        return false;
      }
    } else if (filterStaff !== 'all' && s.staff_id !== Number(filterStaff)) {
      return false;
    }
    if (filterStatus !== 'all' && s.status !== filterStatus) {
      return false;
    }
    if (!matchesDivisionFilter(s, activeDivision)) {
      return false;
    }
    if (uncheckedFilter && !(needsAdminCheck(s, today) && (s.result || '').trim() === uncheckedFilter)) {
      return false;
    }
    // 同行でコース番号が振られていない人は別途の行追加は不要（除外）
    const isCoWorkerChild = s.notes && s.notes.includes('[__parent_id:');
    if (isCoWorkerChild) {
      const courseStr = String(s.course || '').trim();
      if (!courseStr) return false;
    }
    return true;
  };
  const filteredSchedules = schedules.filter(s => s.date === selectedDate && passesTableFilters(s));

  // キャンセルの予定（予定・結果のどちらか）は、区分・対応者・同行者・移動・コースを空で見せる（データは変えない）。
  // キャンセルでない予定で、区分が空・担当者も名前も無いものは区分を「未定」と見せる
  // （2026-12-22 上田さん「キャンセルにしたら、区分なしで未対応は未定」。それまではキャンセルの区分を未定と見せていた）
  const cleanseForTable = (list: Schedule[]): Schedule[] =>
    list.map(s => {
      if (isCancelledSchedule(s)) return { ...hideAssigneesIfCancelled(s), division: '' };
      if (!(s.division || '').trim() && (s.staff_id === null || s.staff_id === undefined) && !(s.staff_name || '').trim()) return { ...s, division: '未定' };
      return s;
    });
  const cleansedSchedules = cleanseForTable(filteredSchedules);

  const [sortColumn, setSortColumn] = useState<'default' | 'unit_number' | 'property_name' | 'target_time' | 'staff_name'>('default');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Googleスプレッドシート完全同等: Selection Overlay アーキテクチャ（遅延0ms・React再レンダリング0回）
  const tableContainerRef = useRef<HTMLDivElement | null>(null);
  const selectionOverlayRef = useRef<HTMLDivElement | null>(null);
  const copyOverlayRef = useRef<HTMLDivElement | null>(null);
  // この表で 1 マスだけコピーした文字（貼り戻すときに改行で行を分けないため）
  const lastSingleCopyRef = useRef<string | null>(null);

  // スクロールコンテナ参照および表示倍率変更時の中央位置維持（Center-anchored Zoom）用Ref
  const tableWrapperRef = useRef<HTMLDivElement | null>(null);
  const [tableAvailW, setTableAvailW] = useState(0);
  const prevZoomRef = useRef<number>(zoomLevel);
  const lastScrollPosRef = useRef<{ left: number; top: number }>({ left: 0, top: 0 });
  const isZoomingRef = useRef<boolean>(false);

  const selectionRangeRef = useRef<{
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
    minRow: number;
    maxRow: number;
    minCol: number;
    maxCol: number;
  } | null>(null);

  const copiedRangeRef = useRef<{
    minRow: number;
    maxRow: number;
    minCol: number;
    maxCol: number;
  } | null>(null);

  const isSelectingRef = useRef<boolean>(false);
  const isDraggingRef = useRef<boolean>(false);
  const selectionStartCoordRef = useRef<{ rowIndex: number; colIndex: number } | null>(null);

  const [copyToast, setCopyToast] = useState<string | null>(null);
  const copyToastTimerRef = useRef<any>(null);

  const employeeCodeOf = (staffId: number) => staff.find(st => st.id === staffId)?.employee_code;
  // 表の並べ方（期間の Excel でも、日ごとに同じ並べ方にする）
  const sortForTable = (list: Schedule[]): Schedule[] => {
    const sortedRaw = [...list].sort((a, b) => {
      if (sortColumn === 'default') {
        return compareSchedules(a, b);
      }
      let valA = '';
      let valB = '';
      if (sortColumn === 'unit_number') {
        valA = String(a.unit_number || '');
        valB = String(b.unit_number || '');
      } else if (sortColumn === 'property_name') {
        valA = String(a.property_name || '');
        valB = String(b.property_name || '');
      } else if (sortColumn === 'target_time') {
        valA = String(a.target_time || '');
        valB = String(b.target_time || '');
      } else if (sortColumn === 'staff_name') {
        valA = String(a.staff_name || '');
        valB = String(b.staff_name || '');
      }
      const cmp = valA.localeCompare(valB, 'ja', { numeric: true });
      return sortOrder === 'asc' ? cmp : -cmp;
    });
    // いつもの順のときは、担当者ごとに終わった予定を上へ・終わった時刻の早い順に（カード表示・動態マップと同じ）
    // 同じ担当者の予定は 1 か所にまとめる（コースが違う予定・LRT の行も。2026-12-18 上田さん「米田君がまとまっていない」）
    // 担当者どうしの順は、既定は社員番号の小さい順（東京も大阪も。2026-12-22 上田さん「並びって社員番号順だよね？」→「全員を社員番号順」）。
    // 切替ボタンでコース順（compareSchedules の順）にもできる。
    // 大きな並びはどちらも FTS → 未定 → 委託 → キャンセル（2026-12-22 上田さん。utils/finishedOrder.ts の divisionTier）
    return sortColumn === 'default'
      ? orderFinishedFirstByStaff(gatherByStaff(staffOrder === 'code' ? orderStaffByEmployeeCode(sortedRaw, employeeCodeOf) : orderByDivisionTier(sortedRaw)))
      : sortedRaw;
  };
  const sortedSchedules = sortForTable(cleansedSchedules);
  // カード・時間軸には、「AIに頼む」で作りかけの予定も混ぜて出す（並べ替えの保存には入れない）
  const cardSchedules = ghost && ghost.date === selectedDate ? [...sortedSchedules, ghost] : sortedSchedules;
  const reorderCards = onReorder && ((orders: { id: number | string; sort_order: number }[]) => onReorder(orders.filter(o => !isGhost(o))));

  // 期間の予定を日ごとに（表の絞り込みを効かせ、LRT は除く）。Excel の期間の窓と出力で使う
  const schedulesByDateIn = (days: string[]): Map<string, Schedule[]> => {
    const want = new Set(days);
    const map = new Map<string, Schedule[]>();
    for (const s of schedules) {
      if (!want.has(s.date) || isLrtSchedule(s) || !passesTableFilters(s)) continue;
      const list = map.get(s.date);
      if (list) list.push(s); else map.set(s.date, [s]);
    }
    return map;
  };
  // 選んでいる期間に出る行の数（窓を開いているときだけ数える）
  const excelRangeCount = excelRangeOpen
    ? [...schedulesByDateIn(datesBetween(excelFrom, excelTo)).values()].reduce((n, l) => n + l.length, 0)
    : 0;

  // 時間の置き方に使う位置・車の予約などは、カード表示と時間軸で 1 つを使い回す。
  // 切り替えのたびに読み直すと、読み終わったところでカードの位置が組み直されて最後に「カクッ」と跳ぶため
  const planCtx = useDayPlanContext(cardSchedules, staff, selectedDate, feEvents);
  // エリアの区役所・市役所あたりの位置（人の枠の「回るエリア」を拠点から近い順に並べる）
  const areaPos = useAreaPositions(sortedSchedules);
  // 完了・NG にした人（結果のボタンに時刻と一緒に出す）
  const resultAudits = useResultAudits(sortedSchedules);

  const handleSortToggle = (column: 'unit_number' | 'property_name' | 'target_time' | 'staff_name') => {
    clearSelectionOverlay();
    if (sortColumn === column) {
      if (sortOrder === 'asc') {
        setSortOrder('desc');
      } else {
        setSortColumn('default');
        setSortOrder('asc');
      }
    } else {
      setSortColumn(column);
      setSortOrder('asc');
    }
  };


  // 表の「結果」のボタン。押すと 完了・NG・キャンセル・未対応に戻す の選択肢を出す（ResultMenu）。
  // 完了・NG は完了の時刻（開始が空なら開始も）を記録し、キャンセル・未対応は時刻を消す（utils/result.ts の resultChange）
  const [resultMenu, setResultMenu] = useState<{ schedule: Schedule; at: { x: number; y: number } } | null>(null);
  // 「要入力」（障害で依頼番号が空）から開く、FC の依頼の候補（RefnoPicker）
  const [refnoPicker, setRefnoPicker] = useState<{ schedule: Schedule; rowIndex: number; at: { x: number; y: number } } | null>(null);
  // 結果を変える前に必ず確認のポップを出す（誤操作防止・2026-12-17 上田さん）
  const [confirm, confirmElement, ask] = useConfirm();

  // 予定完了確定（見ている日・今の拠点）。押す前に、まだ結果が無い予定・管理者未確認の数を見せて確かめる
  const [dayCloseBusy, setDayCloseBusy] = useState(false);
  const handleCloseDay = async () => {
    if (!onCloseDay || dayCloseBusy) return;
    // まだの件数は、上の「本日の残件数」と同じ数え方（委託を数えるかの切り替えも同じ）にする
    const notFinished = remainingCount;
    const notChecked = uncheckedDone.length + uncheckedNg.length;
    const notFixed = sentBackWaiting.filter(s => s.date === selectedDate).length;
    const ok = await confirm({
      title: `${Number(selectedDate.slice(5, 7))}月${Number(selectedDate.slice(8, 10))}日の予定を完了確定しますか？`,
      body: (
        <div className="day-close-confirm">
          <p>確定すると、この日の予定は誰も変更できなくなります（結果・時刻・内容の変更、管理者確認、追加・削除、FE画面の到着・作業完了、シートからの取り込み）。管理者も、直すときは確定を取り消してから直します。</p>
          {(notFinished > 0 || notChecked > 0 || notFixed > 0) && (
            <ul>
              {notFinished > 0 && <li>まだ終わっていない予定が <strong>{notFinished}</strong> 件あります（本日の残件数）。</li>}
              {notChecked > 0 && <li>管理者が未確認の予定が <strong>{notChecked}</strong> 件あります。</li>}
              {notFixed > 0 && <li>差し戻し中の予定が <strong>{notFixed}</strong> 件あります。確定すると、対応者は「直しました」を押せません。</li>}
            </ul>
          )}
        </div>
      ),
      confirmLabel: '完了確定する',
    });
    if (!ok) return;
    setDayCloseBusy(true);
    try { await onCloseDay(selectedDate); } finally { setDayCloseBusy(false); }
  };
  const handleReopenDay = async () => {
    if (!onReopenDay || dayCloseBusy) return;
    const ok = await confirm({
      title: '完了確定を取り消しますか？',
      body: <p>取り消すと、この日の予定をだれでも変更できるようになります。</p>,
      confirmLabel: '取り消す',
    });
    if (!ok) return;
    setDayCloseBusy(true);
    try { await onReopenDay(selectedDate); } finally { setDayCloseBusy(false); }
  };
  // ── セルの変更（貼り付け・セルの中での書き換え）と、戻す・進む（2026-12-18 上田さん） ──
  // 貼り付けはすぐには保存しない。まだ保存していない分（draft）として黄色の点線で出し、
  // そのセルを出るとき（ほかのセルや画面を押す・矢印キー・Enter）に確認のポップを出して「更新する」で保存する。Esc で取り消し。
  // セルの中での書き換え（ダブルクリック・F2）は、書き終えてセルを出るとき（Enter・Tab・外を押す）に確認のポップを出す。
  // 保存したセルの変更は履歴に積み、Ctrl+Z／Ctrl+Y（表の上のボタン）で戻す・進む。保存は今までどおり onSave
  // 完了確定した日は、管理者もセルを直せない（確定を取り消してから直す。2026-12-21 上田さん）
  const dayLocked = !!dayClose;
  const canEditCells = canManageSchedules(currentUserRole) && !dayLocked;
  const warnDayLocked = () => alert(DAY_CLOSED_MESSAGE_ADMIN);
  const [draft, setDraftState] = useState<CellChange[]>([]);
  const draftRef = useRef<CellChange[]>([]);
  const setDraft = (next: CellChange[]) => { draftRef.current = next; setDraftState(next); };
  const [cellHistory, setCellHistoryState] = useState<CellHistory>(emptyHistory);
  const cellHistoryRef = useRef<CellHistory>(emptyHistory());
  const setCellHistory = (h: CellHistory) => { cellHistoryRef.current = h; setCellHistoryState(h); };
  const committingRef = useRef(false);
  // 画面に出す行（まだ保存していない分を重ねる）。並び・行の番号は sortedSchedules と同じ
  const viewSchedules = draft.length ? sortedSchedules.map(s => applyDraft(s, draft)) : sortedSchedules;
  // 人ごとにまとめる表示は、表・いつもの順のときだけ（号機・物件名などで並べ替えると人がばらけるので、1 行ずつの表示に戻す）。
  // 対応者の列（9 列目）は隠し、左端に人の枠を出す。行・列の番号（選択・コピー・貼り付け）は変えない
  const blockMode = personBlockView && viewMode === 'table' && sortColumn === 'default';

  // 列の幅。広い画面では base のまま、狭い画面では横スクロールが出ないように細くする（utils/fitColumns.ts）。
  // 表示倍率（zoom）をかけた表の中では px が倍率ぶん大きくなるので、枠の幅を倍率で割った幅に収める（2px は枠線）
  const shownCols = (blockMode
    ? ['person', 'refno', 'type', 'box', 'unit', 'property', 'kind', 'work', 'time', 'area', 'co', 'result', 'memo']
    : ['division', 'refno', 'type', 'box', 'unit', 'property', 'kind', 'work', 'time', 'staff', 'area', 'move', 'co', 'result', 'memo']) as GridColKey[];
  const fitted = fitColumnWidths(shownCols.map(k => GRID_COLS[k]), tableAvailW > 0 ? tableAvailW / (zoomLevel / 100) - 2 : 0);
  const colW = (k: GridColKey): string => {
    const i = shownCols.indexOf(k);
    return `${i >= 0 ? fitted[i] : GRID_COLS[k].base}px`;
  };
  const blocks: PersonBlock[] = blockMode ? personBlocks(viewSchedules) : [];
  const blockAt = new Map(blocks.map(b => [b.start, b]));
  // 人の付いた全体事項（帰社後面談：浅沼 など）は、その人の枠のバーの下にも出す（上の帯には全部残す）
  const blockKeyOf = (b: PersonBlock): string | null =>
    b.kind === 'staff' && b.staffId !== null ? `id:${b.staffId}` : b.kind === 'name' && b.name ? `name:${b.name}` : null;
  const personNotices = noticesByPerson(
    dayNotices,
    new Set(blocks.map(blockKeyOf).filter((k): k is string => !!k)),
  );
  // 同じ人の枠が 2 つに分かれたときは、最初の枠にだけ出す
  const personNoticeBlock = new Map<string, number>();
  for (const b of blocks) {
    const k = blockKeyOf(b);
    if (k && personNotices.has(k) && !personNoticeBlock.has(k)) personNoticeBlock.set(k, b.start);
  }
  const blockEnds = new Set(blocks.map(b => b.start + b.size - 1));

  const flash = (msg: string) => {
    setCopyToast(msg);
    if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
    copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2500);
  };

  // 1 つのセルの値を、保存する形にそろえて payload に入れる（貼り付けとセルの中での書き換えで共通）。
  // 備考は、もとの備考の同行のつながり・シートに送らない印を残す（sched の備考から）
  // 時間に入らない文字（「9:15エントランス集合」の「エントランス集合」）は備考の頭へ移す（utils/targetTimeSplit.ts）。
  // 同じ行で備考も貼り付けたときは、その備考の頭に足す
  const putCellValue = (payload: Partial<Schedule>, field: keyof Schedule, raw: string, sched?: Schedule) => {
    let val = raw;
    if (field === 'notes') {
      val = keepNoteMarkers(val, sched?.notes);
      const rest = timeRestOf.get(payload);
      if (rest) val = prependTimeRest(rest, val);
    }
    if (field === 'target_time') {
      const { time, rest } = splitTargetTime(val);
      val = time;
      if (rest) {
        timeRestOf.set(payload, rest);
        payload.notes = prependTimeRest(rest, payload.notes !== undefined ? payload.notes : sched?.notes);
      }
    }
    if (field === 'time_limit') val = toHalfWidth(val);
    if (field === 'staff_name') {
      const matchedStaff = val ? findStaffByName(staff, val) : undefined;
      if (matchedStaff) {
        payload.staff_id = matchedStaff.id;
        val = matchedStaff.name;
      } else if (!val.trim()) {
        payload.staff_id = null as unknown as number;
      } else {
        val = tidyConsignName(val); // 「sok大阪」→「ALSOK大阪」
      }
    }
    (payload as Record<string, unknown>)[field] = val;
  };

  // 予定 1 件の変更にする。依頼番号を入れたときは FC の自動補完も一緒に（今までの貼り付けと同じ）
  const changeFor = async (sched: Schedule, payload: Partial<Schedule>): Promise<CellChange> => {
    if (payload.request_number) {
      const patch = await buildFcAutofillPatch(payload.request_number, { ...sched, ...payload });
      if (patch) Object.assign(payload, patch);
    }
    const after = { ...payload };
    delete after.id;
    return { id: sched.id as number, name: sched.property_name || '（物件名なし）', before: beforeOf(sched, after), after };
  };

  // 保存する（side: after＝変えたあとの値、before＝戻す）。保存できた分を返す
  const saveChanges = async (changes: CellChange[], side: 'before' | 'after'): Promise<CellChange[]> => {
    const saved: CellChange[] = [];
    const failed: string[] = [];
    for (const c of changes) {
      try {
        await onSave({ id: c.id, ...(side === 'after' ? c.after : c.before) });
        saved.push(c);
      } catch (err) {
        console.error('Failed to save cell change in GridView:', err);
        failed.push(c.name);
      }
    }
    if (failed.length) alert(`保存できなかった予定があります：${failed.join('、')}`);
    return saved;
  };

  const countCells = (changes: CellChange[]) => changes.reduce((n, c) => n + cellDiffs(c.before, c.after).length, 0);

  // 確認のポップの本文：物件名・列・前 → 後（多いときは 8 か所まで。月間予定表と共通の部品）
  const diffBody = (changes: CellChange[]) => <CellDiffList changes={changes} />;

  // まだ保存していない分を確かめて保存する。extra はセルの中で書き換えた分（今の draft に重ねる）
  const commitDraft = async (extra: CellChange[] = [], kind = '貼り付け') => {
    if (committingRef.current) return;
    const label = draftRef.current.length > 0 && extra.length > 0 ? '貼り付け・書き換え' : kind;
    const merged = extra.length ? mergeDraft(draftRef.current, extra) : draftRef.current;
    const changes = effectiveChanges(merged);
    if (changes.length === 0) {
      if (draftRef.current.length) setDraft([]);
      return;
    }
    setDraft(merged);
    committingRef.current = true;
    try {
      const cells = countCells(changes);
      const ok = await confirm({
        title: `${cells} か所のセルを更新しますか？`,
        body: diffBody(changes),
        confirmLabel: '更新する',
        cancelLabel: `${label}を取り消す`,
        dismissOnBackdrop: false,
        wide: true,
      });
      if (!ok) {
        flash(`${label}を取り消しました`);
        return;
      }
      const saved = await saveChanges(changes, 'after');
      if (saved.length) setCellHistory(pushHistory(cellHistoryRef.current, { label, changes: saved }));
      if (saved.length === changes.length) flash(`更新しました（${label}・${cells} か所）。Ctrl+Z で戻せます`);
    } finally {
      setDraft([]);
      committingRef.current = false;
    }
  };

  // 候補から選んだ依頼番号を入れる。選ぶこと自体が確かめになるので、確認のポップは出さない（Ctrl+Z で戻せる）
  const pickRequestNumber = async (sched: Schedule, refno: string) => {
    const change = await changeFor(sched, { request_number: refno });
    const saved = await saveChanges([change], 'after');
    if (saved.length) {
      setCellHistory(pushHistory(cellHistoryRef.current, { label: '依頼番号の選択', changes: saved }));
      flash(`依頼番号 ${refno} を入れました。Ctrl+Z で戻せます`);
    }
  };

  // 対応者を依頼書の業者に直す（「依頼書: 縄手産業」を押したとき）。何が変わるかを確認のポップで見せてから
  const applyVendor = async (sched: Schedule, vendor: string) => {
    if (dayLocked && canManageSchedules(currentUserRole)) { warnDayLocked(); return; }
    if (!canEditCells) return;
    const after: Partial<Schedule> = { staff_name: vendor, division: '委託' };
    await commitDraft([{ id: sched.id as number, name: sched.property_name || '（物件名なし）', before: beforeOf(sched, after), after }], '対応者の書き換え');
  };

  const discardDraft = () => {
    if (!draftRef.current.length) return;
    setDraft([]);
    flash('貼り付けを取り消しました');
  };

  // 戻す・進む。その後ほかで変わっていたら、上書きしてよいか確かめる
  const runHistory = async (dir: 'undo' | 'redo') => {
    if (!canEditCells || committingRef.current) return;
    // 貼り付けたばかり（まだ保存していない）なら、Ctrl+Z はその貼り付けの取り消し
    if (dir === 'undo' && draftRef.current.length) {
      discardDraft();
      return;
    }
    const step = dir === 'undo' ? undoStep(cellHistoryRef.current) : redoStep(cellHistoryRef.current);
    if (!step) {
      flash(dir === 'undo' ? '戻せる変更はありません' : 'やり直せる変更はありません');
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
      const saved = await saveChanges(step.entry.changes, dir === 'undo' ? 'before' : 'after');
      if (saved.length === step.entry.changes.length) {
        setCellHistory(step.history);
        flash(`${dir === 'undo' ? '元に戻しました' : 'やり直しました'}（${step.entry.label}・${countCells(step.entry.changes)} か所）`);
      }
    } finally {
      committingRef.current = false;
    }
  };

  // セルの中での書き換え（ダブルクリック・F2・Enter）。文字の列だけ。区分・種別・結果は今までどおり
  type InlineEdit = {
    id: number; col: number; field: keyof Schedule; value: string; original: string;
    left: number; top: number; width: number; height: number;
    /** 人の枠の名前をまとめて直すときの、直す予定の番号（id はその先頭） */
    ids?: number[];
  };
  const [inlineEdit, setInlineEditState] = useState<InlineEdit | null>(null);
  const inlineEditRef = useRef<InlineEdit | null>(null);
  const setInlineEdit = (v: InlineEdit | null) => { inlineEditRef.current = v; setInlineEditState(v); };
  const inlineDoneRef = useRef(false);

  // 書き換えを始めたら true（行のダブルクリックで編集画面を開かないように）
  const startInlineEdit = (rowIndex: number, col: number): boolean => {
    // 完了確定した日に管理者が書き換えようとしたら知らせる（true を返して、編集画面も開かない）
    if (dayLocked && canManageSchedules(currentUserRole) && viewMode === 'table') {
      const f = GRID_COLUMNS[col];
      if (f && isInlineEditableField(f)) { warnDayLocked(); return true; }
    }
    if (!canEditCells || viewMode !== 'table' || committingRef.current) return false;
    const field = GRID_COLUMNS[col];
    if (!field || !isInlineEditableField(field)) return false;
    const raw = sortedSchedules[rowIndex];
    if (!raw || typeof raw.id !== 'number' || isLrtSchedule(raw)) return false;
    if (activeLocks[raw.id]) {
      alert(`現在、${activeLocks[raw.id].userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
      return true;
    }
    const td = document.getElementById(`grid-cell-${rowIndex}-${col}`);
    const container = tableContainerRef.current;
    if (!td || !container) return false;
    const cr = container.getBoundingClientRect();
    const r = td.getBoundingClientRect();
    const scale = zoomLevel !== 100 ? zoomLevel / 100 : 1;
    const shown = applyDraft(raw, draftRef.current) as unknown as Record<string, unknown>;
    const value = editableText(field, shown[field]);
    inlineDoneRef.current = false;
    setInlineEdit({
      id: raw.id, col, field, value, original: value,
      left: (r.left - cr.left) / scale, top: (r.top - cr.top) / scale, width: r.width / scale, height: r.height / scale,
    });
    return true;
  };

  // 人の枠の名前（名簿に無い「ALSOK大阪」など）を押したとき: その枠に出ている予定の対応者をまとめて書き換える
  // （2026-12-29 上田さん「ALSOｋ大阪とALSOK大阪がある、対応者側で変えたいな、4つ変えるの面倒」）。
  // 確認のポップ・Ctrl+Z はセルの書き換えと同じ
  const startBlockRename = (b: PersonBlock, anchor: HTMLElement) => {
    if (committingRef.current) return;
    const targets = blockRenameTargets(viewSchedules, b);
    const td = anchor.closest('td');
    const container = tableContainerRef.current;
    if (!targets.length || !td || !container) return;
    const locked = targets.find(s => activeLocks[s.id]);
    if (locked) {
      alert(`現在、${activeLocks[locked.id].userName} さんが「${locked.property_name || '（物件名なし）'}」を編集中です。\n同時に変更することはできません。`);
      return;
    }
    const cr = container.getBoundingClientRect();
    const r = td.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const scale = zoomLevel !== 100 ? zoomLevel / 100 : 1;
    inlineDoneRef.current = false;
    setInlineEdit({
      id: targets[0].id, ids: targets.map(s => s.id), col: -1, field: 'staff_name',
      // 「SOK大阪」「ALSOk大阪」は、はじめから「ALSOK大阪」に直した形で出す（そのまま Enter で直せる）
      value: tidyConsignName(b.name), original: b.name,
      left: (r.left - cr.left) / scale, top: (a.top - cr.top) / scale - 6, width: r.width / scale, height: 34,
    });
  };

  // 書き換えを終える。save なら、変わっていれば確認のポップを出す
  const finishInlineEdit = async (save: boolean) => {
    const ed = inlineEditRef.current;
    if (!ed || inlineDoneRef.current) return;
    inlineDoneRef.current = true;
    setInlineEdit(null);
    if (!save || ed.value === ed.original) return;
    if (ed.ids) {
      const name = ed.value.replace(/\s+/g, ' ').trim();
      if (!name) {
        flash('対応者の名前が空なので、変えていません');
        return;
      }
      const changes: CellChange[] = [];
      for (const id of ed.ids) {
        const s = sortedSchedules.find(x => x.id === id) ?? schedules.find(x => x.id === id);
        if (!s) continue;
        const payload: Partial<Schedule> = {};
        putCellValue(payload, 'staff_name', name, s);
        changes.push(await changeFor(s, payload));
      }
      await commitDraft(changes, '対応者の書き換え');
      return;
    }
    const raw = sortedSchedules.find(s => s.id === ed.id) ?? schedules.find(s => s.id === ed.id);
    if (!raw) return;
    const payload: Partial<Schedule> = {};
    putCellValue(payload, ed.field, ed.value, raw);
    const change = await changeFor(raw, payload);
    await commitDraft([change], 'セルの書き換え');
  };

  // まだ保存していない分があるとき、そのセルの外を押したら確かめる（確認のポップ・書き換え中の欄の中は除く）
  useEffect(() => {
    if (draft.length === 0) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest('.cd-backdrop') || t.closest('.cell-inline-editor')) return;
      const td = t.closest('td[id^="grid-cell-"]');
      const m = td?.id.match(/^grid-cell-(\d+)-(\d+)$/);
      if (m) {
        const sched = sortedSchedules[Number(m[1])];
        if (sched && draftHas(draftRef.current, sched.id, GRID_COLUMNS[Number(m[2])])) return;
      }
      void commitDraft();
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  });
  // 人の列・行から、その人（と時刻）を入れた新規予定を開く
  const addForStaff = (staffName: string, targetTime?: string) => {
    onOpenAddModal(selectedDate, { staffName, targetTime });
  };

  // 全体事項の札を押すと、その予定の画面を開いて直せる（2026-12-21 上田さん「表から直せるように」）。
  // シートから来た分も、取り込みは 3 者比較なので、シートの同じ項目が変わらない限りアプリで直した値が残る
  const canOpenNotice = canManageSchedules(currentUserRole) || currentUserRole === 'viewer';
  const noticeOpenProps = (s: Schedule | undefined, label: string) => !s || !canOpenNotice ? {} : {
    role: 'button' as const,
    tabIndex: 0,
    'aria-label': `${label}を開いて直す`,
    'data-open': '',
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); onOpenEditModal(s); },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenEditModal(s); }
    },
  };

  // 人ごとにまとめる表示の、左端の人の枠（顔写真と名前・進み具合のバー・残りの件数・予定の追加）
  const renderPersonBlockCell = (b: PersonBlock) => {
    const member = b.staffId !== null ? staff.find(st => st.id === b.staffId) : undefined;
    const name = member?.name || b.name;
    const short = name ? getShortName(name) : '';
    const left = b.total - b.done;
    // 動態マップと同じ、予定 1 件 = 1 枠のバー（キャンセルを除く。完了・NG は済み、ほかは移動中・作業中・未着手）
    const segments = progressSegments(
      viewSchedules.slice(b.start, b.start + b.size)
        .filter(s => s.status !== 'cancelled' && (s.result || '').trim() !== 'キャンセル')
        .map(s => {
          const st = stageOf(s, feEvents);
          return { stage: isFinishedSchedule(s) ? 'done' as const : st === 'done' ? 'todo' as const : st, label: s.property_name || s.work_type || '予定' };
        }),
    );
    const canRename = canEditCells && b.kind === 'name';
    const canAdd = canManageSchedules(currentUserRole) && (b.kind === 'staff' || b.kind === 'name') && !!name;
    // 移動の列は隠し、その人の移動方法（車の番号・電車など）を重ねずにバッジで出す（2026-12-21 上田さん「移動の列なくして、対応者のバー下にバッジで移動方法置けばよいのでは」）
    const transports = new Map<string, React.ReactNode>();
    // 回るエリア（同じものは 1 つ）。移動のバッジの下に出す（2026-12-21 上田さん「移動の下に回るエリアを表示とかすると、どこいくかわかりやすいかも」）
    // 並びは拠点（東は本社・西は大阪支店）から近い順（utils/areaOrder.ts）
    const placeItems = new Map<string, { key: string; node: React.ReactNode; prefLabel: string; areaLabel: string; dist: number | null }>();
    const blockBranch = member ? resolveStaffBranch(member) : (viewSchedules[b.start]?.branch === 'osaka' ? 'osaka' : 'tokyo');
    const basePos = planCtx.branchPos?.(blockBranch === 'osaka' ? 'osaka' : 'honsha') ?? null;
    // 区分（FTS・委託）。区分の列は隠し、人の名前の右に出す（2026-12-21 上田さん「まとめて表示の時って、区分も要らなくない？（人の右に出しておけば？）」）
    const divisions = [...new Set(viewSchedules.slice(b.start, b.start + b.size).map(s => (s.division || '').trim()).filter(Boolean))];
    // 委託の枠は 2 段（名前／区分・バー・残り）に詰めて、行を高くしない。1 件だけなら、同じ行のエリアの列と同じになるエリアの札も出さない
    // （2026-12-23 上田さん「委託に行を広く使わせたくないなあ」）
    const isCompact = (b.kind === 'staff' || b.kind === 'name') && divisions.length === 1 && divisions[0] === '委託' && b.total > 0;
    if (b.kind !== 'cancel') {
      for (const s of viewSchedules.slice(b.start, b.start + b.size)) {
        if (s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル') continue;
        const t = transportBadgeOf(s);
        if (t && !transports.has(t.key)) transports.set(t.key, t.node);
        // 札は画面に出る「県＋エリア」でまとめる（県別が空・「23」・読めない値でも、同じ港区なら 1 つ）
        const tone = placeOf(s);
        if (!tone) continue;
        const pk = `${tone.prefLabel}|${tone.areaLabel}`;
        const at = areaPos[areaKeyOf(s)] ?? null;
        const dist = basePos && at ? distanceM(basePos, at) : null;
        const known = placeItems.get(pk);
        if (known) {
          if (dist !== null && (known.dist === null || dist < known.dist)) known.dist = dist;
          continue;
        }
        const chip = placeChipOf(s);
        if (chip) placeItems.set(pk, { key: pk, node: chip, prefLabel: tone.prefLabel, areaLabel: tone.areaLabel, dist });
      }
    }
    // 移動は区分の札の横に出す。委託の枠は 2 段に詰めているので、今までどおり下に出す
    const transportNodes = [...transports.entries()].map(([k, node]) => <React.Fragment key={k}>{node}</React.Fragment>);
    // 担当なしの枠に、FTS で 10 分以上決まっていない予定の件数といちばん長い時間を出す
    const overdue = b.kind === 'none'
      ? viewSchedules.slice(b.start, b.start + b.size).map(s => unassignedMinutes(s, nowMs, today)).filter((m): m is number => m !== null)
      : [];
    const noticeKey = blockKeyOf(b);
    const notices: PersonNotice[] = noticeKey && personNoticeBlock.get(noticeKey) === b.start ? personNotices.get(noticeKey) ?? [] : [];
    return (
      <td rowSpan={b.size} className={`person-block-cell is-${b.kind}${isCompact ? ' is-compact' : ''}`}>
        <div className="person-block-inner">
          <PersonBlockHead
            member={member}
            name={name}
            kind={b.kind}
            divisions={isCompact ? [] : divisions}
            transports={isCompact ? [] : transportNodes}
            // 名前は姓名で出す（2026-12-22 上田さん「大阪のほうが名前出ていない（名字だけ）」→「全員姓名で出す」）。頭文字の丸は名字の 1 文字目
            full
            onAdd={canAdd ? () => addForStaff(name) : undefined}
            onRename={canRename ? el => startBlockRename(b, el) : undefined}
            wrapName={(node, m, n) => <PersonHover {...personHoverProps(m, n)} closeOnPress={canRename}>{node}</PersonHover>}
          />
          {b.kind !== 'cancel' && b.total > 0 && (
            <div className="person-block-progress">
              {isCompact && <DivisionChip division="委託" />}
              <SegmentProgressBar segments={segments} done={b.done} />
              <span className={`person-block-left${left === 0 ? ' is-done' : ''}`} title={`${b.total} 件中 ${b.done} 件が終わった（完了・NG）`}>
                {left === 0 ? '終了' : <>残り<b className="person-block-num">{left}</b></>}
              </span>
            </div>
          )}
          {b.kind === 'cancel' && <span className="person-block-sub"><span className="person-block-num">{b.size}</span>件</span>}
          {isCompact && transportNodes.length > 0 && (
            <div className="person-block-transport" aria-label="移動">
              {transportNodes}
            </div>
          )}
          {placeItems.size > 0 && (
            <div className="person-block-places" aria-label="回るエリア">
              {orderPlaces([...placeItems.values()], blockBranch).map(p => <React.Fragment key={p.key}>{p.node}</React.Fragment>)}
            </div>
          )}
          {overdue.length > 0 && (
            <span
              className="unassigned-alert is-block"
              title={`FTS の予定 ${overdue.length} 件が、担当が決まらないまま ${UNASSIGNED_ALERT_MINUTES} 分以上たっています（長いもので ${formatElapsed(Math.max(...overdue))}）`}
            >
              <AlertTriangle size={12} aria-hidden />
              <span className="unassigned-alert-time">{overdue.length}件</span>
              <span className="unassigned-alert-time">{formatElapsed(Math.max(...overdue))}</span>
            </span>
          )}
          {notices.length > 0 && (
            <ul className="person-block-notices" aria-label={`${short} さんの全体事項`}>
              {notices.map(n => (
                <li key={n.key} className="person-block-notice" title={`全体事項：${n.title}${n.extra}${canOpenNotice ? '（押すと開いて直せます）' : ''}`} {...noticeOpenProps(n.schedule, `${n.title}${n.extra}`)}>
                  <Megaphone size={12} className="person-block-notice-icon" aria-hidden />
                  <span className="person-block-notice-text">{n.title}{n.extra}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </td>
    );
  };

  const handleResultChoice = async (schedule: Schedule, choice: ResultChoice, notes?: string) => {
    const c = resultChange(schedule, choice, nowHmJst());
    try {
      if (onUpdateResult) {
        await onUpdateResult(schedule.id, c.result, c.startedAt, c.completedAt, undefined, c.status, notes);
      } else {
        await onSave({
          id: schedule.id, result: c.result, started_at: c.startedAt, completed_at: c.completedAt,
          ...(c.status ? { status: c.status } : {}),
          ...(notes !== undefined ? { notes } : {}),
        });
      }
    } catch (error) {
      console.error('Failed to quick update status:', error);
      throw error;
    }
  };

  // Googleスプレッドシート完全同等: 青枠オーバーレイを 0.001ms で対象範囲にワープ
  const updateSelectionOverlayDom = (
    startRow: number,
    startCol: number,
    endRow: number,
    endCol: number
  ) => {
    if (!tableContainerRef.current || !selectionOverlayRef.current) return;
    const container = tableContainerRef.current;
    const overlay = selectionOverlayRef.current;

    const minRow = Math.min(startRow, endRow);
    const maxRow = Math.max(startRow, endRow);
    const minCol = Math.min(startCol, endCol);
    const maxCol = Math.max(startCol, endCol);

    const startTd = document.getElementById(`grid-cell-${minRow}-${minCol}`);
    const endTd = document.getElementById(`grid-cell-${maxRow}-${maxCol}`);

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

    const isMultiCell = minRow !== maxRow || minCol !== maxCol;
    if (isMultiCell) {
      overlay.classList.add('is-multi-cell');
    } else {
      overlay.classList.remove('is-multi-cell');
    }

    selectionRangeRef.current = {
      startRow,
      startCol,
      endRow,
      endCol,
      minRow,
      maxRow,
      minCol,
      maxCol,
    };
  };

  const updateCopyOverlayDom = () => {
    if (!tableContainerRef.current || !copyOverlayRef.current) return;
    const container = tableContainerRef.current;
    const overlay = copyOverlayRef.current;

    if (!copiedRangeRef.current) {
      overlay.style.display = 'none';
      return;
    }

    const { minRow, maxRow, minCol, maxCol } = copiedRangeRef.current;
    const startTd = document.getElementById(`grid-cell-${minRow}-${minCol}`);
    const endTd = document.getElementById(`grid-cell-${maxRow}-${maxCol}`);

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

  const clearSelectionOverlay = () => {
    if (selectionOverlayRef.current) {
      selectionOverlayRef.current.style.display = 'none';
    }
    selectionRangeRef.current = null;
  };

  // 選択の枠とコピーの点線は「何行目か」で覚えている。拠点・日付・絞り込み・並べ替えで
  // 表に並ぶ行が入れ替わったら、別の予定を囲んでしまうので両方とも消す（2026-12-18 上田さん）。
  // 同じ行のまま読み直しただけ（数秒ごとの再取得など）なら消さない。
  // コピーした中身はクリップボードに残るので、別の拠点で貼り付けることはできる。
  const rowIdsKey = sortedSchedules.map(s => s.id).join('|');
  const prevRowIdsKeyRef = useRef(rowIdsKey);
  useEffect(() => {
    if (prevRowIdsKeyRef.current === rowIdsKey) return;
    prevRowIdsKeyRef.current = rowIdsKey;
    copiedRangeRef.current = null;
    if (copyOverlayRef.current) copyOverlayRef.current.style.display = 'none';
    clearSelectionOverlay();
    selectionStartCoordRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowIdsKey]);

  /** 号機・物件名のコピーのボタンを押したあと。前に Ctrl+C した範囲の点線は消し、貼り戻すときは 1 マスとして扱う */
  const handleCopyDone = (text: string, ok: boolean) => {
    if (ok) {
      lastSingleCopyRef.current = text;
      copiedRangeRef.current = null;
      if (copyOverlayRef.current) copyOverlayRef.current.style.display = 'none';
    }
    setCopyToast(copyDoneMessage(text, ok));
    if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
    copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2500);
  };

  // 通知から来たとき: その予定の行の「結果」のセルに選択の枠を合わせ、画面の中ほどまで動かす。
  // 絞り込み（担当者・状況・区分・未確認・自分の予定だけ）で隠れていたら、1 回だけ絞り込みを外してから探す。
  // 上の「行が入れ替わったら枠を消す」のあとに置く（日付が変わって行が入れ替わった回でも、枠が残るように）
  const handledFocusSeqRef = useRef<number | null>(null);
  const focusFilterResetSeqRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusRequest || viewMode !== 'table') return;
    if (handledFocusSeqRef.current === focusRequest.seq) return;
    const rowIndex = sortedSchedules.findIndex(s => Number(s.id) === focusRequest.id);
    if (rowIndex < 0) {
      const target = schedules.find(s => Number(s.id) === focusRequest.id);
      // まだ日付が変わっていない（読み込み待ち）なら次の描画で探す
      if (!target || target.date !== selectedDate) return;
      if (focusFilterResetSeqRef.current !== focusRequest.seq) {
        focusFilterResetSeqRef.current = focusRequest.seq;
        setFilterStaff('all');
        setFilterStatus('all');
        setFilterDivision('all');
        setUncheckedFilter('');
        setMyScheduleOnly(false);
      }
      return;
    }
    handledFocusSeqRef.current = focusRequest.seq;
    const col = GRID_COLUMNS.indexOf('result');
    selectionStartCoordRef.current = { rowIndex, colIndex: col };
    updateSelectionOverlayDom(rowIndex, col, rowIndex, col);
    const cell = document.getElementById(`grid-cell-${rowIndex}-${col}`);
    cell?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    // 行を少しのあいだ光らせる（描き直しを起こさないよう、クラスを直接付け外しする）
    const row = cell?.closest('tr');
    row?.classList.add('focus-flash');
    window.setTimeout(() => row?.classList.remove('focus-flash'), 2400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.seq, rowIdsKey, viewMode, selectedDate]);

  // 表の枠の幅（列幅を画面に収めるのに使う）
  useEffect(() => {
    const el = tableWrapperRef.current;
    if (!el) return;
    const measure = () => setTableAvailW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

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
  }, [viewMode]);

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
      if (selectionRangeRef.current) {
        const sel = selectionRangeRef.current;
        updateSelectionOverlayDom(sel.startRow, sel.startCol, sel.endRow, sel.endCol);
      }
      if (copiedRangeRef.current) {
        updateCopyOverlayDom();
      }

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
  // まだ保存していない（貼り付けた・書き換えた）セルは黄色の点線
  const getCellClassName = (rowIndex: number, colIndex: number, extraClass: string = '') => {
    const s = draft.length ? sortedSchedules[rowIndex] : undefined;
    return s && draftHas(draft, s.id, GRID_COLUMNS[colIndex]) ? `${extraClass} cell-draft`.trim() : extraClass;
  };
  const isBottomRightSelectedCell = (_rowIndex: number, _colIndex: number) => false;

  const handleCellMouseDown = (e: React.MouseEvent, rowIndex: number, colIndex: number) => {
    if (e.button !== 0) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || (e.target as HTMLElement).closest('button')) {
      return;
    }
    e.stopPropagation(); // 行選択（サイドバー表示）への伝播を防止

    // ★Shift + クリック時: 矩形範囲選択（Googleスプレッドシート互換）
    if (e.shiftKey) {
      const activeStart = selectionStartCoordRef.current || (selectionRangeRef.current ? {
        rowIndex: selectionRangeRef.current.startRow,
        colIndex: selectionRangeRef.current.startCol
      } : null);

      if (activeStart) {
        updateSelectionOverlayDom(
          activeStart.rowIndex,
          activeStart.colIndex,
          rowIndex,
          colIndex
        );
        return;
      }
    }

    isSelectingRef.current = true;
    isDraggingRef.current = false;
    selectionStartCoordRef.current = { rowIndex, colIndex };

    // ★遅延0ms・React再レンダリング0回でオーバーレイを瞬間移動！
    updateSelectionOverlayDom(rowIndex, colIndex, rowIndex, colIndex);
  };

  // ドラッグ中はReactの再レンダリングを完全バイパスし、直接オーバーレイを更新！
  const handleCellMouseEnter = (rowIndex: number, colIndex: number) => {
    if (!isSelectingRef.current || !selectionStartCoordRef.current) return;
    
    // 起点セルと同一セルの場合はスキップ（クリック時のわずかなマウスブレによる誤ドラッグを完全防止）
    if (selectionStartCoordRef.current.rowIndex === rowIndex && selectionStartCoordRef.current.colIndex === colIndex) {
      return;
    }

    // 起点と異なるセルに入った時のみドラッグ確定
    isDraggingRef.current = true;
    updateSelectionOverlayDom(
      selectionStartCoordRef.current.rowIndex,
      selectionStartCoordRef.current.colIndex,
      rowIndex,
      colIndex
    );
  };

  // 人ごとにまとめる表示に切り替えると列の位置が変わるので、選択・コピーの枠を描き直す
  useLayoutEffect(() => {
    if (selectionRangeRef.current) {
      const { startRow, startCol, endRow, endCol } = selectionRangeRef.current;
      updateSelectionOverlayDom(startRow, startCol, endRow, endCol);
    }
    if (copiedRangeRef.current) updateCopyOverlayDom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockMode]);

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
      if (selectionRangeRef.current) {
        const { startRow, startCol, endRow, endCol } = selectionRangeRef.current;
        updateSelectionOverlayDom(startRow, startCol, endRow, endCol);
      }
      if (copiedRangeRef.current) {
        updateCopyOverlayDom();
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [zoomLevel]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      // 確認のポップ・予定の編集画面が開いているときは、表のキー操作をしない
      if (document.querySelector('.cd-backdrop, .schedule-sidebar-overlay, .modal-overlay')) return;

      if (viewMode === 'table' && canEditCells) {
        const mod = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        // 戻す（Ctrl+Z）・やり直す（Ctrl+Y / Ctrl+Shift+Z）
        if (mod && !e.altKey && k === 'z' && !e.shiftKey) { e.preventDefault(); void runHistory('undo'); return; }
        if (mod && !e.altKey && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); void runHistory('redo'); return; }
        // 貼り付けてまだ保存していない分: Esc で取り消し、Enter で確かめて保存
        if (draftRef.current.length && e.key === 'Escape') { e.preventDefault(); discardDraft(); return; }
        if (draftRef.current.length && e.key === 'Enter') { e.preventDefault(); void commitDraft(); return; }
        // F2・Enter で、選んでいる 1 マスをセルの中で書き換える
        const sel = selectionRangeRef.current;
        if ((e.key === 'F2' || e.key === 'Enter') && sel && sel.minRow === sel.maxRow && sel.minCol === sel.maxCol) {
          if (startInlineEdit(sel.minRow, sel.minCol)) { e.preventDefault(); return; }
        }
      }

      // 矢印キー移動（0.001ms・React再レンダリング0回）
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (!selectionRangeRef.current) {
          if (sortedSchedules.length > 0) {
            updateSelectionOverlayDom(0, 0, 0, 0);
            const cellElem = document.getElementById('grid-cell-0-0');
            if (cellElem) {
              cellElem.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
            }
          }
          return;
        }
        e.preventDefault();
        let nextRow = selectionRangeRef.current.startRow;
        let nextCol = selectionRangeRef.current.startCol;

        if (e.key === 'ArrowUp') nextRow = Math.max(0, nextRow - 1);
        if (e.key === 'ArrowDown') nextRow = Math.min(sortedSchedules.length - 1, nextRow + 1);
        if (e.key === 'ArrowLeft') nextCol = Math.max(0, nextCol - 1);
        if (e.key === 'ArrowRight') nextCol = Math.min(GRID_COLUMNS.length - 1, nextCol + 1);
        // 人ごとにまとめる表示では、区分（0 列目）・対応者（9 列目）・移動（11 列目）の列は隠れているので飛ばす
        if (blockMode && BLOCK_HIDDEN_COLS.has(nextCol)) {
          const step = e.key === 'ArrowLeft' ? -1 : 1;
          let c = nextCol;
          while (BLOCK_HIDDEN_COLS.has(c) && c + step >= 0 && c + step < GRID_COLUMNS.length) c += step;
          nextCol = BLOCK_HIDDEN_COLS.has(c) ? selectionRangeRef.current.startCol : c;
        }

        // 貼り付けてまだ保存していないセルから出るときは確かめる
        if (draftRef.current.length) {
          const nextSched = sortedSchedules[nextRow];
          if (!nextSched || !draftHas(draftRef.current, nextSched.id, GRID_COLUMNS[nextCol])) void commitDraft();
        }

        updateSelectionOverlayDom(nextRow, nextCol, nextRow, nextCol);

        const cellElem = document.getElementById(`grid-cell-${nextRow}-${nextCol}`);
        if (cellElem) {
          cellElem.scrollIntoView({
            behavior: 'auto',
            block: 'nearest',
            inline: 'nearest'
          });
        }
        return;
      }

      // スプレッドシート完全準拠: Escapeキーでコピー破線マーキー枠を解除
      if (e.key === 'Escape') {
        if (copiedRangeRef.current) {
          copiedRangeRef.current = null;
          if (copyOverlayRef.current) {
            copyOverlayRef.current.style.display = 'none';
          }
          e.preventDefault();
          return;
        }
      }

      // Ctrl + C (コピー)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (selectionRangeRef.current) {
          const { minRow, maxRow, minCol, maxCol } = selectionRangeRef.current;

          const values: unknown[][] = [];
          for (let r = minRow; r <= maxRow; r++) {
            const sched = sortedSchedules[r];
            const rowValues: unknown[] = [];
            for (let c = minCol; c <= maxCol; c++) {
              const field = GRID_COLUMNS[c];
              rowValues.push(!sched ? '' : field === 'type' || field === 'box' ? typeBoxForExport(sched, currentTypeBoxOf(sched))[field] : sched[field]);
            }
            values.push(rowValues);
          }
          // 1 マスだけならメールや Teams にそのまま貼れるように中身をそのまま、2 マス以上は TSV
          const clipboardText = toClipboardText(values);
          const isSingleCell = minRow === maxRow && minCol === maxCol;
          lastSingleCopyRef.current = isSingleCell ? clipboardText : null;

          navigator.clipboard.writeText(clipboardText).catch(err => {
            console.error('Failed to copy to clipboard:', err);
          });

          copiedRangeRef.current = { minRow, maxRow, minCol, maxCol };
          updateCopyOverlayDom();

          const rCount = maxRow - minRow + 1;
          const cCount = maxCol - minCol + 1;
          const countDesc = (rCount > 1 || cCount > 1) ? ` (${rCount}行×${cCount}列)` : '';
          setCopyToast(`📋 クリップボードにコピーしました${countDesc}`);
          if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
          copyToastTimerRef.current = setTimeout(() => setCopyToast(null), 2000);
          e.preventDefault();
          return;
        }
      }
    };

    const handlePaste = async (e: ClipboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const text = e.clipboardData?.getData('text/plain');
      if (!text || text.trim() === '' || !selectionRangeRef.current) return;
      if (dayLocked && canManageSchedules(currentUserRole) && viewMode === 'table') {
        e.preventDefault();
        warnDayLocked();
        return;
      }
      if (!canEditCells || viewMode !== 'table') return;

      e.preventDefault();
      // この表で 1 マスだけコピーした文字なら、改行があっても 1 マスとして貼る
      let parsedRows = parsePastedText(text, lastSingleCopyRef.current);

      // ★縦並びデータのスマート救済（横展開ガード）:
      if (parsedRows.length >= 10 && parsedRows.length <= 20 && parsedRows.every(r => r.length === 1)) {
        const horizontalCols = parsedRows.map(r => r[0]);
        parsedRows = [horizontalCols];
      }

      const isFullRowPaste = Math.max(...parsedRows.map(r => r.length)) >= 10;
      const startRow = selectionRangeRef.current.minRow;
      const startCol = isFullRowPaste ? 0 : selectionRangeRef.current.minCol;

      // すぐには保存しない。まだ保存していない分（黄色の点線）にして、セルを出るときに確かめる
      const added: CellChange[] = [];
      for (let rOffset = 0; rOffset < parsedRows.length; rOffset++) {
        const targetRow = startRow + rOffset;
        if (targetRow >= sortedSchedules.length) break;
        const targetSched = sortedSchedules[targetRow];
        if (!targetSched || typeof targetSched.id !== 'number' || isLrtSchedule(targetSched)) continue;

        const cols = parsedRows[rOffset];
        const updatePayload: Partial<Schedule> = {};

        for (let cOffset = 0; cOffset < cols.length; cOffset++) {
          const targetCol = startCol + cOffset;
          if (targetCol >= GRID_COLUMNS.length) break;
          putCellValue(updatePayload, GRID_COLUMNS[targetCol], cols[cOffset], targetSched);
        }
        // ミス防止: 依頼番号入力時はFC自動補完（changeFor の中）
        added.push(await changeFor(targetSched, updatePayload));
      }

      const next = effectiveChanges(mergeDraft(draftRef.current, added));
      setDraft(next);
      if (next.length === 0) {
        flash('貼り付けても変わるセルはありませんでした');
        return;
      }
      flash('貼り付けました（まだ保存していません）。セルを出ると確認します。Esc で取り消し');
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('paste', handlePaste);
    };
  // セルの変更・戻す・進むの関数は毎回作り直すので、描くたびに付け直す
  // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  const formatJapaneseDate = (dateStr: string) => {
    const d = new Date(dateStr);
    const weekDays = ['日', '月', '火', '水', '木', '金', '土'];
    // スマホは年を省いて 1 行に収める（「2026年 12月21 日(月)」が 3 行に折れていた。2026-12-21 上田さん）
    if (isPhone) return `${d.getMonth() + 1}/${d.getDate()}（${weekDays[d.getDay()]}）`;
    return `${d.getFullYear()}年 ${d.getMonth() + 1}月${d.getDate()}日 (${weekDays[d.getDay()]})`;
  };

  const isAdmin = canManageSchedules(currentUserRole);

  // 効いている絞り込み（操作の欄を閉じているときの印に使う）。カードの「FTS」は最初からの値なので数えない
  const activeFilterLabels = [
    myScheduleOnly ? '自分の予定だけ' : filterStaff !== 'all' ? '担当者' : '',
    filterStatus !== 'all' ? '状況' : '',
    activeDivision !== (viewMode === 'table' ? 'all' : 'fts') ? '区分' : '',
  ].filter(Boolean);

  return (
    <div className="grid-view-container card">
      <div className="grid-view-header">
        {/* 1段目: 情報・日付コンテキスト行 */}
        <div className="grid-header-top-row">
          <div className="grid-date-selector">
            <div className="date-nav-controls">
              <button className="btn btn-secondary btn-sm-nav" onClick={() => changeDate(-1)} title="前日へ">
                <ChevronLeft size={16} />
              </button>
              <DatePicker
                value={selectedDate}
                onChange={v => {
                  if (v) setSelectedDate(v);
                }}
                noClear
                trigger={
                  <span className="current-date-display">
                    <CalendarIcon size={16} style={{ marginRight: '6px' }} />
                    {formatJapaneseDate(selectedDate)}
                  </span>
                }
                triggerClassName="grid-date-trigger"
                title="日付を選ぶ"
                aria-label="日付を選ぶ"
              />
              <button className="btn btn-secondary btn-sm-nav" onClick={() => changeDate(1)} title="翌日へ">
                <ChevronRight size={16} />
              </button>
              <button className="btn btn-secondary btn-sm-nav btn-today-icon" onClick={setToday} title="今日へ" aria-label="今日へ">
                <CalendarCheck size={16} />
              </button>
              {isAdmin && (
                <button
                  className="btn btn-primary btn-add-schedule btn-add-inline"
                  onClick={() => onOpenAddModal(selectedDate)}
                  title="新規予定を追加"
                  aria-label="予定を追加"
                >
                  <Plus size={16} />
                  <span className="btn-add-label">予定を追加</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid-header-top-right">
            <WorkKindCounts count={kindCounts} scope={`${Number(selectedDate.slice(5, 7))}/${Number(selectedDate.slice(8, 10))}`} />
            <div className="remaining-counter-badge">
              <span className="counter-title">本日の残件数</span>
              <span className="counter-number">{remainingCount}</span>
              <span className="counter-total">/ {remainingTotal}件中</span>
              <button
                type="button"
                className={`counter-consign-toggle${countConsignment ? ' active' : ''}`}
                onClick={() => setCountConsignment(v => !v)}
                title={countConsignment ? '委託を数えています（押すと委託を除く）' : '委託を除いています（押すと委託も数える）'}
                aria-pressed={countConsignment}
              >
                <Handshake size={16} />
              </button>
            </div>
            {canManageSchedules(currentUserRole) && onAdminCheck && (uncheckedDone.length > 0 || uncheckedNg.length > 0) && (
              <div className="admin-unchecked" role="group" aria-label="管理者 未確認">
                <span className="admin-unchecked-title">管理者<br />未確認</span>
                {([['完了', uncheckedDone.length], ['NG', uncheckedNg.length]] as const).map(([kind, n]) => (
                  <span key={kind} className={`admin-unchecked-seg${kind === 'NG' ? ' is-ng' : ''}${n === 0 ? ' is-zero' : ''}`}>
                    <button
                      type="button"
                      className={`admin-unchecked-filter${uncheckedFilter === kind ? ' active' : ''}`}
                      onClick={() => setUncheckedFilter(v => (v === kind ? '' : kind))}
                      aria-pressed={uncheckedFilter === kind}
                      disabled={n === 0}
                      title={uncheckedFilter === kind ? '押すとすべての予定に戻す' : `押すと未確認の${kind}だけを出す`}
                    >
                      <span className="admin-unchecked-kind">{kind}</span>
                      <span className="admin-unchecked-number">{n}</span>
                    </button>
                    {onAdminCheckMany && n > 0 && (
                      <button
                        type="button"
                        className="admin-bulk-btn"
                        onClick={() => void handleBulkCheck(kind)}
                        disabled={bulkChecking}
                        title={`未確認の${kind} ${n} 件をまとめて確認`}
                        aria-label={`未確認の${kind} ${n} 件をまとめて確認`}
                      >
                        <CheckCheck size={16} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
            {canManageSchedules(currentUserRole) && onFocusSchedule && (
              <SendBackChip waiting={sentBackWaiting} fixed={sentBackFixed} onOpen={onFocusSchedule} />
            )}
            {dayClose ? (
              <div
                className="day-close-chip"
                role="status"
                title={`${dayClose.closed_by ?? '管理者'} が ${dayCloseHm(dayClose)} に予定完了確定。確定を取り消すまで、この日の予定は誰も変更できません（管理者も同じ）`}
              >
                <Lock size={16} />
                <span className="day-close-label">完了確定</span>
                <span className="day-close-time">{dayCloseHm(dayClose)}</span>
                <span className="day-close-by">{dayClose.closed_by ?? ''}</span>
                {onReopenDay && (
                  <button
                    type="button"
                    className="day-close-undo"
                    onClick={() => void handleReopenDay()}
                    disabled={dayCloseBusy}
                    title="確定を取り消す（ロックを外して、だれでも変更できるようにする）"
                    aria-label="確定を取り消す"
                  >
                    <LockOpen size={16} />
                  </button>
                )}
              </div>
            ) : (
              dayClose === null && onCloseDay && selectedDate <= today && (
                <button
                  type="button"
                  className="day-close-btn"
                  onClick={() => void handleCloseDay()}
                  disabled={dayCloseBusy}
                  title="この日の予定を完了確定する（確定を取り消すまで、この日の予定は誰も変更できなくなる）"
                >
                  <Lock size={16} />
                  完了確定
                </button>
              )
            )}
            {!isPhone && (
              <div className="grid-toolbar-toggle">
                {/* 閉じている間も、絞り込みで予定が減っていることに気づけるようにする */}
                {toolbarClosed && activeFilterLabels.length > 0 && (
                  <button
                    type="button"
                    className="grid-toolbar-btn is-filtered"
                    onClick={() => setToolbarClosedPref(false)}
                    title={`絞り込み中：${activeFilterLabels.join('・')}（押すと絞り込みの欄を開く）`}
                    aria-label="絞り込み中。絞り込みの欄を開く"
                  >
                    <Filter size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="grid-toolbar-btn"
                  onClick={() => { setExcelRangeOpen(false); setToolbarClosedPref(v => !v); }}
                  title={toolbarClosed ? '絞り込み・Excel・印刷・公休の欄を開く' : '絞り込み・Excel・印刷・公休の欄を閉じて、予定を広く見る'}
                  aria-label={toolbarClosed ? '操作の欄を開く' : '操作の欄を閉じる'}
                  aria-expanded={!toolbarClosed}
                >
                  {toolbarClosed ? <ChevronsDown size={16} /> : <ChevronsUp size={16} />}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 2段目: フィルター＆アクション行 */}
        {!toolbarClosed && (
        <div className="grid-header-bottom-row">
          <div className="grid-filters-left">
            <div className="filter-item">
              <Filter size={14} style={{ color: 'var(--text-muted)' }} />
              <Select
                className="form-control filter-select"
                value={filterStaff}
                onChange={(v) => {
                  setFilterStaff(v);
                  setMyScheduleOnly(false);
                }}
                options={[
                  { value: 'all', label: 'すべての担当者' },
                  // その日に予定がある人だけ（選んでいる人は残す）。顔写真つき
                  ...staff
                    .filter(st => String(st.id) === filterStaff || schedules.some(sc => sc.date === selectedDate && sc.staff_id === st.id && sc.status !== 'cancelled'))
                    .map(st => ({ value: String(st.id), label: st.name, selectedLabel: getShortName(st.name), icon: <StaffAvatar member={st} name={st.name} size={20} /> })),
                ]}
                maxPanelHeight={360}
                aria-label="担当者で絞り込み"
              />
            </div>

            <div className="filter-item">
              <Select
                className="form-control filter-select"
                value={filterStatus}
                onChange={setFilterStatus}
                options={[
                  { value: 'all', label: 'すべての状況' },
                  { value: 'confirmed', label: '確定予定' },
                  { value: 'draft', label: '仮予定' },
                  { value: 'cancelled', label: 'キャンセル' },
                ]}
                aria-label="状況で絞り込み"
              />
            </div>

            <div className="filter-item">
              <Select
                className="form-control filter-select"
                value={activeDivision}
                onChange={setActiveDivision}
                options={DIVISION_FILTER_OPTIONS}
                aria-label="区分で絞り込み"
              />
            </div>

            {/* 人ごとにまとめる（人は左端の 1 枠、予定はその枠の中に並ぶ）。表のときだけ。
                区分の右に置く（2026-12-21 上田さん「まとめて表示のボタンの位置がここだと遠いな、区分の右くらいにほしい」） */}
            {viewMode === 'table' && (
              <button
                type="button"
                className={`btn btn-my-schedule ${personBlockView ? 'active' : ''}`}
                onClick={() => setPersonBlockView(v => !v)}
                title={personBlockView
                  ? (sortColumn === 'default' ? '人ごとにまとめて表示中（押すと 1 行ずつの表示に戻す）' : '人ごとにまとめる表示は、いつもの順のときだけ（並べ替えを戻すとまとまる）')
                  : '人ごとにまとめて表示する（人は左端の 1 枠、予定はその中に並ぶ）'}
                aria-label="人ごとにまとめる"
                aria-pressed={personBlockView}
              >
                <PersonBlockIcon size={16} />
              </button>
            )}

            {/* 人の並び: 社員番号順 ⇔ コース順。今の並びのアイコンを出す（社員証＝社員番号順・道＝コース順） */}
            {viewMode === 'table' && (
              <button
                type="button"
                className="btn btn-my-schedule"
                onClick={() => setStaffOrder(o => (o === 'code' ? 'course' : 'code'))}
                title={sortColumn !== 'default'
                  ? '人の並び（社員番号順・コース順）は、いつもの順のときだけ（並べ替えを戻すと効く）'
                  : staffOrder === 'code'
                    ? '人を社員番号順に並べています（押すとコース順）'
                    : '人をコース順に並べています（押すと社員番号順）'}
                aria-label={staffOrder === 'code' ? '人の並び: 社員番号順' : '人の並び: コース順'}
              >
                {staffOrder === 'code' ? <IdCard size={16} /> : <Route size={16} />}
              </button>
            )}

            {currentStaffId !== null && (
              <button 
                className={`btn btn-my-schedule ${myScheduleOnly ? 'active' : ''}`} 
                onClick={() => {
                  setMyScheduleOnly(!myScheduleOnly);
                  if (!myScheduleOnly) {
                    setFilterStaff('all');
                  }
                }}
                title={myScheduleOnly ? '自分の予定だけ表示中（押すと全員に戻す）' : '自分の予定だけ表示する'}
                aria-label="自分の予定だけ表示"
                aria-pressed={myScheduleOnly}
              >
                <UserRound size={16} />
              </button>
            )}

            {viewMode === 'card' && !phoneMine && canTimeAxis && (
              <button
                type="button"
                className={`btn btn-my-schedule ${cardTimeAxis ? 'active' : ''}`}
                onClick={toggleCardTimeAxis}
                title={cardTimeAxis ? '時間軸をやめて、訪問を順番どおりに詰めて並べる' : '時間軸で並べる（訪問を時刻の位置に置き、移動の見積もりを出す）'}
                aria-label="時間軸で並べる"
                aria-pressed={cardTimeAxis}
              >
                <ChartGantt size={16} />
              </button>
            )}
          </div>

          <div className="grid-actions-right">
            {!viewModeProp && (
            <div className="view-mode-switch" role="group" aria-label="表示の切替">
              {([
                { key: 'card', icon: <LayoutList size={16} />, label: 'カード一覧' },
                { key: 'timeline', icon: <ChartGantt size={16} />, label: '時間軸' },
                { key: 'table', icon: <Table2 size={16} />, label: '表' },
              ] as const).map(v => (
                <button
                  key={v.key}
                  type="button"
                  className={`view-mode-btn ${viewMode === v.key ? 'active' : ''}`}
                  onClick={() => setViewMode(v.key)}
                  title={`${v.label}で表示`}
                  aria-pressed={viewMode === v.key}
                >
                  {v.icon}
                </button>
              ))}
            </div>
            )}

            {viewMode === 'table' && sortColumn !== 'default' && (
              <button 
                className="btn btn-secondary"
                onClick={() => {
                  setSortColumn('default');
                  setSortOrder('asc');
                }}
                title="担当者の並び順（マスタの番号順）・設置➔委託の業務標準ソートに戻します"
                style={{ color: 'var(--primary, #4f46e5)', borderColor: 'var(--primary, #4f46e5)', fontWeight: '600' }}
              >
                <RotateCcw size={14} style={{ marginRight: '4px' }} />
                <span>標準ソートに戻す</span>
              </button>
            )}

            {/* セルの変更を戻す・やり直す（表で、予定を変えられる人だけ） */}
            {viewMode === 'table' && canEditCells && (
              <>
                <button
                  type="button"
                  className="btn btn-toggle-view btn-icon-only"
                  onClick={() => { void runHistory('undo'); }}
                  disabled={!draft.length && cellHistory.past.length === 0}
                  title={draft.length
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
                  className="btn btn-toggle-view btn-icon-only"
                  onClick={() => { void runHistory('redo'); }}
                  disabled={cellHistory.future.length === 0}
                  title={cellHistory.future.length
                    ? `やり直す（Ctrl+Y）：${cellHistory.future[0].label}`
                    : 'やり直す（Ctrl+Y）：やり直せる変更はありません'}
                  aria-label="やり直す"
                >
                  <Redo2 size={16} />
                </button>
              </>
            )}

            {/* 全文表示（表のときだけ使える。ボタンの位置がずれないよう、表以外でも場所は取っておく） */}
            <button
              type="button"
              className={`btn btn-toggle-view btn-icon-only ${showFullText ? 'active' : ''}${viewMode !== 'table' ? ' is-placeholder' : ''}`}
              onClick={() => setShowFullText(!showFullText)}
              title={showFullText ? '全文表示中（押すと 2〜3 行の表示に戻す）' : '物件名・作業内容・備考を折り返して全文表示する'}
              aria-label="全文表示"
              aria-pressed={showFullText}
              disabled={viewMode !== 'table'}
              tabIndex={viewMode !== 'table' ? -1 : 0}
            >
              <WrapText size={16} />
            </button>

            <div className="excel-range-anchor" ref={excelRangeRef}>
              <button 
                className={`btn btn-action-excel${excelRangeOpen ? ' is-open' : ''}`}
                onClick={() => (excelRangeOpen ? setExcelRangeOpen(false) : openExcelRange())}
                title="Excelファイル (.xlsx) としてダウンロードします（期間を選んでまとめて出せます）"
                aria-expanded={excelRangeOpen}
              >
                <Download size={15} />
                <span>Excelで開く</span>
              </button>
              {excelRangeOpen && (
                <div className="excel-range-pop" role="dialog" aria-label="Excelに出す期間">
                  <div className="excel-range-presets" role="group" aria-label="よく使う期間">
                    {([['day', 'この日'], ['week', 'この週'], ['month', 'この月']] as [RangePreset, string][]).map(([k, label]) => {
                      const r = presetRange(k, selectedDate);
                      const on = r.from === excelFrom && r.to === excelTo;
                      return (
                        <button
                          key={k}
                          type="button"
                          className={`excel-range-chip${on ? ' is-on' : ''}`}
                          aria-pressed={on}
                          onClick={() => { setExcelFrom(r.from); setExcelTo(r.to); }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="excel-range-dates">
                    <DatePicker value={excelFrom} onChange={v => v && setExcelFrom(v)} noClear aria-label="期間のはじめ" />
                    <span className="excel-range-tilde" aria-hidden>〜</span>
                    <DatePicker value={excelTo} onChange={v => v && setExcelTo(v)} noClear aria-label="期間のおわり" />
                  </div>
                  <div className="excel-range-foot">
                    <span className="excel-range-count">
                      <span className="excel-range-num">{datesBetween(excelFrom, excelTo).length}</span>日・
                      <span className="excel-range-num">{excelRangeCount.toLocaleString()}</span>件
                      {filterStaff !== 'all' || myScheduleOnly || filterStatus !== 'all' || activeDivision !== 'all' || uncheckedFilter ? '（今の絞り込みで）' : ''}
                    </span>
                    <button
                      type="button"
                      className="excel-range-go"
                      disabled={excelRangeCount === 0 || excelBusy}
                      onClick={async () => {
                        setExcelBusy(true);
                        try {
                          if ((await exportRangeToExcel(excelFrom, excelTo)) > 0) setExcelRangeOpen(false);
                        } finally {
                          setExcelBusy(false);
                        }
                      }}
                    >
                      <Download size={16} />
                      <span>出す</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button 
              className="btn btn-action-print" 
              onClick={() => setIsPrintPreviewOpen(true)}
              title="印刷用のプレビュー画面を開きます"
            >
              <Printer size={15} />
              <span>印刷プレビュー</span>
            </button>
          </div>
        </div>
        )}
      </div>

      {!toolbarClosed && (leaveGroups.length > 0 || dayNotices.length > 0) && (
        <div className="holiday-summary-bar" style={{ margin: '0 0 0.75rem' }}>
          {leaveGroups.length > 0 && <span className="holiday-label">本日の公休：</span>}
          <LeaveGroups groups={leaveGroups} hoverProps={p => personHoverProps(p.member, p.member?.name || p.name, p.profile)} />
          {dayNotices.length > 0 && (
            <span className="day-notices">
              <span className="day-notices-label"><Megaphone size={16} />全体事項：</span>
              {dayNotices.map(n => (
                <span key={n.key} className={`day-notice is-${n.kind}`} title={`${n.text}${canOpenNotice ? '（押すと開いて直せます）' : ''}`} {...(n.kind === 'event' ? noticeOpenProps(n.schedule, n.text) : {})}>
                  {n.kind === 'event' && <CalendarDays size={16} className="day-notice-icon" />}
                  <span className="day-notice-title">{n.title}</span>
                  {n.kind === 'task' ? (
                    <>
                      <span className="day-notice-sep">：</span>
                      {n.people.map((p, i) => {
                        const member = staff.find(x => x.id === p.schedule.staff_id) ?? findStaffByName(staff, p.schedule.staff_name);
                        const profile = member ? undefined : findProfileInBranch(profiles, p.schedule.staff_name, resolveScheduleBranch(p.schedule));
                        return (
                          <span key={p.schedule.id} className="day-notice-person" {...noticeOpenProps(p.schedule, `${n.title}：${p.name}${p.extra}`)}>
                            {i > 0 && <span className="day-notice-sep">・</span>}
                            <PersonHover {...personHoverProps(member, member?.name || p.schedule.staff_name || p.name, profile)}>
                              <StaffFace name={p.name} avatarUrl={member?.avatar_url ?? profile?.avatar_url} />
                              {p.name}{p.extra}
                            </PersonHover>
                          </span>
                        );
                      })}
                    </>
                  ) : (
                    n.detail && <span className="day-notice-detail">{n.detail}</span>
                  )}
                </span>
              ))}
            </span>
          )}
        </div>
      )}

      {viewMode !== 'table' ? (
        <div ref={cardsWrapRef} className="grid-table-wrapper grid-cards-wrapper">
          {phoneMine ? (
            <TimelineView
              embedded
              collapsible
              onlyMine
              schedules={schedules}
              staff={staff}
              onOpenEditModal={onOpenEditModal}
              currentUserRole={currentUserRole}
              currentStaffId={currentStaffId}
              onUpdateResult={onUpdateResult ?? (async (id, result) => { await onSave({ id: Number(id), result }); })}
              onReorder={onReorder ?? (async () => { /* 並べ替えは App から渡されたときだけ */ })}
              zoomLevel={zoomLevel}
              feEvents={feEvents}
              viewDate={selectedDate}
              onViewDateChange={setSelectedDate}
            />
          ) : viewMode === 'card' && !showTimeAxis ? (
            <div style={zoomLevel !== 100 ? { zoom: `${zoomLevel}%` } : undefined}>
              <StaffLaneBoard
                schedules={cardSchedules}
                staff={staff}
                canEdit={isAdmin}
                activeLocks={activeLocks}
                onOpenEditModal={onOpenEditModal}
                onReorder={reorderCards}
                feEvents={feEvents}
                onSetProgress={isAdmin ? onSetProgress : undefined}
                loadStatusHistory={loadStatusHistory}
                onAddForStaff={isAdmin ? addForStaff : undefined}
              />
            </div>
          ) : (
            <div style={zoomLevel !== 100 ? { zoom: `${zoomLevel}%` } : undefined}>
              <StaffTimelineBoard
                schedules={cardSchedules}
                staff={staff}
                date={selectedDate}
                planCtx={planCtx}
                canEdit={isAdmin}
                activeLocks={activeLocks}
                onOpenEditModal={onOpenEditModal}
                onReorder={reorderCards}
                feEvents={feEvents}
                onSetProgress={isAdmin ? onSetProgress : undefined}
                loadStatusHistory={loadStatusHistory}
                onAddForStaff={isAdmin ? addForStaff : undefined}
              />
            </div>
          )}
        </div>
      ) : (
      <div ref={tableWrapperRef} className="grid-table-wrapper">
        <div
          ref={tableContainerRef}
          className="grid-table-zoom-inner"
          style={zoomLevel !== 100 ? {
            zoom: `${zoomLevel}%`,
            minHeight: `calc(100% / ${zoomLevel / 100})`,
            width: '100%',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
          } : {
            width: '100%',
            minWidth: 0,
            minHeight: '100%',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Googleスプレッドシート完全同等: Selection Overlay ＆ Copy Overlay */}
          <div ref={selectionOverlayRef} id="grid-selection-overlay" className="selection-overlay">
            <div className="selection-overlay-handle" />
          </div>
          <div ref={copyOverlayRef} id="grid-copy-overlay" className="copy-overlay" />
          {inlineEdit && (
            <textarea
              className="cell-inline-editor"
              autoFocus
              value={inlineEdit.value}
              aria-label={inlineEdit.ids ? `この枠の ${inlineEdit.ids.length} 件の対応者をまとめて書き換える` : `${FIELD_LABELS[inlineEdit.field] ?? ''}を書き換える`}
              title={inlineEdit.ids ? `Enter でこの枠の ${inlineEdit.ids.length} 件をまとめて変える・Esc で取り消し` : 'Enter で確定（Shift+Enter で改行）・Esc で取り消し'}
              style={{
                transform: `translate3d(${inlineEdit.left}px, ${inlineEdit.top}px, 0)`,
                width: `${Math.max(inlineEdit.width, 160)}px`,
                minHeight: `${inlineEdit.height}px`,
              }}
              onFocus={e => { const v = e.currentTarget; v.setSelectionRange(v.value.length, v.value.length); }}
              onChange={e => setInlineEdit({ ...inlineEdit, value: e.target.value })}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Escape') { e.preventDefault(); void finishInlineEdit(false); }
                else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); void finishInlineEdit(true); }
              }}
              onBlur={() => { void finishInlineEdit(true); }}
              onMouseDown={e => e.stopPropagation()}
              onDoubleClick={e => e.stopPropagation()}
            />
          )}

          <table className={`spreadsheet-table ${showFullText ? 'show-full-text' : ''}${blockMode ? ' person-block-mode' : ''}`}>
          <thead>
            <tr>
              {blockMode && <th className="person-block-th" style={{ width: colW('person') }}>対応者</th>}
              <th className={blockMode ? 'col-hidden' : undefined} style={{ width: colW('division'), textAlign: 'center' }}>区分</th>
              <th style={{ width: colW('refno') }}>依頼番号</th>
              <th style={{ width: colW('type'), textAlign: 'center' }}>タイプ</th>
              <th style={{ width: colW('box'), textAlign: 'center' }}>BOX</th>
              <th 
                style={{ width: colW('unit'), cursor: 'pointer', userSelect: 'none' }} 
                onClick={() => handleSortToggle('unit_number')}
                title="クリックで号機順に並び替え"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <span>号機</span>
                  <ArrowUpDown size={11} style={{ opacity: sortColumn === 'unit_number' ? 1 : 0.35, color: sortColumn === 'unit_number' ? 'var(--primary, #4f46e5)' : 'inherit' }} />
                </div>
              </th>
              <th 
                style={{ width: colW('property'), cursor: 'pointer', userSelect: 'none' }} 
                onClick={() => handleSortToggle('property_name')}
                title="クリックで物件名順に並び替え"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <span>物件名</span>
                  <ArrowUpDown size={11} style={{ opacity: sortColumn === 'property_name' ? 1 : 0.35, color: sortColumn === 'property_name' ? 'var(--primary, #4f46e5)' : 'inherit' }} />
                </div>
              </th>
              <th style={{ width: colW('kind'), textAlign: 'center' }}>種別</th>
              {/* 作業内容は広め（2026-12-21 上田さん「作業内容はワイド広くてもいい」） */}
              <th style={{ width: colW('work') }}>作業内容</th>
              <th 
                style={{ width: colW('time'), cursor: 'pointer', userSelect: 'none' }} 
                onClick={() => handleSortToggle('target_time')}
                title="クリックで時間順に並び替え"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <span>時間</span>
                  <ArrowUpDown size={11} style={{ opacity: sortColumn === 'target_time' ? 1 : 0.35, color: sortColumn === 'target_time' ? 'var(--primary, #4f46e5)' : 'inherit' }} />
                </div>
              </th>
              <th 
                className={blockMode ? 'col-hidden' : undefined}
                style={{ width: colW('staff'), cursor: 'pointer', userSelect: 'none' }} 
                onClick={() => handleSortToggle('staff_name')}
                title="クリックで対応者順に並び替え"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <span>対応者</span>
                  <ArrowUpDown size={11} style={{ opacity: sortColumn === 'staff_name' ? 1 : 0.35, color: sortColumn === 'staff_name' ? 'var(--primary, #4f46e5)' : 'inherit' }} />
                </div>
              </th>
              <th style={{ width: colW('area'), textAlign: 'center' }}>エリア</th>
              <th className={blockMode ? 'col-hidden' : undefined} style={{ width: colW('move'), textAlign: 'center' }}>移動</th>
              <th style={{ width: colW('co') }}>同行者</th>
              {/* 結果は「✓完了 10:33 シート」（約 110px）が 1 行に入る幅まで詰める（2026-12-21 上田さん「結果が列長いのでもうちょい短く」） */}
              <th style={{ width: colW('result'), textAlign: 'center' }}>結果</th>
              <th style={{ width: colW('memo') }}>備考</th>
            </tr>
          </thead>
          <tbody>
            {sortedSchedules.length === 0 ? (
              <tr>
                <td colSpan={15} className="no-data-cell">
                  登録された予定はありません
                </td>
              </tr>
            ) : (
              viewSchedules.map((schedule, rowIndex) => {
                const staffMember = staff.find(st => st.id === schedule.staff_id);
                // 行の色: 完了＝緑、作業中＝黄、移動中＝青（動態マップと同じ色。文字は薄くしない）
                const rowStage = stageOf(schedule, feEvents);
                // キャンセル（結果がキャンセル、または予定がキャンセル）の行は灰色にして、物件名に取り消し線
                const rowCancelled = schedule.status === 'cancelled' || (schedule.result || '').trim() === 'キャンセル';
                // 結果のボタンの見た目。予定がキャンセルで結果が空のときも「キャンセル」と出す（灰色の行に「未対応」と出て紛らわしいため）
                const shownResult = schedule.status === 'cancelled' && !(schedule.result || '').trim() ? 'キャンセル' : schedule.result;
                // 結果がまだで、FE 画面で出発・到着が押されているときは、結果のボタンに「移動中」「作業中」と時刻を出す（2026-12-18 上田さん「表でも作業中とわかるように」）
                const liveStage = !rowCancelled && ['', '作業中'].includes((schedule.result || '').trim()) && (rowStage === 'moving' || rowStage === 'working') ? rowStage : null;
                const liveSince = liveStage ? stageSince(schedule, feEvents) : null;
                const doneBy = isResultClosed(schedule.result) ? completedByOf(schedule, feEvents, resultAudits, staff) : null;
                const doneByTitle = doneBy ? `${doneBy.via === 'fe' ? 'FE 画面で' : doneBy.via === 'sheet' ? '行動予定表（シート）で' : '表で'}${doneBy.name === 'シート' ? '' : `${doneBy.name}さんが`}${(schedule.result || '').trim()}にした` : '';

                const isAdmin = canManageSchedules(currentUserRole);
                // 管理者がまだ確認していない完了・NG。予定管理者の画面では行も結果もオレンジにする（確認したら完了は緑・NG は赤。
                // 2026-12-18 上田さん「完了をオレンジにすれば未確認かどうか分かる。未確認の札は要らない」）
                const unchecked = isAdmin && !!onAdminCheck && needsAdminCheck(schedule, today);
                // 差し戻し: waiting＝対応者が直すのを待っている（行も結果も赤紫）、fixed＝直したので確認待ち（オレンジ）
                const sentBack = sendBackState(schedule);
                const sentBackTitle = sentBack ? `差し戻し（${getShortName(schedule.send_back_by || '')} ${sendBackTime(schedule.send_back_at)}）: ${schedule.send_back_comment || ''}` : '';
                const unassignedFor = rowCancelled ? null : unassignedMinutes(schedule, nowMs, today);
                const isLrt = isLrtSchedule(schedule);
                const vendorDiff = vendorMismatch(schedule, fcVendors.get((schedule.request_number || '').trim()));
                // 閲覧者は予定を開くと見るだけの詳細になる（App が詳細画面に切り替える）。編集中の鍵は気にしない
                const isViewer = currentUserRole === 'viewer';
                // 同じ人の予定を追加する ＋（名前のすぐ右。行にカーソルを乗せたときだけ見える。予定管理者だけ）
                const addSameName = isAdmin && !isLrt ? (staffMember?.name || schedule.staff_name || '') : '';
                const addSameBtn = addSameName ? (
                  <button
                    type="button"
                    className="grid-add-same"
                    title={`${getShortName(addSameName)} さんの予定を追加`}
                    aria-label={`${getShortName(addSameName)} さんの予定を追加`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      addForStaff(addSameName);
                    }}
                  >
                    <Plus size={12} />
                  </button>
                ) : null;
                // ＋の分（20px＋すき間 4px）は、長い名前の文字を小さくする計算から引く（＋は名前の札に重ねない）
                const nameReservePx = addSameBtn ? 70 : 46;
                const isLocked = typeof schedule.id === 'number' && Boolean(activeLocks[schedule.id]);
                const lockInfo = typeof schedule.id === 'number' ? activeLocks[schedule.id] : undefined;

                return (
                  <tr 
                    key={schedule.id} 
                    onDoubleClick={isAdmin || isLrt || isViewer ? () => {
                      if (isLocked && !isViewer) {
                        alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
                        return;
                      }
                      onOpenEditModal(schedule);
                    } : undefined}
                    title={isLrt ? 'LRT（工事進行管理）の予定です。ダブルクリックで詳細を開きます' : undefined}
                    className={`spreadsheet-row ${isLrt ? 'lrt-row' : ''} ${rowToneClass({ cancelled: rowCancelled, sentBack: sentBack === 'waiting', unchecked, stage: rowStage, result: schedule.result })} ${isLocked ? 'locked-by-other-row' : ''}${unassignedFor !== null ? ' row-unassigned-alert' : ''}${blockEnds.has(rowIndex) ? ' person-block-end' : ''}`}
                  >
                    {blockAt.has(rowIndex) && renderPersonBlockCell(blockAt.get(rowIndex)!)}
                    <td 
                      id={`grid-cell-${rowIndex}-0`}
                      className={getCellClassName(rowIndex, 0, blockMode ? 'col-hidden' : '')}
                      style={{ textAlign: 'center', fontWeight: '500' }}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 0)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 0)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 0)) e.stopPropagation(); }}
                    >
                      {schedule.division}
                      {isBottomRightSelectedCell(rowIndex, 0) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-1`}
                      className={getCellClassName(rowIndex, 1, '')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 1)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 1)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 1)) e.stopPropagation(); }}
                    >
                      {(() => {
                        // 依頼番号を押すと FC の依頼の画面を別のタブで開く（社内ネットのみ）。セルの選択・編集はリンクの外を押す
                        const fcUrl = fcRequestUrl(schedule.request_number, schedule.unit_number);
                        return !fcUrl && schedule.work_type === '障害' && !rowCancelled && !isLrt && !(schedule.request_number || '').trim() ? (
                          // 障害で依頼番号が空なら「要入力」の印（シートの依頼番号が空のまま取り込まれた行など。2026-12-21 上田さん）
                          <button
                            type="button"
                            className="request-missing"
                            title="障害の予定に依頼番号が入っていません。押すと FC の依頼から候補を選べます"
                            aria-haspopup="menu"
                            onMouseDown={e => e.stopPropagation()}
                            onDoubleClick={e => e.stopPropagation()}
                            onClick={e => {
                              e.stopPropagation();
                              // 完了確定した日は開かずに知らせる（確定を取り消してから直す）
                              if (dayLocked) { warnDayLocked(); return; }
                              const r = e.currentTarget.getBoundingClientRect();
                              setRefnoPicker({ schedule, rowIndex, at: { x: r.left, y: r.bottom + 4 } });
                            }}
                          >
                            要入力
                          </button>
                        ) : (
                          <FcRequestNumber requestNumber={schedule.request_number} unitNumber={schedule.unit_number} />
                        );
                      })()}
                      {vendorDiff && (
                        // 対応者が FC の依頼書の業者と違う（2026-12-29 上田さん）。上書きはせず、押すと確かめてから直せる
                        <button
                          type="button"
                          className="vendor-diff"
                          title={`FC の依頼書では「${vendorDiff}」です。${canEditCells ? '押すと対応者を直せます' : ''}`}
                          onMouseDown={e => e.stopPropagation()}
                          onDoubleClick={e => e.stopPropagation()}
                          onClick={e => { e.stopPropagation(); void applyVendor(schedule, vendorDiff); }}
                        >
                          依頼書: {vendorDiff}
                        </button>
                      )}
                      {isBottomRightSelectedCell(rowIndex, 1) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-2`}
                      className={getCellClassName(rowIndex, 2, 'chip-cell')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 2)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 2)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 2)) e.stopPropagation(); }}
                    >
                      <TypeChip value={typeBoxOf(schedule)} />
                      {isBottomRightSelectedCell(rowIndex, 2) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-3`}
                      className={getCellClassName(rowIndex, 3, 'chip-cell')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 3)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 3)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 3)) e.stopPropagation(); }}
                    >
                      <BoxChip value={typeBoxOf(schedule)} />
                      {isBottomRightSelectedCell(rowIndex, 3) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-4`}
                      className={getCellClassName(rowIndex, 4, 'num-cell')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 4)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 4)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 4)) e.stopPropagation(); }}
                    >
                      <UnitNumberCell unitNumber={schedule.unit_number} onCopied={handleCopyDone} />
                      {isBottomRightSelectedCell(rowIndex, 4) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-5`}
                      className={getCellClassName(rowIndex, 5, 'bold-cell')}
                      title={schedule.property_name}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 5)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 5)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 5)) e.stopPropagation(); }}
                    >
                      <div className="property-cell-wrapper has-copy" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '4px' }}>
                        <div className="cell-clamp-2" style={{ flex: 1, minWidth: 0 }}>
                          {isLrt && <span className="lrt-badge">LRT</span>}
                          {/* 物件名を押すと FC の物件情報を開く（号機があるとき。2026-12-21 上田さん） */}
                          <FcPropertyName propertyName={schedule.property_name} unitNumber={schedule.unit_number} isLrt={isLrt} />
                        </div>
                        {/* 追加・編集中のバッジは、2 行で切る物件名の枠の外（右）に置く。長い物件名でも 3 行目に押し出されて切れない（2026-12-21 上田さん） */}
                        {/* 追加と編集中が両方あるときは縦に重ねる（列が細い画面でも横にはみ出さない・2026-12-22） */}
                        <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px', flexShrink: 0 }}>
                          <AddedBadge schedule={schedule} />
                          {isLocked && (
                            <span className="editing-lock-badge" title={`${lockInfo?.userName} さんが編集中`} style={{ flexShrink: 0 }}>
                              <Lock size={10} style={{ marginRight: '2px', verticalAlign: 'middle' }} />
                              {getShortName(lockInfo?.userName || '')}
                            </span>
                          )}
                        </span>
                        <span className="cell-icon-pair">
                          <CopyTextButton text={unitAndPropertyText(schedule.unit_number, schedule.property_name)} what={schedule.unit_number ? '号機と物件名' : '物件名'} onDone={handleCopyDone} />
                          <button
                            type="button"
                            className="cell-edit-modal-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isLocked && !isViewer) {
                                alert(`現在、${lockInfo?.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
                                return;
                              }
                              if (isAdmin || isLrt || isViewer) onOpenEditModal(schedule);
                            }}
                            title={isLocked && !isViewer ? `${lockInfo?.userName} さんが編集中` : isLrt || isViewer ? "詳細を開く" : "予定を編集"}
                          >
                            {isLocked ? <Lock size={12} style={{ color: '#ef4444' }} /> : <Edit2 size={12} />}
                          </button>
                        </span>
                      </div>
                      {isBottomRightSelectedCell(rowIndex, 5) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-6`}
                      className={getCellClassName(rowIndex, 6, 'chip-cell')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 6)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 6)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 6)) e.stopPropagation(); }}
                    >
                      <WorkTypeChip workType={schedule.work_type} />
                      {isBottomRightSelectedCell(rowIndex, 6) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-7`}
                      className={getCellClassName(rowIndex, 7, 'description-cell')}
                      title={schedule.description || ''}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 7)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 7)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 7)) e.stopPropagation(); }}
                    >
                      <div className="cell-clamp-3">
                        {schedule.description}
                      </div>
                      {isBottomRightSelectedCell(rowIndex, 7) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-8`}
                      className={getCellClassName(rowIndex, 8, 'time-cell')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 8)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 8)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 8)) e.stopPropagation(); }}
                    >
                      {normalizeTargetTime(schedule.target_time)}
                      {isBottomRightSelectedCell(rowIndex, 8) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-9`}
                      className={getCellClassName(rowIndex, 9, blockMode ? 'staff-add-cell col-hidden' : 'staff-add-cell')}
                      style={{ verticalAlign: 'middle', position: 'relative' }}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 9)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 9)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 9)) e.stopPropagation(); }}
                    >
                      {/* 名前は省かずに出す。列に入らない長い名前は文字を小さくし（11px まで。アバター 22px＋すき間・札の余白の分を引く）、それでも入らなければ姓と名で 2 行にする */}
                      {staffMember ? (
                        <PersonHover {...personHoverProps(staffMember, staffMember.name)} style={{ width: '100%' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '100%', containerType: 'inline-size' }}>
                          {/* 顔写真と名前を 1 つのバッジに（左端の色の線は付けない・2026-12-18 上田さん） */}
                          <NameBadge name={staffMember.name} member={staffMember} fitReservePx={nameReservePx} full />
                          {addSameBtn}
                        </div>
                        </PersonHover>
                      ) : (
                        schedule.staff_name ? (
                          <PersonHover {...personHoverProps(undefined, schedule.staff_name)} style={{ width: '100%' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '100%', containerType: 'inline-size' }}>
                            {/* 名簿に無い人（委託の会社名・「トーヨー」など）も、頭文字の丸付きの札にする（2026-12-22 上田さん「トーヨーとかもアイコン、名前にしたほうがよいのでは？」） */}
                            <NameBadge name={schedule.staff_name} fitReservePx={nameReservePx} full />
                            {addSameBtn}
                          </div>
                          </PersonHover>
                        ) : rowCancelled ? null : unassignedFor !== null ? (
                          // FTS で担当が決まらないまま 10 分たったら、赤い札で時間を出す（2026-12-21 上田さん）
                          <span
                            className="unassigned-alert"
                            title={`担当が決まらないまま ${formatElapsed(unassignedFor)}たっています（FTS の予定は ${UNASSIGNED_ALERT_MINUTES} 分で知らせる）`}
                          >
                            <AlertTriangle size={12} aria-hidden />
                            <span>未設定</span>
                            <span className="unassigned-alert-time">{formatElapsed(unassignedFor)}</span>
                          </span>
                        ) : (
                          // キャンセルの行は担当を外して下にまとめているので「未設定」は出さない
                          <span style={{ color: '#94a3b8', fontStyle: 'italic', fontSize: '0.85rem' }}>未設定</span>
                        )
                      )}
                      {isBottomRightSelectedCell(rowIndex, 9) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-10`}
                      className={getCellClassName(rowIndex, 10, 'chip-cell')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 10)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 10)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 10)) e.stopPropagation(); }}
                    >
                      {placeChipOf(schedule) ?? schedule.area}
                      {isBottomRightSelectedCell(rowIndex, 10) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-11`}
                      className={getCellClassName(rowIndex, 11, blockMode ? 'transport-cell col-hidden' : 'transport-cell')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 11)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 11)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 11)) e.stopPropagation(); }}
                    >
                      {schedule.transport || (autoTransportOf(schedule) ? transportBadgeOf(schedule)?.node : null)}
                      {isBottomRightSelectedCell(rowIndex, 11) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-12`}
                      className={getCellClassName(rowIndex, 12, '')}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 12)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 12)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 12)) e.stopPropagation(); }}
                    >
                      {(() => {
                        const coWorkersStr = schedule.co_worker || '';
                        const coWorkersList = splitCoWorkers(coWorkersStr, staff);
                        return (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', containerType: 'inline-size' }}>
                            {/* 同行者も対応者と同じくアバター付き（月間予定の表と同じ出し方） */}
                            {coWorkersList.map((name, idx) => {
                              const member = findStaffByName(staff, name);
                              return (
                                <PersonHover key={idx} {...personHoverProps(member, name)}>
                                  <NameBadge name={name} member={member} compact />
                                </PersonHover>
                              );
                            })}
                          </div>
                        );
                      })()}
                      {isBottomRightSelectedCell(rowIndex, 12) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-13`}
                      className={getCellClassName(rowIndex, 13, 'result-cell')}
                      style={{ textAlign: 'center', verticalAlign: 'middle' }}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 13)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 13)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 13)) e.stopPropagation(); }}
                    >
                      {/* 結果のボタンと、その下の管理者確認（未確認・確認した人と時刻）を縦に並べ、行の高さ（58px）に収める */}
                      <div className="result-cell-stack">
                      {isAdmin ? (
                        <button
                          type="button"
                          className={`btn-result btn-result-${resultTone(shownResult)}${sentBack === 'waiting' ? ' is-sent-back' : unchecked ? ' is-unchecked' : ''}${liveStage ? ` is-${liveStage}` : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            // 完了確定した日は、結果のメニューを開かずに知らせる（確定を取り消してから直す）
                            if (dayLocked && !isLrt) { warnDayLocked(); return; }
                            const r = e.currentTarget.getBoundingClientRect();
                            setResultMenu({ schedule, at: { x: r.left, y: r.bottom + 4 } });
                          }}
                          title={sentBack === 'waiting' ? sentBackTitle : unchecked ? '管理者が未確認（押して「確認する」を選ぶと緑になる）' : `${liveStage ? `${STAGE_TEXT[liveStage]}${liveSince ? `（${liveSince}〜）` : ''}。` : ''}押して結果を選ぶ（完了・NG・キャンセル・未対応に戻す）`}
                          aria-haspopup="menu"
                        >
                          {liveStage ? (
                            <>
                              <span className="btn-result-label">
                                {liveStage === 'moving' ? <Navigation size={12} /> : <Wrench size={12} />}
                                <span className="btn-result-text">{STAGE_TEXT[liveStage]}</span>
                              </span>
                              {liveSince && <span className="btn-result-time"><span className="btn-result-hm">{liveSince}</span>〜</span>}
                            </>
                          ) : (
                            <>
                              <span className="btn-result-label">
                                {sentBack === 'waiting' && <CornerUpLeft size={12} />}
                                {sentBack !== 'waiting' && resultTone(shownResult) === 'done' && <CheckCircle2 size={12} />}
                                {/* 色は「管理者が確認したか」に使うので、NG は × で見分ける（未確認は完了も NG もオレンジ・2026-12-28 上田さん） */}
                                {sentBack !== 'waiting' && resultTone(shownResult) === 'ng' && <XCircle size={12} />}
                                {resultTone(shownResult) === 'cancel' && <Ban size={12} />}
                                <span className="btn-result-text">{sentBack === 'waiting' ? '差し戻し中' : resultLabel(shownResult)}</span>
                              </span>
                              {isResultClosed(schedule.result) && (schedule.completed_at || doneBy) && (
                                <span className="btn-result-time" title={doneByTitle || undefined}>
                                  {schedule.completed_at && <span className="btn-result-hm">{schedule.completed_at}</span>}
                                  {doneBy && <span className="btn-result-by">{doneBy.name}</span>}
                                </span>
                              )}
                            </>
                          )}
                        </button>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: '6px' }}>
                          <span className={`status-badge-cell result-badge-${liveStage ?? (sentBack === 'waiting' ? 'sent-back' : resultTone(shownResult))}`}
                            title={sentBack === 'waiting' ? sentBackTitle : undefined}
                            style={{ display: 'inline-block', padding: '0.2rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem' }}>
                            {liveStage ? STAGE_TEXT[liveStage] : sentBack === 'waiting' ? '差し戻し中' : resultLabel(shownResult)}
                          </span>
                          {liveStage ? (
                            liveSince && <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>{liveSince}〜</span>
                          ) : (
                            isResultClosed(schedule.result) && (schedule.completed_at || doneBy) && (
                              <span className="btn-result-time" style={{ color: 'var(--text-muted)' }} title={doneByTitle || undefined}>
                                {schedule.completed_at && <span className="btn-result-hm">{schedule.completed_at}</span>}
                                {doneBy && <span className="btn-result-by">{doneBy.name}</span>}
                              </span>
                            )
                          )}
                        </div>
                      )}
                      {isAdmin && sentBack === 'fixed' && (
                        <span className="admin-checked-label is-fixed" title={`直しました（${sendBackTime(schedule.send_back_fixed_at)}）${schedule.send_back_reply ? `: ${schedule.send_back_reply}` : ''}\n${sentBackTitle}`}>
                          <CornerDownRight size={12} />
                          直し済み
                        </span>
                      )}
                      {isAdmin && onAdminCheck && schedule.admin_checked_at && isResultClosed(schedule.result) ? (
                        // 管理者確認のボタン・名前・時刻は予定管理者にだけ出す（対応者には出さない）
                        <span
                          className="admin-checked-label can-undo"
                          title={`管理者確認: ${schedule.admin_checked_by || ''} ${adminCheckTime(schedule)}（押すと取り消す）`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (window.confirm('管理者確認を取り消しますか？')) void onAdminCheck(schedule.id, false);
                          }}
                        >
                          <UserCheck size={11} />
                          <span className="admin-checked-text">{getShortName(schedule.admin_checked_by || '')}</span>
                          <span className="admin-checked-time">{adminCheckTime(schedule)}</span>
                        </span>
                      ) : null}
                      </div>
                      {isBottomRightSelectedCell(rowIndex, 13) && <div className="cell-fill-handle" />}
                    </td>
                    <td 
                      id={`grid-cell-${rowIndex}-14`}
                      className={getCellClassName(rowIndex, 14, 'notes-cell')}
                      title={cleanMetadata(schedule.notes)}
                      onMouseDown={(e) => handleCellMouseDown(e, rowIndex, 14)}
                      onMouseEnter={() => handleCellMouseEnter(rowIndex, 14)}
                      onDoubleClick={(e) => { if (startInlineEdit(rowIndex, 14)) e.stopPropagation(); }}
                    >
                      <div className="cell-clamp-2">
                        {cleanMetadata(schedule.notes)}
                      </div>
                      {isBottomRightSelectedCell(rowIndex, 14) && <div className="cell-fill-handle" />}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        </div>
      </div>
      )}

      <div className="grid-view-footer">
        <div></div>
        <span className="grid-row-count">
          表示件数: {filteredSchedules.length} 件
        </span>
      </div>

      <PrintPreviewModal
        isOpen={isPrintPreviewOpen}
        onClose={() => setIsPrintPreviewOpen(false)}
        schedules={daySchedules}
        staff={staff}
        selectedDate={selectedDate}
        initialFilterStaff={myScheduleOnly && currentStaffId !== null ? String(currentStaffId) : filterStaff}
      />


      {resultMenu && (
        <ResultMenu
          at={resultMenu.at}
          current={isCancelledSchedule(resultMenu.schedule) ? 'キャンセル' : (resultMenu.schedule.result || '')}
          onCheck={
            onAdminCheck && (needsAdminCheck(resultMenu.schedule, today) || sendBackState(resultMenu.schedule))
              ? async () => {
                  const target = resultMenu.schedule;
                  setResultMenu(null);
                  await onAdminCheck(target.id, true);
                }
              : undefined
          }
          onSendBack={
            onSendBack && canSendBack(resultMenu.schedule)
              ? async () => {
                  const target = resultMenu.schedule;
                  setResultMenu(null);
                  const comment = await ask(sendBackOptions(target));
                  if (comment) await onSendBack(target.id, comment);
                }
              : undefined
          }
          note={sendBackState(resultMenu.schedule) ? <SendBackNote s={resultMenu.schedule} /> : undefined}
          onSelect={async choice => {
            const target = resultMenu.schedule;
            setResultMenu(null);
            const opts = resultConfirmOptions(target, choice, true);
            let notes: string | undefined;
            if (opts.input) {
              // キャンセルは事由を必須にして備考に足す
              const reason = await ask(opts);
              if (reason === null) return;
              notes = appendCancelReason(target.notes, reason);
            } else if (!(await confirm(opts))) {
              return;
            }
            // 失敗は onUpdateResult（App）がアラートで知らせる
            const saved = await handleResultChoice(target, choice, notes).then(() => true, () => false);
            // 管理者が自分で完了・NG にしたときは、そのまま確認済みにする（緑・赤で通す）。
            // 結果を変えると DB のトリガーが確認を消すので、結果を保存したあとに確認を書く
            if (saved && onAdminCheck && (choice === '完了' || choice === 'NG')) await onAdminCheck(target.id, true).catch(() => {});
          }}
          onClose={() => setResultMenu(null)}
        />
      )}

      {refnoPicker && (
        <RefnoPicker
          at={refnoPicker.at}
          schedule={refnoPicker.schedule}
          onPick={refno => pickRequestNumber(refnoPicker.schedule, refno)}
          onManual={() => startInlineEdit(refnoPicker.rowIndex, 1)}
          onClose={() => setRefnoPicker(null)}
        />
      )}

      {confirmElement}

      {/* スプレッドシート風コピートースト通知 */}
      {copyToast && (
        <div className="spreadsheet-copy-toast">
          <span>{copyToast}</span>
        </div>
      )}
    </div>
  );
};
