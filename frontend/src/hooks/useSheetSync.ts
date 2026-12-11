import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchOpenNotices, fetchRemnants, groupRemnantsByDate, resolveNotice, type SheetNotice, type SheetRemnant } from '../utils/sheetSync'

const NO_REMNANTS: Record<string, SheetRemnant[]> = {}
const NO_NOTICES: SheetNotice[] = []

/**
 * シート取り込みの名残・お知らせを読む（1 分ごとに読み直す）。
 * DB にまだ表が無い間（sql/sheet_sync.sql を流す前）は、黙って空のままにする。
 * 取り込みは東京だけなので、enabled が false（大阪の画面）のときは読みに行かず、空を返す。
 */
export function useSheetSync(from: string, to: string, enabled: boolean) {
  const [remnants, setRemnants] = useState<SheetRemnant[]>([])
  const [notices, setNotices] = useState<SheetNotice[]>([])

  const load = useCallback(async () => {
    try {
      const [r, n] = await Promise.all([fetchRemnants(from, to), fetchOpenNotices()])
      setRemnants(r)
      setNotices(n)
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
    setNotices(prev => prev.filter(x => x.id !== id))
  }, [])

  const grouped = useMemo(() => groupRemnantsByDate(remnants), [remnants])
  return {
    remnantsByDate: enabled ? grouped : NO_REMNANTS,
    notices: enabled ? notices : NO_NOTICES,
    resolve,
  }
}
