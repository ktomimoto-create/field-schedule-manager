// ログイン中の端末が、会社の回線（社内）にいるか。
// ブラウザからは社内 LAN かどうかが分からないので、Waypoint の Supabase の関数 auth_session_place() が接続元の IP で見る（sql/office_place.sql）。
// このリポジトリは公開なので、会社の IP は DB だけに置き、コードにも SQL ファイルにも書かない。

import { authClient } from './client'

/** moved = 社内でログインした端末が、社外で使われている */
export type SessionPlace = 'inside' | 'outside' | 'moved'
export type ExpireReason = 'idle' | 'moved'

/** 社外で、操作が無いままこの時間たったらログアウトする（社内は切らない） */
export const IDLE_LIMIT_MS = 2 * 60 * 60 * 1000
const PLACE_TIMEOUT_MS = 5_000

/** 分からないとき（通信の失敗・関数が未適用など）は null。呼び出す側は、null のときはログアウトさせない */
export async function fetchSessionPlace(): Promise<SessionPlace | null> {
  try {
    const { data, error } = await authClient.rpc('auth_session_place' as never).abortSignal(AbortSignal.timeout(PLACE_TIMEOUT_MS))
    if (error) return null
    const place = data as unknown
    return place === 'inside' || place === 'outside' || place === 'moved' ? place : null
  } catch {
    return null
  }
}

/** ログアウトさせる理由。させないときは null */
export function expireReason(place: SessionPlace | null, idleMs: number): ExpireReason | null {
  if (place === 'moved') return 'moved'
  if (place === 'outside' && idleMs >= IDLE_LIMIT_MS) return 'idle'
  return null
}
