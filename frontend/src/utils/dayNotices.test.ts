import { describe, expect, it } from 'vitest'
import { dayNoticesOf, isOfficeNotice, splitNoticesByPerson } from './dayNotices'
import { countRemaining } from './remainingCount'
import { makeSchedule } from '../test/factories'

const office = (o: Parameters<typeof makeSchedule>[0]) =>
  makeSchedule({ property_name: '（社内用務）', work_type: '社内', target_time: '指定なし', ...o })

describe('全体事項（行動予定表の 1 行目の社内予定）', () => {
  it('「吉沼：営業」は「営業対応：吉沼」、全員の行事は時刻と場所を付けて出す', () => {
    const list = [
      office({ id: 1, staff_id: 3, staff_name: '吉沼 亮', description: '営業' }),
      office({ id: 2, staff_id: null, staff_name: undefined, description: '賞与授与式', target_time: '9:00', notes: '本社3F\n\n[__branch:tokyo__]' }),
    ]
    const out = dayNoticesOf(list, s => (s.staff_name || '').split(' ')[0])
    expect(out.map(n => n.text)).toEqual(['営業対応：吉沼', '賞与授与式 9:00（本社3F）'])
  })

  it('人の用務は人ごとに（顔写真を出せるよう）、行事は見出しと時刻・場所に分けて持つ', () => {
    const list = [
      office({ id: 1, staff_id: 3, staff_name: '吉沼 亮', description: '営業' }),
      office({ id: 2, staff_id: null, staff_name: undefined, description: '賞与授与式', target_time: '9:00', notes: '本社3F' }),
    ]
    const [task, event] = dayNoticesOf(list, s => (s.staff_name || '').split(' ')[0])
    expect(task).toMatchObject({ kind: 'task', title: '営業対応', detail: '' })
    expect(task.people.map(p => [p.name, p.extra, p.schedule.id])).toEqual([['吉沼', '', 1]])
    expect(event).toMatchObject({ kind: 'event', title: '賞与授与式', detail: '9:00（本社3F）', people: [] })
  })

  it('担当が「18:00」で時間が「指定なし」の行事は、担当の時刻を時間として出す（12/18 の忘年会）', () => {
    const old = office({ id: 4, staff_id: null, staff_name: '18:00', description: 'E事業部忘年会', target_time: '指定なし', notes: '不参加者赤字' })
    expect(dayNoticesOf([old], s => s.staff_name || '').map(n => n.text)).toEqual(['E事業部忘年会 18:00（不参加者赤字）'])
  })
  it('前の取り込みで担当が「9:00」になった全員の行事も、人のいない行事として出す', () => {
    const old = office({ id: 3, staff_id: null, staff_name: '9:00', description: '賞与授与式', target_time: '9:00', notes: '本社3F' })
    expect(dayNoticesOf([old], s => s.staff_name || '').map(n => n.text)).toEqual(['賞与授与式 9:00（本社3F）'])
  })

  it('同じ用務の人は 1 つにまとめ、時刻を付ける', () => {
    const list = [
      office({ id: 1, staff_id: 1, staff_name: '下田 二郎', description: '健康診断', target_time: '8:30' }),
      office({ id: 2, staff_id: 2, staff_name: '池宮 秀平', description: '健康診断', target_time: '10:00' }),
    ]
    expect(dayNoticesOf(list, s => (s.staff_name || '').split(' ')[0]).map(n => n.text)).toEqual(['健康診断：下田 8:30・池宮 10:00'])
  })

  it('現地の予定は全体事項にせず、全体事項は残件数に数えない', () => {
    const site = makeSchedule({ id: 9, property_name: 'A物件', work_type: '障害' })
    const notice = office({ id: 2, description: '賞与授与式', target_time: '9:00' })
    expect(isOfficeNotice(site)).toBe(false)
    expect(isOfficeNotice(notice)).toBe(true)
    expect(countRemaining([site, notice], true)).toEqual({ remaining: 1, total: 1 })
  })
})

describe('全体事項を表の人の枠へ分ける（バーの下に出す）', () => {
  const name = (s: { staff_name?: string | null }) => (s.staff_name || '').split(' ')[0]
  const list = [
    office({ id: 1, staff_id: 15, staff_name: '淺沼 慶太', description: '帰社後面談' }),
    office({ id: 2, staff_id: 17, staff_name: '中川 利之', description: '今井モータース', target_time: '15:00' }),
    office({ id: 3, staff_id: 9, staff_name: '吉沼 亮', description: '営業' }),
    office({ id: 4, staff_id: null, staff_name: undefined, description: '賞与授与式', target_time: '9:00', notes: '本社3F' }),
  ]

  it('表に枠のある人の用務は枠へ、枠の無い人の用務と全員の行事は上の帯に残す', () => {
    const { band, byPerson } = splitNoticesByPerson(dayNoticesOf(list, name), new Set(['id:15', 'id:17']))
    expect(band.map(n => n.text)).toEqual(['営業対応：吉沼', '賞与授与式 9:00（本社3F）'])
    expect(byPerson.get('id:15')?.map(n => n.title + n.extra)).toEqual(['帰社後面談'])
    expect(byPerson.get('id:17')?.map(n => n.title + n.extra)).toEqual(['今井モータース 15:00'])
  })

  it('同じ用務の人が枠のある人と無い人に分かれたら、帯には枠の無い人だけ残す', () => {
    const two = [
      office({ id: 1, staff_id: 1, staff_name: '下田 貴雅', description: '健康診断', target_time: '8:30' }),
      office({ id: 2, staff_id: 2, staff_name: '池宮 秀平', description: '健康診断', target_time: '10:00' }),
    ]
    const { band, byPerson } = splitNoticesByPerson(dayNoticesOf(two, name), new Set(['id:1']))
    expect(band.map(n => n.text)).toEqual(['健康診断：池宮 10:00'])
    expect(band[0].people.map(p => p.schedule.id)).toEqual([2])
    expect(byPerson.get('id:1')?.map(n => n.title + n.extra)).toEqual(['健康診断 8:30'])
  })

  it('担当の ID が無い人は名前で結び付ける。枠が 1 つも無ければ今までどおり全部帯に出す', () => {
    const named = [office({ id: 1, staff_id: null, staff_name: '委託A', description: '打合せ' })]
    expect(splitNoticesByPerson(dayNoticesOf(named, name), new Set(['name:委託A'])).byPerson.get('name:委託A')?.length).toBe(1)
    const { band, byPerson } = splitNoticesByPerson(dayNoticesOf(list, name), new Set())
    expect(band).toHaveLength(4)
    expect(byPerson.size).toBe(0)
  })
})
