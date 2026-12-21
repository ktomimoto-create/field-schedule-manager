import { describe, expect, it } from 'vitest'
import { dayNoticesOf, isOfficeNotice, noticesByPerson } from './dayNotices'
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

describe('全体事項を表の人の枠へ分ける（バーの下に出す。上の帯には全部残す）', () => {
  const name = (s: { staff_name?: string | null }) => (s.staff_name || '').split(' ')[0]
  const list = [
    office({ id: 1, staff_id: 15, staff_name: '淺沼 慶太', description: '帰社後面談' }),
    office({ id: 2, staff_id: 17, staff_name: '中川 利之', description: '今井モータース', target_time: '15:00' }),
    office({ id: 3, staff_id: 9, staff_name: '吉沼 亮', description: '営業' }),
    office({ id: 4, staff_id: null, staff_name: undefined, description: '賞与授与式', target_time: '9:00', notes: '本社3F' }),
  ]

  it('表に枠のある人の用務だけを、その人ごとに返す（枠の無い人の用務・全員の行事は返さない）', () => {
    const byPerson = noticesByPerson(dayNoticesOf(list, name), new Set(['id:15', 'id:17']))
    expect([...byPerson.keys()]).toEqual(['id:15', 'id:17'])
    expect(byPerson.get('id:15')?.map(n => n.title + n.extra)).toEqual(['帰社後面談'])
    expect(byPerson.get('id:17')?.map(n => n.title + n.extra)).toEqual(['今井モータース 15:00'])
    // 押して直すために、元の予定を持っている
    expect(byPerson.get('id:15')?.[0].schedule.id).toBe(1)
  })

  it('全員の行事も、押して直すために元の予定を持っている', () => {
    const ev = dayNoticesOf(list, name).find(n => n.kind === 'event')
    expect(ev?.schedule?.id).toBe(4)
  })

  it('同じ用務の人が並んでいても、枠のある人の分だけを返す', () => {
    const two = [
      office({ id: 1, staff_id: 1, staff_name: '下田 貴雅', description: '健康診断', target_time: '8:30' }),
      office({ id: 2, staff_id: 2, staff_name: '池宮 秀平', description: '健康診断', target_time: '10:00' }),
    ]
    const byPerson = noticesByPerson(dayNoticesOf(two, name), new Set(['id:1']))
    expect([...byPerson.keys()]).toEqual(['id:1'])
    expect(byPerson.get('id:1')?.map(n => n.title + n.extra)).toEqual(['健康診断 8:30'])
  })

  it('担当の ID が無い人は名前で結び付ける。枠が 1 つも無ければ何も返さない', () => {
    const named = [office({ id: 1, staff_id: null, staff_name: '委託A', description: '打合せ' })]
    expect(noticesByPerson(dayNoticesOf(named, name), new Set(['name:委託A'])).get('name:委託A')?.length).toBe(1)
    expect(noticesByPerson(dayNoticesOf(list, name), new Set()).size).toBe(0)
  })
})
