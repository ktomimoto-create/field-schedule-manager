// 差し戻しの通知を受け取る（Web Push）。「通知を受け取る」を押した端末にだけ入る。
// 画面のファイルは溜めない（fetch は扱わない）ので、Waypoint の更新はいままでどおりすぐ届く。

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('push', event => {
  let message = {}
  try {
    message = event.data ? event.data.json() : {}
  } catch {
    // 読めないときも、届いたことだけは出す（出さないと iPhone は通知の許可を取り消す）
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Waypoint', {
      body: message.body || '',
      tag: message.tag || 'waypoint',
      renotify: true,
      icon: '/icon-192.png',
      lang: 'ja',
    }),
  )
})

// 押したら Waypoint を前に出して「今日」を開く。開いていなければ新しく開く（現地対応者は「今日」から始まる）
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async pages => {
      const page = pages.find(p => new URL(p.url).origin === self.location.origin)
      if (!page) return self.clients.openWindow('/')
      page.postMessage({ type: 'fsm-open-today' })
      return page.focus()
    }),
  )
})
