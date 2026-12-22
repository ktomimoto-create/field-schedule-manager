/**
 * 現地対応予定・行動管理システム: スプレッドシートの行動予定表を本番の予定へ取り込む（Google Apps Script）。
 * Google のクラウドで動くので、PC が止まっていても動く。シートは読むだけで書き換えない。
 * 設計: docs/sheet-sync-design.md、DB 側: sql/sheet_sync.sql（関数 fsm_sync_sheet_day）
 *
 * 使い方（scripts/sheet-sync/README.md）:
 *   1. script.google.com で新しいプロジェクトを作り、このファイルの中身を貼る
 *   2. setup() を 1 回実行して権限を許可 → 実行ログのハッシュ値を DB に登録してもらう
 *   3. dryRunToday() で今日・明日のシートを「試し」に流し、件数を確かめる（DB は変わらない）
 *   4. 件数に問題なければ startSchedule() で同期を始める（今日・明日のシートに変更時トリガーを付けるので、直すと数秒で反映。
 *      ほかに 5 分ごとの見回り）。行動予定表の編集権限がある会社のアカウント（fts.co.jp）で実行すること
 *   5. 月間予定表: dryRunMonthly() で今月から 3 か月分を「試し」に流して件数を確かめる。startSchedule() で 10 分ごとの取り込みも始まる
 *      （同じプロジェクトに month-parse.gs も貼ること）
 */

var CONFIG = {
  // 予定管理システムの Supabase（anon キーは公開してよいもの。画面のアプリにも入っている）
  SUPABASE_URL: 'https://llbefroolkndlyziiqgi.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxsYmVmcm9vbGtuZGx5emlpcWdpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE0NjkzOTMsImV4cCI6MjA5NzA0NTM5M30.AZxib5DLF_QlSzkdPE_Ly8xEjDL_Za6_dat9ROHzuSg',
  // マイドライブ「1．行動予定表」（中に 2026年/10月/1019 の形で日ごとのスプレッドシートがある）
  SCHEDULE_ROOT_FOLDER_ID: '1ygU3DA6EUeZc-G2of2kixGVAYBNSdFPO',
  TZ: 'Asia/Tokyo',
  // 月間予定表（年ごとのファイル。名前は「2026　月間予定表」。ファイル ID は秘密ではない）
  MONTHLY_FILE_IDS: {
    2026: '1OTGDXa3rHkLyMZaTkeQLPOiPLcPMEQP5g2vawdrZ5mY',
    2027: '1SU861sE1eJPU_i0AwyjV7k-fHe--RvloQIi_q1CqjVY',
  },
  // 月間予定表を今月から何か月分読むか
  MONTHS_AHEAD: 3,
};

// 見出し（3 行目）の文字 → 送る項目。見出しの文字で列を探すので、列の並びが変わっても読める
var COLUMNS = {
  '区分': 'division',
  'タイプ': 'type',
  'ボックス': 'box',
  'BOX': 'box',
  '号機': 'unit_number',
  '物件名': 'property_name',
  '種別': 'work_type',
  '作業内容': 'description',
  '時間': 'target_time',
  '対応者': 'staff_name',
  'エリア': 'area',
  '県別': 'prefecture',
  '移動手段': 'transport',
  '移動': 'transport',
  '同行者': 'co_worker',
  '依頼番号': 'request_number',
  '結果': 'result',
  '備考': 'notes',
  '障害区分': 'disorder_type',
  'level': 'level',
  'level②': 'level_3',
};
// 1 行目のうち、取り込まないラベル（障害の当番・同行の並びはアルコールチェックが別に使う）
var HEADER_SKIP_LABELS = ['障害', '同行'];

/* ---------------- 最初の設定 ---------------- */

/** 1 回だけ実行: 取り込み用トークンを作って保存し、DB に登録するハッシュ値を実行ログに出す */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('FSM_SHEET_SYNC_TOKEN');
  if (!token) {
    token = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('FSM_SHEET_SYNC_TOKEN', token);
  }
  Logger.log('DB に登録するハッシュ値（トークンそのものではありません）: ' + sha256Hex_(token));
  Logger.log("SQL: insert into public.fsm_ingest_tokens (name, token_hash) values ('gas-sheet-sync', '" + sha256Hex_(token) +
    "') on conflict (name) do update set token_hash = excluded.token_hash;");
}

/**
 * 同期を始める。
 * - 今日・明日のシートに「変更時」トリガーを付ける → シートを直すと数秒で予定管理に反映される
 * - 5 分ごとの見回り（sync）: 翌日のシートができたらトリガーを付け、変更時トリガーが取りこぼした変更も送る
 * 変更時トリガーは編集権限のあるアカウントで実行すること（閲覧だけだと付けられず、5 分ごとの見回りだけになる）
 */
function startSchedule() {
  stopSchedule();
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('syncMonthly').timeBased().everyMinutes(10).create();
  sync();
  var n = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'onSheetChange'; }).length;
  Logger.log('同期を始めました。変更時トリガー ' + n + ' 件（今日・明日のシート）＋ 5 分ごとの見回り ＋ 10 分ごとの月間予定表');
}

/** 同期を止める（変更時トリガーと見回りを全部消す） */
function stopSchedule() {
  var props = PropertiesService.getScriptProperties();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var h = t.getHandlerFunction();
    if (h === 'sync' || h === 'onSheetChange' || h === 'syncMonthly') {
      props.deleteProperty('TRIG_' + t.getUniqueId());
      ScriptApp.deleteTrigger(t);
    }
  });
}

/* ---------------- 同期 ---------------- */

/**
 * シートの「変更時」トリガーから呼ばれる。どの日のシートかを印（DIRTY_日付）にして、まとめて送る。
 * 続けて入力しているときに毎回送らないよう少し待ち、前の回が動いていれば終わるのを待つ（その回の後に送る）。
 */
function onSheetChange(e) {
  var props = PropertiesService.getScriptProperties();
  var day = e && e.triggerUid ? props.getProperty('TRIG_' + e.triggerUid) : null;
  if (!day) return;
  props.setProperty('DIRTY_' + day, String(Date.now()));
  Utilities.sleep(3000);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return; // 長く待たされたら、5 分ごとの見回りに任せる
  try {
    flush_(props, false);
  } finally {
    lock.releaseLock();
  }
}

/**
 * 5 分ごとの見回り。
 * - 今日・明日のシートに変更時トリガーが付いているか確かめ、無ければ付ける（翌日のシートは前日の 14 時ごろにできる）
 * - ドライブの「最終更新」が前回送ったときから変わった日を送る（変更時トリガーの取りこぼしを拾う）
 * - 変わっていなくても、昼（7〜20 時）は 15 分・夜は 60 分たったら送り直す
 */
function sync() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // 前の回がまだ動いている
  try {
    var props = PropertiesService.getScriptProperties();
    var days = flush_(props, true);
    ensureChangeTriggers_(props, days);
    cleanupProps_(props, new Date());
  } finally {
    lock.releaseLock();
  }
}

/**
 * 今日・明日のうち、送るべき日を送る。返り値は [{ day, file }]（シートが無い日は file が null）。
 * poll が false（変更時トリガーから）なら印（DIRTY_）の付いた日だけ。true（見回り）なら更新日時と送り直しの時刻も見る。
 */
function flush_(props, poll) {
  var now = new Date();
  var hour = Number(Utilities.formatDate(now, CONFIG.TZ, 'H'));
  var refreshMs = (hour < 7 || hour >= 20 ? 60 : 15) * 60 * 1000;
  return [0, 1].map(function (offset) {
    var d = new Date(now.getTime() + offset * 24 * 3600 * 1000);
    var day = Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd');
    var file = null;
    try {
      file = dayFile_(d);
    } catch (e) {
      Logger.log(day + ' シートを探せませんでした: ' + e);
    }
    var item = { day: day, file: file };
    if (!file) return item; // まだシートが無い
    var dirtyKey = 'DIRTY_' + day;
    var dirty = !!props.getProperty(dirtyKey);
    var updated = file.getLastUpdated().getTime();
    var key = 'LAST_' + day;
    var last = JSON.parse(props.getProperty(key) || '{}');
    if (!dirty && (!poll || (last.updated === updated && now.getTime() - (last.at || 0) < refreshMs))) return item;
    props.deleteProperty(dirtyKey); // 送っている間に直されたら、また印が付く
    try {
      // 読めなかったとき（null）も記録は syncDay_ の中で残しているので、シートが変わるまで（か送り直しの時刻まで）待つ
      syncDay_(d, false, file);
      props.setProperty(key, JSON.stringify({ updated: updated, at: now.getTime() }));
    } catch (e) {
      // 送れなかった（DB に届かない等）: 記録を残し、5 分後の見回りでもう一度
      Logger.log(day + ' 送れませんでした: ' + e);
      reportError_(props.getProperty('FSM_SHEET_SYNC_TOKEN'), day, e);
      props.setProperty(key, JSON.stringify({ updated: updated, at: now.getTime() - refreshMs + 5 * 60 * 1000 }));
    }
    return item;
  });
}

/** 今日・明日のシートにだけ変更時トリガーを付ける（前の日のトリガーは外す。付けられなければ見回りだけで動く） */
function ensureChangeTriggers_(props, days) {
  var want = {}; // スプレッドシート ID → 日付
  days.forEach(function (x) { if (x.file) want[x.file.getId()] = x.day; });
  var have = {};
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() !== 'onSheetChange') return;
    var id = t.getTriggerSourceId();
    if (want[id] && !have[id]) {
      have[id] = true;
      props.setProperty('TRIG_' + t.getUniqueId(), want[id]);
    } else {
      props.deleteProperty('TRIG_' + t.getUniqueId());
      ScriptApp.deleteTrigger(t);
    }
  });
  Object.keys(want).forEach(function (id) {
    if (have[id]) return;
    try {
      var t = ScriptApp.newTrigger('onSheetChange').forSpreadsheet(id).onChange().create();
      props.setProperty('TRIG_' + t.getUniqueId(), want[id]);
    } catch (e) {
      Logger.log(want[id] + ' のシートに変更時トリガーを付けられませんでした（編集権限が無い？）: ' + e);
    }
  });
}

/** 3 日より前の「前回送った」記録と、残った印を消す */
function cleanupProps_(props, now) {
  var limit = Utilities.formatDate(new Date(now.getTime() - 3 * 24 * 3600 * 1000), CONFIG.TZ, 'yyyy-MM-dd');
  Object.keys(props.getProperties()).forEach(function (k) {
    var m = /^(LAST|DIRTY)_(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (m && m[2] < limit) props.deleteProperty(k);
  });
}

/* ---------------- 試し・手動 ---------------- */

/** 今日・明日のシートを「試し」で流す（DB は変わらない）。日ごとの件数を実行ログに出す */
function dryRunToday() {
  runDays_(todayAndTomorrow_(), true);
}

/** 今日・明日のシートを今すぐ本番に送る（トリガーを待たずに 1 回だけ） */
function syncNow() {
  runDays_(todayAndTomorrow_(), false);
}

/** 期間を指定して流す（例: runRange('2026-12-01', '2026-12-07', true) で 12/1〜12/7 を試し）。手で実行するときだけ使う */
function runRange(from, to, dryRun) {
  var days = [];
  var d = new Date(from + 'T00:00:00+09:00');
  var end = new Date(to + 'T00:00:00+09:00');
  while (d.getTime() <= end.getTime()) {
    days.push(new Date(d.getTime()));
    d = new Date(d.getTime() + 24 * 3600 * 1000);
  }
  runDays_(days, dryRun !== false);
}

function todayAndTomorrow_() {
  var now = new Date();
  return [now, new Date(now.getTime() + 24 * 3600 * 1000)];
}

function runDays_(days, dryRun) {
  var total = { sheet_rows: 0, inserted: 0, linked: 0, updated: 0, unchanged: 0, conflicts: 0, cancelled: 0, restored: 0, removed_header: 0 };
  var unresolved = {};
  Logger.log((dryRun ? '【試し】' : '【本番】') + days.length + ' 日分');
  Logger.log('日付        行数  追加  結び付け  更新  変わらず  食い違い  キャンセル');
  days.forEach(function (d) {
    var res = syncDay_(d, dryRun);
    if (!res) {
      Logger.log(Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd') + '  （シートなし）');
      return;
    }
    Object.keys(total).forEach(function (k) { total[k] += res[k] || 0; });
    (res.unresolved_staff || []).forEach(function (n) { unresolved[n] = true; });
    Logger.log([res.date, pad_(res.sheet_rows, 4), pad_(res.inserted, 4), pad_(res.linked, 8), pad_(res.updated, 4),
      pad_(res.unchanged, 8), pad_(res.conflicts, 8), pad_(res.cancelled, 10)].join('  '));
  });
  Logger.log('合計: ' + JSON.stringify(total));
  Logger.log('名簿で見つからなかった名前: ' + Object.keys(unresolved).join('、'));
}

/* ---------------- 月間予定表 ---------------- */

/**
 * 月間予定表の今月から 3 か月分を取り込む（10 分ごと。夜 20 時〜翌 7 時は 30 分ごと）。
 * 行動予定表の同期（sync・onSheetChange）が使うスクリプトの鍵（getScriptLock）は使わない:
 * 月間は 1〜2 分かかるので、使うと行動予定表の変更時トリガーが待たされて取りこぼす。
 * 月間どうしの重なりだけを別の鍵（getUserLock）で防ぐ。同じ日の月間・行動予定表が同時に送られても、DB の関数が日ごとに順番待ちにする。
 */
function syncMonthly() {
  var now = new Date();
  var hour = Number(Utilities.formatDate(now, CONFIG.TZ, 'H'));
  var minute = Number(Utilities.formatDate(now, CONFIG.TZ, 'm'));
  if ((hour < 7 || hour >= 20) && minute % 30 >= 10) return;
  var lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return; // 前の回がまだ動いている
  try {
    runMonthly_(false);
    // 休日出勤表（holiday-duty.gs）も一緒に送る。ファイルを貼っていなければ何もしない
    if (typeof syncHolidayDutySafe_ === 'function') {
      syncHolidayDutySafe_(PropertiesService.getScriptProperties().getProperty('FSM_SHEET_SYNC_TOKEN'));
    }
  } finally {
    lock.releaseLock();
  }
}

/** 月間予定表を「試し」で流す（DB は変わらない）。日ごとの件数を実行ログに出す */
function dryRunMonthly() {
  runMonthly_(true);
}

// 月間予定表の変わったかどうかの印（スクリプトのプロパティ）。上田さんの DIRTY_・TRIG_・LAST_ とは別の名前にする
var MONTHLY_HASH_PREFIX = 'MONTHLY_HASH_'; // + ファイルID + '_' + 月 → 前回すべて送れたときのタブの値のハッシュ
var MONTHLY_FULL_KEY = 'MONTHLY_FULL_AT';  // 前回、変わっていない月も含めて全部送った時刻（ミリ秒）
var MONTHLY_FULL_MINUTES = 60;             // これより前なら、変わっていない月も送る（行動予定表ができた日・アプリ側の変化を拾うため）

function runMonthly_(dryRun) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('FSM_SHEET_SYNC_TOKEN');
  if (!token) throw new Error('setup() を先に実行してください');
  var now = new Date();
  // 試しはいつも全部読み、印は見ない・変えない
  var full = dryRun || now.getTime() - Number(props.getProperty(MONTHLY_FULL_KEY) || 0) > MONTHLY_FULL_MINUTES * 60 * 1000;
  var today = Utilities.formatDate(now, CONFIG.TZ, 'yyyy-MM-dd');
  var dailyNames = {}; // 'yyyy-M' → その月の行動予定表のファイル名（MMDD）の一覧
  var failures = 0; // 続けて失敗した回数。3 回続いたら DB が落ちているとみて止める
  var stopped = false;
  var total = { skipped_months: 0, days: 0, locked: 0, inserted: 0, linked: 0, updated: 0, cancelled: 0, remnants: 0, handed_over: 0, late_rows: 0 };
  Logger.log((dryRun ? '【試し】' : '【本番】') + '月間予定表 ' + CONFIG.MONTHS_AHEAD + ' か月分');
  for (var i = 0; i < CONFIG.MONTHS_AHEAD; i++) {
    var y = Number(Utilities.formatDate(now, CONFIG.TZ, 'yyyy'));
    var m = Number(Utilities.formatDate(now, CONFIG.TZ, 'M')) + i;
    while (m > 12) { m -= 12; y += 1; }
    var tab;
    try {
      tab = readMonthTab_(y, m);
    } catch (e) {
      reportError_(token, y + '-' + pad2_(m) + '-01', e);
      Logger.log(y + '年' + m + '月 読めませんでした: ' + e);
      continue;
    }
    if (tab === null) { Logger.log(y + '年' + m + '月 のファイルかタブがありません'); continue; }
    // 前回すべて送れたときからタブの値が変わっていなければ送らない（1 時間に 1 回は全部送る）
    var hashKey = MONTHLY_HASH_PREFIX + tab.fileId + '_' + m;
    if (!full && props.getProperty(hashKey) === tab.hash) {
      total.skipped_months++;
      continue;
    }
    var days = tab.days;
    var monthFailed = false;
    Object.keys(days).sort().forEach(function (date) {
      if (date < today || stopped) return;
      var d = days[date];
      total.days++;
      try {
        var locked = dailyExists_(date, dailyNames);
        var res = null;
        if (!locked) {
          res = rpc_('fsm_sync_sheet_day', {
            p_token: token, p_date: date, p_rows: d.rows.concat(d.remnants), p_dry_run: dryRun, p_source: 'monthly',
          });
          // ファイルを見たあとに行動予定表が取り込まれた日は、DB が断る（locked）。ファイルがある日と同じ扱いにする
          if (res && res.locked) locked = true;
        }
        if (locked) {
          // 行動予定表ができた日: 月間は読まず、後から足された行だけを知らせる（試しでは何もしない）
          total.locked++;
          if (!dryRun) {
            var lk = rpc_('fsm_check_monthly_locked', { p_token: token, p_date: date, p_rows: d.rows });
            total.late_rows += lk.late_rows || 0;
          }
          failures = 0;
          return;
        }
        failures = 0;
        ['inserted', 'linked', 'updated', 'cancelled', 'remnants', 'handed_over'].forEach(function (k) { total[k] += res[k] || 0; });
        if (dryRun) {
          Logger.log([date, '行 ' + res.sheet_rows, '追加 ' + res.inserted, '結び付け ' + res.linked, '更新 ' + res.updated,
            'キャンセル ' + res.cancelled, '名残 ' + res.remnants, '引き継ぎ ' + res.handed_over].join('  '));
        }
      } catch (e) {
        reportError_(token, date, e);
        Logger.log(date + ' 失敗: ' + e);
        monthFailed = true;
        failures++;
        if (failures >= 3) {
          stopped = true;
          Logger.log('3 回続けて失敗したので、今回の月間予定表の取り込みを止めます（次の回にやり直し）');
        }
      }
    });
    if (stopped) break;
    // その月の日を 1 つも失敗せずに送れたときだけ印を変える（失敗した月は次の回にもう一度送る）
    if (!dryRun && !monthFailed) props.setProperty(hashKey, tab.hash);
  }
  if (!dryRun && full && !stopped) props.setProperty(MONTHLY_FULL_KEY, String(now.getTime()));
  Logger.log('合計: ' + JSON.stringify(total));
}

/**
 * 月間予定表の「M月」のタブを読む。ファイルかタブが無ければ null。
 * 返り値: { fileId, hash（表示の値の SHA-256。変わったかどうかを見る）, days（parseMonthGrid_ の結果） }
 */
function readMonthTab_(year, month) {
  var id = CONFIG.MONTHLY_FILE_IDS[year];
  if (!id) return null;
  var sheet = SpreadsheetApp.openById(id).getSheetByName(month + '月');
  if (!sheet) return null;
  var values = sheet.getDataRange().getDisplayValues();
  return { fileId: id, hash: sha256Hex_(JSON.stringify(values)), days: parseMonthGrid_(values, year, month) };
}

/** その日の行動予定表のファイル（1．行動予定表/YYYY年/M月/MMDD）があるか。月ごとに一覧を 1 回だけ読む（dayFile_ と同じ決まり） */
function dailyExists_(date, cache) {
  var y = Number(date.slice(0, 4));
  var m = Number(date.slice(5, 7));
  var k = y + '-' + m;
  if (!(k in cache)) {
    // 読み終わってから入れる。途中で Drive が失敗したら、その月は「読めなかった」印（null）にして、その月の日は全部飛ばす
    var names = {};
    try {
      var folder = monthFolder_(y, m);
      if (folder) {
        var it = folder.getFiles();
        while (it.hasNext()) {
          var f = it.next();
          if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) names[f.getName()] = true;
        }
      }
      cache[k] = names;
    } catch (e) {
      cache[k] = null;
    }
  }
  if (cache[k] === null) throw new Error('行動予定表のファイル一覧を読めなかったので、この月は取り込まない（' + k + '）');
  return !!cache[k][date.slice(5, 7) + date.slice(8, 10)];
}

/* ---------------- 1 日分 ---------------- */

/** その日のシートを読んで送る。シートが無ければ null。file を渡せば探し直さない */
function syncDay_(date, dryRun, file) {
  var token = PropertiesService.getScriptProperties().getProperty('FSM_SHEET_SYNC_TOKEN');
  if (!token) throw new Error('setup() を先に実行してください');
  var day = Utilities.formatDate(date, CONFIG.TZ, 'yyyy-MM-dd');
  var rows;
  try {
    rows = readDay_(date, file);
  } catch (e) {
    reportError_(token, day, e);
    Logger.log(day + ' 読めませんでした: ' + e);
    return null;
  }
  if (rows === null) return null; // まだシートが無い
  var res = rpc_('fsm_sync_sheet_day', { p_token: token, p_date: day, p_rows: rows, p_dry_run: dryRun, p_source: 'daily' });
  return res;
}

/** 1．行動予定表/YYYY年/M月/MMDD のファイル。無ければ null */
function dayFile_(date) {
  var folder = monthFolder_(Number(Utilities.formatDate(date, CONFIG.TZ, 'yyyy')), Number(Utilities.formatDate(date, CONFIG.TZ, 'M')));
  if (!folder) return null;
  var files = folder.getFilesByName(Utilities.formatDate(date, CONFIG.TZ, 'MMdd'));
  while (files.hasNext()) {
    var f = files.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) return f;
  }
  return null;
}

/** その日のシートを読む。行（予定）と 1 行目の休暇・社内予定を返す */
function readDay_(date, file) {
  var name = Utilities.formatDate(date, CONFIG.TZ, 'MMdd');
  var f = file || dayFile_(date);
  if (!f) return null;
  var ss = SpreadsheetApp.openById(f.getId());
  var sheet = ss.getSheetByName(name) || ss.getSheets()[0];
  var values = sheet.getDataRange().getDisplayValues();

  // 見出しの行（「号機」と「物件名」がある行）を探す
  var headerRow = -1;
  for (var r = 0; r < Math.min(values.length, 10); r++) {
    if (values[r].indexOf('号機') >= 0 && values[r].indexOf('物件名') >= 0) { headerRow = r; break; }
  }
  if (headerRow < 0) throw new Error(name + ': 見出しの行（号機・物件名）が見つかりません');
  var colOf = {};
  values[headerRow].forEach(function (h, c) {
    var key = COLUMNS[String(h).trim()];
    if (key && colOf[key] === undefined) colOf[key] = c;
  });
  if (colOf.property_name === undefined || colOf.staff_name === undefined) throw new Error(name + ': 物件名・対応者の列が見つかりません');

  var out = [];
  for (var i = headerRow + 1; i < values.length; i++) {
    var row = values[i];
    var get = function (k) { return colOf[k] === undefined ? '' : String(row[colOf[k]] || '').trim(); };
    if (!get('property_name') && !get('unit_number')) continue; // 空の行・「追加」だけの行
    var item = { kind: 'row' };
    Object.keys(colOf).forEach(function (k) { item[k] = get(k); });
    // 同行者がセルの中で改行されている（「佐藤\n高倉」）→ カンマ区切りに
    item.co_worker = item.co_worker ? item.co_worker.split(/\s*\n\s*/).filter(String).join(',') : '';
    moveTimeRestToNotes_(item);
    out.push(item);
  }

  // 1 行目（A1）の 1 行目: 「健康診断：下田（8:30）池宮(10:00)…　棚卸：淺沼/佐藤　休暇：藤田/FR金谷/…」
  var a1 = String(values[0] && values[0][0] || '');
  parseHeader_(a1.split(/\r?\n/)[0] || '').forEach(function (h) { out.push(h); });
  return out;
}

/**
 * 時間の欄を、時間に入れてよい部分と、備考へ移す文字に分ける（アプリの frontend/src/utils/targetTimeSplit.ts と同じ考え方）。
 * 時間に入れてよいのは「必ず」「AM」「PM」（午前・午後など、アプリで AM・PM に直る言い方を含む）「終日」「指定なし」と、
 * 数字・「:」「/」「~」「迄」（アプリで直る「時」「分」「半」「まで」を含む）だけでできた値。それはそのまま返す。
 * それ以外は、時刻（9:15・10時・13時30分。~ でつないだ範囲・迄も）か「日付＋迄」のところだけを時間にし、
 * 備考にはもとの値を丸ごと移す（「12:00～13:00作業NG」を「作業NG」だけにすると意味が変わるため）。
 * 1 行目だけで時間になるときは、2 行目からを備考へ（「PM\n管理事務所は敷地内」）。
 * 電話番号（03-3796-6235）・「8号棟」・「24時間」・「12/16へ」は時間にしない。時刻が無ければ時間は空・全部を備考へ。
 * 2026-12-22 上田さん「時間は必ず 以外数字と:/～しか入らないようにしたい」「迄はあるのか」→ AM・PM も残す・残りは備考へ移す
 */
var TIME_WORDS_ = /^(必ず|かならず|必|絶対|必着|今日中|当日中|終日|指定なし|am|a\.m\.|午前|午前中|ごぜん|朝|pm|p\.m\.|午後|午後中|ごご|夕方|昼から)$/i;
var TIME_CLOCK_ = '(?:[01]?\\d|2[0-4])(?::[0-5]\\d|時(?:[0-5]?\\d分|半)?(?!間))';
var TIME_TOKEN_ = new RegExp('(?<![\\d:/])(~\\s*)?(?:(' + TIME_CLOCK_ + ')(?:\\s*[~-]\\s*(' + TIME_CLOCK_ + '))?(迄|まで|マデ)?|(\\d{1,2}/\\d{1,2})(迄|まで))(?![\\d:/])');

// 全角の英数字・記号を 1 文字ずつ半角に（文字数を変えないので、見つけた位置でもとの文字列を切れる）
function timeHalf_(s) {
  return s.replace(/[Ａ-Ｚａ-ｚ０-９：／]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
    .replace(/[〜～]/g, '~').replace(/[ー－―−]/g, '-').replace(/\u3000/g, ' ');
}
// 空白をまとめる。改行は残す
function timeTidy_(s) {
  return String(s).split(/\r?\n/).map(function (l) { return l.replace(/[ \t]+/g, ' ').replace(/^[ \t\u3000]+|[ \t\u3000]+$/g, ''); }).filter(String).join('\n');
}
function timeClock_(t) {
  var m = /^(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分|(半))?)$/.exec(t);
  if (!m) return t;
  var min = m[2] !== undefined ? m[2] : (m[4] ? '30' : ('0' + (m[3] || '0')).slice(-2));
  return Number(m[1]) + ':' + min;
}
// そのまま時間に入れてよい値か（アプリの normalizeTargetTime で整う言い方を含む）
function timeAllowed_(t) {
  var h = timeHalf_(t).trim();
  return TIME_WORDS_.test(h) || /^~?\s*[0-9][0-9:\/~時分半迄まで ]*$/.test(h) && !/時間/.test(h);
}

// 時間を画面と同じ形に整える（「16時まで」→「16:00迄」・「午後」→「PM」）。整えられないときはそのまま返す。
// 1 行目だけを時間にするときに使う（画面の normalizeTargetTime と合わせ、取り込みとアプリの値が食い違わないように）
function timeNorm_(s) {
  var h = timeHalf_(s).trim();
  if (/^(必ず|かならず|必|絶対|必着|今日中|当日中)$/.test(h)) return '必ず';
  if (/^(am|a\.m\.|午前|午前中|ごぜん|朝)$/i.test(h)) return 'AM';
  if (/^(pm|p\.m\.|午後|午後中|ごご|夕方|昼から)$/i.test(h)) return 'PM';
  if (h === '終日' || h === '指定なし') return h;
  var m = TIME_TOKEN_.exec(h);
  if (!m || m.index !== 0 || m[0].length !== h.length) return s;
  return m[5] ? m[5] + '迄'
    : timeClock_(m[2]) + (m[3] ? '~' + timeClock_(m[3]) : '') + (m[4] || (m[1] && !m[3]) ? '迄' : '');
}

function splitTargetTime_(raw) {
  var src = String(raw || '');
  var t = timeTidy_(src);
  if (!t) return { time: '', rest: '' };
  if (timeAllowed_(t)) return { time: t, rest: '' };
  var nlAt = t.indexOf('\n');
  if (nlAt > 0 && timeAllowed_(t.slice(0, nlAt))) return { time: timeNorm_(t.slice(0, nlAt)), rest: t.slice(nlAt + 1) };
  var m = TIME_TOKEN_.exec(timeHalf_(t));
  if (!m) return { time: '', rest: t };
  var time = m[5] ? m[5] + '迄'
    : timeClock_(m[2]) + (m[3] ? '~' + timeClock_(m[3]) : '') + (m[4] || (m[1] && !m[3]) ? '迄' : '');
  var remainder = timeTidy_(t.slice(0, m.index) + t.slice(m.index + m[0].length));
  return { time: time, rest: remainder ? t : '' };
}

/** 行の時間に入らない文字を、備考の頭へ移す（同じ文字がもう頭にあれば足さない） */
function moveTimeRestToNotes_(item) {
  if (!item || item.target_time === undefined) return item;
  var sp = splitTargetTime_(item.target_time);
  item.target_time = sp.time;
  if (sp.rest) {
    var n = String(item.notes || '').trim();
    if (!(n === sp.rest || n.indexOf(sp.rest + ' ') === 0 || n.indexOf(sp.rest + '\n') === 0)) {
      item.notes = n ? sp.rest + ' ' + n : sp.rest;
    }
  }
  return item;
}

/**
 * 1 行目の「ラベル：名前/名前（かっこ）…」を、名前ごとの休暇・社内予定に分ける。書き方は日によって違う:
 *   休暇：高城/清水　　　ALSOK研修：沖縄(下田)　　ALSOK研修振り返り16:30～：杉山/原/高倉/土橋     フォローアップ面談：畦崎(15時帰社)
 *   吉沼：営業　　　　休暇：平井           （人：用務 の順。入れ替えは DB 側で名簿を見て行う）
 *   スマートビルディングEXPOの設営：築地/下田/原/吉沼(13:00までに国際展示場)            休暇:池宮
 * - 「16:30」の「:」はラベルの区切りにしない。ラベルの中の時刻はその予定の時間にする
 * - かっこの中が時刻（8:30・10:00・15時）なら時間、それ以外（15時帰社 など）は備考（note）
 * - 名前の区切りは / ／ 、 , と、かっこの閉じの後ろ（「・」は外国籍の方の名前に入るので区切らない）
 * - 名前の所が時刻だけ（「賞与授与式：9:00（本社3F）」のような全員の行事）は、担当の無い社内予定にする
 *   （時刻を名前として読むと「9:00」という担当ができていた。アプリでは表に出さず、公休の右に全体事項として出す。2026-12-15）
 */
function parseHeader_(line) {
  var out = [];
  segmentsOf_(line).forEach(function (seg) {
    var cut = labelColon_(seg);
    if (cut < 0) return; // 「中川/伊比/本間」のようなラベルの無い並びは取り込まない
    var label = seg.slice(0, cut).trim();
    var body = seg.slice(cut + 1).trim();
    if (!label || !body) return;
    var labelTime = '';
    var lt = label.match(/(\d{1,2}[:：]\d{2})\s*([～〜~\-]\s*(\d{1,2}[:：]\d{2})?)?/);
    if (lt) {
      labelTime = lt[0].replace(/：/g, ':').replace(/[～〜]/g, '~').replace(/\s+/g, '');
      label = label.replace(lt[0], '').trim() || label;
    }
    if (HEADER_SKIP_LABELS.indexOf(label) >= 0) return;
    // 「下田（8:30）池宮(10:00)」のように、かっこの後ろに区切り無しで次の名前が続くこともある
    body.replace(/([）)])\s*(?=[^\s\/／、,，])/g, '$1/').split(/[\/／、,，]/).forEach(function (part) {
      var m = part.trim().match(/^([^（(]+?)\s*(?:[（(]([^）)]*)[）)]?)?\s*$/);
      if (!m) return;
      var person = m[1].trim();
      var paren = (m[2] || '').trim();
      if (!person) return;
      if (/^\d{1,2}([:：]\d{2}|時(\d{1,2}分)?)\s*([～〜~\-]\s*(\d{1,2}([:：]\d{2}|時))?)?$/.test(person)) {
        out.push({ kind: 'header', label: label, staff_name: '', target_time: person.replace(/：/g, ':').replace(/[～〜]/g, '~').replace(/\s+/g, ''), note: paren });
        return;
      }
      var isTime = /^\d{1,2}([:：]\d{2}|時(\d{1,2}分)?)\s*([～〜~\-]\s*(\d{1,2}([:：]\d{2}|時))?)?$/.test(paren);
      out.push({
        kind: 'header',
        label: label,
        staff_name: person,
        target_time: isTime ? paren.replace(/：/g, ':').replace(/[～〜]/g, '~') : labelTime,
        note: isTime ? '' : paren,
      });
    });
  });
  return out;
}

/** 空白で区切り、「ラベル：」を含むかたまりごとにまとめる（名前の後ろの空白 1 つでは切らない） */
function segmentsOf_(line) {
  var segs = [];
  String(line || '').split(/[\s　]+/).forEach(function (tok) {
    if (!tok) return;
    if (labelColon_(tok) >= 0 || !segs.length) segs.push(tok);
    else segs[segs.length - 1] += ' ' + tok;
  });
  return segs;
}

/** ラベルの区切りの「：」「:」の位置（時刻 16:30 の中のものは除く）。無ければ -1 */
function labelColon_(s) {
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    if (ch !== '：' && ch !== ':') continue;
    if (/\d/.test(s.charAt(i - 1)) && /\d/.test(s.charAt(i + 1))) continue;
    return i;
  }
  return -1;
}

/* ---------------- 共通 ---------------- */

function monthFolder_(year, month) {
  var root = DriveApp.getFolderById(CONFIG.SCHEDULE_ROOT_FOLDER_ID);
  var y = child_(root, year + '年');
  return y ? child_(y, month + '月') : null;
}

function child_(folder, name) {
  var it = folder.getFoldersByName(name);
  return it.hasNext() ? it.next() : null;
}

function rpc_(name, body) {
  var res = UrlFetchApp.fetch(CONFIG.SUPABASE_URL + '/rest/v1/rpc/' + name, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + CONFIG.SUPABASE_ANON_KEY },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  });
  var code = res.getResponseCode();
  var text = res.getContentText();
  if (code >= 300) throw new Error(name + ' HTTP ' + code + ': ' + text.slice(0, 300));
  return text ? JSON.parse(text) : null;
}

function reportError_(token, day, e) {
  try {
    rpc_('fsm_sync_error', { p_token: token, p_date: day, p_error: String(e && e.message || e).slice(0, 500) });
  } catch (ignore) { /* 記録にも失敗したら、実行ログだけに残る */ }
}

function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function pad_(n, w) {
  var s = String(n === undefined ? '' : n);
  while (s.length < w) s = ' ' + s;
  return s;
}
