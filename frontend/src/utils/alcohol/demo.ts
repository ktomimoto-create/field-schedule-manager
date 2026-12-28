// FE動態（fe-dotai）の src/lib/alcohol/demo.ts を移したもの。お試しモードで画面を見るための見本（本番のデータではない）。
// Supabase 未設定のときの見本データ。判定の主な場合（対象・済・未・半休・休暇・車なし・印・要確認・名簿の変更）を 1 画面で見られるようにする。

import type { AcDayInput, AcDriverChange, AcNoticeRecord, AcSyncStatus } from './types'

const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+09:00`).toISOString()

export function demoAcDay(date: string): AcDayInput & { sync: AcSyncStatus[]; changes: AcDriverChange[]; notices: AcNoticeRecord[] } {
  const now = new Date().toISOString()
  const d = (id: string, last: string, first: string) => ({ id, last_name: last, first_name: first, email: `${id}@example.com`, status: 'active' })
  return {
    date,
    drivers: [
      d('d1', '藤井', '翔平'), d('d2', '阿部', '太郎'), d('d3', '佐藤', '次郎'), d('d4', '原', '三郎'),
      d('d5', '高田', '晴規'), d('d6', '伊藤', '一郎'), d('d7', '伊藤', '二郎'), d('d8', '丸山', '四郎'),
    ],
    checks: [
      { id: 'c1', driver_id: 'd3', measured_at: at(date, '07:45'), timing: 'before', alcohol_mg: 0, detected: false, confirmer: '上田', confirm_method: '対面', vehicle_no: '150', confirmed_at: at(date, '07:50') },
      { id: 'c2', driver_id: 'd8', measured_at: at(date, '08:05'), timing: 'before', alcohol_mg: 0, detected: false, confirmer: '村木', confirm_method: '', vehicle_no: '655' },
    ],
    reservations: [
      { rsv_no: 'r1', facility: 'NV100100コンクリ', starts_at: at(date, '08:00'), ends_at: at(date, '19:00'), purpose: '藤井', status: '先着確定' },
      { rsv_no: 'r2', facility: 'プレオプラス150タワーパーキング', starts_at: at(date, '07:30'), ends_at: at(date, '19:00'), purpose: '', status: '先着確定' },
      { rsv_no: 'r3', facility: 'アクア4228タワーパーキング', starts_at: at(date, '13:00'), ends_at: at(date, '18:30'), purpose: '阿部', status: '先着確定' },
      { rsv_no: 'r4', facility: 'N-BOX655タワーパーキング', starts_at: at(date, '08:00'), ends_at: at(date, '18:00'), purpose: '丸山', status: '先着確定' },
      { rsv_no: 'r5', facility: 'アルト6416タワーパーキング', starts_at: at(date, '09:00'), ends_at: at(date, '18:00'), purpose: '伊藤', status: '先着確定' },
      { rsv_no: 'r6', facility: 'ハイエース300タワーパーキング', starts_at: at(date, '08:30'), ends_at: at(date, '12:00'), purpose: '応援の方', status: '先着確定' },
      { rsv_no: 'r7', facility: 'ハイエース300タワーパーキング', starts_at: at(date, '13:00'), ends_at: at(date, '17:00'), purpose: '応援の方', status: '先着確定' },
    ],
    leaves: [
      { id: 'l1', work_date: date, raw_name: '高田', driver_id: null, kind: 'full', source: 'schedule', evidence: '休暇：本間/亀山/高田/池宮', active: true },
      { id: 'l2', work_date: date, raw_name: '阿部', driver_id: 'd2', kind: 'half', source: 'mail', evidence: '件名「午前休のご連絡」', active: true },
    ],
    vehicles: [
      { reg_no: '150', model: 'PLEO', base_user: '佐藤', funnavi_facility: 'プレオプラス150タワーパーキング' },
      { reg_no: '100', model: 'NV100', base_user: '藤井', funnavi_facility: 'NV100100コンクリ' },
    ],
    nameLinks: [],
    overrides: [],
    sync: [
      { source: '3zero_checks', last_ok_at: now, last_try_at: now, last_error: '', fail_count: 0 },
      { source: '3zero_drivers', last_ok_at: now, last_try_at: now, last_error: '', fail_count: 0 },
      { source: 'funnavi', last_ok_at: now, last_try_at: now, last_error: '', fail_count: 0 },
      { source: 'mail', last_ok_at: null, last_try_at: now, last_error: '未設定（計画 4 で接続）', fail_count: 1 },
      { source: 'schedule', last_ok_at: now, last_try_at: now, last_error: '', fail_count: 0 },
      { source: 'vehicles', last_ok_at: now, last_try_at: now, last_error: '', fail_count: 0 },
    ],
    notices: [
      { work_date: date, driver_id: 'd1', timing: 'before', recipient: 'd1@example.com', status: 'pending', sent_at: at(date, '08:10'), decided_by_name: '' },
    ],
    changes: [
      { id: 1, driver_id: 'd8', kind: 'reassigned', before: { name: '退職 太郎', email: 'old@example.com' }, after: { name: '丸山 四郎', email: 'd8@example.com' }, detected_at: now, acknowledged_at: null },
    ],
  }
}
