import { describe, expect, it } from 'vitest'
import { keepRowForDivision } from './remainingCount'
import type { Staff } from '../types'

const staff = [
  { id: 1, name: '平本 篤', default_course: '1', employee_code: '000828' },
  { id: 2, name: 'FE武田', default_course: '90', employee_code: '' },
] as Staff[]
const internal = ['社内']
const row = (o: Record<string, unknown>) => ({ id: 10, division: 'FTS', work_type: '設置', status: 'pending', staff_id: 1, ...o }) as never

describe('keepRowForDivision', () => {
  it('すべての区分なら何でも出す', () => {
    expect(keepRowForDivision(row({ division: '委託' }), 'all', internal, staff)).toBe(true)
  })
  it('FTS だけ: FTS の予定は出し、委託の予定は出さない', () => {
    expect(keepRowForDivision(row({}), 'fts', internal, staff)).toBe(true)
    expect(keepRowForDivision(row({ division: '委託' }), 'fts', internal, staff)).toBe(false)
    expect(keepRowForDivision(row({ work_type: '委託' }), 'fts', internal, staff)).toBe(false)
  })
  it('委託だけ: 委託の予定だけを出す', () => {
    expect(keepRowForDivision(row({ division: '委託' }), 'consign', internal, staff)).toBe(true)
    expect(keepRowForDivision(row({}), 'consign', internal, staff)).toBe(false)
  })
  it('休暇・社内予定・全体事項は、どの区分でも出す', () => {
    expect(keepRowForDivision(row({ work_type: '休暇', division: '' }), 'consign', internal, staff)).toBe(true)
    expect(keepRowForDivision(row({ work_type: '社内', division: '' }), 'consign', internal, staff)).toBe(true)
  })
  it('フリーの行は担当者で分ける（委託の人は委託、社員は FTS）', () => {
    const freeFts = row({ id: 'temp-平本 篤-2026-12-18', status: 'free', division: '', staff_id: 1 })
    const freeFe = row({ id: 'temp-FE武田-2026-12-18', status: 'free', division: '', staff_id: 2 })
    expect(keepRowForDivision(freeFts, 'fts', internal, staff)).toBe(true)
    expect(keepRowForDivision(freeFe, 'fts', internal, staff)).toBe(false)
    expect(keepRowForDivision(freeFe, 'consign', internal, staff)).toBe(true)
  })
  it('担当未定の空き行は「未定」を選んだときだけ出す', () => {
    const blank = row({ id: 'temp-unassigned-0-2026-12-18', status: 'free', division: '未定', staff_id: null })
    expect(keepRowForDivision(blank, 'fts', internal, staff)).toBe(false)
    expect(keepRowForDivision(blank, 'fts+undecided', internal, staff)).toBe(true)
  })
  it('キャンセルの予定は「未定」に入る（行動予定表と同じ）', () => {
    expect(keepRowForDivision(row({ status: 'cancelled' }), 'fts', internal, staff)).toBe(false)
    expect(keepRowForDivision(row({ status: 'cancelled' }), 'undecided', internal, staff)).toBe(true)
  })
})
