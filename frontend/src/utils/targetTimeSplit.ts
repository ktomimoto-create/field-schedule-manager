import { normalizeTargetTime } from '../types';

/**
 * 予定の「時間」に入れてよい形かどうか。
 * 入れてよいのは「必ず」「AM」「PM」と、数字・「:」「/」「~」「迄」だけでできた値（「15:30迄」「13:00~14:00」「12/24迄」など）。
 * 「終日」「指定なし」は、アプリと行動予定表の取り込みが自分で入れる決まった値（休暇の行・時間の無い予定）なので残す。
 * 2026-12-22 上田さん「時間は必ず 以外数字と:/～しか入らないようにしたい」「迄はあるのか」→ AM・PM も残す
 */
const FIXED_WORDS = new Set(['必ず', 'AM', 'PM', '終日', '指定なし']);
export const isAllowedTargetTime = (v: string): boolean =>
  FIXED_WORDS.has(v) || (/^[0-9:/~迄]+$/.test(v) && /[0-9]/.test(v));

// 全角の英数字・記号を 1 文字ずつ半角に（文字数を変えないので、見つけた位置でもとの文字列を切れる）
const toHalf1to1 = (s: string) =>
  s
    .replace(/[Ａ-Ｚａ-ｚ０-９：／]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[〜～]/g, '~')
    .replace(/[ー－―−]/g, '-')
    .replace(/\u3000/g, ' ');

// 時刻: 9:15 / 10時 / 13時30分 / 13時半（「24時間」の「24時」は時刻にしない）
const CLOCK = '(?:[01]?\\d|2[0-4])(?::[0-5]\\d|時(?:[0-5]?\\d分|半)?(?!間))';
// 時間として取り出す部分: 時刻（~ 時刻）（迄・まで）／ 日付＋迄（「12/24迄」）。前後が数字のところ（電話番号など）は取らない
const TIME_TOKEN = new RegExp(
  `(?<![\\d:/])(~\\s*)?(?:(${CLOCK})(?:\\s*[~-]\\s*(${CLOCK}))?(迄|まで|マデ)?|(\\d{1,2}/\\d{1,2})(迄|まで))(?![\\d:/])`,
);

const clockOf = (t: string) => {
  const m = t.match(/^(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分|(半))?)$/);
  if (!m) return t;
  const min = m[2] ?? (m[4] ? '30' : (m[3] ?? '0').padStart(2, '0'));
  return `${Number(m[1])}:${min}`;
};

// 空白をまとめる。改行（「17時まで\n管理事務所は16棟」の 2 行目）は残す
const tidy = (s: string) =>
  s.split(/\r?\n/).map(l => l.replace(/[ \t]+/g, ' ').replace(/^[ \t\u3000]+|[ \t\u3000]+$/g, '')).filter(Boolean).join('\n');

/**
 * 入ってきた「時間」を、時間に入れてよい部分と、それ以外の文字（備考へ移す）に分ける。
 * - まず今までどおり整える（「10時」→「10:00」、「午後」→「PM」、「~15:00」→「15:00迄」）。それで入れてよい形ならそのまま
 * - 1 行目だけで時間になるなら、2 行目からを rest にする（「PM\n管理事務所は敷地内」）
 * - だめなら、時刻・日付＋迄の形のところだけを時間にし、もとの値を丸ごと rest にする
 *   （「9:15エントランス集合」→ 時間「9:15」・rest「9:15エントランス集合」、「月火木金16時まで」→「16:00迄」・「月火木金16時まで」）
 * - 時刻の形が無ければ（「集合時間未定」「12/16へ」）、時間は空・全部を rest にする
 * rest はもとの文字のまま（全角・電話番号のハイフンを変えない）
 */
export function splitTargetTime(raw: string | null | undefined): { time: string; rest: string } {
  const whole = normalizeTargetTime(raw);
  if (!whole) return { time: '', rest: '' };
  if (isAllowedTargetTime(whole)) return { time: whole, rest: '' };
  const src = String(raw ?? '');
  const nl = src.search(/\r?\n/);
  if (nl > 0) {
    const first = normalizeTargetTime(src.slice(0, nl));
    if (isAllowedTargetTime(first)) return { time: first, rest: tidy(src.slice(nl)) };
  }
  const m = TIME_TOKEN.exec(toHalf1to1(src));
  if (!m) return { time: '', rest: tidy(src) };
  const [, lead, start, end, until, date] = m;
  const time = date
    ? `${date}迄`
    : `${clockOf(start)}${end ? `~${clockOf(end)}` : ''}${until || (lead && !end) ? '迄' : ''}`;
  // 時刻のほかに文字があれば、備考にはもとの値を丸ごと残す（「12:00～13:00作業NG」「15:00以降」を
  // 「作業NG」「以降」だけにすると意味が変わるため）
  const remainder = tidy(src.slice(0, m.index) + src.slice(m.index + m[0].length));
  return { time, rest: remainder ? tidy(src) : '' };
}

/** 時間から外した文字を備考の頭に足す（同じ文字がもう頭にあれば足さない） */
export function prependTimeRest(rest: string, notes: string | null | undefined): string {
  const n = (notes || '').trim();
  if (!rest) return n;
  if (n === rest || n.startsWith(`${rest} `) || n.startsWith(`${rest}\n`)) return n;
  return n ? `${rest} ${n}` : rest;
}
