import { describe, it, expect } from 'vitest'
import { orderFinishedFirst, orderFinishedFirstByPerson } from './finishedOrder'

const s = (id: string, result: string | null, completed_at: string | null = null) => ({ id, result, completed_at })

describe('orderFinishedFirst', () => {
  it('終わった予定を上にまとめ、完了時刻の早い順に並べる。まだの予定は渡された順のまま', () => {
    const out = orderFinishedFirst([
      s('A', null),
      s('B', '完了', '14:31'),
      s('C', null),
      s('D', '完了', '12:00'),
      s('E', 'NG', '13:05'),
    ])
    expect(out.map(x => x.id)).toEqual(['D', 'E', 'B', 'A', 'C'])
  })
  it('完了時刻の無い終わった予定は、時刻のある分のあと', () => {
    const out = orderFinishedFirst([s('A', '完了'), s('B', '完了', '15:00'), s('C', null)])
    expect(out.map(x => x.id)).toEqual(['B', 'A', 'C'])
  })
  it('同じ時刻なら渡された順。キャンセルはまだの側', () => {
    const out = orderFinishedFirst([s('A', '完了', '12:00'), s('B', 'キャンセル'), s('C', '完了', '12:00')])
    expect(out.map(x => x.id)).toEqual(['A', 'C', 'B'])
  })
})

describe('orderFinishedFirstByPerson（表: 人ごとに終わった予定を上へ）', () => {
  const r = (id: string, who: string, result: string | null, completed_at: string | null = null) => ({ id, who, result, completed_at })
  it('同じ人が続くまとまりの中だけ並べ替え、人の順は変えない', () => {
    const out = orderFinishedFirstByPerson(
      [r('A1', 'A', null), r('A2', 'A', '完了', '10:55'), r('B1', 'B', null), r('B2', 'B', 'NG', '09:00'), r('B3', 'B', '完了', '08:30')],
      x => x.who,
    )
    expect(out.map(x => x.id)).toEqual(['A2', 'A1', 'B3', 'B2', 'B1'])
  })
  it('同じ人の行が離れていても、その人の行の位置の中で入れ替える（ほかの人の行は動かさない。ALSOK奈良の 570028 が下のままだった）', () => {
    const out = orderFinishedFirstByPerson([r('A1', 'A', null), r('B1', 'B', null), r('A2', 'A', '完了', '09:00')], x => x.who)
    expect(out.map(x => x.id)).toEqual(['A2', 'B1', 'A1'])
  })
})
