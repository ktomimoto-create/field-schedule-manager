import { noticeText, type ProgressNotice } from './timeline/notification'

/**
 * 画面を見ていないときの通知（Windows の通知センターに出す。Contact Team Manager と同じ Notification API）。
 * アプリを最小化・別のタブ・別のアプリを前に出しているときに、現地の開始・完了を知らせる。
 * ブラウザでページを開いている間だけ届く（タブを閉じると届かない）。
 */

const supported = (): boolean => typeof window !== 'undefined' && 'Notification' in window

/** 通知の許可の状態。使えないブラウザでは 'unsupported' */
export const osNotifyPermission = (): NotificationPermission | 'unsupported' =>
  supported() ? Notification.permission : 'unsupported'

/** まだ聞いていなければ、通知を出してよいかブラウザに聞く（許可・拒否済みなら何もしない） */
export const requestOsNotifyPermission = async (): Promise<NotificationPermission | 'unsupported'> => {
  if (!supported()) return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

/** 画面を見ていない（最小化・別タブで隠れている、または別のアプリが前にある） */
export const isAppInBackground = (): boolean =>
  typeof document !== 'undefined' && (document.visibilityState !== 'visible' || !document.hasFocus())

/**
 * 画面を見ていないときだけ、Windows の通知を出す。見ているときは画面右下の通知だけにする（二重に出さない）。
 * 通知を押すとアプリを前に出して、その予定を開く。
 */
export const showOsNotice = (notice: ProgressNotice, onOpen: (scheduleId: number) => void): boolean => {
  if (!supported() || Notification.permission !== 'granted' || !isAppInBackground()) return false
  try {
    const title =
      notice.kind === 'start' ? '現地の開始'
      : notice.kind === 'complete' ? '現地の完了'
      : notice.kind === 'fixed' ? '差し戻しの直し'
      : notice.kind === 'dayclose' ? '予定完了確定'
      : '担当が決まっていない予定'
    const n = new Notification(title, {
      body: noticeText(notice),
      icon: '/favicon.svg',
      // 同じ予定の同じ知らせは 1 つにまとめる
      tag: `waypoint-${notice.scheduleId}-${notice.kind}`,
      // 担当が決まっていない・完了確定していない知らせは、押すまで出しておく
      requireInteraction: notice.kind === 'unassigned' || notice.kind === 'dayclose',
    })
    n.onclick = () => {
      window.focus()
      onOpen(notice.scheduleId)
      n.close()
    }
    return true
  } catch {
    return false
  }
}
