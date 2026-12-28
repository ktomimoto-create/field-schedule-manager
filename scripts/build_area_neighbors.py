"""市区町村の隣どうしの一覧（frontend/src/data/areaNeighborData.ts）を作る。

元データ: 国土数値情報「行政区域データ」（国土交通省、2021-01-01 時点）を SmartNews メディア研究所が TopoJSON にしたもの
  https://github.com/smartnews-smri/japan-topography の data/municipality/topojson/s0010/N03-21_210101.json
使い方: python -I scripts/build_area_neighbors.py <N03-21_210101.json> <書き出し先>

- 境界線を共有する市区町村どうしを「隣」とする（角の 1 点だけで接する所は入れない）
- 名前は画面のエリアの札に合わせる: 東京は「23区」「東京都下」に分け、政令市は区の名前。市（政令市）と郡はまとめた名前でも引けるようにする
- 同じ県に同じ名前の区が 2 つあるもの（神奈川の緑区・南区、大阪の北区・西区）は、画面の色分けと同じく横浜市・大阪市の方にする
- 市区町村が変わったら、新しい年の元データで作り直す
"""
import collections
import json
import sys

FIRST_CITY = {'横浜市', '大阪市'}


def arc_ids(a, out):
    for x in a:
        if isinstance(x, list):
            arc_ids(x, out)
        else:
            out.add(x if x >= 0 else ~x)


def norm(name):
    return name.replace('ヶ', 'ケ')


def main(src, dst):
    topo = json.load(open(src, encoding='utf-8'))
    units = collections.OrderedDict()  # (県, 名前, 市・郡) -> 境界線の番号
    members = collections.OrderedDict()  # (県, 市・郡) -> 中の区・町村
    for g in list(topo['objects'].values())[0]['geometries']:
        p = g['properties']
        pref, parent, name, code = p['N03_001'], p['N03_003'] or '', p['N03_004'], p['N03_007']
        if not name or not code:
            continue
        if pref == '東京都':
            if code >= '13360':  # 島
                continue
            pref = '23区' if code <= '13123' else '東京都下'
        name, parent = norm(name), norm(parent)
        ids = set()
        arc_ids(g.get('arcs') or [], ids)
        grouped = parent.endswith('郡') or (parent.endswith('市') and name.endswith('区'))
        units.setdefault((pref, name, parent if grouped else ''), set()).update(ids)
        if grouped:
            units.setdefault((pref, parent, ''), set()).update(ids)
            members.setdefault((pref, parent), []).append(name)

    # 画面の名前（県|エリア）ごとに 1 つにする
    label = {}
    for key in units:
        k = key[:2]
        if k not in label or key[2] in FIRST_CITY:
            label[k] = key
    pref_order = list(collections.OrderedDict.fromkeys(k[0] for k in label))
    order = sorted(label, key=lambda k: pref_order.index(k[0]))  # 県ごとにまとめる（県の中は元データの順）
    index = {label[k]: i for i, k in enumerate(order)}

    by_arc = collections.defaultdict(set)
    for key, ids in units.items():
        for a in ids:
            by_arc[a].add(key)
    adj = collections.defaultdict(set)
    for keys in by_arc.values():
        for x in keys:
            for y in keys:
                inside = x[:1] == y[:1] and (x[2] == y[1] or y[2] == x[1])  # 市とその区は「隣」ではない
                if x != y and not inside and x in index and y in index:
                    adj[index[x]].add(index[y])

    prefs = list(collections.OrderedDict.fromkeys(k[0] for k in order))
    names = [f"{p}:{','.join(k[1] for k in order if k[0] == p)}" for p in prefs]
    # 番号の大きい方だけを書く（もう片方は読むときに足す）
    edges = ' '.join(','.join(str(j) for j in sorted(adj[i]) if j > i) for i in range(len(order)))
    groups = [f"{p}|{c}:{','.join(n for n in ms if label.get((p, n)) == (p, n, c))}" for (p, c), ms in members.items()]
    with open(dst, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// 市区町村の隣どうしの一覧。scripts/build_area_neighbors.py が書き出す（手で直さない）。\n')
        f.write('// 出典: 国土数値情報（行政区域データ、2021-01-01 時点）（国土交通省）を加工して作成。TopoJSON は smartnews-smri/japan-topography\n')
        f.write('/* eslint-disable */\n')
        f.write('/** 県:エリア,エリア… */\nexport const NAMES = ' + json.dumps('\n'.join(names), ensure_ascii=False) + ';\n')
        f.write('/** NAMES を頭から数えた番号ごとの、隣の番号（自分より大きいものだけ） */\nexport const EDGES = ' + json.dumps(edges) + ';\n')
        f.write('/** 県|市・郡:中の区・町村… */\nexport const GROUPS = ' + json.dumps('\n'.join(groups), ensure_ascii=False) + ';\n')
    print(len(order), 'エリア', sum(len(v) for v in adj.values()) // 2, '組')


main(sys.argv[1], sys.argv[2])
