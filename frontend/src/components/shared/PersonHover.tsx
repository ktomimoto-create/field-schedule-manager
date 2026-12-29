import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, CalendarDays, IdCard, Mail, MapPin, Phone } from 'lucide-react';
import type { Staff } from '../../types';
import { BRANCH_NAMES, branchFromDepartment, resolveStaffBranch } from '../../types';
import type { ProfileCard } from '../../utils/staffBranch';
import type { PersonDayCount } from '../../utils/personDay';
import { PRESENCE_LABEL, type PresenceState } from '../../utils/presenceState';
import { PresenceDot } from './PresenceDot';
import './PersonHover.css';

// 人の名前（表の対応者・同行者、公休、全体事項）にカーソルを乗せたときに出す、その人の情報カード。
// 少し待ってから出し、カードの上にもカーソルを移せる（電話番号などを選んでコピーできる）。

const OPEN_DELAY_MS = 300;
const CLOSE_DELAY_MS = 150;
const CARD_WIDTH = 300;
const GAP = 6;

interface Props {
  /** 名簿の人（名簿にいなければ undefined） */
  member?: Staff;
  /** メンバーにいない人のエンジ名簿の行（あれば顔・所属・電話・メールを出す） */
  profile?: ProfileCard;
  /** 画面に出ている名前（名簿にいないときの見出し） */
  name: string;
  /** その日の予定の件数（カードを開いたときに数える。出さないときは undefined） */
  getCount?: () => PersonDayCount;
  /** 件数の日付（例: 12/18） */
  dateLabel?: string;
  /** オンラインの状態（オンラインの人の一覧で出す。detail は「最後の操作 今日 09:15」） */
  presence?: { state: PresenceState; detail?: string };
  /** 名前を押したらカードを閉じる（押すと名前を直す欄が出るとき。欄に重ならないように） */
  closeOnPress?: boolean;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

interface Pos { left: number; top: number; place: 'below' | 'above' }

export const PersonHover: React.FC<Props> = ({ member, profile, name, getCount, dateLabel, presence, closeOnPress, children, className, style }) => {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);

  const clearTimers = () => {
    if (openTimer.current) window.clearTimeout(openTimer.current);
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  };

  const scheduleOpen = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
    if (open || openTimer.current) return;
    openTimer.current = window.setTimeout(() => {
      openTimer.current = null;
      setOpen(true);
    }, OPEN_DELAY_MS);
  };

  const scheduleClose = () => {
    if (openTimer.current) window.clearTimeout(openTimer.current);
    openTimer.current = null;
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setOpen(false);
      setPos(null);
    }, CLOSE_DELAY_MS);
  };

  const closeNow = useCallback(() => {
    clearTimers();
    setOpen(false);
    setPos(null);
  }, []);

  useEffect(() => () => clearTimers(), []);

  // 出したあとで高さを測り、下に入らなければ上に出す。左右は画面の中に収める
  useLayoutEffect(() => {
    if (!open || !anchorRef.current) return;
    const r = anchorRef.current.getBoundingClientRect();
    const h = cardRef.current?.offsetHeight ?? 220;
    const below = r.bottom + GAP + h + 8 <= window.innerHeight || r.top - GAP - h < 8;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - CARD_WIDTH - 8);
    setPos({ left, top: below ? r.bottom + GAP : r.top - GAP - h, place: below ? 'below' : 'above' });
  }, [open]);

  // スクロールしたら閉じる（名前とカードの位置がずれるため）
  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', closeNow, true);
    return () => window.removeEventListener('scroll', closeNow, true);
  }, [open, closeNow]);

  const outsider = !member && profile ? profile : undefined;
  const title = member?.full_name || member?.name || outsider?.display_name?.trim() || name;
  const outsiderBranch = outsider ? branchFromDepartment(outsider.department) : undefined;
  const branch = member ? BRANCH_NAMES[resolveStaffBranch(member)] : outsiderBranch ? BRANCH_NAMES[outsiderBranch] : null;
  const affiliation = [member?.department ?? outsider?.department, member?.section ?? outsider?.section].filter(Boolean).join(' / ');
  const faceUrl = member?.avatar_url || outsider?.avatar_url || undefined;
  const count = open && getCount ? getCount() : undefined;

  return (
    <span
      ref={anchorRef}
      className={`person-hover ${className || ''}`}
      style={style}
      data-person-hover=""
      onMouseEnter={scheduleOpen}
      onMouseLeave={scheduleClose}
      onMouseDown={closeOnPress ? closeNow : undefined}
    >
      {children}
      {open && createPortal(
        <div
          ref={cardRef}
          className={`person-card ${pos ? `is-${pos.place}` : 'is-measuring'}`}
          style={{ width: CARD_WIDTH, left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
          role="dialog"
          aria-label={`${title} の情報`}
          data-person-hover=""
          onMouseEnter={scheduleOpen}
          onMouseLeave={scheduleClose}
          onMouseDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          onDoubleClick={e => e.stopPropagation()}
        >
          <div className="person-card-head">
            {faceUrl ? (
              <img className="person-card-face" src={faceUrl} alt="" />
            ) : (
              <span className="person-card-face is-initial">{title.substring(0, 1)}</span>
            )}
            <div className="person-card-title">
              <span className="person-card-name">{title}</span>
              {branch && (
                <span className="person-card-branch"><MapPin size={12} />{branch}</span>
              )}
              {presence && (
                <span className="person-card-branch">
                  <PresenceDot state={presence.state} />
                  {PRESENCE_LABEL[presence.state]}{presence.detail ? `（${presence.detail}）` : ''}
                </span>
              )}
            </div>
          </div>

          {member ? (
            <dl className="person-card-rows">
              <dt><Building2 size={16} />所属</dt>
              <dd>{affiliation || <span className="person-card-none">名簿に無し</span>}</dd>
              <dt><Phone size={16} />電話</dt>
              <dd className="person-card-num">{member.telephone || <span className="person-card-none">名簿に無し</span>}</dd>
              <dt><Mail size={16} />メール</dt>
              <dd className="person-card-mail">{member.email || <span className="person-card-none">未登録</span>}</dd>
              <dt><IdCard size={16} />社員番号</dt>
              <dd className="person-card-num">{member.employee_code || <span className="person-card-none">未登録</span>}</dd>
            </dl>
          ) : outsider ? (
            <>
              <dl className="person-card-rows">
                <dt><Building2 size={16} />所属</dt>
                <dd>{affiliation || <span className="person-card-none">名簿に無し</span>}</dd>
                <dt><Phone size={16} />電話</dt>
                <dd className="person-card-num">{outsider.telephone || <span className="person-card-none">名簿に無し</span>}</dd>
                <dt><Mail size={16} />メール</dt>
                <dd className="person-card-mail">{outsider.email || <span className="person-card-none">未登録</span>}</dd>
              </dl>
              <p className="person-card-missing">予定表のメンバーには未登録です（名前から名簿の人を出しています）</p>
            </>
          ) : (
            <p className="person-card-missing">予定表のメンバーに登録がありません</p>
          )}

          {count && (
            <div className="person-card-day">
              <CalendarDays size={16} />
              <span className="person-card-day-label">{dateLabel ? `${dateLabel} の予定` : 'この日の予定'}</span>
              <span className="person-card-day-counts">
                対応 <b className="person-card-num">{count.lead}</b> 件
                <span className="person-card-day-done">（完了 <b className="person-card-num">{count.leadDone}</b>）</span>
                ・同行 <b className="person-card-num">{count.co}</b> 件
              </span>
            </div>
          )}
        </div>,
        document.body,
      )}
    </span>
  );
};
