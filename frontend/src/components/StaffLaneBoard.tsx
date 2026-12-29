import React, { useCallback, useMemo, useState } from 'react';
import { BadgeCheck, Check, ClipboardList, HardHat, Lock, PackagePlus, Plus, Repeat2, Stethoscope, Tag } from 'lucide-react';
import type { Schedule, Staff } from '../types';
import { compareSchedules, findScheduleStaff, normalizeTargetTime, isLrtSchedule } from '../types';
import { progressOf, statusMeta, summarizeDescription, workTypeKey, type Progress } from '../utils/scheduleDisplay';
import type { FeEvent } from '../utils/feEvents';
import { StaffAvatar } from './ScheduleCards';
import { usePlaceLabel, type PlaceLabel } from '../utils/usePlaceLabel';
import { placeKeyOf } from '../utils/areaNeighbors';
import { stageOf, STAGE_TEXT, type Stage } from '../utils/stage';
import { placeTone, placeToneTitle } from '../utils/placeTone';
import { compareLanes } from '../utils/laneOrder';
import { ProgressMenu, type StatusHistoryItem } from './ProgressMenu';
import { isFinishedSchedule, orderFinishedFirst } from '../utils/finishedOrder';
import { personNameLines } from '../utils/personName';
import { isGhost } from '../utils/askDraft';
import './StaffLaneBoard.css';

/** 担当が入っていない予定のまとめ */
export const UNASSIGNED = '担当未定';

const PROGRESS_LABEL: Record<Progress, string> = { todo: '未着手', working: '対応中', done: '完了' };

/** ドライバーとスパナ（アフタートラブル＝障害）。lucide に無いので同じ線の太さで描く */
const ScrewdriverWrench: React.FC<{ size?: number }> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {/* スパナ（右上 → 左下） */}
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a6 6 0 0 1-7.9 7.9l-6.6 6.6a2.1 2.1 0 0 1-3-3l6.6-6.6a6 6 0 0 1 7.9-7.9z" />
    {/* ドライバー（左上 → 右下） */}
    <path d="M3 3l2 2" />
    <path d="M5 5l6 6" />
    <path d="M13 13l2.5-1 5.6 5.6a1.8 1.8 0 0 1-2.5 2.5L13 14.5z" />
  </svg>
);

/** 種別のアイコン（色は種類ごと。赤・緑は使わない）。名前はカーソルを乗せると出る
 *  障害（アフタートラブル）＝ドライバーとスパナ／工事（コンストラクション）＝ヘルメット／定期・保守＝診断 */
const WT_ICON: Record<string, React.FC<{ size?: number }>> = {
  fault: ScrewdriverWrench,
  second: Repeat2,
  approved: BadgeCheck,
  construct: HardHat,
  install: PackagePlus,
  periodic: Stethoscope,
  survey: ClipboardList,
  other: Tag,
};

/** 訪問カードの中身（カード表示と時間軸で共通）:
 *  1 行目 番号・号機・時間指定 ／ 2 行目 種別のアイコン・物件名 ／ 3 行目 作業内容の要約 ／ 4 行目 場所のバッジ（区・市と、県・方面の色の丸）
 *  番号の丸の色が対応状況（未着手＝紫・対応中＝赤・完了＝緑・結果が NG＝橙）。種別は種類ごとの色のアイコン。「必ず」はオレンジ。仮の予定は点線の枠
 *  終わった予定（完了・NG）は、4 行目の左に終わった時刻（✓ 11:57）を出す（どのカードでも同じ位置。2026-12-18 上田さん） */
export const VisitCardBody: React.FC<{ schedule: Schedule; no: number; noLabel?: string; progress: Progress; stage?: Stage; lock?: boolean; timeOverride?: string; grip?: boolean; place?: PlaceLabel }> = ({ schedule: s, no, noLabel, progress, stage, lock, timeOverride, grip, place: placeProp }) => {
  const time = normalizeTargetTime(s.target_time);
  const summary = summarizeDescription(s.description);
  const place = placeProp !== undefined ? placeProp : placeTone(s.prefecture || '', s.area || '');
  const wtKey = workTypeKey(s.work_type);
  const WtIcon = WT_ICON[wtKey];
  const doneAt = isFinishedSchedule(s) ? (s.completed_at || '').trim().slice(0, 5) : '';
  void grip; // ドラッグはカード全体で受ける（つまみのアイコンは出さない）
  return (
    <>
      <div className="lane-card-top">
        <span className={`lane-no p-${progress}${stage ? ` s-${stage}` : ''}${s.result === 'NG' ? ' is-ng' : ''}`} title={s.result === 'NG' ? 'NG' : stage ? STAGE_TEXT[stage] : PROGRESS_LABEL[progress]}>{noLabel ?? no}</span>
        <span className="lane-unit">{s.unit_number || ''}</span>
        {time === '必ず' ? <span className="lane-must">必ず</span> : (time || timeOverride) ? <span className={`lane-time${time ? ' is-set' : ''}`} title={time || timeOverride || undefined}>{time || timeOverride}</span> : null}
        {lock && <Lock size={12} className="lane-lock" />}
      </div>
      <div className="lane-property-row">
        {s.work_type && WtIcon && (
          <span className={`lane-wt-icon wt-${wtKey}`} title={s.work_type} aria-label={s.work_type}>
            <WtIcon size={12} />
          </span>
        )}
        <span className="lane-property">{isLrtSchedule(s) && <span className="lrt-badge">LRT</span>}{s.property_name}</span>
      </div>
      <div className="lane-summary-line">{summary || '\u00a0'}</div>
      <div className="lane-place">
        {doneAt && (
          <span className={`lane-done-at${s.result === 'NG' ? ' is-ng' : ''}`} title={`${s.result === 'NG' ? 'NG' : '完了'} ${doneAt}`}>
            <Check size={12} />
            <span className="lane-done-at-time">{doneAt}</span>
          </span>
        )}
        {place ? (
          <span className="lane-place-chip" data-place={placeKeyOf(place) || undefined} title={placeToneTitle(place)} style={{ '--place-color': place.color } as React.CSSProperties}>
            {/* \u4e38\u30fb\u67a0\u7dda\u30fb\u8584\u3044\u80cc\u666f\u306f\u770c\u306e\u8272\uff08\u770c\u3054\u3068\u306b 1 \u8272\uff09 */}
            <span className="lane-place-dot" aria-hidden="true" />
            <span className="lane-place-text">{place.areaLabel || place.prefLabel}</span>
          </span>
        ) : '\u00a0'}
      </div>
    </>
  );
};

// 予定表のカード表示（配車計画のリスト表示を手本にした形）:
// 1 人 1 行。左に担当（顔・名前・件数・完了数）、右にその日の訪問を順番どおり横に並べる。
// カードはドラッグで並べ替えられる（同じ人の行の中だけ）。ダブルクリック／鉛筆で編集。

type LockInfo = { userEmail: string; userName: string; startedAt: number; sessionId?: string; mode?: string };

interface Props {
  schedules: Schedule[];
  staff: Staff[];
  canEdit: boolean;
  activeLocks: Record<number, LockInfo>;
  onOpenEditModal: (s: Schedule) => void;
  onReorder?: (orders: { id: number | string; sort_order: number }[]) => Promise<void>;
  feEvents?: FeEvent[];
  /** 対応状況を変える（管理側。カードの右クリック） */
  onSetProgress?: (s: Schedule, p: Progress) => Promise<void>;
  loadStatusHistory?: (s: Schedule) => Promise<StatusHistoryItem[]>;
  /** その人の予定を追加する（人の名前の横の ＋。予定管理者だけ） */
  onAddForStaff?: (staffName: string, targetTime?: string) => void;
  /** エリアの読み方を外から渡す（月間予定表のように日の数だけ並べるとき、物件の住所の読み込みを 1 回にまとめる） */
  placeOf?: (s: Schedule) => PlaceLabel;
}

interface Lane {
  key: string;
  name: string;
  member?: Staff;
  course: number;
  items: Schedule[];
}

const NO_EVENTS: FeEvent[] = [];
const NO_SCHEDULES: Schedule[] = [];

export const StaffLaneBoard: React.FC<Props> = ({ schedules, staff, canEdit, activeLocks, onOpenEditModal, onReorder, feEvents = NO_EVENTS, onSetProgress, loadStatusHistory, onAddForStaff, placeOf: placeOfProp }) => {
  const [drag, setDrag] = useState<{ lane: string; id: number | string } | null>(null);
  const [overId, setOverId] = useState<number | string | null>(null);
  const ownPlaceOf = usePlaceLabel(placeOfProp ? NO_SCHEDULES : schedules);
  const placeOf = placeOfProp ?? ownPlaceOf;
  // 右クリックで開く対応状況のメニュー
  const [menu, setMenu] = useState<{ s: Schedule; x: number; y: number } | null>(null);
  const menuId = menu?.s.id;
  const loadMenuHistory = useCallback(async () => {
    const target = schedules.find(x => x.id === menuId);
    return target && loadStatusHistory ? loadStatusHistory(target) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuId, loadStatusHistory]);
  const closeMenu = useCallback(() => setMenu(null), []);

  const lanes = useMemo<Lane[]>(() => {
    const map = new Map<string, Lane>();
    for (const s of schedules) {
      // 担当の ID が無くても、名前がマスタの人に当たればその人（例: 高田）
      const member = findScheduleStaff(staff, s);
      // 担当未定（担当も名前も無い予定）の行は出さない。表の画面で見る（2026-12-18 上田さん「担当未定はいらない」）
      if (!member && !(s.staff_name || '').trim()) continue;
      const name = member ? member.name : s.staff_name || UNASSIGNED;
      const key = member ? `id-${member.id}` : `n-${name}`;
      if (!map.has(key)) {
        const c = Number(member?.default_course ?? s.course);
        map.set(key, { key, name, member, course: Number.isFinite(c) && String(member?.default_course ?? s.course ?? '').trim() !== '' ? c : Infinity, items: [] });
      }
      map.get(key)!.items.push(s);
    }
    for (const l of map.values()) {
      // 行動予定表の行の順（取り込みが sort_order に入れる。完了した行を上へ動かした順など）。アプリで並べ替えたらその順
      l.items.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || compareSchedules(a, b));
      // 終わった予定（完了・NG）は左にまとめ、終わった時刻の早い順に並べる。まだの予定はその右に上の順のまま
      // （動態マップの作業カードと同じ。2026-12-18 上田さん「完了時間順に並びたい」）
      l.items = orderFinishedFirst(l.items);
    }
    // 社員（写真あり→なし、社員番号順）→ 委託 → 協力会社など → 担当未定
    return [...map.values()].sort(compareLanes(UNASSIGNED));
  }, [schedules, staff]);

  if (lanes.length === 0) return <div className="lane-empty">登録された予定はありません</div>;

  const totalVisits = schedules.filter(s => s.status !== 'cancelled' && !isGhost(s)).length;
  const doneVisits = schedules.filter(s => s.result === '完了').length;

  const drop = async (lane: Lane, targetId: number | string) => {
    if (!drag || drag.lane !== lane.key || drag.id === targetId || !onReorder) return;
    // 終わった予定は終わった順で自動に並ぶので、並べ替えるのはまだの予定どうしだけ
    const target = lane.items.find(x => x.id === targetId);
    if (!target || isFinishedSchedule(target)) return;
    const list = [...lane.items];
    const from = list.findIndex(x => x.id === drag.id);
    const to = list.findIndex(x => x.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    await onReorder(list.map((x, i) => ({ id: x.id, sort_order: i })));
  };

  return (
    <div className="lane-board">
      {/* 時間軸と同じ高さの見出し行（切り替えても行の位置が動かないように） */}
      <div className="lane-head">
        <span className="lane-head-person">担当</span>
        <span className="lane-head-note">訪問（順番どおり）</span>
      </div>
      {lanes.map(lane => {
        const done = lane.items.filter(x => x.result === '完了').length;
        const live = lane.items.filter(x => x.status !== 'cancelled' && !isGhost(x)).length;
        return (
          <div key={lane.key} className="lane-row">
            <div className="lane-person">
              <StaffAvatar member={lane.member} name={lane.name} size={30} />
              <span className="lane-person-text">
                <span className="lane-name" title={lane.name}>{personNameLines(lane.name).map((l, i) => <span key={i} className="lane-name-line">{l}</span>)}</span>
                <span className="lane-meta"><b>{live}</b>件・完了 <b>{done}</b></span>
              </span>
              {onAddForStaff && lane.member && (
                <button
                  type="button"
                  className="lane-add-btn"
                  title={`${lane.name} さんの予定を追加`}
                  aria-label={`${lane.name} さんの予定を追加`}
                  onClick={() => onAddForStaff(lane.member!.name)}
                >
                  <Plus size={16} />
                </button>
              )}
            </div>
            <div className="lane-cards">
              {lane.items.map((s, idx) => {
                const meta = statusMeta(s.status);
                const time = normalizeTargetTime(s.target_time);
                const progress = progressOf(s, feEvents);
                const stage = stageOf(s, feEvents);
                const isDone = progress === 'done';
                const lock = typeof s.id === 'number' ? activeLocks[s.id] : undefined;
                const draggable = canEdit && !!onReorder && !lock && !isFinishedSchedule(s);
                return (
                  <div
                    key={s.id}
                    data-sid={String(s.id)}
                    className={`lane-card tone-${meta.tone} p-${progress} s-${stage}${isDone ? ' is-done' : ''}${overId === s.id && drag?.lane === lane.key ? ' is-drop' : ''}`}
                    draggable={draggable}
                    onDragStart={e => {
                      setDrag({ lane: lane.key, id: s.id });
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={e => {
                      if (drag?.lane === lane.key && !isFinishedSchedule(s)) {
                        e.preventDefault();
                        setOverId(s.id);
                      }
                    }}
                    onDragLeave={() => setOverId(o => (o === s.id ? null : o))}
                    onDrop={e => {
                      e.preventDefault();
                      setOverId(null);
                      void drop(lane, s.id);
                      setDrag(null);
                    }}
                    onDragEnd={() => {
                      setDrag(null);
                      setOverId(null);
                    }}
                    onContextMenu={e => {
                      if (!onSetProgress) return;
                      e.preventDefault();
                      setMenu({ s, x: e.clientX, y: e.clientY });
                    }}
                    onDoubleClick={() => {
                      if (!canEdit) return;
                      if (lock) {
                        alert(`現在、${lock.userName} さんがこの予定を編集中です。\n同時に変更することはできません。`);
                        return;
                      }
                      onOpenEditModal(s);
                    }}
                    title={`${idx + 1}. ${time || '時間指定なし'} ${s.unit_number || ''} ${s.property_name}\n${s.work_type || ''} ${s.description || ''}\n${canEdit ? `ダブルクリックで編集・${isFinishedSchedule(s) ? '終わった順に自動で並ぶ' : 'ドラッグで並べ替え'}・右クリックで対応状況` : ''}`}
                  >
                    <VisitCardBody schedule={s} no={idx + 1} progress={progress} stage={stage} lock={!!lock} grip={draggable} place={placeOf(s)} />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {menu && onSetProgress && (
        <ProgressMenu
          at={{ x: menu.x, y: menu.y }}
          title={`${menu.s.unit_number || ''} ${menu.s.property_name}`.trim()}
          current={progressOf(menu.s, feEvents)}
          onSelect={p => onSetProgress(menu.s, p)}
          loadHistory={loadMenuHistory}
          onClose={closeMenu}
        />
      )}
      <div className="lane-summary">
        担当 <b>{lanes.length}</b>人 ・ 訪問 <b>{totalVisits}</b>件 ・ 完了 <b>{doneVisits}</b>件
      </div>
    </div>
  );
};
