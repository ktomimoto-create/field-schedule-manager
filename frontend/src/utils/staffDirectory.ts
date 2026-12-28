// エンジ名簿（共有 Supabase の profiles）を読む。
// 共有 Supabase には Waypoint のログインが効かないので、中継「fsm-staff-directory」（sql/shared/functions/fsm-staff-directory）に
// Waypoint のログインを付けて頼む。画面から profiles を直接読まないこと。
import { supabase, talkScriptSupabase } from '../supabaseClient';
import type { ProfileCard } from './staffBranch';
import { withTimeout } from './withTimeout';

export interface DirectoryProfile extends ProfileCard {
  status?: string | null;
  is_active?: boolean | null;
}

let last: DirectoryProfile[] = [];

/** 名簿を読む。読めなければ理由を付けて投げる */
export const fetchStaffDirectory = async (): Promise<DirectoryProfile[]> => {
  const { data: s } = await supabase.auth.getSession();
  const token = s.session?.access_token;
  if (!token) throw new Error('ログインが確かめられません。ログインし直してください');
  const { data, error } = await withTimeout(
    talkScriptSupabase.functions.invoke('fsm-staff-directory', {
      body: {},
      headers: { 'x-waypoint-token': token, 'x-waypoint-apikey': (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '' },
    }),
    15_000,
    '名簿の読み込み'
  );
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const res = ctx && typeof ctx.json === 'function' ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
    throw new Error(res?.error || error.message || '名簿を読み込めませんでした');
  }
  const profiles = (data as { profiles?: DirectoryProfile[] } | null)?.profiles;
  if (!Array.isArray(profiles)) throw new Error('名簿を読み込めませんでした');
  last = profiles;
  return profiles;
};

/** 予定の画面用。読めなくても予定は出したいので投げず、前に読めた名簿を返す（空にすると拠点の東西が入れ替わって見えるため） */
export const loadStaffDirectory = (): Promise<DirectoryProfile[]> =>
  fetchStaffDirectory().catch(e => {
    console.warn('名簿を読み込めませんでした', e);
    return last;
  });
