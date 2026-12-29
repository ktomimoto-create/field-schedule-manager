import React, { useState, useEffect, useMemo, useRef } from 'react';
import { isAlsokName, tidyConsignName, usedConsignNames } from '../utils/consignNames';
import { fieldWorkTypeNames } from '../utils/workTypeOptions';
import type { Branch, Schedule, Staff, ScheduleStatus, WorkType, UserRole } from '../types';
import { X, Mail, Lock, ChevronRight, UserSearch } from 'lucide-react';
import { PeoplePicker } from './shared/PeoplePicker';
import { AssignSuggest } from './shared/AssignSuggest';
import type { FeEvent } from '../utils/feEvents';
import { todayJst } from '../utils/timeline/dates';
import { detailsSummaryText } from '../utils/scheduleForm';
import { Select } from './shared/Select';
import { DurationRoll, TargetTimeRoll } from './shared/TimeRollFields';
import { isDurationComplete } from '../utils/timeRoll';
import { resolveAddress } from '../utils/addressResolver';
import { supabase } from '../supabaseClient';
import { findStaffByName, getShortName, toHalfWidth, normalizeTargetTime, splitCoWorkers, canManageSchedules } from '../types';
import DatePicker from './shared/DatePicker';
import { DISORDER_CATEGORIES, LEVELS, findDisorderCategory, levelOfDisorder } from '../utils/disorderLevel';
import { prependTimeRest, splitTargetTime } from '../utils/targetTimeSplit';
import { canFillVendor, fetchFcVendor, vendorMismatch } from '../utils/fcVendor';

// 障害区分のプルダウンで、区分名の左に出す level の印
const levelTagStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  width: 18, height: 18, borderRadius: 4, boxSizing: 'border-box',
  border: '1px solid var(--border-glass)', fontSize: '0.68rem', fontWeight: 700, lineHeight: 1,
  fontFamily: '"BIZ UDゴシック", "BIZ UDGothic",sans-serif', color: 'var(--text-secondary, #64748b)',
};

interface ScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  staff: Staff[];
  schedules?: Schedule[];
  selectedDate: string | null;
  selectedSchedule: Schedule | null;
  onSave: (scheduleData: Partial<Schedule>) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  workTypes: WorkType[];
  currentUserEmail?: string;
  currentUserName?: string;
  defaultTransferred?: number;
  lockedBy?: { userName: string; userEmail: string; startedAt: number } | null;
  currentUserRole?: UserRole;
  /** 見るだけ（現地対応者が行動予定のカードから開いたとき）。入力・保存・削除をさせない */
  readOnly?: boolean;
  /** 新規のとき、最初から入れておく値（表・カードの人の列から開いたとき） */
  prefill?: { staffName?: string; targetTime?: string } | null;
  /** 「入れられそうな人」に使う: いまの拠点と、FE のボタン記録 */
  branch?: Branch;
  feEvents?: FeEvent[];
}

const NO_SCHEDULES: Schedule[] = [];
const NO_EVENTS: FeEvent[] = [];

export const ScheduleModal: React.FC<ScheduleModalProps> = ({
  isOpen,
  onClose,
  staff,
  schedules = NO_SCHEDULES,
  selectedDate,
  selectedSchedule,
  onSave,
  onDelete,
  workTypes,
  currentUserEmail,
  currentUserName,
  defaultTransferred,
  lockedBy,
  currentUserRole,
  readOnly = false,
  prefill = null,
  branch = 'tokyo',
  feEvents = NO_EVENTS,
}) => {
  // 現場作業用の種別リスト（月間予定表のセルの選択肢と同じもと）
  // 最近の予定で使った委託先の名前（大阪の「ALSOK大阪」など）。対応者の候補に出す（2026-12-29 上田さん）
  const consignNames = useMemo(() => usedConsignNames(schedules), [schedules]);
  const fieldWorkTypeList = useMemo(() => fieldWorkTypeNames(workTypes), [workTypes]);

  // 状態管理
  const [status, setStatus] = useState<ScheduleStatus>('free');
  const [division, setDivision] = useState('FTS');
  const [type, setType] = useState('');
  const [box, setBox] = useState('');
  const [unitNumber, setUnitNumber] = useState('');
  const [propertyName, setPropertyName] = useState('');
  const [propertyAddress, setPropertyAddress] = useState('');
  const [workType, setWorkType] = useState('');
  const [description, setDescription] = useState('');
  const [targetTime, setTargetTime] = useState('');
  const [date, setDate] = useState('');
  const [staffName, setStaffName] = useState(''); // 自由入力スタッフ名用
  const [area, setArea] = useState('');
  const [prefecture, setPrefecture] = useState('');
  const [transport, setTransport] = useState('');
  const [coWorker, setCoWorker] = useState('');
  const [requestNumber, setRequestNumber] = useState('');
  const [timeLimit, setTimeLimit] = useState('');
  const [course, setCourse] = useState('');
  const [result, setResult] = useState('');
  const [notes, setNotes] = useState('');
  const [disorderType, setDisorderType] = useState('');
  const [level, setLevel] = useState('');
  const [level3, setLevel3] = useState('');
  const [isSyncCoWorker, setIsSyncCoWorker] = useState(true);
  // 「保存して次を追加」で続けて入れた件数（新規の画面を開いている間）
  const [savedInRow, setSavedInRow] = useState(0);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  // 詳細（BOX・タイプ・エリア・県別・区分・移動手段・TIME・障害区分）の開け閉め。開け閉めはこの端末に残す
  const [detailsOpen, setDetailsOpen] = useState(() => localStorage.getItem('fsm_schedule_details_open') === '1');
  const toggleDetails = () => {
    setDetailsOpen(prev => {
      localStorage.setItem('fsm_schedule_details_open', prev ? '0' : '1');
      return !prev;
    });
  };
  
  // プルダウン選択時の自由入力モード管理
  const [isCustomWorkType, setIsCustomWorkType] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [forceUnlocked, setForceUnlocked] = useState(false);
  // 「入れられそうな人」を開いている予定の id。別の予定に替わったら閉じた形に戻る
  const suggestKey = String(selectedSchedule?.id ?? 'new');
  const [suggestFor, setSuggestFor] = useState<string | null>(null);
  const suggestOpen = suggestFor === suggestKey;

  useEffect(() => {
    if (!isOpen) {
      setForceUnlocked(false);
      setSuggestFor(null);
    }
  }, [isOpen]);

  const isEffectiveLocked = Boolean(lockedBy) && !forceUnlocked;
  const isInputDisabled = isSubmitting || isEffectiveLocked || readOnly;

  // 物件マスタ自動補完用の状態
  const [propertySuggestions, setPropertySuggestions] = useState<any[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchTimeout, setSearchTimeout] = useState<any>(null);

  // 依頼番号→FC同期データ補完用
  const [requestNumberHint, setRequestNumberHint] = useState('');
  // 対応者が FC の依頼書の業者と違うときの知らせ（対応者の欄の下に出す）
  const [vendorHint, setVendorHint] = useState('');
  // 業者を読んでいるあいだに打たれた名前を上書きしないため、いまの値を持っておく
  const staffNameRef = useRef('');
  useEffect(() => { staffNameRef.current = staffName; }, [staffName]);
  // 自動補完時のカード強調フラッシュ用
  const [isAutofillFlashing, setIsAutofillFlashing] = useState(false);

  const triggerAutofillFlash = () => {
    setIsAutofillFlashing(true);
    setTimeout(() => setIsAutofillFlashing(false), 1100);
  };

  // 読み取りにもタイムアウトを付ける（無限ハング防止）
  const withTimeout = <T,>(p: PromiseLike<T>, ms = 15000): Promise<T> =>
    Promise.race([
      Promise.resolve(p),
      new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)),
    ]);

  const handleUnitNumberChange = (val: string) => {
    setUnitNumber(val);
    
    if (searchTimeout) {
      clearTimeout(searchTimeout);
    }

    if (val.trim() === '') {
      setPropertySuggestions([]);
      setShowSuggestions(false);
      return;
    }

    const timeout = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('properties')
          .select('*')
          .ilike('unit_number', `%${val}%`)
          .limit(10);
        if (!error && data) {
          setPropertySuggestions(data);
          // 読み終わる前に次の欄へ移っていたら出さない（blur のあとに開くと、閉じるきっかけが無く残り続ける）
          setShowSuggestions(data.length > 0 && document.activeElement?.id === 'unit_number');
        }
      } catch (err) {
        console.error('Failed to search properties:', err);
      }
    }, 300);

    setSearchTimeout(timeout);
  };


  /** 号機をキーに物件マスタを引き、未入力の項目だけ補完する。
   *  fallback: マスタに号機が無いときに使う FC 同期データ（物件名・住所）。
   *  戻り値: マスタ or fallback で何かしら補完できたら true */
  const autofillFromUnitNumber = async (
    val: string,
    fallback?: { property_name?: string | null; address?: string | null }
  ): Promise<boolean> => {
    // ユーザーの入力物件名が未設定、またはデフォルトの場合に自動補完を試みる
    const needsNameAutoFill = !propertyName || propertyName.trim() === '' || propertyName === '（物件名未定）';
    const needsAreaAutoFill = !area || area.trim() === '';
    const needsPrefAutoFill = !prefecture || prefecture.trim() === '';

    try {
      // Supabaseから完全一致で検索
      const { data, error } = await withTimeout(
        supabase.from('properties').select('*').eq('unit_number', val).limit(1)
      );

      if (!error && data && data.length > 0) {
        const matched = data[0];
        if (needsNameAutoFill) {
          setPropertyName(matched.property_name || '');
        }
        setBox(matched.box_count ? String(matched.box_count) : '');
        setType(matched.model_type || '');
        if (matched.address) {
          setPropertyAddress(matched.address);
          const { area: determinedArea, prefecture: determinedPref } = resolveAddress(matched.address);
          if (needsAreaAutoFill && determinedArea) {
            setArea(determinedArea);
          }
          if (needsPrefAutoFill && determinedPref) {
            setPrefecture(determinedPref);
          }
        }
        triggerAutofillFlash();
        return true;
      }
    } catch (err) {
      console.error('Failed to auto-complete property:', err);
    }

    // マスタ未登録の号機（新設物件等）: FC 同期データの物件名・住所で最低限を埋める
    if (fallback) {
      if (needsNameAutoFill && fallback.property_name) setPropertyName(fallback.property_name);
      if (fallback.address) {
        setPropertyAddress(fallback.address);
        const { area: determinedArea, prefecture: determinedPref } = resolveAddress(fallback.address);
        if (needsAreaAutoFill && determinedArea) setArea(determinedArea);
        if (needsPrefAutoFill && determinedPref) setPrefecture(determinedPref);
      }
      const didFill = Boolean(fallback.property_name || fallback.address);
      if (didFill) triggerAutofillFlash();
      return didFill;
    }
    return false;
  };

  const handleUnitNumberBlur = async () => {
    if (readOnly) return;
    // サジェストを非表示（200msの遅延を設けることでリスト項目のクリックを可能にする）
    setTimeout(() => setShowSuggestions(false), 200);

    const val = unitNumber.trim();
    if (val === '') return;
    await autofillFromUnitNumber(val);
  };

  /** 依頼番号→FC同期テーブル(fc_requests)→号機→マスタ補完 */
  const handleRequestNumberBlur = async () => {
    if (readOnly) return;
    setRequestNumberHint('');
    setVendorHint('');
    const val = toHalfWidth(requestNumber).trim();
    if (val === '') return;
    if (val !== requestNumber) setRequestNumber(val);

    // 依頼書の業者（大阪だけ）。対応者が空なら入れて区分を委託に。もう入っていて違うときは、変えずに知らせる
    if (branch === 'osaka') {
      const vendor = await fetchFcVendor(val, date);
      const now = staffNameRef.current;
      const member = findStaffByName(staff, now);
      const current = { staff_id: member?.id ?? null, staff_name: now, division, result, status } as Partial<Schedule>;
      const differs = vendorMismatch(current, vendor);
      if (vendor && canFillVendor(current)) {
        setStaffName(vendor);
        setDivision('委託');
        setCourse('');
        triggerAutofillFlash();
      } else if (differs) {
        setVendorHint(`FC の依頼書では「${differs}」です`);
      }
    }

    try {
      const { data, error } = await withTimeout(
        supabase.from('fc_requests').select('*').eq('refno', val).limit(1)
      );
      if (error) throw error;
      if (!data || data.length === 0) {
        setRequestNumberHint('FC同期にまだ無い番号です。号機を入力すると残りが補完されます');
        return;
      }
      const req = data[0];
      if (!unitNumber.trim() && req.unit_number) {
        setUnitNumber(req.unit_number);
      }
      await autofillFromUnitNumber(
        (unitNumber.trim() || req.unit_number || '').trim(),
        { property_name: req.property_name, address: req.address }
      );
    } catch (err) {
      // 補完失敗は入力の妨げにしない（保存動作には無関係）
      console.error('Failed to look up fc_requests:', err);
    }
  };

  const handleSelectProperty = (prop: any) => {
    if (readOnly) return;
    setUnitNumber(prop.unit_number || '');
    setPropertyName(prop.property_name || '');
    setBox(prop.box_count ? String(prop.box_count) : '');
    setType(prop.model_type || '');
    
    // 区分はコース番号（course）に連動して自動入力されるため、ここでは設定しません

    if (prop.address) {
      setPropertyAddress(prop.address);
      const { area: determinedArea, prefecture: determinedPref } = resolveAddress(prop.address);
      setArea(determinedArea);
      setPrefecture(determinedPref);
    } else {
      setPropertyAddress('');
    }

    triggerAutofillFlash();
    setPropertySuggestions([]);
    setShowSuggestions(false);
  };

  useEffect(() => {
    if (selectedSchedule) {
      setStatus(selectedSchedule.status || 'free');
      setDivision(selectedSchedule.division || '');
      setType(selectedSchedule.type || '');
      setBox(selectedSchedule.box || '');
      setUnitNumber(selectedSchedule.unit_number || '');
      setPropertyName(selectedSchedule.property_name || '');
      
      const curWorkType = selectedSchedule.work_type || '';
      setWorkType(curWorkType);
      if (curWorkType) {
        const isKnownWorkType = fieldWorkTypeList.includes(curWorkType);
        setIsCustomWorkType(!isKnownWorkType);
      } else {
        setIsCustomWorkType(false);
      }

      setDescription(selectedSchedule.description || '');
      setTargetTime(normalizeTargetTime(selectedSchedule.target_time || ''));
      setDate(selectedSchedule.date || selectedDate || '');
      
      const sId = selectedSchedule.staff_id;
      const matchedStaff = sId ? staff.find(st => st.id === sId) : undefined;
      const curStaffName = matchedStaff ? matchedStaff.name : (selectedSchedule.staff_name || '');
      setStaffName(curStaffName);

      setArea(selectedSchedule.area || '');
      setPrefecture(selectedSchedule.prefecture || '');
      setTransport(selectedSchedule.transport || '');
      setCoWorker(selectedSchedule.co_worker || '');
      setRequestNumber(selectedSchedule.request_number || '');
      setRequestNumberHint('');
      setVendorHint('');
      setTimeLimit(toHalfWidth(selectedSchedule.time_limit || ''));
      setCourse(selectedSchedule.course || '');
      setResult(selectedSchedule.result || '');
      const rawNotes = selectedSchedule.notes || '';
      const hasNoSync = rawNotes.includes('[__no_sync__]');
      setNotes(rawNotes.replace(/\s*\[__no_sync__\]/g, '').trim());
      setIsSyncCoWorker(!hasNoSync);
      // 障害区分は定義表の表記に揃える（空白の違いだけのものも同じ区分）。level が空なら区分から引く
      const dt = selectedSchedule.disorder_type || '';
      setDisorderType(findDisorderCategory(dt)?.name ?? dt);
      setLevel(selectedSchedule.level || levelOfDisorder(dt) || '');
      setLevel3(selectedSchedule.level_3 || '');

      setPropertyAddress('');
      if (selectedSchedule.unit_number) {
        supabase
          .from('properties')
          .select('address')
          .eq('unit_number', selectedSchedule.unit_number)
          .limit(1)
          .then(
            ({ data, error }) => {
              if (!error && data && data.length > 0 && data[0].address) {
                setPropertyAddress(data[0].address);
              }
            },
            (err: any) => console.error('Failed to fetch property address:', err)
          );
      }
    } else {
      setStatus('free');
      setDivision('FTS'); // 新規追加時の初期値は「FTS」
      setType('');
      setBox('');
      setUnitNumber('');
      setPropertyName('');
      setPropertyAddress('');
      setWorkType('');
      setIsCustomWorkType(false);
      setDescription('');
      setTargetTime(prefill?.targetTime || '');
      setDate(selectedDate || new Date().toISOString().split('T')[0]);
      // 表・カードの人の列から開いたときは、その人と時間を最初から入れる
      const preStaff = prefill?.staffName || '';
      setStaffName(preStaff);
      setCourse(preStaff ? findStaffByName(staff, preStaff)?.default_course || '' : '');
      setArea('');
      setPrefecture('');
      setTransport('');
      setCoWorker('');
      setRequestNumber('');
      setRequestNumberHint('');
      setVendorHint('');
      setTimeLimit('');
      setResult('');
      setNotes('');
      setIsSyncCoWorker(true);
      setDisorderType('');
      setLevel('');
      setLevel3('');
    }
    setSavedInRow(0);
    // スタッフの一覧・種別の読み直しでは入れかけの内容を消さない（開いたとき・開く予定が変わったときだけ入れ直す）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSchedule, selectedDate, isOpen, prefill]);

  // コース番号の変更に連動して、区分を自動判定してセットする（空の場合はデフォルトFTSを維持）
  useEffect(() => {
    if (course !== undefined && course !== null) {
      const courseStr = String(course).trim();
      if (courseStr === '') {
        return; // コース未設定時は手動設定またはデフォルトFTSを維持
      }
      const courseNum = Number(courseStr);
      if (!isNaN(courseNum) && courseNum >= 1 && courseNum <= 26) {
        setDivision('FTS');
      } else {
        setDivision('委託');
      }
    }
  }, [course]);

  // アサインスタッフのメールアドレス検索
  const targetStaff = findStaffByName(staff, staffName);
  const targetStaffEmail = targetStaff?.email;

  const handleSendEmailNotification = async () => {
    if (!targetStaffEmail) return;

    // 住所が未取得の場合は念のため物件マスタから最新を取得
    let currentAddress = propertyAddress;
    const trimmedUnit = unitNumber.trim();
    if (!currentAddress && trimmedUnit) {
      try {
        const { data } = await supabase
          .from('properties')
          .select('address')
          .eq('unit_number', trimmedUnit)
          .limit(1);
        if (data && data.length > 0 && data[0].address) {
          currentAddress = data[0].address;
          setPropertyAddress(currentAddress);
        }
      } catch (e) {
        console.error('Failed to fetch address on mail create:', e);
      }
    }

    const subjectText = trimmedUnit ? `${trimmedUnit}　追加` : '追加';
    const subject = encodeURIComponent(subjectText);

    // 操作者の苗字を取得（propsのcurrentUserName、またはstaffリストのemail逆引きから解決）
    const rawUserName = currentUserName || staff.find(s => s.email && currentUserEmail && s.email.toLowerCase() === currentUserEmail.toLowerCase())?.name || '';
    const dispatcherShortName = getShortName(rawUserName);

    const addressLine = currentAddress ? `${currentAddress}\n` : '';
    const bodyText = `お疲れ様です。
１件追加対応願います。

【号機】${trimmedUnit}
【物件名】${propertyName || ''}
${addressLine}【FC依頼番号】${requestNumber || ''}
【内容】
${description || ''}

よろしくお願いいたします。
------------------------
ディスパッチャー：${dispatcherShortName}`;

    const body = encodeURIComponent(bodyText);
    const mailtoUrl = `mailto:${targetStaffEmail}?subject=${subject}&body=${body}`;

    // メーラーを起動
    window.location.href = mailtoUrl;

    // 既存予定の場合はバックエンドにログを記録する
    if (selectedSchedule && selectedSchedule.id) {
      try {
        await fetch(`http://localhost:5000/api/schedules/${selectedSchedule.id}/email-log`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Email': currentUserEmail || 'system'
          },
          body: JSON.stringify({ recipient: targetStaffEmail })
        });
      } catch (err) {
        console.error('Failed to log email notification:', err);
      }
    }
  };

  // 外側のクリック・Esc でも閉じる（うしろの画面は触れるように、外側は透明でクリックを通している）
  //   プルダウン・日付の選択欄・時刻のロールは画面の別の所に出るので、その中のクリック・Esc では閉じない
  useEffect(() => {
    if (!isOpen) return;
    const POPUPS = '.schedule-sidebar-content, .select-panel, .dp-popup, .time-wheel-panel';
    const onDown = (e: MouseEvent) => {
      if (isSubmitting || (e.target as HTMLElement).closest?.(POPUPS)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      // プルダウン・日付の選択欄は先に Esc を受けて preventDefault する（そのときは選択欄だけ閉じる）
      if (e.key !== 'Escape' || e.defaultPrevented || isSubmitting || document.querySelector('.select-panel, .dp-popup, .time-wheel-panel')) return;
      onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, isSubmitting, onClose]);

  // 入れられそうな人（押したときだけ調べる。2026-12-28 上田さん「提案もしてくれると尚良し（こちらから聞いたら）」）
  const canSuggest = canManageSchedules(currentUserRole) && !readOnly && status !== 'cancelled' && !!date && date >= todayJst();
  const suggestHasPlace = !!(unitNumber.trim() || propertyAddress || area.trim());
  const suggestTarget = useMemo<Schedule>(
    () => ({
      id: selectedSchedule?.id ?? 'new', status: 'free', division: null, type: null, box: null, unit_number: unitNumber.trim(),
      property_name: propertyName.trim(), work_type: workType, description: null, target_time: targetTime, date, staff_id: null,
      area, prefecture, transport: null, co_worker: null, request_number: null, time_limit: timeLimit, course: null, result: null,
      notes: null, disorder_type: null, level: null, level_3: null, created_at: '', updated_at: '',
    }),
    [selectedSchedule?.id, unitNumber, propertyName, workType, targetTime, date, area, prefecture, timeLimit],
  );
  const isConsignName = (name: string) => isAlsokName(name) || consignNames.includes(tidyConsignName(name));
  const pickStaffName = (raw: string) => {
    const member = findStaffByName(staff, raw);
    const name = member ? raw : tidyConsignName(raw);
    // 委託先を選んだら区分を「委託」に。委託先から名簿の人に替えたら「FTS」に戻す（コース番号のある人は、番号に合わせて決まる）
    if (!member && isConsignName(name)) setDivision('委託');
    else if (member && !findStaffByName(staff, staffName) && isConsignName(staffName)) setDivision('FTS');
    setStaffName(name);
    setVendorHint('');
    // コース番号は画面に出さない内部の値。担当者マスタの番号に合わせ、無い人・未設定なら空にする
    // （空のまま保存すると、保存時に自動で番号が振られる）
    setCourse(member?.default_course || '');
  };

  if (!isOpen) return null;

  const cancelReasonMissing = status === 'cancelled' && selectedSchedule?.status !== 'cancelled' && !notes.trim();

  const detailsSummary = detailsSummaryText({ box, type, area, prefecture, division, transport });

  /** 保存したあと、続けて次の予定を入れる形にする。日付・対応者・同行者・区分・種別・状態・移動手段は残し、物件ごとの項目だけ空にする */
  const resetForNextEntry = () => {
    setRequestNumber('');
    setRequestNumberHint('');
    setUnitNumber('');
    setPropertyName('');
    setPropertyAddress('');
    setBox('');
    setType('');
    setArea('');
    setPrefecture('');
    setDescription('');
    setNotes('');
    setTargetTime('');
    setTimeLimit('');
    setDisorderType('');
    setLevel('');
    setLevel3('');
    setPropertySuggestions([]);
    setShowSuggestions(false);
    setSuggestFor(null);
    setSavedInRow(n => n + 1);
    setTimeout(() => firstFieldRef.current?.focus(), 0);
  };

  const handleSubmit = async (e: React.FormEvent, andNext = false) => {
    e.preventDefault();
    if (readOnly) return;
    if (isEffectiveLocked) {
      alert(`現在、${lockedBy?.userName} さんがこの予定を編集中です。同時編集による競合を防ぐため保存できません。`);
      return;
    }
    if (!propertyName.trim() || !date) {
      alert('物件名と対応日は必須です。');
      return;
    }
    if (!isDurationComplete(timeLimit)) {
      alert('TIME は数と単位（m・h・d）の両方を選んでください。');
      return;
    }
    // キャンセルにするときは備考に事由を必須にする（もとからキャンセルの予定を直すときは問わない・2026-12-17 上田さん）
    if (cancelReasonMissing) {
      alert('キャンセルにするときは、備考にキャンセルの事由を入れてください。');
      return;
    }

    const isEdit = !!(selectedSchedule && selectedSchedule.id && !String(selectedSchedule.id).startsWith('temp-'));

    setIsSubmitting(true);
    try {
      // 入力された staffName に合致する既存スタッフを特定
      const matchedStaff = findStaffByName(staff, staffName);

      const isCancelled = status === 'cancelled';
      const payload: Partial<Schedule> = {
        status,
        division: isCancelled ? '未定' : (division.trim() || null),
        type: type.trim() || null,
        box: box.trim() || null,
        unit_number: unitNumber.trim() || null,
        property_name: propertyName.trim(),
        work_type: workType.trim() || null,
        description: description.trim() || null,
        // 時間に入らない文字は備考の頭へ移す（utils/targetTimeSplit.ts）
        target_time: splitTargetTime(targetTime).time || null,
        date,
        staff_id: isCancelled ? null : (matchedStaff ? matchedStaff.id : null),
        staff_name: isCancelled ? '' : (matchedStaff ? matchedStaff.name : (staffName.trim() || undefined)),
        area: area.trim() || null,
        prefecture: prefecture.trim() || null,
        transport: transport.trim() || null,
        co_worker: coWorker.trim() || null,
        request_number: requestNumber.trim() || null,
        time_limit: toHalfWidth(timeLimit.trim()) || null,
        course: isCancelled ? '' : (course.trim() || null),
        result: result.trim() || null,
        notes: (() => {
          let finalNotes = prependTimeRest(splitTargetTime(targetTime).rest, notes.trim());
          if (!isSyncCoWorker) {
            finalNotes = finalNotes ? `${finalNotes}\n\n[__no_sync__]` : '[__no_sync__]';
          }
          return finalNotes || null;
        })(),
        disorder_type: disorderType.trim() || null,
        // level は障害区分から自動で出す（定義表にない古い区分のときだけ、入っていた値を残す）
        level: (disorderType.trim() ? (levelOfDisorder(disorderType) ?? level.trim()) : '') || null,
        level_3: level3.trim() || null,
        is_transferred: isEdit && selectedSchedule ? (selectedSchedule.is_transferred ?? 0) : (defaultTransferred ?? 0)
      };

      if (isEdit && selectedSchedule) {
        payload.id = selectedSchedule.id;
        // 現地が押した開始・完了を、開いた時点の古い値で戻さないよう、結果は送らない（結果の変更は報告モーダルから）
        delete payload.result;
      }

      await onSave(payload);
      if (andNext && !isEdit) resetForNextEntry();
      else onClose();
    } catch (err) {
      console.error('Failed to save schedule:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = async () => {
    if (!selectedSchedule || isEffectiveLocked) return;
    if (window.confirm('この予定を削除してもよろしいですか？')) {
      setIsSubmitting(true);
      try {
        await onDelete(selectedSchedule.id as number);
        onClose();
      } catch (err) {
        console.error('Failed to delete schedule:', err);
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const isEditMode = !!(selectedSchedule && selectedSchedule.id && !String(selectedSchedule.id).startsWith('temp-'));

  return (
    <div className="schedule-sidebar-overlay" onClick={onClose}>
      <div className="schedule-sidebar-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEditMode ? '予定の編集' : '新規予定の追加'}
          </h3>
          <button className="modal-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          onKeyDown={(e) => {
            // Ctrl+Enter（Mac は ⌘+Enter）で保存。Shift も押すと「保存して次を追加」
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !readOnly && !isInputDisabled) {
              e.preventDefault();
              void handleSubmit(e, e.shiftKey && !isEditMode);
            }
          }}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', height: 'calc(100vh - 110px)', overflow: 'hidden' }}
        >
          <div style={{ flex: 1, overflowY: 'auto', paddingRight: '8px', marginBottom: '1rem' }}>
          {/* 同時編集ロック警告バナー */}
          {isEffectiveLocked && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: 'rgba(239, 68, 68, 0.08)',
              borderLeft: '4px solid var(--danger, #ef4444)',
              borderTop: '1px solid rgba(239, 68, 68, 0.2)',
              borderRight: '1px solid rgba(239, 68, 68, 0.2)',
              borderBottom: '1px solid rgba(239, 68, 68, 0.2)',
              padding: '10px 14px',
              borderRadius: '6px',
              marginBottom: '1.25rem',
              color: '#b91c1c',
              fontSize: '0.84rem',
              lineHeight: '1.4'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Lock size={18} style={{ color: 'var(--danger, #ef4444)', flexShrink: 0 }} />
                <div>
                  現在、<strong>{lockedBy?.userName}</strong> さんがこの予定を編集中です。<br />
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)' }}>
                    データ競合を防ぐため保存・変更はロックされています（閲覧専用モード）。
                  </span>
                </div>
              </div>
              {canManageSchedules(currentUserRole) && !readOnly && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    if (window.confirm(`${lockedBy?.userName} さんの編集ロックを強制解除しますか？\n（内容が重複保存される可能性があります）`)) {
                      setForceUnlocked(true);
                    }
                  }}
                  style={{
                    fontSize: '0.72rem',
                    padding: '4px 10px',
                    height: '28px',
                    whiteSpace: 'nowrap',
                    color: 'var(--danger, #ef4444)',
                    borderColor: 'rgba(239, 68, 68, 0.3)',
                    backgroundColor: '#ffffff'
                  }}
                >
                  強制ロック解除
                </button>
              )}
            </div>
          )}

          {/* 状態（フリー・仮予定・確定・キャンセル）。「通常 (フリー)」は括弧が枠に触れて窮屈だったので「フリー」だけにする（2026-12-22 上田さん「通常って要らなくない？」） */}
          <div className="status-toggle sm-status" style={{ opacity: (isEffectiveLocked || readOnly) ? 0.6 : 1, pointerEvents: (isEffectiveLocked || readOnly) ? 'none' : 'auto' }}>
            <div 
              className={`status-toggle-btn free ${status === 'free' ? 'active' : ''}`}
              onClick={() => !(isEffectiveLocked || readOnly) && setStatus('free')}
            >
              フリー
            </div>
            <div 
              className={`status-toggle-btn draft ${status === 'draft' ? 'active' : ''}`}
              onClick={() => !(isEffectiveLocked || readOnly) && setStatus('draft')}
            >
              仮予定
            </div>
            <div 
              className={`status-toggle-btn confirmed ${status === 'confirmed' ? 'active' : ''}`}
              onClick={() => !(isEffectiveLocked || readOnly) && setStatus('confirmed')}
            >
              確定予定
            </div>
            <div 
              className={`status-toggle-btn cancelled ${status === 'cancelled' ? 'active' : ''}`}
              onClick={() => !(isEffectiveLocked || readOnly) && setStatus('cancelled')}
            >
              キャンセル
            </div>
          </div>

          {/* よく使う項目（縦にスクロールしなくて済むよう、2 列にまとめる。BOX・タイプ・エリア・県別・区分・移動手段は下の「詳細」へ） */}
          <div className={`sm-grid ${isAutofillFlashing ? 'autofill-flash' : ''}`}>
            <div className="form-group sm-field">
              <label htmlFor="request_number">
                依頼番号 <span className="sm-label-note">11桁</span>
              </label>
              <input
                ref={firstFieldRef}
                type="text"
                id="request_number"
                className="form-control"
                value={requestNumber}
                onChange={(e) => { setRequestNumber(e.target.value); setRequestNumberHint(''); setVendorHint(''); }}
                onBlur={handleRequestNumberBlur}
                autoComplete="off"
                disabled={isInputDisabled}
              />
              {requestNumberHint && <div className="sm-hint">{requestNumberHint}</div>}
            </div>

            <div className="form-group sm-field" style={{ position: 'relative' }}>
              <label htmlFor="unit_number">号機</label>
              <input
                type="text"
                id="unit_number"
                className="form-control"
                value={unitNumber}
                onChange={(e) => handleUnitNumberChange(e.target.value)}
                onFocus={() => {
                  if (propertySuggestions.length > 0) setShowSuggestions(true);
                }}
                onBlur={handleUnitNumberBlur}
                autoComplete="off"
                disabled={isInputDisabled}
              />
              {showSuggestions && (
                <ul className="property-suggestions-list">
                  {propertySuggestions.map((prop) => (
                    <li
                      key={prop.id}
                      className="suggestion-item"
                      onClick={() => { if (!isInputDisabled) handleSelectProperty(prop); }}
                      onMouseDown={(e) => e.preventDefault()}
                    >
                      <div className="suggestion-name">
                        号機: {prop.unit_number} - {prop.property_name}
                      </div>
                      <div className="suggestion-sub">
                        住所: {prop.address} | 型式: {prop.model_type}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="form-group sm-field sm-span2">
              <label htmlFor="property_name">物件名 *</label>
              <input
                type="text"
                id="property_name"
                className="form-control"
                value={propertyName}
                onChange={(e) => setPropertyName(e.target.value)}
                placeholder="号機・依頼番号を入れると自動で入ります"
                disabled={isInputDisabled}
                required
              />
            </div>

            {/* 日付の下は「時間」の欄（迄・定型の札で縦に長い）の横で空くので、TIME をそこに置く */}
            <div className="sm-stack">
              <div className="form-group sm-field">
                <label htmlFor="date">対応予定日 *</label>
                <DatePicker id="date" value={date} onChange={setDate} disabled={isInputDisabled} noClear aria-label="対応予定日" />
              </div>
              <div className="form-group sm-field">
                <label htmlFor="time_limit">TIME（作業時間）</label>
                <DurationRoll value={timeLimit} onChange={setTimeLimit} disabled={isInputDisabled} />
              </div>
            </div>
            <div className="form-group sm-field">
              <label htmlFor="target_time">時間（指定時間）</label>
              <TargetTimeRoll value={targetTime} onChange={setTargetTime} disabled={isInputDisabled} />
            </div>

            <div className="form-group sm-field">
              <div className="sm-label-row is-tall">
                <label htmlFor="staff-input">対応者</label>
                {canSuggest && (
                  <button
                    type="button"
                    className="as-toggle"
                    aria-label="入れられそうな人"
                    aria-expanded={suggestOpen && suggestHasPlace}
                    disabled={isInputDisabled || !suggestHasPlace}
                    title={suggestHasPlace ? '近くを回っていて、この予定を入れられそうな人を出す' : '号機かエリアを入れると、入れられそうな人を出せます'}
                    onClick={() => setSuggestFor(suggestOpen ? null : suggestKey)}
                  >
                    <UserSearch size={12} aria-hidden />
                    <span className="as-toggle-full">入れられそうな人</span>
                    <span className="as-toggle-short">候補</span>
                  </button>
                )}
              </div>
              <PeoplePicker
                id="staff-input"
                staff={staff}
                value={staffName}
                placeholder="名前を打って選ぶ（空＝フリー）"
                aria-label="対応者"
                consignNames={consignNames}
                disabled={isInputDisabled}
                onChange={(val) => pickStaffName(String(val))}
              />
              {vendorHint && <div className="sm-hint">{vendorHint}</div>}
            </div>
            <div className="form-group sm-field">
              <div className="sm-label-row is-tall">
                <label htmlFor="work_type">種別</label>
              </div>
              <Select
                id="work_type"
                className="form-control"
                value={isCustomWorkType ? '__custom__' : (fieldWorkTypeList.includes(workType) ? workType : (workType ? '__custom__' : ''))}
                onChange={(val) => {
                  if (val === '__custom__') {
                    setIsCustomWorkType(true);
                    setWorkType('');
                  } else {
                    setIsCustomWorkType(false);
                    setWorkType(val);
                  }
                }}
                disabled={isInputDisabled}
                options={[
                  { value: '', label: '-- 種別を選択 --' },
                  ...fieldWorkTypeList.map(name => ({ value: name, label: name })),
                  { value: '__custom__', label: 'その他（自由入力）' },
                ]}
              />
              {isCustomWorkType && (
                <input
                  type="text"
                  className="form-control"
                  style={{ marginTop: '6px' }}
                  placeholder="任意の種別名を入力"
                  value={workType}
                  onChange={(e) => setWorkType(e.target.value)}
                  autoFocus
                  disabled={isInputDisabled}
                />
              )}
            </div>

            {canSuggest && suggestOpen && suggestHasPlace && (
              <div className="sm-span2">
                <AssignSuggest
                  staff={staff}
                  schedules={schedules}
                  target={suggestTarget}
                  address={propertyAddress}
                  branch={branch}
                  feEvents={feEvents}
                  selectedName={staffName}
                  onPick={(m) => pickStaffName(m.name)}
                />
              </div>
            )}

            <div className="sm-span2 sm-disorder">
              <div className="form-group sm-field" style={{ minWidth: 0 }}>
                <label htmlFor="disorder_type">障害区分</label>
                <Select
                  id="disorder_type"
                  className="form-control"
                  value={disorderType}
                  placeholder="-- 未設定 --"
                  maxPanelHeight={320}
                  onChange={(val) => {
                    setDisorderType(val);
                    // level は区分から自動で出す（区分を外したら level も空にする）
                    setLevel(levelOfDisorder(val) ?? '');
                  }}
                  disabled={isInputDisabled}
                  options={[
                    { value: '', label: '-- 未設定 --', selectedLabel: '未設定' },
                    ...DISORDER_CATEGORIES.map((c) => ({
                      value: c.name,
                      label: c.name,
                      icon: <span style={levelTagStyle}>{c.level}</span>,
                    })),
                    // 定義表にない古い区分は、消さずに選べるよう残す
                    ...(disorderType && !findDisorderCategory(disorderType)
                      ? [{ value: disorderType, label: `${disorderType}（定義表にない区分）` }]
                      : []),
                  ]}
                />
              </div>
              <div className="form-group sm-field">
                <label htmlFor="level">level</label>
                <input
                  type="text"
                  id="level"
                  className="form-control"
                  value={level}
                  placeholder="自動"
                  readOnly
                  tabIndex={-1}
                  title={level3 ? 'level 2 が入っているので、level 2 を正とします' : '障害区分から自動で出します'}
                  style={{
                    cursor: 'default',
                    textAlign: 'center',
                    background: 'transparent',
                    textDecoration: level3 && level ? 'line-through' : undefined,
                    opacity: level3 && level ? 0.55 : 1,
                  }}
                  disabled={isInputDisabled}
                />
              </div>
              <div className="form-group sm-field">
                <label htmlFor="level3">level 2</label>
                <Select
                  id="level3"
                  className="form-control"
                  value={level3}
                  placeholder="-- なし --"
                  title="内容によって level を変えたいときに入れます。入っていれば、こちらを正とします"
                  onChange={(val) => setLevel3(val)}
                  disabled={isInputDisabled}
                  options={[
                    { value: '', label: '-- なし --', selectedLabel: 'なし' },
                    ...LEVELS.map((lv) => ({ value: lv, label: lv })),
                    // A〜E 以外の古い値は、消さずに選べるよう残す
                    ...(level3 && !(LEVELS as string[]).includes(level3) ? [{ value: level3, label: level3 }] : []),
                  ]}
                />
              </div>
            </div>

            <div className="form-group sm-field sm-span2">
              <div className="sm-label-row">
                <label htmlFor="co_worker">同行者</label>
                <label className="sm-check" title="同行者の予定表にも、同じ予定を自動で入れる">
                  <input
                    type="checkbox"
                    id="sync_co_worker"
                    checked={isSyncCoWorker}
                    onChange={(e) => setIsSyncCoWorker(e.target.checked)}
                    disabled={isInputDisabled}
                  />
                  相手の予定表にも入れる
                </label>
              </div>
              <PeoplePicker
                id="co_worker"
                multiple
                staff={staff}
                value={splitCoWorkers(coWorker, staff)}
                exclude={staffName ? [staffName] : []}
                placeholder="名前を打って追加（何人でも）"
                aria-label="同行者"
                disabled={isInputDisabled}
                onChange={(val) => setCoWorker((val as string[]).join(', '))}
              />
            </div>

            <div className="form-group sm-field sm-span2">
              <label htmlFor="description">作業内容</label>
              <textarea
                id="description"
                className="form-control"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isInputDisabled}
              ></textarea>
            </div>

            <div className="form-group sm-field sm-span2">
              <label htmlFor="notes">
                備考
                {status === 'cancelled' && selectedSchedule?.status !== 'cancelled' && (
                  <span className="notes-required">キャンセルの事由は必須</span>
                )}
              </label>
              <input
                type="text"
                id="notes"
                className={`form-control${cancelReasonMissing ? ' is-missing' : ''}`}
                placeholder={status === 'cancelled' ? 'キャンセルの事由（例：お客様の都合で日程変更）' : undefined}
                aria-required={status === 'cancelled' && selectedSchedule?.status !== 'cancelled' ? true : undefined}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={isInputDisabled}
              />
            </div>
          </div>

          {/* 詳細（号機から自動で入る・たまにしか使わない項目）。閉じていても中身は 1 行で見える。TIME・障害区分は上に出す（2026-12-18 上田さん） */}
          <div className={`sm-details${detailsOpen ? ' is-open' : ''}`}>
            <button
              type="button"
              className="sm-details-toggle"
              aria-expanded={detailsOpen}
              onClick={() => toggleDetails()}
              title={detailsOpen ? '詳細を畳む' : '詳細を開く（BOX・タイプ・エリア・県別・区分・移動手段）'}
            >
              <ChevronRight size={16} className="sm-details-chevron" />
              <span className="sm-details-title">詳細</span>
              {!detailsOpen && <span className="sm-details-summary">{detailsSummary || 'BOX・タイプ・エリア・県別・区分・移動手段'}</span>}
            </button>
            {detailsOpen && (
              <div className="sm-details-body">
                <div className="sm-row4">
                  <div className="form-group sm-field">
                    <label htmlFor="box">BOX数</label>
                    <input type="text" id="box" className="form-control" value={box} onChange={(e) => setBox(e.target.value)} disabled={isInputDisabled} />
                  </div>
                  <div className="form-group sm-field">
                    <label htmlFor="type">タイプ</label>
                    <input type="text" id="type" className="form-control" value={type} onChange={(e) => setType(e.target.value)} disabled={isInputDisabled} />
                  </div>
                  <div className="form-group sm-field">
                    <label htmlFor="area">エリア</label>
                    <input type="text" id="area" className="form-control" value={area} onChange={(e) => setArea(e.target.value)} disabled={isInputDisabled} />
                  </div>
                  <div className="form-group sm-field">
                    <label htmlFor="prefecture">県別</label>
                    <input type="text" id="prefecture" className="form-control" value={prefecture} onChange={(e) => setPrefecture(e.target.value)} disabled={isInputDisabled} />
                  </div>
                </div>

                <div className="sm-row2">
                  <div className="form-group sm-field">
                    <label htmlFor="division">区分</label>
                    <Select
                      id="division"
                      className="form-control"
                      value={division}
                      placeholder={division}
                      onChange={setDivision}
                      disabled={isInputDisabled}
                      options={[
                        { value: 'FTS', label: 'FTS' },
                        { value: '委託', label: '委託' },
                        { value: '未定', label: '未定' },
                      ]}
                    />
                  </div>
                  <div className="form-group sm-field">
                    <label htmlFor="transport">移動手段</label>
                    <input type="text" id="transport" className="form-control" value={transport} onChange={(e) => setTransport(e.target.value)} disabled={isInputDisabled} />
                  </div>
                </div>

                {isEditMode && (selectedSchedule?.created_by || selectedSchedule?.updated_by) && (
                  <div className="sm-audit">
                    {selectedSchedule.created_by && (
                      <div>
                        <span style={{ fontWeight: 700 }}>登録者:</span> {selectedSchedule.created_by}
                        {selectedSchedule.created_at && ` (${new Date(selectedSchedule.created_at).toLocaleString('ja-JP')})`}
                      </div>
                    )}
                    {selectedSchedule.updated_by && (
                      <div>
                        <span style={{ fontWeight: 700 }}>最終更新者:</span> {selectedSchedule.updated_by}
                        {selectedSchedule.updated_at && ` (${new Date(selectedSchedule.updated_at).toLocaleString('ja-JP')})`}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-glass)', paddingTop: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', minWidth: 0 }}>
              {isEditMode && !readOnly ? (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleDeleteClick}
                  disabled={isInputDisabled}
                >
                  この予定を削除
                </button>
              ) : (
                <div></div>
              )}

              {targetStaffEmail && !readOnly && (
                <button
                  type="button"
                  className="btn"
                  onClick={handleSendEmailNotification}
                  disabled={isSubmitting}
                  title={`担当者へメール連絡（${targetStaffEmail} 宛て）`}
                  aria-label="担当者へメール連絡"
                  style={{
                    backgroundColor: 'transparent',
                    color: 'var(--primary, #3b82f6)',
                    border: '1px solid color-mix(in srgb, var(--primary) 35%, transparent)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '36px',
                    height: '36px',
                    padding: 0,
                    borderRadius: '8px'
                  }}
                >
                  <Mail size={16} />
                </button>
              )}
              {savedInRow > 0 && !isEditMode && (
                <span className="sm-saved-note" role="status">{savedInRow} 件 保存しました</span>
              )}
            </div>
            
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={isSubmitting}
              >
                {readOnly ? '閉じる' : 'キャンセル'}
              </button>
              {!readOnly && !isEditMode && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={isInputDisabled}
                  onClick={(e) => void handleSubmit(e, true)}
                  title="保存して、同じ日・同じ対応者のまま次の予定を入れる（Ctrl+Shift+Enter）"
                >
                  保存して次を追加
                </button>
              )}
              {!readOnly && (
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isInputDisabled}
                  title={isEffectiveLocked ? `${lockedBy?.userName} さんが編集中です` : '保存して閉じる（Ctrl+Enter）'}
                >
                  {isEffectiveLocked ? `🔒 編集中 (${lockedBy?.userName})` : (isSubmitting ? '保存中...' : '予定を保存')}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
