#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""物件マスタ (properties) を FC に合わせる。

1. 5 分おきの同期の最後: 予定・依頼に出てきた号機で、マスタに無いもの・BOX 数が空のものを
   物件情報 (search_lcr.php) から 1 件ずつ足す。
2. --refresh: 物件一覧 (lst_lcr.php・全件が 1 回で返る) と見比べて、無い物件を足し、変わった所を直す。

物件マスタは「物件リスト」Export の取り直しでしか増えないので、そのあとに入った新しい物件は
タイプ・BOX・エリアが出なかった（2026-12-28 の 131622 など）。
どちらも行は消さない。

使い方（手で確かめるとき）:
  python fill_properties.py --units 131622,507433 --dry-run   # 書き込まずに中身を見る
  python fill_properties.py --units 131622,507433             # 無い号機だけ足す
  python fill_properties.py --refresh --dry-run               # 一覧と見比べて、変わる中身を CSV に出す
  python fill_properties.py --refresh                         # マスタを更新する（前の値は JSON に残す）

負荷ルール: FC は 1 回の同期で MAX_PER_RUN 件まで・2 秒間隔。FC に無い号機は 1 日あけて調べ直す。
通信量: 調べた号機はこの PC に覚え、Supabase へは初めて見る号機だけを聞く。応答は gzip で受け取る。
"""
import argparse
import csv
import datetime as dt
import gzip
import html as htmllib
import json
import os
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

import sync_fc_requests as sync

MAX_PER_RUN = 10
KNOWN_DAYS = 7        # 物件リストを入れ替えたときに備えて、覚えた号機も 7 日で聞き直す
RETRY_HOURS = 24      # FC に無かった号機
STATE_FILE = Path(os.environ.get('TEMP', '.')) / 'fsm_fc_units.json'


# ---------- パース・選び出し（ネットワーク非依存・単体テスト対象） ----------

def parse_lcr(page, unit):
    """search_lcr.php の HTML → properties の 1 行。その号機の物件が無ければ None。"""
    cells = [htmllib.unescape(sync._clean(c))
             for c in re.findall(r'<td\b[^>]*>((?:(?!<td\b|</td)[\s\S])*)</td', page, re.I)]

    def after(label):
        for i, c in enumerate(cells[:-1]):
            if re.match(label, c):
                return cells[i + 1].strip()
        return ''

    # ロッカー管理番号は「RA2-131622」。前がタイプ、後ろが号機
    m = re.match(r'^(.*)-0*(\d+)$', after(r'ロッカー管理番号'))
    name = after(r'物件名')
    if not m or m.group(2) != unit or not name:
        return None
    box = after(r'BOX数')
    return {
        'unit_number': unit,
        'property_name': name,
        'address': after(r'物件住所'),
        'box_count': int(box) if box.isdigit() else None,
        'model_type': m.group(1).strip(),
    }


def is_unit(u):
    """1 つの号機として FC を引けるもの（「751275～751277」や物件名は引かない）。"""
    return bool(re.match(r'^[1-9]\d{0,7}$', u or ''))


def pick_units(units, state, now):
    """まだ調べていない号機（順番はそのまま・重複なし）。"""
    known, missing = state.get('known', {}), state.get('missing', {})

    def fresh(stamp, limit):
        return bool(stamp) and now - dt.datetime.fromisoformat(stamp) < limit

    out = []
    for u in dict.fromkeys(units):
        if not is_unit(u):
            continue
        if fresh(known.get(u), dt.timedelta(days=KNOWN_DAYS)):
            continue
        if fresh(missing.get(u), dt.timedelta(hours=RETRY_HOURS)):
            continue
        out.append(u)
    return out


def parse_lcr_list(page):
    """lst_lcr.php（全物件の一覧）→ {号機: {model_type, property_name, address}}。BOX 数は一覧に無い。"""
    out = {}
    for chunk in re.split(r'<tr[\s>]', page, flags=re.I)[1:]:
        m = re.search(r"changeAction\(document\.bukken, '(\d+)'\)", chunk)
        cells = [htmllib.unescape(sync._clean(c)).strip()
                 for c in re.findall(r'<td[^>]*>([\s\S]*?)</td>', chunk, re.I)]
        if not m or len(cells) < 6:
            continue
        out[str(int(m.group(1)))] = {
            'model_type': re.sub(r'\s*-\s*\d+$', '', cells[0]).strip(),
            'property_name': cells[2],
            'address': cells[3] + cells[4],
        }
    return out


RETIRED = re.compile(r'^[！!]{2,}')  # 解約・全交換の済んだ号機は、FC で物件名の頭に「！！！」が付く
NOT_REAL = re.compile('テスト|ﾃｽﾄ|デモ|社内|検証|使用不可|欠番|ダミー')


def _same(a, b):
    """全角・半角、空白、横棒・波線の字の違いだけなら同じとみなす。"""
    def norm(t):
        t = re.sub(r'\s', '', unicodedata.normalize('NFKC', t or ''))
        return re.sub('[\u2010-\u2015\u2212]', '-', t).replace('\u301c', '~')
    return norm(a) == norm(b)


def plan_refresh(fc, master):
    """(足す行, 直す行)。master は properties の行のリスト。
    解約済みの物件は、足さず、今ある行の名前も変えない（過去の予定と名前が合わなくなるため）。"""
    have = {r['unit_number'] for r in master}
    adds = [{'unit_number': u, 'property_name': f['property_name'], 'address': f['address'],
             'box_count': None, 'model_type': f['model_type']}
            for u, f in fc.items()
            if u not in have and is_unit(u) and f['property_name'] and f['address'] and f['model_type']
            and not RETIRED.match(f['property_name']) and not NOT_REAL.search(f['property_name'])]
    fixes = []
    for r in master:
        f = fc.get(r['unit_number'])
        if not f or RETIRED.match(f['property_name']):
            continue
        new = {k: f[k] if f[k] and not _same(f[k], r[k]) else r[k]
               for k in ('property_name', 'address', 'model_type')}
        if any(new[k] != r[k] for k in new):
            # 名前も住所も変わった号機は別の物件。前の BOX 数は使えないので空にして、同期で取り直す
            moved = new['property_name'] != r['property_name'] and new['address'] != r['address']
            fixes.append({'id': r['id'], 'unit_number': r['unit_number'], **new,
                          'box_count': None if moved else r['box_count']})
    return adds, fixes


# ---------- 覚え書き ----------

def load_state():
    try:
        s = json.loads(STATE_FILE.read_text('utf-8'))
        return s if isinstance(s, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(state):
    try:
        STATE_FILE.write_text(json.dumps(state, ensure_ascii=False), 'utf-8')
    except OSError as e:
        sync.log(f'（号機の覚え書きを保存できません: {e}）')


# ---------- Supabase ----------

def read_body(r):
    """応答の中身。gzip で返ってきたときは展開する（urllib は自動では展開しない）。"""
    raw = r.read()
    return gzip.decompress(raw) if r.headers.get('Content-Encoding') == 'gzip' else raw


def rest(path, body=None, method=None, prefer='return=minimal'):
    url, key = sync.supabase_conf()
    req = urllib.request.Request(
        f'{url}/rest/v1/{path}',
        data=None if body is None else json.dumps(body).encode('utf-8'),
        method=method,
        headers={'apikey': key, 'Authorization': f'Bearer {key}',
                 'Accept-Encoding': 'gzip',
                 'Content-Type': 'application/json', 'Prefer': prefer})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(read_body(r) or b'null') if body is None else None


def master_count():
    """物件マスタの件数だけを聞く（中身は読まない）。"""
    url, key = sync.supabase_conf()
    req = urllib.request.Request(
        f'{url}/rest/v1/properties?select=id&limit=1',
        headers={'apikey': key, 'Authorization': f'Bearer {key}', 'Prefer': 'count=exact'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return int(r.headers['Content-Range'].rsplit('/', 1)[1])


def in_master(units):
    """マスタにある号機 → BOX 数（空は None）"""
    found = {}
    for i in range(0, len(units), 200):
        q = urllib.parse.quote(f"in.({','.join(units[i:i + 200])})", safe='(),.')
        found.update((r['unit_number'], r['box_count'])
                     for r in rest(f'properties?select=unit_number,box_count&unit_number={q}'))
    return found


def schedule_units(since, now):
    """昨日以降の予定の号機（日付の近い順）。2 回目からは、前に見たあとで変わった予定だけ。"""
    q = f'schedules?select=unit_number&date=gte.{(now - dt.timedelta(days=1)):%Y-%m-%d}&order=date,id'
    if since:
        q += '&updated_at=gt.' + urllib.parse.quote(since)
    out = []
    while True:
        rows = rest(f'{q}&limit=1000&offset={len(out)}')
        out += [(r.get('unit_number') or '').strip() for r in rows]
        if len(rows) < 1000:
            return out


# ---------- メイン ----------

def add_units(op, units, state, now, dry_run=False):
    """units（まだ調べていない号機）を調べ、マスタに無いもの・BOX 数が空のものを FC から入れる。
    1 回で調べきれない分は state['pending'] に置く。"""
    known, missing = state.setdefault('known', {}), state.setdefault('missing', {})
    stamp = now.isoformat(timespec='seconds')
    have = {u for u, box in in_master(units).items() if box is not None} if units else set()
    for u in have:
        known[u] = stamp
        missing.pop(u, None)
    todo = [u for u in units if u not in have]
    state['pending'] = todo[MAX_PER_RUN:]
    added = 0
    for n, u in enumerate(todo[:MAX_PER_RUN]):
        if n > 0:
            time.sleep(2)  # FC負荷ルール: 連続照会は2秒間隔
        row = parse_lcr(sync.fc_get(op, f'{sync.BASE}search_lcr.php?lcrno={u.zfill(8)}'), u)
        if row is None:
            missing[u] = stamp
            sync.log(f'物件マスタ: {u} は FC に無い号機')
            continue
        if dry_run:
            sync.log(f'[dry-run] {json.dumps(row, ensure_ascii=False)}')
            continue
        # もう 1 台の PC が先に足していないか、書く直前にもう一度見る
        now_in = in_master([u])
        if u not in now_in:
            rest('properties', [row])
        elif now_in[u] is None and row['box_count'] is not None:
            rest(f'properties?unit_number=eq.{u}&box_count=is.null', {'box_count': row['box_count']}, 'PATCH')
        else:
            row = None
        if row:
            added += 1
            sync.log(f"物件マスタに入れた: {u} {row['property_name']} {row['model_type']} BOX{row['box_count']}")
        known[u] = stamp
        missing.pop(u, None)
    return added


def fill_missing(op, request_units):
    """同期の最後に呼ぶ。予定の号機を先に、次に依頼の号機を調べる。"""
    now = dt.datetime.now(dt.timezone.utc)
    state = load_state()
    units = schedule_units(state.get('since'), now) + state.get('pending', []) + list(request_units)
    try:
        add_units(op, pick_units(units, state, now), state, now)
        # 時計のずれを見込んで 10 分重ねて読む
        state['since'] = (now - dt.timedelta(minutes=10)).strftime('%Y-%m-%dT%H:%M:%SZ')
    finally:
        limit = now - dt.timedelta(days=KNOWN_DAYS)
        for k in ('known', 'missing'):
            state[k] = {u: s for u, s in state.get(k, {}).items() if dt.datetime.fromisoformat(s) > limit}
        save_state(state)


def read_master():
    out, last = [], 0
    while True:
        rows = rest('properties?select=id,unit_number,property_name,address,box_count,model_type'
                    f'&id=gt.{last}&order=id&limit=1000')
        out += rows
        if len(rows) < 1000:
            return out
        last = rows[-1]['id']


def refresh(op, out_dir, dry_run):
    fc = parse_lcr_list(sync.fc_get(op, sync.BASE + 'lst_lcr.php', timeout=90))
    master = read_master()
    sync.log(f'FC の一覧 {len(fc)} 件 / 物件マスタ {len(master)} 件')
    # 一覧が途中で切れているときに、誤って直さないための歯止め
    if len(fc) < 60000 or len(fc) < len(master):
        sync.die('FC の一覧が少なすぎます。何も変えずに終わります')
    adds, fixes = plan_refresh(fc, master)
    old = {r['id']: r for r in master}
    stamp = f'{dt.datetime.now():%Y-%m-%d_%H%M}'
    plan = Path(out_dir) / f'properties_refresh_{stamp}.csv'
    with open(plan, 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.writer(fh)
        w.writerow(['区分', '号機', '項目', '前', '後'])
        for r in fixes:
            for k in ('property_name', 'address', 'model_type', 'box_count'):
                if r[k] != old[r['id']][k]:
                    w.writerow(['直す', r['unit_number'], k, old[r['id']][k], r[k]])
        for r in adds:
            w.writerow(['足す', r['unit_number'], r['model_type'], '', f"{r['property_name']} / {r['address']}"])
    sync.log(f'足す {len(adds)} 件 / 直す {len(fixes)} 件 -> {plan}')
    if dry_run:
        sync.log('[dry-run] 書き込みはしていません')
        return
    backup = Path(out_dir) / f'properties_before_{stamp}.json'
    backup.write_text(json.dumps([old[r['id']] for r in fixes], ensure_ascii=False), 'utf-8')
    for i in range(0, len(fixes), 500):
        rest('properties?on_conflict=id', fixes[i:i + 500], prefer='resolution=merge-duplicates,return=minimal')
    for i in range(0, len(adds), 500):
        rest('properties', adds[i:i + 500])
    after = master_count()
    sync.log(f"更新しました。物件マスタ {len(master)} → {after} 件 "
             f"{'OK' if after == len(master) + len(adds) else '★件数が合いません'}（直した行の前の値: {backup}）")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--refresh', action='store_true', help='FC の物件一覧と見比べてマスタを更新する')
    ap.add_argument('--out', default='.', help='--refresh の一覧と前の値を置くフォルダ')
    ap.add_argument('--units', default='', help='号機をカンマ区切りで（1 回に %d 件まで）' % MAX_PER_RUN)
    ap.add_argument('--dry-run', action='store_true', help='書き込まずに、足す中身だけを出す')
    a = ap.parse_args()
    if bool(a.units) == a.refresh:
        ap.error('--units か --refresh のどちらかを指定してください')
    units = pick_units([u.strip() for u in a.units.split(',')], {}, dt.datetime.now(dt.timezone.utc))
    op = sync.make_opener()
    sync.fc_login(op)
    if a.refresh:
        refresh(op, a.out, a.dry_run)
        return
    state = {}
    n = add_units(op, units, state, dt.datetime.now(dt.timezone.utc), a.dry_run)
    sync.log(f"マスタにある号機: {sorted(state['known'])} / 追加 {n} 件 / 残り {state['pending']}")


if __name__ == '__main__':
    main()
