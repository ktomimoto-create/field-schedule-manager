import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { supabase } from '../supabaseClient';
import type { Schedule } from '../types';
import { requireSession } from './requireSession';
import { createUnitSpecStore, typeBoxOf, unitsNeedingSpec, type MasterRow, type TypeBox } from './unitSpec';

const CACHE_KEY = 'field_app_unit_spec_v1';
const TIMEOUT_MS = 15_000;

const store = createUnitSpecStore({
  read: async units => {
    await requireSession();
    const { data, error } = await supabase
      .from('properties')
      .select('unit_number, model_type, box_count, property_name')
      .in('unit_number', units)
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    return (data || []) as MasterRow[];
  },
  load: () => localStorage.getItem(CACHE_KEY),
  save: v => localStorage.setItem(CACHE_KEY, v),
});

/** Excel に出す前に、出す予定の号機を読んでおく（失敗しても投げない） */
export const loadTypeBox = (schedules: Schedule[]): Promise<void> => store.request(unitsNeedingSpec(schedules));

/** 今わかっている値で、予定のタイプ・BOX を返す */
export const currentTypeBoxOf = (s: Schedule): TypeBox => typeBoxOf(s, store.get(s.unit_number));

/** 渡した予定のタイプ・BOX（空なら物件マスタの値）を返す関数。読めたら描き直す */
export const useTypeBox = (schedules: Schedule[]): ((s: Schedule) => TypeBox) => {
  const version = useSyncExternalStore(store.subscribe, store.version);
  const units = useMemo(() => unitsNeedingSpec(schedules).join(','), [schedules]);
  useEffect(() => {
    if (units) void store.request(units.split(','));
  }, [units]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 読めたら新しい関数にして、受け取った側も描き直す
  return useCallback((s: Schedule) => currentTypeBoxOf(s), [version]);
};
