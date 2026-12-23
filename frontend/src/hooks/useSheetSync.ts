import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { fetchOpenNotices, fetchRemnants, groupRemnantsByDate, resolveNotice, type SheetNotice, type SheetRemnant } from '../utils/sheetSync'

const NO_REMNANTS: Record<string, SheetRemnant[]> = {}
const NO_NOTICES: SheetNotice[] = []

/**
 * シート取り込みの名残・お知らせを読む（1 分ごとに読み直す）。
 * DB にまだ表が無い間（sql/sheet_sync.sql を流す前）は、黙って空のままにする。
 * 取り込みは東京だけなので、enabled が false（大阪の画面）のときは読みに行かず、空を返す。
 */
// 最後に読んだもの。画面を切り替えて戻ったときは、読み直しを待たずにこれを出す（2026-12-23）
const lastRemnants = new Map<string, SheetRemnant[]>()
let lastNotices: SheetNotice[] = []

// 中身が同じなら前のものを使い続ける（新しい入れ物にすると、受け取る月間予定表がまるごと描き直しになる）
const keepIfSame = <T,>(prev: T, next: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)

export function useSheetSync(from: string, to: string, enabled: boolean) {
  const rangeKey = `${from}|${to}`
  const [remnants, setRemnants] = useState<SheetRemnant[]>(() => lastRemnants.get(rangeKey) ?? [])
  const [notices, setNotices] = useState<SheetNotice[]>(() => lastNotices)
  // 同じ中身を入れ直すだけでも、受け取る画面の描く関数がもう一度呼ばれるので、変わったときだけ入れる
  const remnantsRef = useRef(remnants)
  const noticesRef = useRef(notices)
  useLayoutEffect(() => {
    remnantsRef.current = remnants
    noticesRef.current = notices
  }, [remnants, notices])

  const load = useCallback(async () => {
    try {
      const [r, n] = await Promise.all([fetchRemnants(from, to), fetchOpenNotices()])
      lastRemnants.set(`${from}|${to}`, r)
      lastNotices = n
      if (keepIfSame(remnantsRef.current, r) !== remnantsRef.current) setRemnants(r)
      if (keepIfSame(noticesRef.current, n) !== noticesRef.current) setNotices(n)
    } catch (e) {
      console.warn('シート取り込みの情報を読めませんでした', e)
    }
  }, [from, to])

  useEffect(() => {
    if (!enabled) return
    void load()
    const t = window.setInterval(() => { void load() }, 60_000)
    return () => window.clearInterval(t)
  }, [load, enabled])

  const resolve = useCallback(async (id: number) => {
    await resolveNotice(id)
    lastNotices = lastNotices.filter(x => x.id !== id)
    setNotices(prev => prev.filter(x => x.id !== id))
  }, [])

  const grouped = useMemo(() => groupRemnantsByDate(remnants), [remnants])
  return {
    remnantsByDate: enabled ? grouped : NO_REMNANTS,
    notices: enabled ? notices : NO_NOTICES,
    resolve,
  }
}
