// アルコールチェックの年の表。縦に人・横に月で、個人別の実施率（測った回数 ÷ 測るべき回数）を出す。
// FE動態（fe-dotai）の src/components/alcohol/AlcoholYearView.tsx を移したもの（origin/main 01d946b）。
// 月ごとに judgeMonth を回して足すので、月の表の実施率と同じ数になる。
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Spinner } from './shared/Spinner';
import { StaffAvatar } from './ScheduleCards';
import { AC_DATA_SINCE, acRate, judgeMonth, rateText } from '../utils/alcohol/month';
import { fetchAcMonth } from '../utils/alcohol/fetchDay';
import { compareByEmployeeCode, makeDriverStaffLookup } from '../utils/alcohol/staffMatch';
import type { AcDriver } from '../utils/alcohol/types';
import type { Staff } from '../types';

interface Tally {
  done: number;
  missing: number;
}
interface YearRow {
  driver: AcDriver;
  name: string;
  months: Map<string, Tally>;
  total: Tally;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

const thisMonth = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};

/** 取り込み前（AC_DATA_SINCE より前）と、まだ来ていない月は読まない */
const monthsToLoad = (year: string, now = thisMonth()): string[] => {
  const from = AC_DATA_SINCE.slice(0, 7);
  return MONTHS.map(m => `${year}-${m}`).filter(m => m >= from && m <= now);
};

interface Props {
  year: string;
  isSandbox: boolean;
  reloadKey: number;
  staff: Staff[];
  onPickMonth: (month: string) => void;
  onCsvReady: (make: (() => string) | null) => void;
}

export const AlcoholYearView: React.FC<Props> = ({ year, isSandbox, reloadKey, staff, onPickMonth, onCsvReady }) => {
  const [data, setData] = useState<{ year: string; rows: YearRow[]; loaded: string[] } | null>(null);
  const [failed, setFailed] = useState<{ year: string; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const months = monthsToLoad(year);
    Promise.all(months.map(m => fetchAcMonth(m, isSandbox))).then(
      inputs => {
        if (cancelled) return;
        const now = new Date();
        const by = new Map<string, YearRow>();
        months.forEach((m, i) => {
          const input = inputs[i];
          if (!input) return;
          for (const r of judgeMonth(input, m, now).rows) {
            if (r.done + r.missing === 0) continue;
            let row = by.get(r.driver.id);
            if (!row) {
              row = { driver: r.driver, name: r.name, months: new Map(), total: { done: 0, missing: 0 } };
              by.set(r.driver.id, row);
            }
            row.months.set(m, { done: r.done, missing: r.missing });
            row.total.done += r.done;
            row.total.missing += r.missing;
          }
        });
        setData({ year, rows: [...by.values()], loaded: months });
        setFailed(null);
      },
      (e: unknown) => {
        if (!cancelled) setFailed({ year, message: e instanceof Error ? e.message : String(e) });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [year, isSandbox, reloadKey]);

  const shown = data && data.year === year ? data : null;
  const staffOf = useMemo(() => makeDriverStaffLookup(staff), [staff]);
  // 人の並びは月の表と同じ社員番号の順。名簿に無い人は最後に氏名順
  const sorted = useMemo(
    () =>
      (shown?.rows ?? [])
        .map(row => ({ row, member: staffOf(row.driver) }))
        .sort((a, b) => compareByEmployeeCode({ name: a.row.name, code: a.member?.employee_code }, { name: b.row.name, code: b.member?.employee_code })),
    [shown, staffOf]
  );

  useEffect(() => {
    if (!shown) {
      onCsvReady(null);
      return;
    }
    onCsvReady(() => {
      const head = ['氏名', ...MONTHS.map(m => `${Number(m)}月`), '年間', '年間（測った回数）', '年間（測るべき回数）'];
      const lines = [
        head,
        ...sorted.map(({ row: r }) => [
          r.name,
          ...MONTHS.map(m => {
            const t = r.months.get(`${year}-${m}`);
            return t ? rateText(acRate(t.done, t.missing)) : '';
          }),
          rateText(acRate(r.total.done, r.total.missing)),
          String(r.total.done),
          String(r.total.done + r.total.missing),
        ]),
      ];
      const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
      return '\ufeff' + lines.map(l => l.map(esc).join(',')).join('\r\n') + '\r\n';
    });
  }, [shown, sorted, year, onCsvReady]);

  const error = failed && failed.year === year ? failed.message : null;
  if (error) {
    return (
      <div className="alc-notice alc-notice-bad" role="alert">
        <AlertTriangle size={16} aria-hidden />
        <span>年の表を読み込めませんでした: {error}</span>
      </div>
    );
  }
  if (!shown) return <div className="alc-loading"><Spinner size={24} /></div>;

  const cell = (t: Tally | undefined, key: string) => {
    if (!t) return <td key={key} className="alcm-sum alc-num alcm-rate-empty" />;
    const r = acRate(t.done, t.missing);
    return (
      <td key={key} className={`alcm-sum alc-num${t.missing > 0 ? ' alcm-sum-bad' : t.done > 0 ? ' alcm-sum-ok' : ''}`} title={`${t.done} / ${t.done + t.missing} 回`}>
        {rateText(r)}
      </td>
    );
  };

  return (
    <div className="alcm">
      <div className="alcm-legend">
        <span className="alc-muted">
          実施率 = 測った回数 ÷ 測るべき回数（運転前・運転後を 1 回ずつ数える。期限前の「まだ」は数えない）。
          <span className="alc-num">{AC_DATA_SINCE.slice(5).replace('-', '/')}</span> より前とスリーゼロ停止日は数えません。月を押すとその月の表を開きます
        </span>
      </div>
      {sorted.length === 0 ? (
        <p className="alc-muted">この年は測るべき人がいません。</p>
      ) : (
        <div className="alcm-scroll">
          <table className="alcm-table">
            <thead>
              <tr>
                <th className="alcm-name">氏名</th>
                {MONTHS.map(m => {
                  const key = `${year}-${m}`;
                  return (
                    <th key={m} className="alcm-sum">
                      {shown.loaded.includes(key) ? (
                        <button type="button" className="alcm-day-btn alcm-month-btn" onClick={() => onPickMonth(key)} title={`${Number(m)}月の表を開く`}>
                          <span><span className="alc-num">{Number(m)}</span>月</span>
                        </button>
                      ) : (
                        <span className="alc-muted"><span className="alc-num">{Number(m)}</span>月</span>
                      )}
                    </th>
                  );
                })}
                <th className="alcm-sum">年間</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(({ row: r, member }) => (
                <tr key={r.driver.id}>
                  <th className="alcm-name" scope="row">
                    <span className="alcm-who">
                      <StaffAvatar member={member} name={r.name} size={24} />
                      <span>{r.name}</span>
                    </span>
                  </th>
                  {MONTHS.map(m => cell(r.months.get(`${year}-${m}`), m))}
                  {cell(r.total, 'total')}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
