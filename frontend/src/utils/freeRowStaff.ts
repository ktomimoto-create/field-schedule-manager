import type { Staff } from '../types';
import { normalizeRole } from '../types';

/**
 * 月間予定の表で、予定が無い日も「フリー」の行を出す担当者。
 * - 東京: コース番号（default_course）のある在籍者（シートの並びに合わせる、今までどおり）
 * - 大阪（showAllFieldStaff）: コース番号が無くても、在籍中の現地対応者（予定管理者・開発者以外）を全員出す
 *   （大阪の回答「各日付に対応者を常時出す」2026-12-16。大阪の人にコース番号を振ると東京シートの苗字の取り込みが崩れるため、画面側で出す）
 */
export const getFreeRowStaff = (staff: Staff[], showAllFieldStaff = false): Staff[] =>
  staff.filter(st => {
    if (st.is_active === 0) return false;
    if (String(st.default_course ?? '').trim() !== '') return true;
    return showAllFieldStaff && st.is_active === 1 && normalizeRole(st.role) === 'staff';
  });

/** その担当者のコース番号と、予定のコース番号が同じか（コース番号が無い人は、コースでは当てない） */
export const matchesStaffCourse = (staffCourse: string | null | undefined, scheduleCourse: string | null | undefined): boolean => {
  const c = String(staffCourse ?? '').trim();
  return c !== '' && String(scheduleCourse ?? '').trim() === c;
};
