import { useCallback, useEffect, useState } from 'react'
import { checkNewVersion } from '../utils/newVersion'

/** 新しい版を見に行く間隔 */
export const CHECK_EVERY_MS = 5 * 60_000
/** 「あとで」を押してから、もう一度出すまで */
export const SNOOZE_MS = 60 * 60_000
/** 見つけても、入力や操作がこの時間止まるまでは出さない（帯で表がずれて、入力の邪魔になるため） */
export const QUIET_MS = 10_000
const INPUT_EVENTS = ['keydown', 'pointerdown', 'input'] as const
/** 画面に戻ったときに見に行くのは、前に見てからこの時間がたっているときだけ */
const MIN_GAP_MS = 60_000

/**
 * 開いたままの画面に、新しい版が出たことを知らせる（2026-12-29）。
 * 古い版のまま開いていた画面が、予定が変わるたびに全件を読み、通信量の半分を使っていたため。
 * 勝手には更新しない（入力中のものが消えるため）。check は毎回同じ関数を渡す。
 */
export function useNewVersion(enabled: boolean, check: () => Promise<boolean> = checkNewVersion) {
  const [found, setFound] = useState(false)
  const [snoozed, setSnoozed] = useState(false)
  const [quiet, setQuiet] = useState(false)

  useEffect(() => {
    if (!enabled || found) return
    let alive = true
    let lastAt = Date.now() - MIN_GAP_MS
    const run = () => {
      if (document.hidden) return
      lastAt = Date.now()
      check()
        .then(newer => { if (alive && newer) setFound(true) })
        .catch(() => undefined) // 読めなければ次の回で見る
    }
    const onVisible = () => { if (Date.now() - lastAt >= MIN_GAP_MS) run() }
    const timer = window.setInterval(run, CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled, found, check])

  useEffect(() => {
    if (!snoozed) return
    const timer = window.setTimeout(() => setSnoozed(false), SNOOZE_MS)
    return () => window.clearTimeout(timer)
  }, [snoozed])

  const waiting = enabled && found && !snoozed && !quiet
  useEffect(() => {
    if (!waiting) return
    let timer = window.setTimeout(() => setQuiet(true), QUIET_MS)
    const restart = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setQuiet(true), QUIET_MS)
    }
    for (const ev of INPUT_EVENTS) window.addEventListener(ev, restart, { passive: true, capture: true })
    return () => {
      window.clearTimeout(timer)
      for (const ev of INPUT_EVENTS) window.removeEventListener(ev, restart, { capture: true })
    }
  }, [waiting])

  const later = useCallback(() => {
    setSnoozed(true)
    setQuiet(false)
  }, [])
  return { show: enabled && found && !snoozed && quiet, later }
}
