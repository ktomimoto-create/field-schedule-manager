import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchOpenNotices, fetchRemnants, groupRemnantsByDate, resolveNotice, type SheetNotice, type SheetRemnant } from '../utils/sheetSync'

/**
 * シート取り込みの名残・お知らせを読む（1 分ごとに読み直す）。
 * DB にまだ表が無い間（sql/sheet_sync.sql を流す前）は、黙って空のままにする。
 */
export function useSheetSync(from: string, to: string) {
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
    void load()
    const t = window.setInterval(() => { void load() }, 60_000)
    return () => window.clearInterval(t)
  }, [load])

  const resolve = useCallback(async (id: number) => {
    await resolveNotice(id)
    setNotices(prev => prev.filter(x => x.id !== id))
  }, [])

  const remnantsByDate = useMemo(() => groupRemnantsByDate(remnants), [remnants])
  return { remnantsByDate, notices, resolve }
}
