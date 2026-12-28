// アルコールチェックの直しの画面 4 つと、未測定メールを送る前の確認（直しの 4 つは FE動態の OverrideModal・LinkNameModal・LinkReservationModal・DriverChangesModal を移したもの）。
// 見た目の枠は確認のポップ（shared/ConfirmDialog.css の cd-*）と同じ。書きかけのときは、外側や Esc で閉じない（「やめる」で閉じる）。
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';
import { Select } from './shared/Select';
import { Spinner } from './shared/Spinner';
import { StaffAvatar } from './ScheduleCards';
import { AC_CATEGORY_META, AC_CATEGORY_ORDER, AC_CHANGE_META, AC_SOURCE_LABEL } from '../utils/alcohol/meta';
import type { AcEdit } from '../utils/alcohol/edit';
import { NOTICE_TIMING_LABEL, type NoticeTiming } from '../utils/alcohol/notice';
import type { AcCategory, AcDriver, AcDriverChange, AcReservation, AcRow, AcUnresolved } from '../utils/alcohol/types';
import { compareByEmployeeCode, type DriverStaffLookup } from '../utils/alcohol/staffMatch';
import './shared/ConfirmDialog.css';
import './AlcoholEditDialogs.css';

interface Base {
  /** 保存する。失敗したら投げる（画面に理由を出す） */
  onSave: (edit: AcEdit) => Promise<void>;
  onClose: () => void;
}

/** 保存中・失敗の状態を持つ */
const useSaving = (onSave: Base['onSave']) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (edit: AcEdit) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(edit);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };
  return { saving, error, run };
};

function DialogShell({ title, wide, dirty, saving, error, onClose, actions, children }: {
  title: string;
  wide?: boolean;
  /** 書きかけ。外側・Esc で閉じない */
  dirty: boolean;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  actions: ReactNode;
  children: ReactNode;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const canDismiss = !dirty && !saving;
  useEffect(() => cancelRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // プルダウンの一覧が開いているときの Esc は、一覧を閉じるだけにする
      if (e.key !== 'Escape' || document.querySelector('.select-panel')) return;
      e.preventDefault();
      e.stopPropagation();
      if (canDismiss) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [canDismiss, onClose]);
  return createPortal(
    <div className="cd-backdrop" onMouseDown={e => { if (canDismiss && e.target === e.currentTarget) onClose(); }}>
      <div className={`cd-panel alc-dialog${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="cd-title">{title}</div>
        <div className="cd-body">{children}</div>
        {error && <div className="alc-dialog-error" role="alert"><AlertTriangle size={16} aria-hidden /><span>{error}</span></div>}
        <div className="cd-actions">
          <button ref={cancelRef} type="button" className="cd-btn" onClick={onClose} disabled={saving}>やめる</button>
          {actions}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function SaveButton({ label, saving, disabled, onClick }: { label: string; saving: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="cd-btn cd-ok" onClick={onClick} disabled={saving || disabled} aria-label={label}>
      {saving ? <Spinner size={16} /> : label}
    </button>
  );
}

/** 区分を理由つきで直す・直したのを取り消す */
export function OverrideDialog({ row, date, dateText, onSave, onClose }: Base & { row: AcRow; date: string; dateText: string }) {
  const [category, setCategory] = useState<AcCategory>(row.category);
  const [reason, setReason] = useState('');
  const { saving, error, run } = useSaving(onSave);
  return (
    <DialogShell
      title={`${row.name} の区分を直す`}
      dirty={category !== row.category || reason.trim() !== ''}
      saving={saving}
      error={error}
      onClose={onClose}
      actions={
        <>
          {row.overridden && <button type="button" className="cd-btn" disabled={saving} title="自動の判定に戻す" onClick={() => void run({ action: 'clear_override', date, driver_id: row.driver.id })}>修正を取り消す</button>}
          <SaveButton label="保存" saving={saving} disabled={!reason.trim()} onClick={() => void run({ action: 'set_override', date, driver_id: row.driver.id, category, reason: reason.trim() })} />
        </>
      }
    >
      <div>{dateText}</div>
      <div className="alc-dialog-field">
        <span className="cd-input-label">区分</span>
        <Select<AcCategory> value={category} onChange={setCategory} disabled={saving} aria-label="区分" options={AC_CATEGORY_ORDER.map(c => ({ value: c, label: AC_CATEGORY_META[c].label }))} />
      </div>
      <label className="cd-input">
        <span className="cd-input-label">理由<span className="cd-required">必須</span></span>
        <textarea rows={3} maxLength={500} value={reason} disabled={saving} onChange={e => setReason(e.target.value)} placeholder="例: 電車で移動するため車は使わない" aria-required />
      </label>
    </DialogShell>
  );
}

/** 運転者を選ぶプルダウン。候補（同じ姓の人）を先に、それぞれ社員番号の順（FE動態と同じ） */
function DriverSelect({ drivers, candidates = [], staffOf, value, onChange, disabled }: {
  drivers: AcDriver[];
  candidates?: string[];
  staffOf: DriverStaffLookup;
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
}) {
  const options = useMemo(() => {
    const list = drivers.map(d => {
      const member = staffOf(d);
      return { d, member, name: `${d.last_name} ${d.first_name}`, code: member?.employee_code ?? undefined, hit: candidates.includes(d.id) };
    });
    list.sort((a, b) => Number(b.hit) - Number(a.hit) || compareByEmployeeCode(a, b));
    return list.map(x => ({ value: x.d.id, label: x.hit ? `${x.name}（候補）` : x.name, selectedLabel: x.name, icon: <StaffAvatar member={x.member} name={x.name} size={20} /> }));
  }, [drivers, candidates, staffOf]);
  return (
    <div className="alc-dialog-field">
      <span className="cd-input-label">運転者<span className="cd-required">必須</span></span>
      <Select value={value} onChange={onChange} options={options} disabled={disabled} placeholder="運転者を選ぶ" aria-label="運転者" maxPanelHeight={320} />
    </div>
  );
}

/** 誰か決められない名前を運転者に紐付ける */
export function LinkNameDialog({ target, drivers, staffOf, onSave, onClose }: Base & { target: AcUnresolved; drivers: AcDriver[]; staffOf: DriverStaffLookup }) {
  const [driverId, setDriverId] = useState('');
  const { saving, error, run } = useSaving(onSave);
  const alive = useMemo(() => drivers.filter(d => d.status === 'active'), [drivers]);
  return (
    <DialogShell
      title={`「${target.raw}」は誰か`}
      dirty={driverId !== ''}
      saving={saving}
      error={error}
      onClose={onClose}
      actions={<SaveButton label="紐付ける" saving={saving} disabled={!driverId} onClick={() => void run({ action: 'link_name', source: target.source, raw_name: target.raw, driver_id: driverId })} />}
    >
      <div>出どころ: {AC_SOURCE_LABEL[target.source]}</div>
      <div>一度紐付けると、同じ書き方は次からこの人として判定します。</div>
      <DriverSelect drivers={alive} candidates={target.candidates} staffOf={staffOf} value={driverId} onChange={setDriverId} disabled={saving} />
    </DialogShell>
  );
}

/** 運転者の分からない Fun-navi の予約に、運転者を紐付ける */
export function LinkReservationDialog({ rsv, timeText, siblings, drivers, staffOf, onSave, onClose }: Base & {
  rsv: AcReservation;
  timeText: string;
  /** 同じ利用目的の、まだ紐付けていないほかの予約 */
  siblings: AcReservation[];
  drivers: AcDriver[];
  staffOf: DriverStaffLookup;
}) {
  const [driverId, setDriverId] = useState('');
  const [withSiblings, setWithSiblings] = useState(true);
  const { saving, error, run } = useSaving(onSave);
  const alive = useMemo(() => drivers.filter(d => d.status === 'active' && !d.excluded), [drivers]);
  const rsvNos = [rsv.rsv_no, ...(withSiblings ? siblings.map(s => s.rsv_no) : [])];
  return (
    <DialogShell
      title="この予約は誰が運転するか"
      dirty={driverId !== ''}
      saving={saving}
      error={error}
      onClose={onClose}
      actions={<SaveButton label="紐付ける" saving={saving} disabled={!driverId} onClick={() => void run({ action: 'link_reservations', rsv_nos: rsvNos, driver_id: driverId })} />}
    >
      <div className="alc-dialog-target">{rsv.facility}</div>
      <div>{timeText} / 利用目的「{rsv.purpose || 'なし'}」</div>
      <div>紐付けた人は、この予約の運転前・運転後の測定の対象になります。</div>
      <DriverSelect drivers={alive} staffOf={staffOf} value={driverId} onChange={setDriverId} disabled={saving} />
      {siblings.length > 0 && (
        <label className="alc-dialog-check">
          <input type="checkbox" checked={withSiblings} disabled={saving} onChange={e => setWithSiblings(e.target.checked)} />
          <span>同じ利用目的のほかの予約（{siblings.length} 件）にもまとめて紐付ける</span>
        </label>
      )}
    </DialogShell>
  );
}

/** 未測定メールを送る前の確認。押すと本人に届き、取り消せないので 1 回はさむ（2026-12-28 上田さん） */
export function NoticeSendDialog({ row, timing, date, dateText, onSave, onClose }: Base & { row: AcRow; timing: NoticeTiming; date: string; dateText: string }) {
  const { saving, error, run } = useSaving(onSave);
  return (
    <DialogShell
      title="未測定のメールを送る"
      dirty={false}
      saving={saving}
      error={error}
      onClose={onClose}
      actions={<SaveButton label="送る" saving={saving} onClick={() => void run({ action: 'notice_send', date, driver_id: row.driver.id, timing })} />}
    >
      <div className="alc-dialog-target">{row.name}さん</div>
      <div>{dateText}の{NOTICE_TIMING_LABEL[timing]}の測定がまだです、というメールを本人に送ります。</div>
      {timing === 'after' && !row.before.done && <div>運転前も記録がありません。車を使ったかを確かめてから送ってください。</div>}
      <div>1〜2 分ほど（19:00〜翌 8:00 は 15 分ほど）で届きます。送ったあとは取り消せません。</div>
    </DialogShell>
  );
}

const describe = (v: AcDriverChange['before']) => (v ? [v.name, v.email, v.status].filter(Boolean).join(' / ') : '—');
const when = (iso: string) => {
  const t = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(t.getMonth() + 1)}/${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
};

/** スリーゼロの名簿の変更を見て、まとめて確認済みにする */
export function ChangesDialog({ changes, onSave, onClose }: Base & { changes: AcDriverChange[] }) {
  const { saving, error, run } = useSaving(onSave);
  return (
    <DialogShell
      title="スリーゼロの名簿の変更"
      wide
      dirty={false}
      saving={saving}
      error={error}
      onClose={onClose}
      actions={<SaveButton label="すべて確認済みにする" saving={saving} onClick={() => void run({ action: 'ack_changes', ids: changes.map(c => c.id) })} />}
    >
      <div>「付け替え」は、同じアカウントのまま別の人の氏名・メールに変わったものです。この人に紐付けていた名前は無効になっているので、必要なら紐付け直してください。</div>
      <ul className="alc-changes">
        {changes.map(c => (
          <li key={c.id} className="alc-change">
            <span className={`alc-badge tone-${AC_CHANGE_META[c.kind].tone}`}>{AC_CHANGE_META[c.kind].label}</span>
            <span className="alc-change-text">{describe(c.before)} → {describe(c.after)}</span>
            <span className="alc-num">{when(c.detected_at)}</span>
          </li>
        ))}
      </ul>
    </DialogShell>
  );
}
