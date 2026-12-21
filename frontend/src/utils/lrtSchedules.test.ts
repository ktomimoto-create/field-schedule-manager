import { describe, expect, it, vi } from 'vitest'

// supabaseClient は import しただけで接続を作るので、テストでは差し替える
vi.mock('../supabaseClient', () => ({ supabase: { auth: { getSession: vi.fn() } } }))

import { applyLrtOrders, lrtDoneKeyOf, lrtDoneProbe, lrtFetchRange, toLrtOrders, toLrtSchedules, LRT_DEFAULT_SORT_ORDER, type LrtExternalSchedule } from './lrtSchedules'
import { isLrtSchedule } from '../types'
import { makeStaff } from '../test/factories'

const item = (overrides: Partial<LrtExternalSchedule> = {}): LrtExternalSchedule => ({
  date: '2026-12-16',
  email: 'sato@fts.co.jp',
  name: '佐藤',
  role: 'assignee',
  projectId: 'p-1',
  unitNumber: 'A123',
  propertyName: 'ロッカー物件',
  prefecture: '東京都',
  address: '東京都江東区1-1',
  tasks: [{ label: '開口確認', status: 'confirmed' }],
  coWorkers: [],
  ...overrides,
})

describe('toLrtSchedules（LRT の予定を予定表の形にする）', () => {
  const staff = [
    makeStaff({ id: 10, name: '佐藤 太郎', email: 'Sato@fts.co.jp', default_course: '2' }),
    makeStaff({ id: 11, name: '鈴木 花子', email: 'suzuki@fts.co.jp' }),
  ]

  it('メールアドレスでスタッフにひも付け、読み取り専用の予定にする（大文字小文字は区別しない）', () => {
    const [s] = toLrtSchedules([item()], staff)
    expect(s.id).toBe('lrt:p-1:2026-12-16:10')
    expect(s.source).toBe('lrt')
    expect(isLrtSchedule(s)).toBe(true)
    expect(s.staff_id).toBe(10)
    expect(s.division).toBe('FTS')
    expect(s.unit_number).toBe('A123')
    expect(s.property_name).toBe('ロッカー物件')
    expect(s.description).toBe('開口確認')
    expect(s.course).toBe('2')
    expect(s.is_transferred).toBe(1)
    expect(s.lrt_url).toMatch(/\/projects\/p-1$/)
    // 詳細画面に出す中身（住所・作業ごとの状態）も持たせる
    expect(s.lrt_detail).toEqual({
      projectId: 'p-1',
      email: 'sato@fts.co.jp',
      role: 'assignee',
      address: '東京都江東区1-1',
      prefecture: '東京都',
      tasks: [{ label: '開口確認', status: 'confirmed' }],
      coWorkers: [],
    })
  })

  it('エリアは県ではなく住所の市区町村（政令市は区。県が抜けた住所は県を足して読む）', () => {
    const st = [makeStaff({ id: 20, email: 'sato@fts.co.jp' })]
    const area = (o: Partial<LrtExternalSchedule>) => {
      const [s] = toLrtSchedules([item(o)], st)
      return [s.prefecture, s.area]
    }
    expect(area({ prefecture: '大阪府', address: '大阪府大阪市城東区野江2丁目1-1' })).toEqual(['大阪府', '城東区'])
    expect(area({ prefecture: '大阪府', address: '大阪市阿倍野区天王寺町北2丁目' })).toEqual(['大阪府', '阿倍野区'])
    expect(area({ prefecture: '福岡県', address: '福岡県福岡市東区香椎1-1' })).toEqual(['福岡県', '東区'])
    expect(area({ prefecture: '滋賀県', address: '草津市草津2丁目' })).toEqual(['滋賀県', '草津市'])
    // 関東は手入力の予定と同じ県別・エリア（23区・印付きの区）
    expect(area({ prefecture: '東京都', address: '東京都江東区1-1' })).toEqual(['23', '江東区'])
    expect(area({ prefecture: '東京都', address: '東京都中央区晴海1-1' })).toEqual(['23', '中央区T'])
    // 住所が無い・読めないときは今までどおり県だけ
    // 頭に県の略と郵便番号が付いた住所（2026-12-21 上田さん「住所が阿倍野区なのに大阪府って出てるし、郵便番号からエリアに出てる」）
    expect(area({ prefecture: '大阪', address: '大阪 〒545-0001 大阪府大阪市阿倍野区天王寺町北2丁目17-14' })).toEqual(['大阪府', '阿倍野区'])
    expect(area({ prefecture: '滋賀', address: '〒520-0842 滋賀県大津市大萱1丁目' })).toEqual(['滋賀県', '大津市'])
    expect(area({ prefecture: '福岡', address: '福岡　〒812-0011　福岡市博多区博多駅前1-1' })).toEqual(['福岡県', '博多区'])
    expect(area({ prefecture: '東京都', address: '〒135-0016 東京都江東区東陽1-1' })).toEqual(['23', '江東区'])
    expect(area({ prefecture: '福岡県', address: null })).toEqual(['福岡県', null])
    expect(area({ prefecture: '福岡県', address: '' })).toEqual(['福岡県', null])
  })

  it('区分は LRT ではなく、手入力と同じ決め方（コース90番台は委託、それ以外は FTS）', () => {
    const [s] = toLrtSchedules([item({ email: 'itaku@fts.co.jp' })], [makeStaff({ id: 12, email: 'itaku@fts.co.jp', default_course: '91' })])
    expect(s.division).toBe('委託')
  })

  it('予定表にいない人（メールが合わない人）の予定は出さない', () => {
    expect(toLrtSchedules([item({ email: 'nobody@fts.co.jp' })], staff)).toEqual([])
  })

  it('全部のタスクが確定以上なら確定予定、そうでなければ仮予定', () => {
    const fixed = toLrtSchedules([item({ tasks: [{ label: 'a', status: 'confirmed' }, { label: 'b', status: 'done' }] })], staff)[0]
    const draft = toLrtSchedules([item({ tasks: [{ label: 'a', status: 'confirmed' }, { label: 'b', status: 'scheduling' }] })], staff)[0]
    expect(fixed.status).toBe('confirmed')
    expect(draft.status).toBe('draft')
  })

  it('全部のタスクが完了なら結果は「完了」。タスク名は「・」でつなぐ', () => {
    const s = toLrtSchedules([item({ tasks: [{ label: '清掃', status: 'done' }, { label: '検査', status: 'done' }] })], staff)[0]
    expect(s.result).toBe('完了')
    expect(s.description).toBe('清掃・検査')
  })

  it('同行は作業内容に（同行）を付け、同行者は「、」でつなぐ', () => {
    const s = toLrtSchedules([item({ email: 'suzuki@fts.co.jp', role: 'companion', coWorkers: ['佐藤', '田中'] })], staff)[0]
    expect(s.staff_id).toBe(11)
    expect(s.description).toBe('開口確認（同行）')
    expect(s.co_worker).toBe('佐藤、田中')
  })
})

describe('lrtFetchRange（読み込む期間）', () => {
  it('前月の1日から4か月後の月末まで', () => {
    expect(lrtFetchRange(new Date(2026, 11, 16))).toEqual({ from: '2026-11-01', to: '2027-04-30' })
  })
})

describe('LRT の予定の並び順', () => {
  const staff = [makeStaff({ id: 10, name: '佐藤 太郎', email: 'Sato@fts.co.jp' })]

  it('並び替えていなければその人の予定の最後、並び替えていればその番号', () => {
    const [plain] = toLrtSchedules([item()], staff)
    expect(plain.sort_order).toBe(LRT_DEFAULT_SORT_ORDER)
    const [ordered] = toLrtSchedules([item({ sortOrder: 1 })], staff)
    expect(ordered.sort_order).toBe(1)
  })

  it('並び替えの結果から LRT の予定のぶんだけ、LRT に保存する形にする', () => {
    const lrt = toLrtSchedules([item()], staff)
    const orders = toLrtOrders(
      [
        { id: 'lrt:p-1:2026-12-16:10', sort_order: 2 },
        { id: 'lrt:消えた予定', sort_order: 3 },
      ],
      lrt,
    )
    expect(orders).toEqual([{ projectId: 'p-1', date: '2026-12-16', email: 'sato@fts.co.jp', sortOrder: 2 }])
  })

  it('保存した順番を読み込んだ予定に反映する（メールの大文字小文字は区別しない）', () => {
    const items = [item(), item({ projectId: 'p-2' })]
    const next = applyLrtOrders(items, [{ projectId: 'p-1', date: '2026-12-16', email: 'SATO@fts.co.jp', sortOrder: 0 }])
    expect(next[0].sortOrder).toBe(0)
    expect(next[1]).toBe(items[1])
  })
})

describe('LRT の完了時刻（Waypoint が「まだ」→「完了」を見た時刻）', () => {
  const staff = [makeStaff({ id: 10, name: '佐藤 太郎', email: 'Sato@fts.co.jp' })]
  const done = (o: Partial<LrtExternalSchedule> = {}) => item({ tasks: [{ label: '開口確認', status: 'done' }], ...o })

  it('キーは projectId・日付・メール（小文字）', () => {
    expect(lrtDoneKeyOf(item({ email: 'Sato@FTS.co.jp ' }))).toBe('p-1|2026-12-16|sato@fts.co.jp')
  })

  it('見張るのは昨日と今日の予定だけ。全部 done なら done、それ以外は open に分ける', () => {
    const probe = lrtDoneProbe(
      [
        item({ projectId: 'a', date: '2026-12-18' }),
        done({ projectId: 'b', date: '2026-12-18' }),
        done({ projectId: 'c', date: '2026-12-17' }),
        item({ projectId: 'd', date: '2026-12-16' }),
        item({ projectId: 'e', date: '2026-12-19' }),
        item({ projectId: 'f', date: '2026-12-18', tasks: [{ label: 'x', status: 'done' }, { label: 'y', status: 'pending' }] }),
      ],
      '2026-12-18',
    )
    expect(probe.open).toEqual(['a|2026-12-18|sato@fts.co.jp', 'f|2026-12-18|sato@fts.co.jp'])
    expect(probe.done).toEqual(['b|2026-12-18|sato@fts.co.jp', 'c|2026-12-17|sato@fts.co.jp'])
  })

  it('完了時刻があれば completed_at に日本時間で入れる（無ければ空のまま）', () => {
    const [a, b] = toLrtSchedules(
      [done({ projectId: 'a' }), done({ projectId: 'b' })],
      staff,
      { 'a|2026-12-16|sato@fts.co.jp': '2026-12-16T02:05:00Z' },
    )
    expect(a.result).toBe('完了')
    expect(a.completed_at).toBe('11:05')
    expect(b.completed_at ?? null).toBeNull()
  })
})
