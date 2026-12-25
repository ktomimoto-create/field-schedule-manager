import { supabase } from '../supabaseClient';
import { fetchAllRows } from './fetchAllRows';
import { requireSession } from './requireSession';
import { SCHEDULE_SELECT, type ScheduleRow, type VersionRow } from './scheduleSync';

const READ_TIMEOUT_MS = 20_000;
/** id を URL に並べるので、長くなりすぎないように分ける */
const IDS_PER_READ = 100;

/** 指定した id の予定を読む。消えた予定は返らない */
export const readSchedulesByIds = async (ids: number[]): Promise<ScheduleRow[]> => {
  await requireSession();
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_READ) chunks.push(ids.slice(i, i + IDS_PER_READ));
  const pages = await Promise.all(chunks.map(async chunk => {
    const { data, error } = await supabase
      .from('schedules')
      .select(SCHEDULE_SELECT)
      .in('id', chunk)
      .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
      .returns<ScheduleRow[]>();
    if (error) throw error;
    return data ?? [];
  }));
  return pages.flat();
};

/** 全部の予定の id と版だけを読む */
export const readScheduleVersions = async (): Promise<VersionRow[]> => {
  await requireSession();
  const { data, error } = await fetchAllRows<VersionRow>((from, to) =>
    supabase
      .from('schedules')
      .select('id, xmin')
      .order('id')
      .range(from, to)
      .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
      .returns<VersionRow[]>());
  if (error) throw error;
  return data;
};
