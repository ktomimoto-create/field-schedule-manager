// アルコールチェックの月の表。縦に人・横に日（土日も含む）。1 マスの上が運転前、下が運転後。
// FE動態（fe-dotai）の src/components/alcohol/AlcoholMonthView.tsx を移したもの（origin/main 01d946b）。
// 判定と集計は FE動態の judgeMonth（utils/alcohol/month.ts）をそのまま使うので、同じ月の結果は FE動態と同じになる。
// 顔写真と社員番号の並び順は、FE動態の社員名簿の代わりに Waypoint の staff から引く。
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Car } from 'lucide-react';
import { Spinner } from './shared/Spinner';
import { StaffAvatar } from './ScheduleCards';
import { AC_DATA_SINCE, acRate, judgeMonth, markOf, monthCsv, needsCheck, rateText, type AcMonthMark } from '../utils/alcohol/month';
import { fetchAcMonth } from '../utils/alcohol/fetchDay';
import { AC_FLAG_META } from '../utils/alcohol/meta';
import { compareByEmployeeCode, makeDriverStaffLookup } from '../utils/alcohol/staffMatch';
import { getHolidaySet } from '../utils/holidays';
import type { AcDayInput, AcRow } from '../utils/alcohol/types';
import type { Staff } from '../types';

const MARK_TEXT: Record<AcMonthMark, string> = { ok: '確認済み', unconfirmed: '測定済み・未確認', missing: '未測定', todo: 'まだ' };
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const pad2 = (n: number) => String(n).padStart(2, '0');

const hm = (iso: string | null) => {
  if (!iso) return '';
  const t = new Date(iso);
  return `${pad2(t.getHours())}:${pad2(t.getMinutes())}`;
};

/** 予約の時間。日をまたぐ予約は日付も付ける */
const span = (from: string, to: string) => {
  const a = new Date(from);
  const b = new Date(to);
  const md = (t: Date) => `${t.getMonth() + 1}/${t.getDate()} `;
  return a.toDateString() !== new Date(b.getTime() - 1).toDateString() ? `${md(a)}${hm(from)}〜${md(b)}${hm(to)}` : `${hm(from)}〜${hm(to)}`;
};

const mdText = (date: string) => date.slice(5).replace('-', '/');

function tip(date: string, r: AcRow): string {
  const head = `${mdText(date)} ${r.name}`;
  if (!needsCheck(r)) return `${head}\n対象外なのに測定あり（${r.flags.map(f => AC_FLAG_META[f].label).join('、')}）`;
  const line = (label: string, c: AcRow['before']) => `${label} ${c.at ? hm(c.at) + ' ' : ''}${MARK_TEXT[markOf(c)]}`;
  return [head, r.night ? '夜勤（運転前 20:00・運転後 翌朝 9:00 まで）' : '', r.vehicles.join('、'), line('運転前', r.before), line('運転後', r.after)].filter(Boolean).join('\n');
}

const todayStr = () => {
  const t = new Date();
  return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
};

interface Props {
  month: string;
  isSandbox: boolean;
  reloadKey: number;
  staff: Staff[];
  onPickDay: (date: string) => void;
  /** CSV を作る関数を親（見出しの保存ボタン）に渡す。読み込み前は null */
  onCsvReady: (make: (() => string) | null) => void;
}

export const AlcoholMonthView: React.FC<Props> = ({ month, isSandbox, reloadKey, staff, onPickDay, onCsvReady }) => {
  const [data, setData] = useState<{ month: string; input: AcDayInput } | null>(null);
  // どの月の失敗かを一緒に持つ（月を変えたら前の月の失敗は出さない）
  const [failed, setFailed] = useState<{ month: string; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAcMonth(month, isSandbox).then(
      input => {
        if (cancelled) return;
        setData({ month, input });
        setFailed(null);
      },
      (e: unknown) => {
        if (!cancelled) setFailed({ month, message: e instanceof Error ? e.message : String(e) });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [month, isSandbox, reloadKey]);

  const shown = data && data.month === month ? data.input : null;
  const result = useMemo(() => (shown ? judgeMonth(shown, month, new Date()) : null), [shown, month]);
  const staffOf = useMemo(() => makeDriverStaffLookup(staff), [staff]);
  // 人の並びは社員番号の順（FE動態と同じ）。名簿に無い人は最後に氏名順
  const sortedRows = useMemo(
    () =>
      (result?.rows ?? [])
        .map(row => ({ row, member: staffOf(row.driver) }))
        .sort((a, b) => compareByEmployeeCode({ name: a.row.name, code: a.member?.employee_code }, { name: b.row.name, code: b.member?.employee_code })),
    [result, staffOf]
  );

  useEffect(() => {
    onCsvReady(result ? () => monthCsv(result) : null);
  }, [result, onCsvReady]);

  const today = todayStr();
  const holidays = useMemo(() => (result ? getHolidaySet(result.days[0] ?? '', result.days.at(-1) ?? '') : new Set<string>()), [result]);

  const error = failed && failed.month === month ? failed.message : null;
  if (error) {
    return (
      <div className="alc-notice alc-notice-bad" role="alert">
        <AlertTriangle size={16} aria-hidden />
        <span>月の表を読み込めませんでした: {error}</span>
      </div>
    );
  }
  if (!result) return <div className="alc-loading"><Spinner size={24} /></div>;

  return (
    <div className="alcm">
      <div className="alcm-legend" aria-label="凡例">
        <span><i className="alcm-swatch alcm-ok" />確認済み</span>
        <span><i className="alcm-swatch alcm-unconfirmed" />測定済み・未確認</span>
        <span><i className="alcm-swatch alcm-missing" />未測定</span>
        <span><i className="alcm-swatch alcm-todo" />まだ</span>
        {result.recordOnly.size > 0 && (
          <span>
            <i className="alcm-swatch alcm-before" />
            判定しない日（<span className="alc-num">{mdText(AC_DATA_SINCE)}</span> より前の予約・休暇の取り込み前
            {result.outageDays.size > 0 ? <>、スリーゼロ停止日 <span className="alc-num">{[...result.outageDays.keys()].map(mdText).join('・')}</span></> : ''}
            ）。測った記録だけ出します
          </span>
        )}
        <span className="alc-muted">マスの上＝運転前、下＝運転後。日付を押すとその日の一覧を開きます</span>
      </div>
      {result.rows.length === 0 ? (
        <p className="alc-muted">この月は対象の人がいません。</p>
      ) : (
        <div className="alcm-scroll">
          <table className="alcm-table">
            <thead>
              <tr>
                <th className="alcm-name">氏名</th>
                {result.days.map(d => {
                  const [y = 0, m = 1, dd = 1] = d.split('-').map(Number);
                  const wd = new Date(y, m - 1, dd).getDay();
                  const off = wd === 0 || holidays.has(d) ? ' alcm-sun' : wd === 6 ? ' alcm-sat' : '';
                  return (
                    <th key={d} className={`alcm-day${off}${d === today ? ' alcm-today' : ''}`}>
                      <button type="button" className="alcm-day-btn" onClick={() => onPickDay(d)} title={`${m}/${dd} の一覧を開く`}>
                        <span className="alc-num">{dd}</span>
                        <span className="alcm-wd">{WEEK[wd]}</span>
                      </button>
                    </th>
                  );
                })}
                <th className="alcm-sum">対象日</th>
                <th className="alcm-sum">未測定</th>
                <th className="alcm-sum">未確認</th>
                <th className="alcm-sum" title="測った回数 ÷ 測るべき回数（期限前の「まだ」は数えない）">実施率</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map(({ row, member }) => (
                <tr key={row.driver.id}>
                  <th className="alcm-name" scope="row">
                    <span className="alcm-who">
                      <StaffAvatar member={member} name={row.name} size={24} />
                      <span>{row.name}</span>
                    </span>
                  </th>
                  {result.days.map(d => {
                    const r = row.days.get(d);
                    if (result.recordOnly.has(d)) {
                      // 予約・休暇の取り込み前・スリーゼロ停止日は判定しない。測った記録だけ出す
                      const why = result.outageDays.get(d) ?? '予約・休暇の取り込み前';
                      if (!r) return <td key={d} className="alcm-cell alcm-before" title={`${why}（測定の記録なし）`} />;
                      const t = `${mdText(d)} ${row.name}（${why}）\n運転前 ${r.before.done ? hm(r.before.at) + ' ' + MARK_TEXT[markOf(r.before)] : 'なし'}\n運転後 ${r.after.done ? hm(r.after.at) + ' ' + MARK_TEXT[markOf(r.after)] : 'なし'}`;
                      return (
                        <td key={d} className="alcm-cell alcm-before" title={t}>
                          <span className={`alcm-mark${r.before.done ? ` alcm-${markOf(r.before)}` : ''}`} />
                          <span className={`alcm-mark${r.after.done ? ` alcm-${markOf(r.after)}` : ''}`} />
                        </td>
                      );
                    }
                    if (!r) return <td key={d} className="alcm-cell" />;
                    if (r.category === 'leave' && r.flags.length === 0) {
                      return (
                        <td key={d} className="alcm-cell" title={`${mdText(d)} ${row.name}\n休暇`}>
                          <span className="alcm-leave">休</span>
                        </td>
                      );
                    }
                    if (!needsCheck(r) && r.flags.length === 0) return <td key={d} className="alcm-cell" title={`${mdText(d)} ${row.name}\n車なし（対象外）`} />;
                    if (!needsCheck(r)) return <td key={d} className="alcm-cell" title={tip(d, r)}><span className="alcm-flag">!</span></td>;
                    return (
                      <td key={d} className={`alcm-cell${r.night ? ' alcm-night' : ''}`} title={tip(d, r)}>
                        {r.night && <span className="alcm-night-tag" aria-hidden>夜</span>}
                        <span className={`alcm-mark alcm-${markOf(r.before)}`} />
                        <span className={`alcm-mark alcm-${markOf(r.after)}`} />
                      </td>
                    );
                  })}
                  <td className="alcm-sum alc-num">{row.targetDays}</td>
                  <td className={`alcm-sum alc-num${row.missing > 0 ? ' alcm-sum-bad' : ''}`}>{row.missing}</td>
                  <td className={`alcm-sum alc-num${row.unconfirmed > 0 ? ' alcm-sum-warn' : ''}`}>{row.unconfirmed}</td>
                  <td className={`alcm-sum alc-num${row.missing > 0 ? ' alcm-sum-bad' : row.done > 0 ? ' alcm-sum-ok' : ''}`} title={`${row.done} / ${row.done + row.missing} 回`}>
                    {rateText(acRate(row.done, row.missing))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result.orphans.length > 0 && (
        <section className="alcm-orphans" aria-label="スリーゼロの運転者に当たらない予約">
          <h3 className="alcm-orphans-title">
            <Car size={16} aria-hidden />
            Fun-navi で予約しているが、スリーゼロの運転者に当たらない予約（<span className="alc-num">{result.orphans.length}</span> 件。紐付けは FE動態で行います）
          </h3>
          <ul className="alcm-orphans-list">
            {result.orphans.map(({ date, reservation: o }) => (
              <li key={o.rsv_no} className="alcm-orphan">
                <button type="button" className="alcm-day-link alc-num" onClick={() => onPickDay(date)} title="その日の一覧を開く">{mdText(date)}</button>
                <span className="alc-num">{span(o.starts_at, o.ends_at)}</span>
                <span>{o.facility}</span>
                <span className="alcm-orphan-purpose">「{o.purpose || '利用目的なし'}」</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
