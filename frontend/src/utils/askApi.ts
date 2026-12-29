import { supabase, talkScriptSupabase } from '../supabaseClient';
import type { Schedule } from '../types';
import type { AskDraft, AskDuplicate, AskReading } from './askDraft';
import { buildFcAutofillPatch } from './fcAutofill';
import { withTimeout } from './withTimeout';

// 「AIに頼む」の外との受け渡し。文の読み取りは中継「fsm-ask」（sql/shared/functions/fsm-ask）に頼み、
// 依頼・物件・重なりは Waypoint の DB から自分で引く（AI の返事からは番号と言葉だけを使う）

export const readAsk = async (text: string, workTypes: string[], draft: { date: string; time: string; workType: string; person: string } | null): Promise<AskReading> => {
  const { data: s } = await supabase.auth.getSession();
  const { data, error } = await withTimeout(
    talkScriptSupabase.functions.invoke('fsm-ask', {
      body: { text, workTypes, draft },
      headers: { 'x-waypoint-token': s.session?.access_token ?? '', 'x-waypoint-apikey': (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '' },
    }),
    30_000,
    '読み取り',
  );
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const res = ctx && typeof ctx.json === 'function' ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
    throw new Error(res?.error || 'いまは読み取れません。少し待ってから、もう一度送ってください');
  }
  const reading = (data as { reading?: AskReading } | null)?.reading;
  if (!reading) throw new Error('読み取れませんでした。もう一度送ってください');
  return reading;
};

type Found = Pick<AskDraft, 'refno' | 'unit' | 'propertyName' | 'area' | 'prefecture' | 'box' | 'type' | 'duplicates'>;

/** 依頼番号から、物件と、もう入っている予定を引く。FC の依頼に無ければ null、読めなければ投げる */
export const lookupRefno = async (refno: string, schedules: Schedule[]): Promise<Found | null> => {
  const [req, used] = await withTimeout(
    Promise.all([
      supabase.from('fc_requests').select('refno, unit_number, property_name').eq('refno', refno).limit(1),
      supabase.from('schedules').select('id, date, staff_name').eq('request_number', refno).neq('status', 'cancelled'),
    ]),
    15_000,
    '依頼の読み込み',
  );
  if (req.error) throw new Error('依頼を読み込めませんでした。もう一度送ってください');
  if (used.error) throw new Error('予定の重なりを確かめられませんでした。もう一度送ってください');
  const row = (req.data ?? [])[0] as { unit_number: string | null; property_name: string | null } | undefined;
  if (!row) return null;
  const p = (await buildFcAutofillPatch(refno, {})) ?? {};
  const dup = new Map<string, AskDuplicate>();
  // 画面が持っている予定（お試しモードで足したものを含む）と、DB の予定を合わせる
  for (const s of schedules) {
    if ((s.request_number || '').trim() === refno && s.status !== 'cancelled') dup.set(String(s.id), { id: s.id, date: s.date, staffName: s.staff_name || '' });
  }
  for (const s of (used.data ?? []) as { id: number; date: string; staff_name: string | null }[]) dup.set(String(s.id), { id: s.id, date: s.date, staffName: s.staff_name || '' });
  return {
    refno,
    unit: p.unit_number || row.unit_number || '',
    propertyName: p.property_name || row.property_name || '',
    area: p.area || '',
    prefecture: p.prefecture || '',
    box: p.box || '',
    type: p.type || '',
    duplicates: [...dup.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
};
