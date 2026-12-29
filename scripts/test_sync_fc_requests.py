# -*- coding: utf-8 -*-
import unittest
from sync_fc_requests import parse_list, date_from_refno, parse_vendors, short_vendor, visit_date

# lst_detail.php の応答を模した最小 HTML（列: No|日付|号機|物件名|住所|症状・指示|対応状況|緊急|未連絡|詳細）
FIXTURE = """
<table>
<tr><td>No</td><td>日付</td><td>号機</td><td>物件名</td><td>住所</td><td>症状</td><td>対応状況</td></tr>
<tr><input type="hidden" name="refno" value="12609110001">
<td>1</td><td>26/09/11</td><td>507278</td><td>サンデュエル東鷲宮</td><td>埼玉県久喜市桜田2-2-2</td>
<td>BOX開かない</td><td>対応中</td></tr>
<tr><input type=hidden name=refno value=12609110002>
<td>2</td><td>26/09/11</td><td>17603</td><td>THE　PLACE　KYODO</td><td>東京都世田谷区経堂1-1-1</td>
<td>&nbsp;液晶 <b>不良</b></td><td></td></tr>
<tr><td>ヘッダ行や refno の無い行は無視される</td></tr>
</table>
"""


class TestParseList(unittest.TestCase):
    def test_parse_two_rows(self):
        rows = parse_list(FIXTURE)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0], {
            'refno': '12609110001',
            'unit_number': '507278',
            'property_name': 'サンデュエル東鷲宮',
            'address': '埼玉県久喜市桜田2-2-2',
            'request_date': '2026-09-11',
        })

    def test_tags_and_nbsp_stripped(self):
        rows = parse_list(FIXTURE)
        self.assertEqual(rows[1]['property_name'], 'THE　PLACE　KYODO')
        self.assertEqual(rows[1]['unit_number'], '17603')

    def test_date_from_refno(self):
        self.assertEqual(date_from_refno('12609110001'), '2026-09-11')
        self.assertEqual(date_from_refno('bad'), None)


def vendor_row(refno, vendor, on, kubun):
    return (f'<tr> <td align="center"> 70375 </td><td><a href="javascript:dw_go({refno})"> 物件 </a></td>'
            f'<td> {refno} </td><td> {vendor} </td><td> 大阪府 </td><td> {on} </td><td> {kubun} </td>'
            '<td></td><td></td><td></td><td> 対応中 </td><td> F </td></tr>')


VENDOR_FIXTURE = (
    '<table><tr><td>別の表</td></tr></table><table border="1"><tr><td> 号機 </td><td> 物件名 </td><td> 依頼番号 </td>'
    '<td> 協力業者名 </td><td> 都道府県 </td><td> 依頼日 </td><td> 対応区分 </td></tr>'
    + vendor_row('12612280140', 'ALSOK大阪(株)', '2026-12-28', '本日中')
    + vendor_row('12612280140', '縄手産業', '2026-12-28', 'その他 12/29(火)')
    + vendor_row('12612280141', 'ALSOK大阪(株)', '2026-12-28', '本日中')
    + vendor_row('12612280141', '縄手産業', '2026-12-28', '至急')
    + '</table><table>' + vendor_row('12612289999', '表の外', '2026-12-28', '本日中') + '</table>')


class TestVendors(unittest.TestCase):
    def test_short_vendor(self):
        for fc, want in [
            ('ALSOK大阪(株)', 'ALSOK大阪'), ('ALSOK(株)　熊本支社', 'ALSOK熊本'),
            ('ALSOK広島サービス（株）', 'ALSOK広島'), ('ALSOK(株)　北九州支社', 'ALSOK北九州'),
            ('縄手産業', '縄手産業'), ('(株)フリートークエンジニアリング', 'FTE'),
            ('ALSOKファシリティーズ(株)　東京支社', 'ALSOKファシリティーズ 東京支社'),
        ]:
            self.assertEqual(short_vendor(fc), want)

    def test_visit_date(self):
        self.assertEqual(visit_date('本日中', '2026-12-28'), '2026-12-28')
        self.assertEqual(visit_date('その他 12/22(火)13時迄', '2026-12-21'), '2026-12-22')
        self.assertEqual(visit_date('その他 1/5(火)', '2026-12-28'), '2027-01-05')
        self.assertEqual(visit_date('その他 13/45', '2026-12-28'), '2026-12-28')

    def test_parse_vendors(self):
        got = {(r['refno'], r['visit_date']): r['vendor'] for r in parse_vendors(VENDOR_FIXTURE)}
        self.assertEqual(got, {
            ('12612280140', '2026-12-28'): 'ALSOK大阪',   # 日が違えば別の業者のまま
            ('12612280140', '2026-12-29'): '縄手産業',
            ('12612280141', '2026-12-28'): '縄手産業',    # 同じ日はあとから出した依頼書
        })
        self.assertEqual(parse_vendors('<table><tr><td>0件</td></tr></table>'), [])


if __name__ == '__main__':
    unittest.main()
