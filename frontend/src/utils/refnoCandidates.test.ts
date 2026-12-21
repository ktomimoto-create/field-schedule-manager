import { describe, it, expect } from 'vitest'
import { candidateRange, toCandidates } from './refnoCandidates'

describe('candidateRange', () => {
  it('予定日の 30 日前〜当日（月・年をまたぐ）', () => {
    expect(candidateRange('2026-12-19')).toEqual({ from: '2026-11-19', to: '2026-12-19' })
    expect(candidateRange('2027-01-02')).toEqual({ from: '2026-12-03', to: '2027-01-02' })
  })
})

describe('toCandidates', () => {
  const fc = [
    { refno: '12612190003', request_date: '2026-12-19', property_name: 'エスポワール杉並松庵' },
    { refno: '12612190102', request_date: '2026-12-19', property_name: 'エスポワール杉並松庵' },
    { refno: '12612170001', request_date: '2026-12-17', property_name: 'エスポワール杉並松庵' },
  ]
  it('新しい依頼から並べ、ほかの予定で使っている番号は使用中として最後に回す', () => {
    const used = [{ id: 99, request_number: '12612190102', date: '2026-12-21', property_name: 'エスポワール杉並松庵' }]
    const out = toCandidates(fc, used, 1)
    expect(out.map(c => c.refno)).toEqual(['12612190003', '12612170001', '12612190102'])
    expect(out[2].usedBy).toEqual({ date: '2026-12-21', propertyName: 'エスポワール杉並松庵' })
    expect(out[0].usedBy).toBeNull()
  })
  it('自分の予定で使っている番号は使用中にしない', () => {
    const used = [{ id: 1, request_number: '12612190003', date: '2026-12-19', property_name: 'x' }]
    expect(toCandidates(fc, used, 1).every(c => c.usedBy === null)).toBe(true)
  })
})
