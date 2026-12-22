import { useEffect, useMemo, useState } from 'react'
import type { Branch, Schedule } from '../types'
import type { DayClose } from '../utils/dayClose'
import { overdueDayCloses, type OverdueDay } from '../utils/dayCloseReminder'
import { nowHmJst, todayJst } from '../utils/timeline/dates'

/**
 * 翌営業日 10:00 を過ぎても完了確定していない日（今の拠点・古い順）。1 分ごとに見直す。
 * closes が null（確定の一覧をまだ読めていない・DB の準備がまだ）のあいだは空にする（読む前に「全部未確定」と出さない）
 */
export const useDayCloseOverdue = (
  closes: DayClose[] | null,
  schedules: Schedule[],
  branch: Branch,
): OverdueDay[] => {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(t)
  }, [])
  const today = todayJst(now)
  const hm = nowHmJst(now)
  // 分が変わるたびに作り直さないよう、締め切りの 10:00 をまたいだかどうかだけを見る
  const afterDeadline = hm >= '10:00'
  return useMemo(
    () => (closes ? overdueDayCloses(closes, schedules, today, afterDeadline ? '10:00' : '00:00', branch) : []),
    [closes, schedules, today, afterDeadline, branch],
  )
}
