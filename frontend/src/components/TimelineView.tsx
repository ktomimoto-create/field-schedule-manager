import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import type { Schedule, Staff, UserRole } from '../types';
import { isFinishedSchedule, orderFinishedFirst } from '../utils/finishedOrder';
import { getShortName, canManageSchedules, isLrtSchedule, cleanMetadata } from '../types';

import { Calendar, Clock, MapPin, ChevronLeft, ChevronRight, GripVertical, ChevronUp, ChevronDown, Check, Columns3, ChartGantt } from 'lucide-react';
import { ReportModal } from './ReportModal';
import { ScheduleTimeAxis } from './ScheduleTimeAxis';
import { jstDate, type FeEvent } from '../utils/feEvents';
import { Select } from './shared/Select';
import { useConfirm } from './shared/useConfirm';
import { resultConfirmOptions } from './shared/resultConfirm';
import { appendCancelReason } from '../utils/result';
import './TimelineView.css';

interface TimelineViewProps {
  schedules: Schedule[];
  /** 担当に予定が無いときの文言（既定は「予定はありません」） */
  emptyText?: string;
  staff: Staff[];
  onOpenEditModal: (schedule: Schedule) => void;
  currentUserRole: UserRole;
  currentStaffId: number | null;
  onUpdateResult: (
    scheduleId: number | string, 
    resultValue: string,
    startedAt?: string | null,
    completedAt?: string | null,
    reportNotes?: string | null,
    statusValue?: string,
    notesValue?: string
  ) => Promise<void>;
  onReorder: (orders: { id: number | string; sort_order: number }[]) => Promise<void>;
  zoomLevel?: number;
  /** FE のボタン記録（時間軸の実績に出す） */
  feEvents?: FeEvent[];
  /** 見ている日（画面を切り替えても同じ日を見続けるため App で持つ） */
  viewDate?: string;
  onViewDateChange?: (date: string) => void;
  /** 予定表の「担当ごと」表示として埋め込む（見出し・日付・切替は予定表側が持つ） */
  embedded?: boolean;
  /** 終わった予定を上にまとめ、終わった順に並べる（動態マップ）。終わった予定は手で並べ替えない */
  finishedFirst?: boolean;
  /** 埋め込み時: 自分の予定だけ（予定表の「自分の予定のみ表示」） */
  onlyMine?: boolean;
  /** 担当ごとに縦に積み、見出しを押すとたためる（動態管理・スマホ） */
  collapsible?: boolean;
  /** たたんでいる担当（親が持つとき。持たなければ中で持つ） */
  collapsedIds?: Set<number>;
  onToggleCollapse?: (staffId: number) => void;
  /** 見出しに出す名前（既定は苗字。会社名をそのまま出すときに渡す） */
  nameOf?: (member: Staff) => string;
  /** 見出しの右に足す表示（動態管理の状態など） */
  renderHeaderExtra?: (member: Staff) => React.ReactNode;
  /** 見出しのすぐ下に足す表示（動態管理の、その人の全体事項など）。たたんでいても出す */
  renderBelowHeader?: (member: Staff) => React.ReactNode;
  /** 見出しを押したとき（地図をその人に寄せるなど）。選んでいる人をもう一度押したときも呼ぶ（親が選択を外す） */
  onSelectStaff?: (staffId: number) => void;
  selectedStaffId?: number | null;
  /** 表示する担当を絞る（動態管理の状態の絞り込み） */
  staffFilter?: (member: Staff) => boolean;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  schedules, emptyText,
  staff,
  onOpenEditModal,
  currentUserRole,
  currentStaffId,
  onUpdateResult,
  onReorder,
  zoomLevel = 100,
  feEvents = [],
  viewDate,
  onViewDateChange,
  embedded = false,
  finishedFirst = false,
  onlyMine,
  collapsible = false,
  collapsedIds,
  onToggleCollapse,
  nameOf = m => getShortName(m.name),
  renderHeaderExtra,
  renderBelowHeader,
  onSelectStaff,
  selectedStaffId,
  staffFilter,
}) => {
  const [localCollapsed, setLocalCollapsed] = useState<Set<number>>(() => new Set());
  // 結果を変える前に必ず確認のポップを出す（誤操作防止・2026-12-17 上田さん）
  const [confirm, confirmElement, ask] = useConfirm();
  const confirmResult = async (schedule: Schedule, next: string) => {
    const opts = resultConfirmOptions(schedule, next);
    if (opts.input) {
      // キャンセルは事由を必須にして備考に足す
      const reason = await ask(opts);
      if (reason === null) return;
      await onUpdateResult(schedule.id, next, undefined, undefined, undefined, undefined, appendCancelReason(schedule.notes, reason));
      return;
    }
    if (!(await confirm(opts))) return;
    await onUpdateResult(schedule.id, next);
  };
  const collapsed = collapsedIds ?? localCollapsed;
  const toggleCollapse = (id: number) => {
    if (onToggleCollapse) return onToggleCollapse(id);
    setLocalCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  // 見出しを押したとき。人を選べる画面（動態マップ）では、選んで（たたんでいれば）開くだけで、開いている人は閉じない
  // （2026-12-18 上田さん「地図で予定を見たいのに、押すと閉じてしまうのが煩わしい」）。それ以外の画面は今までどおり開け閉め
  const pressHeader = (id: number) => {
    if (onSelectStaff) {
      // もう一度押したとき（選択を外す）は、開け閉めを変えない
      if (collapsed.has(id) && selectedStaffId !== id) toggleCollapse(id);
      onSelectStaff(id);
    } else {
      toggleCollapse(id);
    }
  };
  // 表示の切替: 担当ごとのカード（既定）/ 時間軸
  const [viewMode, setViewMode] = useState<'board' | 'timeline'>(() => {
    try {
      return localStorage.getItem('field_app_timeline_view_mode') === 'timeline' ? 'timeline' : 'board';
    } catch {
      return 'board';
    }
  });
  useEffect(() => {
    try { localStorage.setItem('field_app_timeline_view_mode', viewMode); } catch { /* noop */ }
  }, [viewMode]);
  const [localDate, setLocalDate] = useState<string>(() => jstDate());
  const targetDateStr = viewDate ?? localDate;
  const setTargetDateStr = (d: string) => {
    setLocalDate(d);
    onViewDateChange?.(d);
  };
  const [localOnlyMine, setShowOnlyMySchedule] = useState(() => {
    return currentUserRole === 'staff';
  });
  const showOnlyMySchedule = embedded ? !!onlyMine : localOnlyMine;
  const [draggedItem, setDraggedItem] = useState<Schedule | null>(null);
  const [reportSchedule, setReportSchedule] = useState<Schedule | null>(null);

  // スクロールコンテナ参照および表示倍率変更時の中央位置維持（Center-anchored Zoom）用Ref
  const tableWrapperRef = useRef<HTMLDivElement | null>(null);
  const prevZoomRef = useRef<number>(zoomLevel);
  const lastScrollPosRef = useRef<{ left: number; top: number }>({ left: 0, top: 0 });
  const isZoomingRef = useRef<boolean>(false);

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

    // 2. ブラウザのスタイル再計算・レイアウト確定後にも確実に再適用
    const animId = requestAnimationFrame(() => {
      if (tableWrapperRef.current) {
        tableWrapperRef.current.scrollLeft = targetLeft;
        tableWrapperRef.current.scrollTop = targetTop;
        lastScrollPosRef.current = { left: targetLeft, top: targetTop };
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

  const changeDate = (days: number) => {
    const d = new Date(targetDateStr);
    d.setDate(d.getDate() + days);
    setTargetDateStr(d.toISOString().split('T')[0]);
  };

  const setToday = () => {
    setTargetDateStr(jstDate());
  };

  // 当日の対象全予定（通常・確定・仮）
  const todaySchedules = schedules.filter(
    s => s.date === targetDateStr && (s.status === 'confirmed' || s.status === 'draft' || s.status === 'free')
  );

  // 指定日に「休み」または「公休」が登録されているスタッフIDを特定
  const holidayStaffIds = new Set(
    todaySchedules
      .filter(s => s.work_type === '休暇')
      .map(s => s.staff_id)
      .filter((id): id is number => id !== null)
  );

  // 休みメンバーの名前一覧
  const holidayStaffNames = staff
    .filter(member => holidayStaffIds.has(member.id))
    .map(member => getShortName(member.name));

  // スタッフの絞り込みとコース順ソート
  const filteredStaff = staff
    .filter(member => {
      if (holidayStaffIds.has(member.id)) {
        return false;
      }
      if (staffFilter && !staffFilter(member)) return false;
      if (showOnlyMySchedule && currentStaffId !== null) {
        return member.id === currentStaffId;
      }
      // 無効なスタッフ (is_active === 0) は、当日に予定が存在しない場合のみ除外
      if (member.is_active === 0) {
        const hasSchedule = todaySchedules.some(s => s.staff_id === member.id);
        if (!hasSchedule) return false;
      }
      return true;
    })
    .sort((a, b) => {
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

  const formatJapaneseDate = (dateStr: string) => {
    const d = new Date(dateStr);
    const weekDays = ['日', '月', '火', '水', '木', '金', '土'];
    return `${d.getFullYear()}年 ${d.getMonth() + 1}月${d.getDate()}日 (${weekDays[d.getDay()]})`;
  };

  // ドラッグ＆ドロップイベント
  const handleDragStart = (e: React.DragEvent, schedule: Schedule) => {
    setDraggedItem(schedule);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', schedule.id.toString());
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent, targetSchedule: Schedule, currentList: Schedule[]) => {
    e.preventDefault();
    if (!draggedItem || draggedItem.id === targetSchedule.id) return;

    if (draggedItem.staff_id !== targetSchedule.staff_id) {
      alert("他のメンバーの予定リストへ直接並び替えることはできません。");
      return;
    }

    const newList = [...currentList];
    const draggedIdx = newList.findIndex(item => item.id === draggedItem.id);
    const targetIdx = newList.findIndex(item => item.id === targetSchedule.id);

    if (draggedIdx !== -1 && targetIdx !== -1) {
      // 位置の入れ替え
      const [removed] = newList.splice(draggedIdx, 1);
      newList.splice(targetIdx, 0, removed);

      // sort_order の再定義
      const updatedOrders = newList.map((item, index) => ({
        id: item.id,
        sort_order: index,
      }));

      // API を経由して順序を永続化
      await onReorder(updatedOrders);
    }
    setDraggedItem(null);
  };

  const handleMoveCard = async (schedule: Schedule, direction: 'up' | 'down', currentList: Schedule[]) => {
    const idx = currentList.findIndex(item => item.id === schedule.id);
    if (idx === -1) return;

    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === currentList.length - 1) return;

    const newList = [...currentList];
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;

    // 入れ替え
    const temp = newList[idx];
    newList[idx] = newList[targetIdx];
    newList[targetIdx] = temp;

    // sort_order の再定義
    const updatedOrders = newList.map((item, index) => ({
      id: item.id,
      sort_order: index,
    }));

    await onReorder(updatedOrders);
  };

  return (
    <div className={`timeline-container ${embedded ? 'is-embedded' : 'card'}${collapsible ? ' is-stacked' : ''}`}>
      {!embedded && (
      <div className="timeline-header">
        <div className="timeline-date-nav">
          <Calendar className="icon-purple" size={20} />
          <h2>{formatJapaneseDate(targetDateStr)} の行動予定表</h2>
          <div className="timeline-nav-buttons">
            <button className="btn btn-secondary btn-sm-nav" onClick={() => changeDate(-1)}>
              <ChevronLeft size={16} />
            </button>
            <button className="btn btn-secondary btn-sm-nav" onClick={setToday}>
              今日
            </button>
            <button className="btn btn-secondary btn-sm-nav" onClick={() => changeDate(1)}>
              <ChevronRight size={16} />
            </button>
          </div>
          {currentStaffId !== null && (
            <label className="my-filter-checkbox">
              <input 
                type="checkbox" 
                checked={showOnlyMySchedule} 
                onChange={(e) => setShowOnlyMySchedule(e.target.checked)} 
              />
              自分の予定のみ表示
            </label>
          )}
        </div>

        <div className="timeline-stats">
          <div className="view-mode-switch" role="group" aria-label="表示の切替">
            <button type="button" className={`view-mode-btn ${viewMode === 'board' ? 'active' : ''}`} onClick={() => setViewMode('board')} title="担当ごとのカードで表示" aria-pressed={viewMode === 'board'}>
              <Columns3 size={16} />
            </button>
            <button type="button" className={`view-mode-btn ${viewMode === 'timeline' ? 'active' : ''}`} onClick={() => setViewMode('timeline')} title="時間軸で表示" aria-pressed={viewMode === 'timeline'}>
              <ChartGantt size={16} />
            </button>
          </div>
          <div className="stat-badge">
            <span className="stat-label">本日予定数</span>
            <span className="stat-val confirmed-val">
              {todaySchedules.filter(s => {
                if (showOnlyMySchedule && currentStaffId !== null) {
                  return s.staff_id === currentStaffId;
                }
                return true;
              }).length}件
            </span>
          </div>
        </div>
      </div>
      )}

      {!embedded && holidayStaffNames.length > 0 && (
        <div className="holiday-summary-bar">
          <span className="holiday-label">本日の公休：</span>
          {holidayStaffNames.map(name => (
            <span key={name} className="holiday-badge">{name}</span>
          ))}
        </div>
      )}

      {!embedded && viewMode === 'timeline' ? (
        <div className="card-board-wrapper timeline-axis-wrapper">
          <div style={zoomLevel !== 100 ? { zoom: `${zoomLevel}%` } : undefined}>
            <ScheduleTimeAxis
              schedules={todaySchedules.filter(s =>
                s.work_type !== '休暇' &&
                !(s.staff_id !== null && holidayStaffIds.has(s.staff_id)) &&
                (!(showOnlyMySchedule && currentStaffId !== null) || s.staff_id === currentStaffId)
              )}
              staff={staff}
              date={targetDateStr}
              canEdit={canManageSchedules(currentUserRole)}
              activeLocks={{}}
              onOpenEditModal={onOpenEditModal}
              onToggleComplete={s => void confirmResult(s, s.result === '完了' ? '' : '完了')}
              feEvents={feEvents}
            />
          </div>
        </div>
      ) : (
      <div ref={tableWrapperRef} className="card-board-wrapper">
        <div
          className="card-board-zoom-inner"
          style={zoomLevel !== 100 ? {
            zoom: `${zoomLevel}%`,
            minHeight: `calc(100% / ${zoomLevel / 100})`,
            width: 'max-content',
            minWidth: '100%',
            display: 'flex',
            flexDirection: 'column',
          } : {
            width: '100%',
            minHeight: '100%',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
        {filteredStaff.map(member => {
          // 当日のこのスタッフ宛ての予定（sort_order昇順でソート）
          const byOrder = todaySchedules
            .filter(s => s.staff_id === member.id)
            .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
          const memberSchedules = finishedFirst ? orderFinishedFirst(byOrder) : byOrder;

          return (
            <div key={member.id} className={`staff-board-column${collapsible && collapsed.has(member.id) ? ' is-collapsed' : ''}${selectedStaffId === member.id ? ' is-selected' : ''}`}>
              <div
                className="board-column-header"
                {...(collapsible ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-expanded': !collapsed.has(member.id),
                  onClick: () => pressHeader(member.id),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      pressHeader(member.id);
                    }
                  },
                  'aria-pressed': onSelectStaff ? selectedStaffId === member.id : undefined,
                  title: onSelectStaff ? (selectedStaffId === member.id ? 'もう一度押すと選択を外して、地図を全員の広さに戻す' : '地図でこの人を見る') : collapsed.has(member.id) ? '開く' : 'たたむ',
                } : {})}
              >
                {member.avatar_url ? (
                  <img 
                    src={member.avatar_url} 
                    alt={member.name} 
                    className="staff-avatar" 
                    style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover' }} 
                  />
                ) : (
                  <div className="staff-avatar" style={{ backgroundColor: 'var(--primary)', width: '32px', height: '32px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: '0.85rem', fontWeight: 'bold' }}>
                    {nameOf(member).charAt(0).normalize('NFKC')}
                  </div>
                )}
                <span className="board-staff-name">{nameOf(member)}</span>
                {renderHeaderExtra ? renderHeaderExtra(member) : <span className="board-schedule-count">{memberSchedules.length}件の対応</span>}
                {collapsible && (onSelectStaff ? (
                  // 人を選べる画面（動態マップ）では、たたむ・開くはこの印だけで行う
                  <button
                    type="button"
                    className="board-collapse-btn"
                    title={collapsed.has(member.id) ? '開く' : 'たたむ'}
                    aria-label={collapsed.has(member.id) ? '開く' : 'たたむ'}
                    onClick={e => {
                      e.stopPropagation();
                      toggleCollapse(member.id);
                    }}
                    onKeyDown={e => e.stopPropagation()}
                  >
                    <ChevronDown size={16} className="board-collapse-icon" />
                  </button>
                ) : (
                  <ChevronDown size={16} className="board-collapse-icon" />
                ))}
              </div>
              {renderBelowHeader?.(member)}

              {!(collapsible && collapsed.has(member.id)) && (
              <div className="board-cards-list">
                {memberSchedules.length === 0 ? (
                  <div className="empty-board-slot">{emptyText ?? '予定はありません'}</div>
                ) : (
                  memberSchedules.map((schedule, idx) => {
                    const isCompleted = schedule.result === '完了';
                    const isMySchedule = schedule.staff_id === currentStaffId;
                    const isLrt = isLrtSchedule(schedule);
                    const canEdit = !isLrt && (canManageSchedules(currentUserRole) || isMySchedule);
                    // 並び替えは LRT の予定もできる（順番は LRT 側に保存する）
                    // 終わった順に自動で並べる画面では、終わった予定は動かさず、まだの予定は終わった予定より上へ動かさない
                    const isFinished = finishedFirst && isFinishedSchedule(schedule);
                    const canReorder = (canManageSchedules(currentUserRole) || isMySchedule) && !isFinished;
                    const prevFinished = finishedFirst && idx > 0 && isFinishedSchedule(memberSchedules[idx - 1]);

                    return (
                      <div
                        key={schedule.id}
                        draggable={canReorder}
                        onDragStart={(e) => handleDragStart(e, schedule)}
                        onDragOver={handleDragOver}
                        onDrop={(e) => {
                          if (isFinished) {
                            e.preventDefault();
                            setDraggedItem(null);
                            return;
                          }
                          handleDrop(e, schedule, memberSchedules);
                        }}
                        className={`schedule-item-card ${isLrt ? 'lrt-card' : ''} ${isCompleted ? 'completed' : ''} ${schedule.status === 'draft' ? 'draft-card' : ''} ${draggedItem?.id === schedule.id ? 'dragging' : ''}`}
                      >
                        {/* 左部：移動・順序 */}
                        <div className="card-drag-handle">
                          {canReorder && <GripVertical size={14} className="drag-icon" />}
                          <span className="card-order-number">{idx + 1}</span>
                          {canReorder && (
                            <div className="card-sort-buttons">
                              <button 
                                className="btn-sort-action"
                                disabled={idx === 0 || prevFinished}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveCard(schedule, 'up', memberSchedules);
                                }}
                                title="1つ上へ"
                              >
                                <ChevronUp size={12} />
                              </button>
                              <button 
                                className="btn-sort-action"
                                disabled={idx === memberSchedules.length - 1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveCard(schedule, 'down', memberSchedules);
                                }}
                                title="1つ下へ"
                              >
                                <ChevronDown size={12} />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* 中央部：詳細情報 */}
                        <div 
                          className="card-main-info" 
                          title={isLrt ? 'LRT（工事進行管理）の予定です。クリックで詳細を開きます' : undefined}
                          onClick={() => {
                            if (isLrt || canManageSchedules(currentUserRole)) {
                              onOpenEditModal(schedule);
                            } else if (isMySchedule) {
                              setReportSchedule(schedule);
                            }
                          }}
                        >
                          <div className="card-title-row">
                            {isLrt && <span className="lrt-badge">LRT</span>}
                            <span className="card-property-name">{schedule.property_name}</span>
                            <span className={`card-work-type-badge ${
                              schedule.work_type === '障害' ? 'bg-danger' : 
                              schedule.work_type === '工事' ? 'bg-warning' : 'bg-info'
                            }`}>
                              {schedule.work_type || '一般'}
                            </span>
                          </div>

                          <div className="card-meta-row">
                            <span className="card-meta-item">
                              <Clock size={12} /> {schedule.target_time || '指定なし'}
                            </span>
                            {schedule.area && (
                              <span className="card-meta-item">
                                <MapPin size={12} /> {schedule.area}
                              </span>
                            )}
                            {isCompleted && schedule.completed_at && (
                              <span className="card-completed-time-badge" title={`${schedule.completed_at} 完了`}>
                                <Check size={10} style={{ marginRight: '2px' }} />
                                {schedule.completed_at}
                                <span className="card-completed-word"> 完了</span>
                              </span>
                            )}
                          </div>

                          <div className="card-desc-box">
                            <p className="card-desc-text">{schedule.description || '※作業内容の記載なし'}</p>
                          </div>

                          {/* 備考の拠点の印（[__branch:tokyo__] など）は出さない（2026-12-21 上田さん「[__branch:tokyo__] これって何？」） */}
                          {(schedule.co_worker || cleanMetadata(schedule.notes)) && (
                            <div className="card-extra-row">
                              {schedule.co_worker && <span className="card-co-worker">同行: {schedule.co_worker}</span>}
                              {cleanMetadata(schedule.notes) && <span className="card-notes" title={cleanMetadata(schedule.notes)}>備考: {cleanMetadata(schedule.notes)}</span>}
                            </div>
                          )}
                        </div>

                        {/* 右部：完了切り替え */}
                        <div className="card-action-side">
                          {canEdit ? (
                            <Select
                              className="select-result"
                              value={schedule.result || ''}
                              onChange={(v) => void confirmResult(schedule, v)}
                              options={[
                                { value: '', label: '- 未定 -' },
                                { value: '作業中', label: '作業中' },
                                { value: '完了', label: '完了' },
                                { value: 'キャンセル', label: 'キャンセル' },
                              ]}
                              aria-label="結果"
                            />
                          ) : (
                            <span className={`status-badge-text ${
                              schedule.result === '完了' ? 'text-success' : 
                              schedule.result === '作業中' ? 'text-warning' : 'text-secondary'
                            }`}>
                              {schedule.result || '未定'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              )}
            </div>
          );
        })}
        </div>
      </div>
      )}

      {reportSchedule && (
        <ReportModal
          isOpen={!!reportSchedule}
          onClose={() => setReportSchedule(null)}
          schedule={reportSchedule}
          onSave={async (scheduleId, result, startedAt, completedAt, reportNotes) => {
            await onUpdateResult(scheduleId, result, startedAt, completedAt, reportNotes);
            setReportSchedule(null);
          }}
        />
      )}
      {confirmElement}
    </div>
  );
};
