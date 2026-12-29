import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import type { Staff } from '../../types';
import { getShortName } from '../../types';
import { filterPeople, normalizeForSearch } from '../../utils/peoplePicker';
import { tidyConsignName } from '../../utils/consignNames';
import './PeoplePicker.css';

// 人を打って選ぶ入力欄（予定の対応者・同行者）。
// - 名前の一部を打つと候補が出る。↑↓で選び Enter で決める。候補に無い名前も Enter で入れられる（マスタに無い人）
// - multiple: 選んだ人を札で並べる（同行者）。Backspace で最後の札を外す
// - 単数（対応者）: 選んだ人の名前を欄に出す。空にすると未設定（フリー）
// 候補の欄は body に出す（予定の画面の外側クリックで閉じないよう、class は select-panel を付ける）

interface Props {
  staff: Staff[];
  /** 単数: 名前。multiple: 選んだ人の名前の配列 */
  value: string | string[];
  onChange: (value: string | string[]) => void;
  multiple?: boolean;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  /** 候補に出さない人（同行者の候補から対応者を外すなど） */
  exclude?: string[];
  /** 名簿の人のあとに出す委託先の名前（最近の予定で使った「ALSOK大阪」など。単数のときだけ） */
  consignNames?: string[];
  'aria-label'?: string;
}

const NO_NAMES: string[] = [];

export const PeoplePicker: React.FC<Props> = ({
  staff,
  value,
  onChange,
  multiple = false,
  placeholder,
  disabled,
  id,
  exclude = [],
  consignNames = NO_NAMES,
  'aria-label': ariaLabel,
}) => {
  const selected = useMemo(() => (Array.isArray(value) ? value : value ? [value] : []), [value]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 単数のときは、打っていない間は選んだ人の名前を欄に出す
  const text = multiple ? query : open ? query : selected[0] || '';

  const candidates = useMemo(
    () => filterPeople(staff, query, [...(multiple ? selected : []), ...exclude]),
    [staff, query, selected, exclude, multiple]
  );
  const consigns = useMemo(() => {
    if (multiple) return NO_NAMES;
    const q = normalizeForSearch(query);
    // 「sok大阪」と打っても「ALSOK大阪」に当てる
    const tidy = normalizeForSearch(tidyConsignName(query));
    return consignNames.filter(n => {
      const k = normalizeForSearch(n);
      return !q || k.includes(q) || k.includes(tidy);
    });
  }, [consignNames, query, multiple]);
  const typed = multiple ? query.trim() : tidyConsignName(query);
  // 候補に無い名前（マスタに無い人）を入れる行
  const canAddFree = !!typed && !consigns.some(n => normalizeForSearch(n) === normalizeForSearch(typed)) && !candidates.some(c => c.name === typed || getShortName(c.name) === typed);
  const known = candidates.length + consigns.length;
  const rows = known + (canAddFree ? 1 : 0);

  useLayoutEffect(() => {
    if (!open || !boxRef.current) return;
    const place = () => {
      const r = boxRef.current!.getBoundingClientRect();
      // 下に入りきらなければ上に開く
      const up = r.bottom + 260 > window.innerHeight && r.top > 280;
      setPos(up ? { left: r.left, bottom: window.innerHeight - r.top + 4, width: r.width } : { left: r.left, top: r.bottom + 4, width: r.width });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, selected.length]);

  const commit = (name: string) => {
    const n = name.trim();
    if (multiple) {
      if (n && !selected.includes(n)) onChange([...selected, n]);
      setQuery('');
      setActive(0);
      inputRef.current?.focus();
    } else {
      onChange(n);
      setQuery('');
      setOpen(false);
    }
  };

  const remove = (name: string) => {
    onChange(selected.filter(s => s !== name));
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive(a => (rows ? (a + 1) % rows : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(a => (rows ? (a - 1 + rows) % rows : 0));
    } else if (e.key === 'Enter') {
      if (!open && !typed) return; // 何も打っていないときの Enter は画面の保存などに任せる
      e.preventDefault();
      if (active < candidates.length) commit(getShortName(candidates[active].name));
      else if (active < known) commit(consigns[active - candidates.length]);
      else if (canAddFree) commit(typed);
    } else if (e.key === 'Escape' && open) {
      // 予定の画面を閉じずに、候補だけ閉じる
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setQuery('');
    } else if (e.key === 'Backspace' && multiple && !query && selected.length) {
      remove(selected[selected.length - 1]);
    } else if (e.key === 'Tab' && open) {
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div
      ref={boxRef}
      className={`pp-box form-control${disabled ? ' is-disabled' : ''}${open ? ' is-open' : ''}`}
      onMouseDown={e => {
        if (disabled) return;
        if (e.target !== inputRef.current) e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }}
    >
      {multiple &&
        selected.map(name => (
          <span key={name} className="pp-chip">
            {name}
            {!disabled && (
              <button
                type="button"
                className="pp-chip-x"
                title={`${name} を外す`}
                aria-label={`${name} を外す`}
                onMouseDown={e => e.stopPropagation()}
                onClick={() => remove(name)}
              >
                <X size={12} />
              </button>
            )}
          </span>
        ))}
      <input
        ref={inputRef}
        id={id}
        className="pp-input"
        value={text}
        placeholder={multiple && selected.length ? '' : placeholder}
        disabled={disabled}
        autoComplete="off"
        aria-label={ariaLabel}
        aria-expanded={open}
        role="combobox"
        onFocus={() => {
          if (!multiple) setQuery('');
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => {
          // 単数で打ちかけのまま離れたとき: 候補が 1 人だけ、または名前がぴったりならその人に決める。
          // それ以外は前の値のまま（打ちかけの文字で上書きしない。マスタに無い人は Enter で入れる）
          if (!multiple && typed) {
            const exact = candidates.find(c => c.name === typed || getShortName(c.name) === typed);
            const exactConsign = consigns.find(n => normalizeForSearch(n) === normalizeForSearch(typed));
            const only = known === 1 ? candidates[0]?.name ?? consigns[0] : undefined;
            const pick = exact?.name ?? exactConsign ?? only;
            if (pick) onChange(pick);
          }
          setOpen(false);
          setQuery('');
        }}
        onChange={e => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      {!multiple && selected[0] && !disabled && !open && (
        <button
          type="button"
          className="pp-clear"
          title="未設定（フリー）に戻す"
          aria-label="対応者を外す"
          onMouseDown={e => e.stopPropagation()}
          onClick={() => onChange('')}
        >
          <X size={12} />
        </button>
      )}
      {open &&
        pos &&
        !disabled &&
        createPortal(
          <ul
            className="select-panel pp-panel"
            role="listbox"
            style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: Math.max(pos.width, 200) }}
            onMouseDown={e => e.preventDefault()}
          >
            {!multiple && (
              <li
                className={`pp-option is-muted${selected.length === 0 ? ' is-selected' : ''}`}
                onClick={() => commit('')}
              >
                未設定（フリー）
              </li>
            )}
            {candidates.map((c, i) => {
              const isSel = !multiple && (selected[0] === c.name || getShortName(selected[0] || '') === getShortName(c.name));
              return (
                <li
                  key={c.id}
                  role="option"
                  aria-selected={i === active}
                  className={`pp-option${i === active ? ' is-active' : ''}${isSel ? ' is-selected' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => commit(multiple ? getShortName(c.name) : c.name)}
                >
                  <span className="pp-option-name">{c.name}</span>
                  {isSel && <Check size={12} />}
                </li>
              );
            })}
            {consigns.map((n, i) => {
              const at = candidates.length + i;
              const isSel = selected[0] === n;
              return (
                <li
                  key={`consign:${n}`}
                  role="option"
                  aria-selected={at === active}
                  className={`pp-option${at === active ? ' is-active' : ''}${isSel ? ' is-selected' : ''}`}
                  onMouseEnter={() => setActive(at)}
                  onClick={() => commit(n)}
                >
                  <span className="pp-option-name">{n}</span>
                  <span className="pp-option-kind">委託</span>
                  {isSel && <Check size={12} />}
                </li>
              );
            })}
            {canAddFree && (
              <li
                className={`pp-option is-free${active === known ? ' is-active' : ''}`}
                onMouseEnter={() => setActive(known)}
                onClick={() => commit(typed)}
              >
                「{typed}」を入れる（マスタに無い人）
              </li>
            )}
            {rows === 0 && multiple && <li className="pp-option is-muted">名前を打つと候補が出ます</li>}
          </ul>,
          document.body
        )}
    </div>
  );
};
