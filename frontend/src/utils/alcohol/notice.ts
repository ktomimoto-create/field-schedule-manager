// 未測定メールを、画面から送れるか・決められるか。副作用なし。
// 送るのは会社 PC（FE動態の sync-3zero.mjs）で、画面は「送る予定」の印を付けるだけ。共有 Supabase の関数 fsm_ac_notice も同じ条件で断る。
import type { AcNoticeRecord, AcRow } from './types';

export type NoticeTiming = 'before' | 'after';
export const NOTICE_TIMING_LABEL: Record<NoticeTiming, string> = { before: '運転前', after: '運転後' };

/** 送れるのは今日と前の日だけ（2026-12-28 上田さん。古い送信待ちを後から送ってしまわないため） */
export const isNoticeSendable = (date: string, today: string): boolean => {
  const prev = new Date(Date.parse(`${today}T00:00:00Z`) - 24 * 3600_000).toISOString().slice(0, 10);
  return date === today || date === prev;
};

const stillMissing = (row: AcRow, timing: NoticeTiming) => (row.category === 'target' || row.category === 'half') && !row[timing].done;

/** 一覧の「未」の横に、送るボタンを出すか。もう記録がある（送信待ち・送った・送らない）ものには出さない */
export const canRequestNotice = (row: AcRow, timing: NoticeTiming, opts: { date: string; today: string; outage: boolean; notice?: AcNoticeRecord }): boolean =>
  !opts.notice && !opts.outage && stillMissing(row, timing) && Boolean(row.driver.notice_email || row.driver.email) && isNoticeSendable(opts.date, opts.today);

/** 送信待ちのうち、まだ決める必要があるもの。あとから測った人・区分を直して対象外になった人は外す（FE動態と同じ） */
export const pendingNoticesOf = (notices: AcNoticeRecord[], rows: AcRow[]): { n: AcNoticeRecord; row: AcRow }[] =>
  notices.flatMap(n => {
    const row = n.status === 'pending' ? rows.find(r => r.driver.id === n.driver_id) : undefined;
    return row && stillMissing(row, n.timing) ? [{ n, row }] : [];
  });
