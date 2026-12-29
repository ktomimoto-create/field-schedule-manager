import type { Session } from '@supabase/supabase-js'
import { supabase } from '../supabaseClient'

// 門番（SessionGate）がアプリごとに違うところ。ほかのファイルは全アプリで同じ
export const authClient = supabase
/** 認証アプリに出る名前 */
export const APP_LABEL = 'Waypoint'
/** localStorage / sessionStorage のキーの頭。最後に操作した時刻（fsm_last_activity_at）は useIdleLogout と同じものを使う */
export const KEY_PREFIX = 'fsm'

export function onSession(callback: (session: Session | null) => void): () => void {
  const { data } = authClient.auth.onAuthStateChange((_event, session) => callback(session))
  return () => data.subscription.unsubscribe()
}

/** この端末からだけログアウトする */
export async function signOutHere(): Promise<void> {
  await authClient.auth.signOut({ scope: 'local' })
}
