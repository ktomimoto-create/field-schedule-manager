// スリーゼロの運転者を Waypoint の staff に当てる（月・年の表の顔写真と社員番号の並び順のため）。
// FE動態は社員名簿（profiles）をメール→氏名の順で引いている（useDriverAvatars / useDriverEmployeeIds）。
// Waypoint は staff に email・avatar_url・employee_code があるので、同じ順（メール→空白を除いた氏名）で引く。
import type { Staff } from '../../types';
import type { AcDriver } from './types';

const squash = (s: string) => s.replace(/[\s\u3000]/g, '');

export type DriverStaffLookup = (d: Pick<AcDriver, 'email' | 'last_name' | 'first_name'>) => Staff | undefined;

export const makeDriverStaffLookup = (staff: readonly Staff[]): DriverStaffLookup => {
  const byEmail = new Map<string, Staff>();
  const byName = new Map<string, Staff>();
  for (const s of staff) {
    const em = (s.email ?? '').toLowerCase().trim();
    if (em && !byEmail.has(em)) byEmail.set(em, s);
    const nm = squash(s.name ?? '');
    if (nm && !byName.has(nm)) byName.set(nm, s);
  }
  return d => byEmail.get((d.email ?? '').toLowerCase().trim()) ?? byName.get(squash(`${d.last_name}${d.first_name}`));
};

/** 社員番号の順。番号が無い人は最後に氏名順（FE動態の月・年の表と同じ並べ方） */
export const compareByEmployeeCode = (
  a: { name: string; code: string | undefined },
  b: { name: string; code: string | undefined }
): number => {
  const LAST = String.fromCharCode(0xffff);
  return (a.code || LAST).localeCompare(b.code || LAST, 'ja', { numeric: true }) || a.name.localeCompare(b.name, 'ja');
};
