import { describe, expect, it } from 'vitest'
import { canManageSchedules, canViewSchedules, normalizeRole, roleLabel } from '../types'

describe('閲覧者（viewer）', () => {
  it('staff.role の viewer は閲覧者になる', () => {
    expect(normalizeRole('viewer')).toBe('viewer')
    expect(normalizeRole(' Viewer ')).toBe('viewer')
  })

  it('閲覧者は予定管理者の画面を見られるが、直せない', () => {
    expect(canViewSchedules('viewer')).toBe(true)
    expect(canManageSchedules('viewer')).toBe(false)
  })

  it('予定管理者・開発者は見られて直せる。現地対応者は管理の画面を見られない', () => {
    expect(canViewSchedules('manager')).toBe(true)
    expect(canViewSchedules('developer')).toBe(true)
    expect(canViewSchedules('staff')).toBe(false)
    expect(canManageSchedules('manager')).toBe(true)
  })

  it('今までの値は今までどおり', () => {
    expect(normalizeRole('admin')).toBe('developer')
    expect(normalizeRole('manager')).toBe('manager')
    expect(normalizeRole('')).toBe('staff')
    expect(normalizeRole(null)).toBe('staff')
  })

  it('画面に出す名前', () => {
    expect(roleLabel('developer')).toBe('開発者')
    expect(roleLabel('manager')).toBe('予定管理者')
    expect(roleLabel('viewer')).toBe('閲覧者')
    expect(roleLabel('staff')).toBe('一般作業者')
  })
})
