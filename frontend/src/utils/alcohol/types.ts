// FE動態（fe-dotai）の src/lib/alcohol/types.ts をそのまま移したもの（判定を FE動態と同じにするため、中身は変えない。origin/main 01d946b の版）。
// アルコールチェック判定の型。取り込みテーブル（fd_ac_*）の行と、判定の結果。
// node --test から読むので、ここは型だけにする（実行されるコードを置かない）。

/** 名前の表記が出てくる元データ（名前の読み替え fd_ac_name_links の source） */
export type AcSource = 'schedule' | 'vehicle' | 'purpose' | 'mail'

export interface AcDriver {
  id: string
  last_name: string
  first_name: string
  email: string
  /** 通知メールの宛先。スリーゼロの綴りが違う人だけ入れる（空ならスリーゼロの email） */
  notice_email?: string
  /** 'active' 以外は対象外。'missing' はスリーゼロの一覧から消えた */
  status: string
  /** true ならアルコールチェックの一覧に出さない（共通運転者アカウントなど） */
  excluded?: boolean
}

export type AcTiming = 'before' | 'after' | 'other'

export interface AcCheck {
  id: string
  driver_id: string
  measured_at: string
  timing: AcTiming
  alcohol_mg: number | null
  detected: boolean
  confirmer: string
  confirm_method: string
  /** スリーゼロの管理側で確認した時刻。null なら未確認 */
  confirmed_at?: string | null
  vehicle_no: string
}

export interface AcReservation {
  rsv_no: string
  facility: string
  starts_at: string
  ends_at: string
  purpose: string
  status: string
}

export type AcLeaveKind = 'full' | 'half'
export type AcLeaveSource = 'mail' | 'schedule' | 'manual'

export interface AcLeave {
  id: string
  work_date: string
  raw_name: string
  /** 取り込み時に決まっていれば入る（メールは差出人のアドレスで決まる）。null なら raw_name で割り当てる */
  driver_id: string | null
  kind: AcLeaveKind
  source: AcLeaveSource
  evidence: string
  active: boolean
}

/** 土日の対応者（行動予定表の 1 行目）。土日はこれで対象を決める */
export interface AcDuty {
  work_date: string
  raw_name: string
  /** duty = 土日・祝日の対応者、night = 夜勤（「佐藤：夜間作業」）。無ければ duty */
  kind?: 'duty' | 'night'
  evidence: string
  active: boolean
}

/** まだ測っていない人へのメール通知の記録（pending = 画面の承認待ち） */
export interface AcNoticeRecord {
  work_date: string
  driver_id: string
  timing: 'before' | 'after'
  recipient: string
  status: 'pending' | 'approved' | 'sending' | 'sent' | 'skipped'
  sent_at: string
  decided_by_name: string
}

/** 区分の手直しの変更履歴（2026-10-16） */
export interface AcOverrideLog {
  id: number
  work_date: string
  driver_id: string
  action: 'set' | 'clear'
  category: AcCategory | null
  prev_category: AcCategory | null
  reason: string
  changed_by_name: string
  changed_at: string
}

/** スリーゼロが止まっていて測定できなかった日。この日は判定しない（2026-10-23） */
export interface AcOutage {
  work_date: string
  reason: string
}

/** 人が予約 1 件に紐付けた運転者（誰の予約か分からない予約用） */
export interface AcRsvLink {
  rsv_no: string
  driver_id: string
}

export interface AcVehicle {
  reg_no: string
  model: string
  /** 車両管理表の基本利用者（姓だけのことが多い） */
  base_user: string
  /** Fun-navi の施設名（例: プレオプラス150タワーパーキング）。空なら予約と結び付けない */
  funnavi_facility: string
  /** true なら Fun-navi に無い車でも基本利用者を毎日の対象にしない（例: 露木さんのバイク） */
  daily_exempt?: boolean
}

export interface AcNameLink {
  id: string
  source: AcSource
  raw_name: string
  driver_id: string
  active: boolean
}

export type AcCategory = 'target' | 'half' | 'leave' | 'novehicle'

export interface AcOverride {
  work_date: string
  driver_id: string
  category: AcCategory
  reason: string
}

export type AcSyncSource = '3zero_drivers' | '3zero_checks' | 'funnavi' | 'mail' | 'schedule' | 'vehicles'

export interface AcSyncStatus {
  source: AcSyncSource
  last_ok_at: string | null
  last_try_at: string | null
  last_error: string
  fail_count: number
}

export type AcChangeKind = 'added' | 'removed' | 'status' | 'reassigned'

export interface AcDriverChange {
  id: number
  driver_id: string
  kind: AcChangeKind
  before: { name?: string; email?: string; status?: string } | null
  after: { name?: string; email?: string; status?: string } | null
  detected_at: string
  acknowledged_at: string | null
}

export type AcFlag = 'leave_but_checked' | 'novehicle_but_checked' | 'alcohol_detected' | 'method_missing'

export interface AcCell {
  done: boolean
  /** 運転前は最初、運転後は最後の測定時刻 */
  at: string | null
  /** 済んでいるべき時刻を過ぎても未測定 */
  warn: boolean
  /** 表示している測定を、スリーゼロの管理側で確認済み */
  confirmed: boolean
  /** 済んでいるべき時刻（ISO）。期限の無い人は null */
  due?: string | null
}

export interface AcEvidence {
  kind: 'leave' | 'duty' | 'reservation' | 'check' | 'override'
  text: string
}

export interface AcRow {
  driver: AcDriver
  name: string
  category: AcCategory
  overridden: boolean
  vehicles: string[]
  startsAt: string | null
  endsAt: string | null
  before: AcCell
  after: AcCell
  flags: AcFlag[]
  evidence: AcEvidence[]
  /** 夜勤の日（運転後は翌朝 9:00 まで） */
  night?: boolean
}

/** 運転者に割り当てられなかった表記。candidates は候補の運転者 id（同じ姓が複数いるとき） */
export interface AcUnresolved {
  source: AcSource
  raw: string
  candidates: string[]
}

export interface AcDayInput {
  date: string
  drivers: AcDriver[]
  checks: AcCheck[]
  reservations: AcReservation[]
  leaves: AcLeave[]
  /** 無い・空なら土日も平日と同じ決め方（予約・専用車）にする */
  duties?: AcDuty[]
  rsvLinks?: AcRsvLink[]
  outages?: AcOutage[]
  vehicles: AcVehicle[]
  nameLinks: AcNameLink[]
  overrides: AcOverride[]
}

export interface AcDayResult {
  rows: AcRow[]
  unresolved: AcUnresolved[]
  /** Fun-navi の予約だが、利用目的の名前がスリーゼロの運転者に当たらないもの（スリーゼロで測れない人が運転している） */
  orphans?: AcReservation[]
  /** スリーゼロ停止日なら、その理由（判定しない） */
  outage?: AcOutage | null
}
