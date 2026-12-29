# -*- coding: utf-8 -*-
import datetime as dt
import gzip
import io
import unittest
from unittest import mock

import fill_properties as fp

# search_lcr.php の応答を模した最小 HTML
PAGE = """
<TABLE><TR><TD width=150 bgcolor="6666FF" align="center">
<font color="FFFFFF">
ロッカー管理番号
</font>
</TD>
<TD colspan=5>RA2-131622<br></TD>
<TD colspan=7 align="center">通常オフラインロッカー<br></TD></TR>
<TR><TD><font>物件名</font><span style="x">[<a href="#">地図</a>]</span></TD><TD>THE　PLACE&nbsp;A&amp;B<br></TD></TR>
<TR><TD><font>物件住所</font></TD><TD>埼玉県さいたま市南区文蔵3-31-3<br></TD></TR>
<TR><TD>BOX数</TD><TD>11</TD><TD>LC数</TD><TD>0</TD></TR></TABLE>
"""
NOW = dt.datetime(2026, 12, 28, 1, 0, tzinfo=dt.timezone.utc)


class TestParseLcr(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(fp.parse_lcr(PAGE, '131622'), {
            'unit_number': '131622', 'property_name': 'THE　PLACE A&B',
            'address': '埼玉県さいたま市南区文蔵3-31-3', 'box_count': 11, 'model_type': 'RA2'})

    def test_other_unit_or_empty_page_is_none(self):
        self.assertIsNone(fp.parse_lcr(PAGE, '56214'))
        self.assertIsNone(fp.parse_lcr(PAGE.replace('RA2-131622', ''), '131622'))
        self.assertIsNone(fp.parse_lcr('', '131622'))

    def test_box_blank_is_none(self):
        self.assertIsNone(fp.parse_lcr(PAGE.replace('>11<', '><'), '131622')['box_count'])


class TestPickUnits(unittest.TestCase):
    def test_skips_known_missing_and_non_units(self):
        state = {'known': {'1': '2026-12-27T00:00:00+00:00', '2': '2026-12-01T00:00:00+00:00'},
                 'missing': {'3': '2026-12-27T20:00:00+00:00', '4': '2026-12-26T00:00:00+00:00'}}
        units = ['1', '2', '3', '4', '5', '5', '751275～751277', 'ヴィルヌーブ', '', None]
        self.assertEqual(fp.pick_units(units, state, NOW), ['2', '4', '5'])


class TestAddUnits(unittest.TestCase):
    def run_add(self, units, master, pages=None, **kw):
        state, posted = {}, []
        with mock.patch.object(fp, 'in_master', side_effect=lambda us: {u: master[u] for u in us if u in master}), \
             mock.patch.object(fp, 'rest', side_effect=lambda path, body=None, method=None: posted.append((path, body))), \
             mock.patch.object(fp.sync, 'fc_get', side_effect=lambda op, url: (pages or {}).get(url[-8:].lstrip('0'), '')), \
             mock.patch.object(fp.sync, 'log'), mock.patch.object(fp.time, 'sleep'):
            n = fp.add_units(None, units, state, NOW, **kw)
        return n, state, posted

    def test_adds_only_units_not_in_master(self):
        n, state, posted = self.run_add(['32666', '131622', '56214'], {'32666': 20}, {'131622': PAGE})
        self.assertEqual(n, 1)
        self.assertEqual([(p, b[0]['unit_number']) for p, b in posted], [('properties', '131622')])
        self.assertEqual(sorted(state['known']), ['131622', '32666'])
        self.assertEqual(list(state['missing']), ['56214'])

    def test_fills_only_blank_box(self):
        n, _, posted = self.run_add(['131622'], {'131622': None}, {'131622': PAGE})
        self.assertEqual((n, posted),
                         (1, [('properties?unit_number=eq.131622&box_count=is.null', {'box_count': 11})]))

    def test_dry_run_writes_nothing(self):
        n, _, posted = self.run_add(['131622'], {}, {'131622': PAGE}, dry_run=True)
        self.assertEqual((n, posted), (0, []))

    def test_rest_goes_to_next_run(self):
        units = [str(i) for i in range(1, fp.MAX_PER_RUN + 4)]
        _, state, _ = self.run_add(units, {})
        self.assertEqual(state['pending'], units[fp.MAX_PER_RUN:])


def li(unit, kind, name, pref='東京都', addr='港区1-1'):
    return (f'<TR><TD align=center>{kind}   -{unit}<br></TD><TD>東京<br></TD><TD>{name}<br></TD><TD>{pref}<br></TD>'
            f'<TD>{addr}<br></TD><TD>通常オフラインロッカー<br></TD><TD><INPUT TYPE="button" '
            f"onClick=\"changeAction(document.bukken, '{unit:0>8}');\"></TD></TR>")


class TestReadBody(unittest.TestCase):
    def test_gzip_and_plain(self):
        for headers, raw in (({'Content-Encoding': 'gzip'}, gzip.compress('["東京"]'.encode())),
                             ({}, '["東京"]'.encode())):
            r = io.BytesIO(raw)
            r.headers = headers
            self.assertEqual(fp.read_body(r).decode(), '["東京"]')


class TestRefresh(unittest.TestCase):
    def test_plan(self):
        fc = fp.parse_lcr_list(''.join([
            li('131622', 'RA2', 'パサデ浦和文蔵'), li('13742', 'RA', '！！！パサデ浦和文蔵(交換済み)'),
            li('9', 'H', 'テスト用'), li('10', 'H', '住所なし', '', ''),
            li('20', 'HU', 'ＡＢＣマンション'), li('21', 'H', '！！！解約した物件'), li('22', 'K', '新しい名前'),
            li('23', 'K', 'Ｎ－ｓｔａｇｅ～Ⅱ'), li('24', 'K', '別の物件', '大阪府', '北区1')]))
        self.assertEqual(fc['131622'], {'model_type': 'RA2', 'property_name': 'パサデ浦和文蔵', 'address': '東京都港区1-1'})

        def row(i, u, name, kind):
            return {'id': i, 'unit_number': u, 'property_name': name, 'address': '東京都港区1-1',
                    'box_count': 5, 'model_type': kind}
        adds, fixes = fp.plan_refresh(fc, [
            row(1, '20', 'ABCマンション', 'H'), row(2, '21', '解約した物件', 'H'),
            row(3, '22', '前の名前', 'K'), row(5, '23', 'Ｎ−ｓｔａｇｅ〜Ⅱ', 'K'), row(6, '24', '前の物件', 'K'), row(4, '99', 'FC に無い号機', 'K')])
        self.assertEqual([a['unit_number'] for a in adds], ['131622'])
        # 全角・半角だけの違いは前の名前のまま。解約済みの名前は変えない
        self.assertEqual([(f['id'], f['property_name'], f['model_type'], f['box_count']) for f in fixes],
                         [(1, 'ABCマンション', 'HU', 5), (3, '新しい名前', 'K', 5), (6, '別の物件', 'K', None)])


if __name__ == '__main__':
    unittest.main()
