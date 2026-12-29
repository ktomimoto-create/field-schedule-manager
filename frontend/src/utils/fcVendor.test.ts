import { beforeEach, describe, expect, it, vi } from 'vitest'

// 表ごとの返事。null は「表がまだ無い」（SQL を流す前）
const tables: Record<string, Record<string, unknown>[] | null> = {}
vi.mock('../supabaseClient', () => ({
  supabase: {
    from: (name: string) => {
      const eqs: [string, unknown][] = []
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => { eqs.push([k, v]); return q },
        limit: () => q,
        then: (ok: (r: unknown) => void) => {
          const rows = tables[name]
          ok(rows ? { data: rows.filter(r => eqs.every(([k, v]) => r[k] === v)), error: null } : { data: null, error: { code: 'PGRST205' } })
        },
      }
      return q
    },
  },
}))

import { canFillVendor, fetchFcVendorsOfDay, vendorMismatch } from './fcVendor'
import { buildFcAutofillPatch } from './fcAutofill'

const D = '2026-12-29'
beforeEach(() => {
  tables.fc_requests = [{ refno: '12612280142', unit_number: '7658', property_name: '見本マンション', address: null }]
  tables.properties = []
  tables.fc_vendor_visits = [
    { refno: '12612280142', visit_date: D, vendor: '縄手産業' },
    { refno: '12612280142', visit_date: '2026-12-28', vendor: 'ALSOK大阪' },
    { refno: '12612010001', visit_date: D, vendor: 'ALSOK滋賀' },
  ]
})

describe('依頼番号を入れたときの対応者', () => {
  it('空なら、その日の業者を入れて区分を委託にする', async () => {
    const p = await buildFcAutofillPatch('12612280142', { date: D, division: 'FTS', staff_name: '' })
    expect(p).toMatchObject({ staff_name: '縄手産業', division: '委託', unit_number: '7658' })
    expect(await buildFcAutofillPatch(' 12612280142 ', { date: '2026-12-28' })).toMatchObject({ staff_name: 'ALSOK大阪' })
  })
  it('依頼の表に無い番号でも、業者だけは入れる', async () => {
    expect(await buildFcAutofillPatch('12612010001', { date: D })).toEqual({ staff_name: 'ALSOK滋賀', division: '委託' })
  })
  it('対応者が入っている・日が違う・日付が無いときは入れない', async () => {
    for (const cur of [{ date: D, staff_name: 'ALSOK大阪' }, { date: D, staff_id: 3 }, { date: '2026-12-30' }, {}]) {
      expect(await buildFcAutofillPatch('12612280142', cur)).not.toHaveProperty('staff_name')
    }
  })
  it('業者の表がまだ無くても、今までの補完は動く', async () => {
    tables.fc_vendor_visits = null
    expect(await buildFcAutofillPatch('12612280142', { date: D })).toEqual({ unit_number: '7658', property_name: '見本マンション' })
    expect(await fetchFcVendorsOfDay(D)).toBeNull()
  })
})

describe('入れてよい予定・見比べ', () => {
  it('結果が入っている・キャンセルの予定には入れない', () => {
    expect(canFillVendor({ staff_name: ' ' })).toBe(true)
    expect(canFillVendor({ result: '完了' })).toBe(false)
    expect(canFillVendor({ status: 'cancelled' })).toBe(false)
  })
  it('違う業者のときだけ名前を返す。ALSOK の書き方・全角半角の違いは同じとみなす', () => {
    expect(vendorMismatch({ staff_name: 'ALSOK大阪' }, '縄手産業')).toBe('縄手産業')
    for (const n of ['ALSOK大阪', 'sok大阪', 'ALSOk大阪', 'ＡＬＳＯＫ大阪']) expect(vendorMismatch({ staff_name: n }, 'ALSOK大阪')).toBeNull()
  })
  it('業者が分からない・空・名簿の人・キャンセルは見比べない', () => {
    expect(vendorMismatch({ staff_name: 'ALSOK大阪' }, undefined)).toBeNull()
    expect(vendorMismatch({ staff_name: '' }, '縄手産業')).toBeNull()
    expect(vendorMismatch({ staff_name: '有本', staff_id: 5 }, '縄手産業')).toBeNull()
    expect(vendorMismatch({ staff_name: 'ALSOK大阪', result: 'キャンセル' }, '縄手産業')).toBeNull()
  })
})
