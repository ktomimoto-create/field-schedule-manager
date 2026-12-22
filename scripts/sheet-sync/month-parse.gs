/**
 * 月間予定表（「2026　月間予定表」の「12月」などのタブ）の値を、日ごとの行に分ける。
 * Apps Script（sheet-sync.gs と同じプロジェクト）と Node のテストの両方で動く純粋な関数だけを置く。
 *
 * 表の形（2026-12-08 に 2026・2027 年のファイルで確かめた）:
 *   横に月〜日の 7 日分。1 日 17 列（列 1 + 17k から）。見出しは日別の行動予定表と同じ
 *   縦に週が並ぶ。1 列目が「タイプ」の行が見出しで、その 2 行上が日にち（数字）、1 行上がメモ（休暇：… 障害：…）
 *   週の行数は月によって違う。日にちが空の枠は前後の月の日
 *   灰色の行（別の日に移した名残）は、対応者か結果の欄に「12/7へ」「戻し」「キャンセル」と書かれている
 */

var MONTH_BLOCK_WIDTH = 17;
// メモの欄で休暇として読むラベル（DB の関数が休暇にするラベルと同じ）
var VACATION_LABELS = ['休暇', '公休', '有休', '有給', '有給休暇'];
var MOVED_RE = /^(\d{1,2})\s*[\/／]\s*(\d{1,2})\s*へ/;

/** セルの文字をそろえる: 全角コロン→半角、前後の空白・タブを取る */
function normCell_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/：/g, ':').replace(/^[\s　]+|[\s　]+$/g, '');
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

/** 週ごとの区切り（見出しの行・日にちの行・メモの行・終わりの行）を探す */
function findMonthSections_(values) {
  var headers = [];
  for (var r = 2; r < values.length; r++) {
    if (normCell_(values[r][0]) === 'タイプ') headers.push(r);
  }
  return headers.map(function (h, i) {
    return { dayRow: h - 2, noteRow: h - 1, headerRow: h, endRow: i + 1 < headers.length ? headers[i + 1] - 2 : values.length };
  });
}

/** 休暇の重なりを見るための名前: 空白を取り、異体字をそろえる（DB の fsm_norm_name と同じ） */
function normStaffName_(s) {
  return String(s || '').replace(/[\s　]+/g, '').replace(/﨑/g, '崎').replace(/髙/g, '高').replace(/𠮷/g, '吉');
}

/** 1 行の種類: 'remnant'（名残）/ 'vacation'（休暇）/ 'row'（予定）/ 'skip'（空・フリーなど） */
function classifyMonthRow_(item) {
  if (MOVED_RE.test(item.staff_name) || MOVED_RE.test(item.result)) return 'remnant';
  if (item.staff_name === '戻し' || item.staff_name === 'キャンセル') return 'remnant';
  if (item.description === '休暇' && item.staff_name) return 'vacation';
  if (item.work_type === 'フリー' && !item.unit_number && !item.property_name) return 'skip';
  if (item.unit_number || item.property_name) return 'row';
  return 'skip';
}

/** 名残: 行の各欄（号機・物件名・作業内容・時間・対応者…）をそのまま持たせ、種類と移した先を足す。予定表で同じ列の灰色の行として出す */
function remnantOf_(item) {
  var m = MOVED_RE.exec(item.staff_name) || MOVED_RE.exec(item.result);
  var label = item.staff_name === 'キャンセル' ? 'キャンセル' : item.staff_name === '戻し' ? '戻し' : '移動済み';
  var out = {};
  Object.keys(item).forEach(function (k) { out[k] = item[k] || ''; });
  out.kind = 'remnant';
  out.label = label;
  out.moved_to = label === '移動済み' && m ? Number(m[1]) + '/' + Number(m[2]) : '';
  return out;
}

/** タブの値（getDisplayValues の 2 次元配列）→ { 'YYYY-MM-DD': { rows: [...], remnants: [...] } } */
function parseMonthGrid_(values, year, month) {
  var out = {};
  // 同じ人の休暇がメモの欄と休暇の行の両方に書かれていても（「有休：本間」＋ 休暇の行に本間）、休暇は 1 件だけにする（先に読んだ方を残す）
  var vacationSeen = {};
  var pushVacation = function (day, date, h) {
    var k = date + '|' + normStaffName_(h.staff_name);
    if (vacationSeen[k]) return;
    vacationSeen[k] = true;
    day.rows.push(h);
  };
  findMonthSections_(values).forEach(function (sec) {
    var headerCells = values[sec.headerRow] || [];
    for (var c0 = 0; c0 < headerCells.length; c0 += MONTH_BLOCK_WIDTH) {
      var dayText = normCell_((values[sec.dayRow] || [])[c0]);
      if (!/^\d{1,2}$/.test(dayText)) continue;
      var date = year + '-' + pad2_(month) + '-' + pad2_(Number(dayText));
      var colOf = {};
      for (var c = c0; c < c0 + MONTH_BLOCK_WIDTH && c < headerCells.length; c++) {
        var key = COLUMNS[normCell_(headerCells[c])];
        if (key && colOf[key] === undefined) colOf[key] = c;
      }
      var day = out[date] || (out[date] = { rows: [], remnants: [] });

      // メモの欄: 休暇だけを読む（障害の当番・同行の並び・研修などは読まない）
      String((values[sec.noteRow] || [])[c0] || '').split(/\r?\n/).forEach(function (line) {
        parseHeader_(line).forEach(function (h) {
          if (VACATION_LABELS.indexOf(h.label) >= 0) pushVacation(day, date, h);
        });
      });

      for (var r = sec.headerRow + 1; r < sec.endRow; r++) {
        var cells = values[r] || [];
        var item = {};
        Object.keys(colOf).forEach(function (k) { item[k] = normCell_(cells[colOf[k]]); });
        var kind = classifyMonthRow_(item);
        if (kind === 'skip') continue;
        if (kind === 'remnant') { day.remnants.push(remnantOf_(item)); continue; }
        if (kind === 'vacation') {
          pushVacation(day, date, { kind: 'header', label: '休暇', staff_name: item.staff_name, target_time: '', note: '' });
          continue;
        }
        item.kind = 'row';
        // 同行者がセルの中で改行されている（「吉沼\n池宮」）→ カンマ区切りに
        var rawCo = String(cells[colOf.co_worker] || '');
        item.co_worker = rawCo ? rawCo.split(/\s*\n\s*/).map(function (s) { return s.trim(); }).filter(String).join(',') : '';
        moveTimeRestToNotes_(item); // 時間に入らない文字は備考の頭へ（sheet-sync.gs）
        day.rows.push(item);
      }
    }
  });
  return out;
}
