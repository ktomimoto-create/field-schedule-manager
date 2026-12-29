// 2要素目（認証アプリの6桁コード = TOTP）。
// 社員の Microsoft ログインは、社内（会社の回線）では求めない。社外では求める（2026-12-28 決定。
// Microsoft 側で MFA が求められるとは限らないため）。社外かどうかは useSessionGuard が見て、SessionGate に知らせる。
// Supabase は Microsoft で MFA を通った人も aal1 と扱うため、ログイン方式（JWT の amr）で分ける。
// 画面の判定は案内用。DB への直接の読み書きまでは止めない（原本: app-template src/lib/mfa.ts）。

import { isAuthApiError, type Factor, type Session } from '@supabase/supabase-js'
import { APP_LABEL, authClient as supabase } from './client'

/** 社員のメールドメイン。これ以外（協力会社のメールリンクなど）は、社内でも6桁コードを求める */
const STAFF_EMAIL_DOMAINS = ['fts.co.jp']

interface Claims {
  aal?: string
  amr?: { method?: string }[]
  email?: string
}

function readClaims(accessToken: string): Claims {
  try {
    const payload = accessToken.split('.')[1] ?? ''
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    return JSON.parse(json) as Claims
  } catch {
    return {}
  }
}

/** 6桁コードを通したログインか（JWT を読むだけ） */
export function tokenIsAal2(accessToken: string | null): boolean {
  return accessToken != null && readClaims(accessToken).aal === 'aal2'
}

/** このセッションでアプリに入ってよいか（社内か社外かは見ない）。onAuthStateChange の中から呼ぶので、通信も await もしない */
export function sessionPassesMfa(session: Session): boolean {
  const claims = readClaims(session.access_token)
  if (claims.aal === 'aal2') return true
  // Microsoft か、パスワード（残っているアプリだけ）。社外ならどちらも useSessionGuard が6桁コードを求める
  const viaStaffLogin = (claims.amr ?? []).some(m => m.method === 'oauth' || m.method === 'password')
  const domain = (claims.email ?? '').split('@')[1]?.toLowerCase() ?? ''
  return viaStaffLogin && STAFF_EMAIL_DOMAINS.includes(domain)
}

/** 登録済み（確認済み）の認証アプリ。無ければ null */
export async function findVerifiedTotp(): Promise<Factor | null> {
  const { data, error } = await supabase.auth.mfa.listFactors()
  if (error) throw error
  return data.totp[0] ?? null
}

/** 認証アプリに出る名前。同じ Supabase を使うアプリは登録も共通なので、同じ名前にする */
export const TOTP_ISSUER = 'Waypoint'

/** 認証アプリを新しく登録する。途中でやめた登録（未確認）が残っていれば先に消す */
export async function enrollTotp(): Promise<{ factorId: string; qrCode: string; secret: string }> {
  const { data: list, error: listError } = await supabase.auth.mfa.listFactors()
  if (listError) throw listError
  for (const f of list.all) {
    if (f.factor_type === 'totp' && f.status === 'unverified') {
      await supabase.auth.mfa.unenroll({ factorId: f.id })
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    issuer: TOTP_ISSUER,
    friendlyName: `${APP_LABEL} ${new Date().toISOString()}`,
  })
  if (error) throw error
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
}

/** コードが違う・時間切れのエラーか（通信の失敗などと分けて知らせるため） */
export function isWrongCode(e: unknown): boolean {
  return isAuthApiError(e) && (e.code === 'mfa_verification_failed' || e.code === 'mfa_challenge_expired')
}

/** 6桁コードを確かめる。通ればセッションが aal2 になり、onAuthStateChange が届く */
export async function verifyTotp(factorId: string, code: string): Promise<void> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
  if (error) throw error
}
