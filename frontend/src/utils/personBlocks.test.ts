import { describe, it, expect } from 'vitest'
import { blockRenameTargets, personBlocks } from './personBlocks'
import type { Schedule } from '../types'

const r = (o: Partial<Schedule>) => ({ staff_id: null, staff_name: '', status: 'confirmed', result: '', ...o }) as Schedule

describe('personBlocks（表の人ごとの枠）', () => {
  it('続いて並ぶ同じ人の予定を 1 つの枠にまとめ、終わった件数を数える', () => {
    const b = personBlocks([
      r({ staff_id: 1, staff_name: '小山', result: '完了' }),
      r({ staff_id: 1, staff_name: '小山', result: 'NG' }),
      r({ staff_id: 1, staff_name: '小山' }),
      r({ staff_id: 2, staff_name: '阿部' }),
    ])
    expect(b.map(x => [x.start, x.size, x.kind, x.total, x.done])).toEqual([
      [0, 3, 'staff', 3, 2],
      [3, 1, 'staff', 1, 0],
    ])
  })

  it('担当の ID が無い予定は名前でまとめ、名前も無ければ担当なし', () => {
    const b = personBlocks([
      r({ staff_name: 'アンドアンビエンス' }),
      r({ staff_name: 'アンドアンビエンス' }),
      r({ staff_name: '吉兼' }),
      r({}),
      r({}),
    ])
    expect(b.map(x => [x.kind, x.name, x.size])).toEqual([
      ['name', 'アンドアンビエンス', 2],
      ['name', '吉兼', 1],
      ['none', '', 2],
    ])
  })

  it('キャンセル（予定・結果のどちらか）は担当にかかわらずキャンセルの枠にし、件数に数えない', () => {
    const b = personBlocks([
      r({ staff_id: 1, result: '完了' }),
      r({ status: 'cancelled', staff_id: 1 }),
      r({ result: 'キャンセル' }),
    ])
    expect(b.map(x => [x.kind, x.size, x.total, x.done])).toEqual([
      ['staff', 1, 1, 1],
      ['cancel', 2, 0, 0],
    ])
  })

  it('同じ人でも、間に別の人がはさまれば別の枠にする', () => {
    const b = personBlocks([r({ staff_id: 1 }), r({ staff_id: 2 }), r({ staff_id: 1 })])
    expect(b.map(x => x.start)).toEqual([0, 1, 2])
  })
})

describe('blockRenameTargets（枠の名前をまとめて直す予定）', () => {
  const rows = [
    r({ id: 1, staff_id: 5, staff_name: '小山' }),
    r({ id: 2, staff_name: 'ALSOk大阪' }),
    r({ id: 3, staff_name: 'ALSOk大阪' }),
    r({ id: 4, staff_name: 'ALSOK大阪' }),
    r({ id: 5 }),
    r({ id: 6, staff_name: 'ALSOk大阪', result: 'キャンセル' }),
  ]
  const blocks = personBlocks(rows)

  it('大文字・小文字が違う名前は別の枠で、押した枠の予定だけを返す', () => {
    const b = blocks.find(x => x.name === 'ALSOk大阪')!
    expect(blockRenameTargets(rows, b).map(s => s.id)).toEqual([2, 3])
  })

  it('名簿の人・担当なし・キャンセルの枠は直さない', () => {
    for (const kind of ['staff', 'none', 'cancel'] as const) {
      const b = blocks.find(x => x.kind === kind)!
      expect(blockRenameTargets(rows, b)).toEqual([])
    }
  })
})
