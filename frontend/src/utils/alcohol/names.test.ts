import { test } from 'vitest'
import assert from './testAssert'
import { findNamesInText, normalizeName, resolveName } from './names'
import type { AcDriver, AcNameLink } from './types'

const d = (id: string, last: string, first: string, status = 'active'): AcDriver =>
  ({ id, last_name: last, first_name: first, email: `${id}@fts.co.jp`, status })

const drivers: AcDriver[] = [
  d('fujii', '藤井', '翔平'),
  d('abe', '阿部', '太郎'),
  d('ito1', '伊藤', '一郎'),
  d('ito2', '伊藤', '二郎'),
  d('takada', '髙田', '晴規'),
  d('gone', '佐藤', '花子', 'missing'),
]

test('normalizeName: 空白・全角・異体字をそろえる', () => {
  assert.equal(normalizeName(' 髙田　晴規 '), '高田晴規')
  assert.equal(normalizeName('石﨑'), '石崎')
  assert.equal(normalizeName('ＡＢＣ'), 'ABC')
})

test('resolveName: 姓だけで 1 人に決まる', () => {
  assert.deepEqual(resolveName('藤井', 'schedule', drivers, []), { kind: 'ok', driverId: 'fujii' })
})

test('resolveName: 異体字でも一致する', () => {
  assert.deepEqual(resolveName('高田', 'schedule', drivers, []), { kind: 'ok', driverId: 'takada' })
})

test('resolveName: 同じ姓が 2 人なら候補を返す', () => {
  assert.deepEqual(resolveName('伊藤', 'schedule', drivers, []), { kind: 'ambiguous', candidates: ['ito1', 'ito2'] })
})

test('resolveName: 氏名なら同じ姓がいても決まる', () => {
  assert.deepEqual(resolveName('伊藤 二郎', 'schedule', drivers, []), { kind: 'ok', driverId: 'ito2' })
})

test('resolveName: 一覧から消えた人には割り当てない', () => {
  assert.deepEqual(resolveName('佐藤', 'schedule', drivers, []), { kind: 'unknown' })
})

test('resolveName: 紐付けがあればそれを優先する（元データごと）', () => {
  const links: AcNameLink[] = [{ id: 'l1', source: 'schedule', raw_name: '伊藤', driver_id: 'ito1', active: true }]
  assert.deepEqual(resolveName('伊藤', 'schedule', drivers, links), { kind: 'ok', driverId: 'ito1' })
  assert.deepEqual(resolveName('伊藤', 'purpose', drivers, links), { kind: 'ambiguous', candidates: ['ito1', 'ito2'] })
})

test('resolveName: 無効になった紐付けは使わない', () => {
  const links: AcNameLink[] = [{ id: 'l1', source: 'schedule', raw_name: '伊藤', driver_id: 'ito1', active: false }]
  assert.equal(resolveName('伊藤', 'schedule', drivers, links).kind, 'ambiguous')
})

test('findNamesInText: 区切り文字と「さん」を外して複数人を拾う', () => {
  const r = findNamesInText('藤井さん・阿部', 'purpose', drivers, [])
  assert.deepEqual(r.driverIds, ['fujii', 'abe'])
  assert.deepEqual(r.unresolved, [])
})

test('findNamesInText: 同じ姓が 2 人なら未解決に出す', () => {
  const r = findNamesInText('伊藤', 'purpose', drivers, [])
  assert.deepEqual(r.driverIds, [])
  assert.deepEqual(r.unresolved, [{ source: 'purpose', raw: '伊藤', candidates: ['ito1', 'ito2'] }])
})

test('findNamesInText: 運転者が見つからない文（他部署の予約など）は未解決に出さない', () => {
  const r = findNamesInText('コーポレート本部 唐沢', 'purpose', drivers, [])
  // 当たらなかった語は others に返す（予約を基本利用者に付けず「スリーゼロに居ない人の予約」に出すため）
  assert.deepEqual(r, { driverIds: [], unresolved: [], others: ['唐沢'] })
})

test('findNamesInText: Fun-navi の利用目的の実際の書き方（部署名・「使用」付き）から拾う', () => {
  const ds: AcDriver[] = [d('abe', '阿部', '太郎'), d('tsukiji', '築地', '峻一'), d('sato', '佐藤', '次郎'), d('hara', '原', '三郎'),
    d('matsushita', '松下', '四郎'), d('okazaki', '岡崎', '五郎'), d('maruyama', '丸山', '六郎'), d('katayama', '片山', '伸也')]
  const pick = (t: string) => findNamesInText(t, 'purpose', ds, []).driverIds
  assert.deepEqual(pick('E事業部阿部'), ['abe'])
  assert.deepEqual(pick('エンジニアリング事業部築地使用'), ['tsukiji'])
  assert.deepEqual(pick('E事業部施工班 佐藤使用'), ['sato'])
  assert.deepEqual(pick('E事業部原'), ['hara'])
  assert.deepEqual(pick('E事業部障害班 松下使用'), ['matsushita'])
  assert.deepEqual(pick('E事業部 岡﨑'), ['okazaki'])
  assert.deepEqual(pick('エンジニアリング事業部 丸山使用'), ['maruyama'])
  assert.deepEqual(pick('片山使用'), ['katayama'])
  assert.deepEqual(pick('フレッシュルーム 山本 荷物運び'), [])
})

test('findNamesInText: 「予約：杉本龍」のように見出しと名の頭だけでも拾う', () => {
  const ds: AcDriver[] = [d('sugimoto', '杉本', '龍哉'), d('sugiyama', '杉山', '竜星')]
  assert.deepEqual(findNamesInText('予約：杉本龍', 'purpose', ds, []).driverIds, ['sugimoto'])
})

test('findNamesInText: 空なら何も返さない', () => {
  assert.deepEqual(findNamesInText('  ', 'purpose', drivers, []), { driverIds: [], unresolved: [] })
})
