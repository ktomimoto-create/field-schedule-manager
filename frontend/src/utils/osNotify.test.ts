import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { showOsNotice } from './osNotify'
import type { ProgressNotice } from './timeline/notification'

const notice: ProgressNotice = {
  id: 'x', scheduleId: 7, kind: 'complete', staffName: '佐藤 太郎', propertyName: 'B物件', workType: '障害', at: '10:20', receivedAt: 0,
}

class FakeNotification {
  static permission: NotificationPermission = 'granted'
  static created: FakeNotification[] = []
  onclick: (() => void) | null = null
  closed = false
  title: string
  options: NotificationOptions
  constructor(title: string, options: NotificationOptions) {
    this.title = title
    this.options = options
    FakeNotification.created.push(this)
  }
  close() {
    this.closed = true
  }
}

describe('showOsNotice（画面を見ていないときの Windows の通知）', () => {
  let visibility: DocumentVisibilityState
  let focused: boolean
  beforeEach(() => {
    FakeNotification.created = []
    FakeNotification.permission = 'granted'
    vi.stubGlobal('Notification', FakeNotification)
    visibility = 'hidden'
    focused = false
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('最小化中（画面が隠れている）なら出し、押すとその予定を開く', () => {
    const onOpen = vi.fn()
    expect(showOsNotice(notice, onOpen)).toBe(true)
    const n = FakeNotification.created[0]
    expect(n.title).toBe('現地の完了')
    expect(n.options.body).toBe('佐藤さんが B物件（障害）を完了 10:20')
    n.onclick!()
    expect(onOpen).toHaveBeenCalledWith(7)
    expect(n.closed).toBe(true)
  })

  it('画面は見えていても、別のアプリが前にある（フォーカスが無い）なら出す', () => {
    visibility = 'visible'
    expect(showOsNotice(notice, vi.fn())).toBe(true)
  })

  it('画面を見ているときは出さない（右下の通知だけ）', () => {
    visibility = 'visible'
    focused = true
    expect(showOsNotice(notice, vi.fn())).toBe(false)
    expect(FakeNotification.created).toHaveLength(0)
  })

  it('通知が許可されていなければ出さない', () => {
    FakeNotification.permission = 'denied'
    expect(showOsNotice(notice, vi.fn())).toBe(false)
    expect(FakeNotification.created).toHaveLength(0)
  })
})
