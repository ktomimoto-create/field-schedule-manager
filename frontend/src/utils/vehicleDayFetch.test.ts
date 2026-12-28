import { beforeEach, describe, expect, it, vi } from 'vitest'

const getSession = vi.hoisted(() => vi.fn())
const invoke = vi.hoisted(() => vi.fn())
vi.mock('../supabaseClient', () => ({ supabase: { auth: { getSession } }, talkScriptSupabase: { functions: { invoke } } }))

import { fetchVehicleDay } from './vehicleDay'

const use = { reg_no: '0000', model: '見本', users: ['見本'], funnavi: false, starts_at: null, ends_at: null }

describe('fetchVehicleDay（中継に頼む）', () => {
  beforeEach(() => {
    getSession.mockReset().mockResolvedValue({ data: { session: { access_token: 'tok' } } })
    invoke.mockReset().mockResolvedValue({ data: { uses: [use] }, error: null })
  })
  it('Waypoint のログインを付けて、日付と苗字を渡す', async () => {
    await expect(fetchVehicleDay('2026-12-28', ['見本'])).resolves.toEqual([use])
    expect(invoke).toHaveBeenCalledWith('fsm-vehicle-day', expect.objectContaining({
      body: { date: '2026-12-28', names: ['見本'] },
      headers: expect.objectContaining({ 'x-waypoint-token': 'tok' }),
    }))
  })
  it('ログインが無ければ頼まない', async () => {
    getSession.mockResolvedValue({ data: { session: null } })
    await expect(fetchVehicleDay('2026-12-28', [])).rejects.toThrow('ログイン')
    expect(invoke).not.toHaveBeenCalled()
  })
  it('中継のエラーや違う形の返事は、空の一覧にせず投げる', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('down') })
    await expect(fetchVehicleDay('2026-12-28', [])).rejects.toThrow('down')
    invoke.mockResolvedValue({ data: {}, error: null })
    await expect(fetchVehicleDay('2026-12-28', [])).rejects.toThrow('読み込めません')
  })
})
