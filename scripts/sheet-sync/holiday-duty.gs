/**
 * 休日出勤表（Google スプレッドシート「新_休日出勤表」）を読み、土日・祝日の「外回り」の出勤者を予定管理システムへ送る。
 * シートは読むだけで書き換えない。DB 側: sql/holiday_duty.sql（関数 fsm_sync_holiday_duty）。仕様: specification.md 39 章
 *
 * sheet-sync.gs・month-parse.gs と同じプロジェクトに、このファイルを足して貼る。
 * syncMonthly（10 分ごと）の最後に一緒に送る。試しは dryRunHolidayDuty()（DB は変わらない）。
 *
 * タブの形（月ごと。名前は「27年1月」）:
 *   - B 列が「ディス」の行のすぐ上の行に、出勤日（「1月9日」）が C 列から右へ並ぶ
 *   - その下の B 列が「外回り1」〜「外回り12」の行に、日ごとの出勤者の名前
 *   - A 列が「現在」の行より下（必要数・別業務出勤枠）は読まない
 */

var HOLIDAY_DUTY_FILE_ID = '1NUmhLUDv1Df1ED509w2ODsrkjw2qmnDnj4XM0uEzuYM'; // 新_休日出勤表（ファイル ID は秘密ではない）
var HOLIDAY_DUTY_MONTHS = 3; // 今月から何か月分読むか（シートは 2 か月前までに入れる決まり）

/** 試しで流す（DB は変わらない）。日ごとの名前と、担当者に当たらなかった名前を実行ログに出す */
function dryRunHolidayDuty() {
  runHolidayDuty_(true);
}

/** syncMonthly から呼ぶ。失敗しても月間予定表の取り込みは止めない */
function syncHolidayDutySafe_(token) {
  try {
    runHolidayDuty_(false, token);
  } catch (e) {
    try { reportError_(token, Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd'), '休日出勤表: ' + (e && e.message || e)); } catch (ignore) { /* 記録できなくてもよい */ }
    Logger.log('休日出勤表 失敗: ' + e);
  }
}

function runHolidayDuty_(dryRun, token) {
  token = token || PropertiesService.getScriptProperties().getProperty('FSM_SHEET_SYNC_TOKEN');
  if (!token) throw new Error('setup() を先に実行してください');
  var now = new Date();
  var wanted = {}; // 'YYYY-MM' → true
  for (var i = 0; i < HOLIDAY_DUTY_MONTHS; i++) {
    var y = Number(Utilities.formatDate(now, CONFIG.TZ, 'yyyy'));
    var m = Number(Utilities.formatDate(now, CONFIG.TZ, 'M')) + i;
    while (m > 12) { m -= 12; y += 1; }
    wanted[y + '-' + pad2_(m)] = true;
  }
  var months = [];
  var days = [];
  SpreadsheetApp.openById(HOLIDAY_DUTY_FILE_ID).getSheets().forEach(function (sheet) {
    var tm = holidayTabMonth_(sheet.getName());
    if (!tm) return;
    var key = tm.year + '-' + pad2_(tm.month);
    if (!wanted[key] || months.indexOf(key) >= 0) return;
    var parsed = parseHolidayGrid_(sheet.getDataRange().getDisplayValues(), tm.year, tm.month);
    if (parsed.length === 0) return; // 見出しが読めないタブは送らない（その月の日を消さないように）
    months.push(key);
    days = days.concat(parsed.filter(function (d) { return d.date.slice(0, 7) === key; }));
  });
  if (months.length === 0) { Logger.log('休日出勤表: 読める月のタブがありません'); return; }
  var res = rpc_('fsm_sync_holiday_duty', { p_token: token, p_months: months, p_days: days, p_dry_run: dryRun });
  if (dryRun) {
    days.forEach(function (d) {
      Logger.log(d.date + '  ' + d.names.map(function (n) { return n.name; }).join('・'));
    });
  }
  Logger.log((dryRun ? '【試し】' : '【本番】') + '休日出勤表 ' + months.join(',') + ' 日数 ' + res.days + ' 名前 ' + res.names +
    (res.unmatched && res.unmatched.length ? '  担当者に当たらない名前: ' + res.unmatched.join('、') : ''));
}

/** タブの名前（「27年1月」「26年11月 」）から年月。ほかのタブは null */
function holidayTabMonth_(name) {
  var mt = /^(\d{2})年(\d{1,2})月$/.exec(String(name || '').replace(/^[\s　]+|[\s　]+$/g, ''));
  if (!mt) return null;
  var month = Number(mt[2]);
  if (month < 1 || month > 12) return null;
  return { year: 2000 + Number(mt[1]), month: month };
}

/** 名前の掃除: ゼロ幅の文字を取り、前後の空白を取る（中の全角空白はそのまま。DB の名寄せがそろえる） */
function cleanHolidayName_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/[​-‍﻿]/g, '').replace(/^[\s　]+|[\s　]+$/g, '');
}

/**
 * タブの値（getDisplayValues）を日ごとの外回りの名前にする。
 * 返り値: [{ date: 'YYYY-MM-DD', names: [{ slot: '外回り1', name: '阿部　光男' }, …] }, …]（日付の順）
 */
function parseHolidayGrid_(values, year, month) {
  var disRow = -1;
  for (var r = 1; r < values.length; r++) {
    if (cleanHolidayName_(values[r][1]) === 'ディス') { disRow = r; break; }
  }
  if (disRow < 0) return [];
  var head = values[disRow - 1];
  var cols = []; // { col, date }
  for (var c = 2; c < head.length; c++) {
    var dm = /^(\d{1,2})月(\d{1,2})日$/.exec(cleanHolidayName_(head[c]));
    if (!dm) continue;
    var mm = Number(dm[1]);
    var yy = year;
    if (month === 12 && mm === 1) yy = year + 1;   // 12 月のタブにある 1 月の日
    if (month === 1 && mm === 12) yy = year - 1;   // 1 月のタブにある 12 月の日
    cols.push({ col: c, date: yy + '-' + pad2_(mm) + '-' + pad2_(Number(dm[2])) });
  }
  if (cols.length === 0) return [];
  var byDate = {};
  cols.forEach(function (x) { byDate[x.date] = []; });
  for (var r2 = disRow; r2 < values.length; r2++) {
    if (cleanHolidayName_(values[r2][0]) === '現在') break;
    var label = cleanHolidayName_(values[r2][1]).replace(/[\s　]+/g, '');
    if (!/^外回り\d+$/.test(label)) continue;
    cols.forEach(function (x) {
      var name = cleanHolidayName_(values[r2][x.col]);
      if (name) byDate[x.date].push({ slot: label, name: name });
    });
  }
  return Object.keys(byDate).sort().map(function (d) { return { date: d, names: byDate[d] }; });
}
