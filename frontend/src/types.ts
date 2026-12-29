// アクセス権限の3段階: staff=現地対応者(閲覧+自分の予定の結果報告) / manager=予定管理者(配車・予定編集) / developer=開発者(全機能)
// viewer（閲覧者）: 予定管理者の画面を見るだけ（直せない）。2026-12-18 大阪の事務の人向け
export type UserRole = 'staff' | 'manager' | 'developer' | 'viewer';

// 拠点区分: tokyo=東京(東日本) / osaka=大阪(西日本)
export type Branch = 'tokyo' | 'osaka';

export const BRANCH_NAMES: Record<Branch, string> = {
  tokyo: '東京 (東日本)',
  osaka: '大阪 (西日本)'
};

// 名簿などで使う 1 文字の表記
export const BRANCH_SHORT: Record<Branch, string> = {
  tokyo: '東',
  osaka: '西'
};

// エンジ名簿（Employee Master の profiles）で現地対応者がいる部署。東西は部署で分かれている
export const ENG_DEPARTMENTS = ['エンジニアリング事業部', 'エンジニアリング事業部（大阪）'] as const;

// 西日本の拠点とみなす地名（エンジ名簿の部署名に入っていれば西）
export const WEST_DEPARTMENT_KEYWORDS = ['大阪', '福岡', '広島'] as const;

/**
 * 既定の拠点を西（大阪）にする人のメール。
 * - エンジ名簿の部署で拠点が決まらない人（例: 池尻直美さんは管理センター部）は、ここにあれば西にする
 * - ログインしたとき、まだ東京・大阪を選んだことがなければ大阪の画面で開く（App.tsx）
 */
export const OSAKA_DEFAULT_EMAILS = ['h_kurokawa@fts.co.jp', 'n_ikejiri@fts.co.jp', 'o_info@fts.co.jp'] as const;

export const isOsakaDefaultEmail = (email: string | null | undefined): boolean =>
  (OSAKA_DEFAULT_EMAILS as readonly string[]).includes((email || '').toLowerCase().trim());

// エンジ名簿の部署から拠点を決める。
// 部署名に西日本の地名（大阪・福岡・広島）が入っていれば西、それ以外のエンジニアリング事業部は東、他の部署は判定しない
export const branchFromDepartment = (department: string | null | undefined): Branch | undefined => {
  const dep = (department || '').trim();
  if (!dep) return undefined;
  if (WEST_DEPARTMENT_KEYWORDS.some(k => dep.includes(k))) return 'osaka';
  if (dep.startsWith('エンジニアリング事業部')) return 'tokyo';
  return undefined;
};

// DB の role 文字列を UserRole に正規化（旧値 admin/user もマッピング）
export const normalizeRole = (role: string | null | undefined): UserRole => {
  const r = (role || '').trim().toLowerCase();
  if (r === 'developer' || r === 'admin') return 'developer';
  if (r === 'manager') return 'manager';
  if (r === 'viewer') return 'viewer';
  return 'staff';
};

// 予定の追加・編集・配車操作が可能か（予定管理者以上）。閲覧者は直せない
export const canManageSchedules = (role?: UserRole | null): boolean =>
  role === 'developer' || role === 'manager';

// 予定管理者の画面（月間予定・日別の表とカード・動態マップ・集計）を見られるか。閲覧者も見られる
export const canViewSchedules = (role?: UserRole | null): boolean =>
  canManageSchedules(role) || role === 'viewer';

export const roleLabel = (role?: UserRole | null): string =>
  role === 'developer' ? '開発者' : role === 'manager' ? '予定管理者' : role === 'viewer' ? '閲覧者' : '一般作業者';

export interface Staff {
  id: number;
  name: string;
  email?: string;
  default_course?: string;
  is_active?: number;
  role?: string;
  avatar_url?: string; // Microsoftアカウント等から流用するプロフィール画像URL
  employee_code?: string; // 社員番号
  branch?: Branch; // 所属拠点 (tokyo / osaka)
  system_managed?: boolean; // スモール対象メンバー（予定をシステムで入力し、シートから取り込まない）
  // 以下はエンジ名簿（Employee Master の profiles）から読み込んだ時だけ入る。DB の staff には無い（人の情報カードで使う）
  full_name?: string; // 名簿の氏名
  department?: string; // 部署
  section?: string; // 課
  telephone?: string; // 電話番号
}

export type ScheduleStatus = 'free' | 'draft' | 'confirmed' | 'cancelled';

export interface Schedule {
  id: number | string;
  status: ScheduleStatus; // 'free' (通常) | 'draft' (仮予定) | 'confirmed' (確定予定) | 'cancelled' (キャンセル)
  division: string | null; // 区分 (FTSなど)
  type: string | null; // タイプ (WD-D, WD-O C, KU, PU等)
  box: string | null; // BOX
  unit_number: string | null; // 号機
  property_name: string; // 物件名
  work_type: string | null; // 種別 (定期, 保守, 工事, 障害対応など)
  description: string | null; // 作業内容
  target_time: string | null; // 指定時間 (必ず, 10:00, PM, AMなど)
  date: string; // 予定日 (YYYY-MM-DD)
  staff_id: number | null; // 対応者ID
  area: string | null; // エリア
  prefecture: string | null; // 県別
  transport: string | null; // 移動手段
  co_worker: string | null; // 同行者
  request_number: string | null; // 依頼番号 (旧他部署等)
  time_limit: string | null; // TIME
  course: string | null; // コース
  result: string | null; // 結果 (完了, 空欄など)
  started_at?: string | null; // 開始時刻 (HH:MM)
  completed_at?: string | null; // 完了時刻 (HH:MM)
  notes: string | null; // 備考
  report_notes?: string | null; // 対応報告メモ
  admin_checked_by?: string | null; // 管理者確認をした人（sql/admin_check.sql）
  admin_checked_at?: string | null; // 管理者確認をした時刻（timestamptz）
  send_back_by?: string | null; // 差し戻した人（sql/send_back.sql）
  send_back_at?: string | null; // 差し戻した時刻（timestamptz）
  send_back_comment?: string | null; // 差し戻しのコメント（対応者の画面に出る）
  send_back_fixed_at?: string | null; // 対応者が「直しました」を押した時刻（timestamptz）
  send_back_reply?: string | null; // 「直しました」のひとこと
  disorder_type: string | null; // 障害区分
  is_transferred?: number; // 行動予定表へ移行済みフラグ
  level: string | null; // レベル
  level_3: string | null; // レベル3
  sort_order?: number;
  created_by?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
  branch?: Branch; // 所属拠点 (tokyo / osaka)
  staff_name?: string;
  staff_email?: string;
  staff_course?: string;
  staff_color?: string;
  source?: 'lrt'; // 外部から読み込んだ予定（LRT）。DBには保存しない読み取り専用
  lrt_url?: string; // LRT の案件ページ
  lrt_detail?: LrtScheduleDetail; // LRT の詳細画面に出す中身
}

/** LRT の予定の詳細（予定表の列に入らないもの） */
export interface LrtScheduleDetail {
  projectId: string; // LRT の案件 ID（並び順の保存に使う）
  email: string; // LRT 側のメール（小文字。並び順の保存に使う）
  role: 'assignee' | 'companion'; // 担当 / 同行
  address: string | null;
  prefecture?: string | null; // LRT から来た都道府県名のまま（予定の prefecture は関東だと「23」などの県別になるので、詳細の住所にはこちらを使う）
  tasks: { label: string; status: 'pending' | 'scheduling' | 'confirmed' | 'done' }[];
  coWorkers: string[];
}

// LRT（工事進行管理）から読み込んだ読み取り専用の予定か
export const isLrtSchedule = (s: Partial<Schedule> | null | undefined): boolean =>
  !!s && (s.source === 'lrt' || (typeof s.id === 'string' && s.id.startsWith('lrt:')));

export interface AuditLog {
  id: number;
  schedule_id: number | null;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  changed_by: string;
  property_name: string | null;
  details: string;
  timestamp: string;
}

export interface WorkType {
  id: number;
  name: string;
  is_internal: number;
  sort_order?: number;
}

declare module 'xlsx-js-style';

/**
 * 既知の苗字（空白の無い本名から姓を切り出すため）。長い姓から先に合わせる（「原口幸士」を「原」で切らない。2026-12-21 上田さん「原口なのに、原で出てる」）。
 * 名前を縮める getShortName と、名簿の名前に空白を入れる splitKnownSurname（マスタ管理）で同じ一覧を使う。
 */
export const KNOWN_SURNAMES: readonly string[] = [
  '平本', '築地', '藤井', '神崎', '原', '原口', '土橋', '藤田', '佐藤', '吉沼', '小山',
  '高橋', '畦崎', '松下', '淺沼', '山内', '中川', '阿部', '藤崎', '本間', '丸山',
  '清水', '塙', '伊比', '石山', '平井', '豊見本', '富本', '池宮', '高倉',
  // スペース未挿入スタッフの苗字
  '高田', '村木', '熊切', '杉山', '芳野', '下田', '上田', '黒川', '川上',
  '武田', '土屋', '宮本', '金谷', '岡崎',
  // 名簿から選んだ人の苗字（マスタ管理）
  '万野', '突丁', '秋山', '大川', '諸川', '石﨑', '石崎', '岡﨑',
  // 名簿で空白が無く、苗字を切り出せず名前を丸ごと出していた人（2026-12-21 上田さん「川上さんがなぜ川上だけ？他フルネームなのに」）
  '中田', '佐々部', '坂田', '安藤', '宮地', '平田', '有本', '森', '池尻', '渡部',
  '片山', '米田', '谷口', '農山', '金田', '関口',
];
const SURNAMES_LONGEST_FIRST = [...KNOWN_SURNAMES].sort((a, b) => b.length - a.length);

/** 名前の先頭に合う既知の苗字（長いほうが先）。無ければ空 */
export const matchKnownSurname = (name: string): string =>
  SURNAMES_LONGEST_FIRST.find(s => name.startsWith(s)) || '';

/** 空白の無い名前に、既知の苗字のあとで空白を入れる（「原口幸士」→「原口 幸士」）。空白入り・苗字だけ・知らない苗字はそのまま */
export const splitKnownSurname = (rawName: string): string => {
  const name = (rawName || '').trim();
  if (/[\s\u3000]/.test(name)) return name;
  const surname = matchKnownSurname(name);
  if (!surname || surname === name) return name;
  return `${surname} ${name.slice(surname.length)}`;
};

export const getShortName = (name: string | null | undefined): string => {
  if (!name) return '';
  const trimmed = name.trim();
  if (
    trimmed.includes('ナルマンダフ') ||
    trimmed.includes('フスレンバヤル') ||
    trimmed.includes('フーギー')
  ) {
    return 'フーギー';
  }
  // 佐藤が 2 人いる（東京の佐藤 健文・大阪の佐藤 正治）。大阪の佐藤さんは苗字だけにせず「佐藤正治」と出す（2026-12-15 上田さん）
  if (trimmed.replace(/[\s　]+/g, '') === '佐藤正治') {
    return '佐藤正治';
  }

  // FE, SF, FR などのプレフィックス付き（委託・外部パートナー）の処理
  // 例: "FE武田" -> "武田", "FR土屋" -> "土屋", "FR 金谷" -> "金谷"
  const prefixMatch = trimmed.match(/^(?:FE|SF|FR|FTS)[\s　]*([^\s　]+)/i);
  const targetName = prefixMatch ? prefixMatch[1] : trimmed;

  // 既知の苗字リストから前方一致で切り出す（スペースがない本名にも対応。長い姓から先）
  const matchedSurname = matchKnownSurname(targetName);
  if (matchedSurname) {
    return matchedSurname;
  }

  // 全角スペースまたは半角スペースでスプリット
  const parts = targetName.split(/[\s　]+/);
  return parts[0] || targetName;
};

/**
 * 表の対応者に出す姓名。名字と名前の間は半角の空白 1 つ（空白の無い名前は既知の苗字で切る。「原口幸士」→「原口 幸士」）。
 * 委託の呼び名（FE・FR などの付いた名前）・フーギーさんなど、姓名で出せない名前は getShortName と同じ
 * （2026-12-22 上田さん「大阪のほうが名前出ていない（名字だけ）」→「全員姓名で出す」）
 */
export const getFullName = (name: string | null | undefined): string => {
  if (!name) return '';
  const trimmed = name.trim();
  const short = getShortName(trimmed);
  if (/^(?:FE|SF|FR|FTS)[\s\u3000]*/i.test(trimmed) || short === 'フーギー') return short;
  const full = splitKnownSurname(trimmed).replace(/[\s\u3000]+/g, ' ');
  return full || short;
};

export const toHalfWidth = (str: string | null | undefined): string => {
  if (!str) return '';
  return String(str)
    .replace(/[Ａ-Ｚａ-ｚ０-９：]/g, (s) => {
      return String.fromCharCode(s.charCodeAt(0) - 0xFEE0);
    })
    .replace(/　/g, ' ')
    .replace(/[〜～]/g, '~')
    .replace(/[―−]/g, '-')
    .trim();
};

/**
 * 時間（target_time）の表記を自動統一・正規化する関数
 * 正とする表記:
 *   - 'AM'
 *   - 'PM'
 *   - '必ず'
 *   - 'HH:MM' (例: '13:00', '9:30')
 *   - 'HH:MM迄' (例: '13:00迄', '17:00迄')
 * 未知の自由文字列（'終日', '指定なし'など）は半角化の上で保持。
 */
export const normalizeTargetTime = (val: string | null | undefined): string => {
  if (!val) return '';
  const raw = toHalfWidth(val).trim();
  if (!raw) return '';

  const lower = raw.toLowerCase();

  // 1. AM 判定
  if (
    /^(am|a\.m\.|午前|午前中|ごぜん|朝)$/i.test(raw) ||
    lower === 'am' ||
    raw === '午前' ||
    raw === '午前中'
  ) {
    return 'AM';
  }

  // 2. PM 判定
  if (
    /^(pm|p\.m\.|午後|午後中|ごご|夕方|昼から)$/i.test(raw) ||
    lower === 'pm' ||
    raw === '午後' ||
    raw === '午後中'
  ) {
    return 'PM';
  }

  // 3. 必ず 判定
  if (/^(必ず|かならず|カナルズ|ｶﾅﾗｽﾞ|必|絶対|必着|今日中|当日中)$/i.test(raw)) {
    return '必ず';
  }

  // 4. 時刻 + 期限（〜迄）判定
  let isUntil = false;
  let s = raw;

  if (/^[~-]/.test(s)) {
    isUntil = true;
    s = s.replace(/^[~-]+/, '').trim();
  }
  if (/(迄|まで|マデ|ﾏﾃﾞ|前迄|前|着|リミット)$/i.test(s)) {
    isUntil = true;
    s = s.replace(/(迄|まで|マデ|ﾏﾃﾞ|前迄|前|着|リミット)$/i, '').trim();
  }

  // 4-1. 「13時半」等のパターン
  const matchHalf = s.match(/^(\d{1,2})時半$/);
  if (matchHalf) {
    const h = parseInt(matchHalf[1], 10);
    if (h >= 0 && h <= 23) {
      const timeStr = `${h}:30`;
      return isUntil ? `${timeStr}迄` : timeStr;
    }
  }

  // 4-2. 「13時」または「13時15分」等のパターン
  const matchJp = s.match(/^(\d{1,2})時(?:(\d{1,2})分?)?$/);
  if (matchJp) {
    const h = parseInt(matchJp[1], 10);
    const m = matchJp[2] ? parseInt(matchJp[2], 10) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      const mStr = String(m).padStart(2, '0');
      const timeStr = `${h}:${mStr}`;
      return isUntil ? `${timeStr}迄` : timeStr;
    }
  }

  // 4-3. コロン区切り "13:00" または "9:30"
  const matchColon = s.match(/^(\d{1,2}):(\d{1,2})$/);
  if (matchColon) {
    const h = parseInt(matchColon[1], 10);
    const m = parseInt(matchColon[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      const mStr = String(m).padStart(2, '0');
      const timeStr = `${h}:${mStr}`;
      return isUntil ? `${timeStr}迄` : timeStr;
    }
  }

  // 4-4. 数字のみ 3〜4桁 (例: "1300" -> 13:00, "900" -> 9:00, "0930" -> 9:30)
  const matchDigits = s.match(/^(\d{3,4})$/);
  if (matchDigits) {
    const digits = matchDigits[1];
    let h = 0;
    let m = 0;
    if (digits.length === 3) {
      h = parseInt(digits.slice(0, 1), 10);
      m = parseInt(digits.slice(1), 10);
    } else {
      h = parseInt(digits.slice(0, 2), 10);
      m = parseInt(digits.slice(2), 10);
    }
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      const mStr = String(m).padStart(2, '0');
      const timeStr = `${h}:${mStr}`;
      return isUntil ? `${timeStr}迄` : timeStr;
    }
  }

  // 4-5. 数字のみ 1〜2桁 (例: "13迄" -> 13:00迄)
  if (isUntil) {
    const matchHourOnly = s.match(/^(\d{1,2})$/);
    if (matchHourOnly) {
      const h = parseInt(matchHourOnly[1], 10);
      if (h >= 0 && h <= 23) {
        return `${h}:00迄`;
      }
    }
  }

  return raw;
};

export const cleanMetadata = (val: any): string => {
  if (!val) return '';
  return String(val)
    .replace(/\s*\[__parent_id:\d+__\]/g, '')
    .replace(/\s*\[__no_sync__\]/g, '')
    .replace(/\s*\[__branch:\w+__\]/g, '')
    .trim();
};

// スケジュールの所属拠点判定（DBのbranchカラム または notes内の暗黙メタデータから安全に解決）
export const resolveScheduleBranch = (schedule: Schedule | null | undefined): Branch => {
  if (!schedule) return 'tokyo';
  if (schedule.branch === 'osaka') return 'osaka';
  if (schedule.branch === 'tokyo') return 'tokyo';
  if (schedule.notes && schedule.notes.includes('[__branch:osaka__]')) return 'osaka';
  return 'tokyo';
};

// スタッフの所属拠点判定
export const resolveStaffBranch = (member: Staff | null | undefined): Branch => {
  if (!member) return 'tokyo';
  if (member.branch === 'osaka') return 'osaka';
  if (member.branch === 'tokyo') return 'tokyo';
  if (isOsakaDefaultEmail(member.email)) return 'osaka';
  return 'tokyo';
};

// 同じ名前・苗字に複数の人が当たるときは、現役の現地対応者（is_active=1 かつ staff）→ 現役 → 名簿の順で選ぶ
// （例: 「原」が予定管理者の原 拓平ではなく、現地対応者の原 悠介に当たるように）
const preferFieldStaff = (cands: Staff[]): Staff | undefined =>
  cands.find(st => st.is_active === 1 && normalizeRole(st.role) === 'staff') ??
  cands.find(st => st.is_active === 1) ??
  cands[0];

export const findStaffByName = (staff: Staff[], name: string | null | undefined): Staff | undefined => {
  if (!name) return undefined;
  const cleanName = name.trim();
  if (!cleanName) return undefined;
  
  if (
    cleanName.includes('フーギー') ||
    cleanName.includes('ナルマンダフ') ||
    cleanName.includes('フスレンバヤル')
  ) {
    return staff.find(st => 
      st.name.includes('ナルマンダフ') || 
      st.name.includes('フスレンバヤル') || 
      st.name.includes('フーギー')
    );
  }
  
  // 1. 完全一致
  let matched = preferFieldStaff(staff.filter(st => st.name.trim() === cleanName));
  if (matched) return matched;

  // 2. スペース除去同士の完全一致（例: "高田 晴規" === "高田晴規"）
  const noSpaceTarget = cleanName.replace(/[\s　]+/g, '');
  matched = preferFieldStaff(staff.filter(st => st.name.replace(/[\s　]+/g, '') === noSpaceTarget));
  if (matched) return matched;
  
  // 3. getShortName 同士の一致（例: "高田" === "高田"）
  const targetShort = getShortName(cleanName);
  matched = preferFieldStaff(staff.filter(st => getShortName(st.name) === targetShort));
  if (matched) return matched;

  // 4. 前方一致（例: マスタが "高田晴規" で検索名が "高田"）
  if (cleanName.length >= 2) {
    matched = preferFieldStaff(staff.filter(st => {
      const stClean = st.name.replace(/^(?:FE|SF|FR|FTS)[\s　]*/i, '').trim();
      return stClean.startsWith(cleanName);
    }));
    if (matched) return matched;
  }

  // 5. 逆前方一致（例: マスタが "高田" で検索名が "高田晴規"）
  matched = preferFieldStaff(staff.filter(st => {
    const stShort = getShortName(st.name);
    return stShort.length >= 2 && cleanName.startsWith(stShort);
  }));
  if (matched) return matched;

  return undefined;
};

/**
 * 予定の対応者が名簿の誰か（担当の ID が無いときは名前で探す）。
 * 区分「委託」の行の対応者は委託先の人で、自社の FE と苗字が同じでも別人のことがある（例: 委託の「清水」と清水 孔達）。
 * そのため委託の行は、名簿の名前と完全に一致するとき（FR岡崎・FE武田 など）だけ結び付ける。
 */
export const findScheduleStaff = (staff: Staff[], s: Pick<Schedule, 'staff_id' | 'staff_name' | 'division'>): Staff | undefined => {
  const byId = s.staff_id != null ? staff.find(st => st.id === s.staff_id) : undefined;
  if (byId) return byId;
  if ((s.division || '').trim() !== '委託') return findStaffByName(staff, s.staff_name);
  const name = (s.staff_name || '').replace(/[\s　]+/g, '');
  return name ? staff.find(st => st.name.replace(/[\s　]+/g, '') === name) : undefined;
};

/**
 * 同行者文字列をスタッフ名単位に正しく分割するヘルパー
 * 「阿部 光男」などの姓名間にスペースがある場合でも、1人のスタッフとして認識して不当な分割を防ぐ
 */
export const splitCoWorkers = (coWorkersStr: string | null | undefined, staffList?: Staff[]): string[] => {
  if (!coWorkersStr) return [];
  const trimmed = coWorkersStr.trim();
  if (!trimmed) return [];

  // カンマ、読点、スラッシュ、改行、セミコロンでまず分割
  const primaryTokens = trimmed.split(/[,，、/\n;；]+/).map(s => s.trim()).filter(Boolean);

  const result: string[] = [];

  for (const token of primaryTokens) {
    if (!staffList || staffList.length === 0) {
      const subTokens = token.split(/[\s　]+/).filter(Boolean);
      result.push(...subTokens);
      continue;
    }

    // トークン全体が1人のスタッフとしてマッチするか判定（例: "阿部 光男"）
    if (findStaffByName(staffList, token)) {
      result.push(token);
      continue;
    }

    // 空白で区切られている場合、前から貪欲にスタッフ名とマッチするか判定
    const parts = token.split(/[\s　]+/).filter(Boolean);
    if (parts.length <= 1) {
      result.push(token);
      continue;
    }

    let i = 0;
    while (i < parts.length) {
      // 2単語結合でスタッフに合致するか判定（例: "阿部" + "光男"）
      if (i + 1 < parts.length) {
        const twoWords = `${parts[i]} ${parts[i + 1]}`;
        const twoWordsNoSpace = `${parts[i]}${parts[i + 1]}`;
        if (findStaffByName(staffList, twoWords) || findStaffByName(staffList, twoWordsNoSpace)) {
          result.push(twoWords);
          i += 2;
          continue;
        }
      }

      result.push(parts[i]);
      i += 1;
    }
  }

  return result;
};

/**
 * スケジュールの並び順カテゴリ判定
 * 1: コースあり（最優先。すべてのコース番号付き予定）
 * 2: コースなし「設置」（種別または区分が「設置」）
 * 3: コースなし「委託」（種別または区分が「委託」）
 * 4: コースなし「その他」（一般・工事・未定など）
 * 90: 未割当仮想空行（temp-unassigned）
 * 99: キャンセル
 */
export const getScheduleSortCategory = (s: Partial<Schedule>): number => {
  if (s.status === 'cancelled') return 99;

  // 仮想空行（temp-unassigned）は最下部直前
  const isTempUnassigned = typeof s.id === 'string' && s.id.startsWith('temp-unassigned');
  if (isTempUnassigned) return 90;

  const courseStr = String(s.course || '').trim();
  const courseNum = Number(courseStr);
  const hasCourseNum = courseStr !== '' && !isNaN(courseNum);

  // 1. コースが最優先（コース番号が振られているすべての予定）
  if (hasCourseNum) {
    return 1;
  }

  const workType = (s.work_type || '').trim();
  const division = (s.division || '').trim();

  // 2. コース振られていないもののうち「設置」
  const isInstallation = workType === '設置' || division === '設置';
  if (isInstallation) return 2;

  // 3. コース振られていないもののうち「委託」
  const isConsignment = workType === '委託' || division === '委託';
  if (isConsignment) return 3;

  // 4. コース振られていないその他（工事、一般など）
  return 4;
};

/**
 * 空欄（null, undefined, 空文字）を常に末尾（最下部）に配置し、数値を自然順比較する比較関数
 */
export const compareValuesWithEmptyLast = (
  valA: any,
  valB: any,
  preferNumeric: boolean = true
): number => {
  const strA = valA !== null && valA !== undefined ? String(valA).trim() : '';
  const strB = valB !== null && valB !== undefined ? String(valB).trim() : '';

  const isEmptyA = strA === '';
  const isEmptyB = strB === '';

  // 空欄は常に末尾
  if (isEmptyA && !isEmptyB) return 1;
  if (!isEmptyA && isEmptyB) return -1;
  if (isEmptyA && isEmptyB) return 0;

  if (preferNumeric) {
    const numA = Number(strA);
    const numB = Number(strB);
    const isNumA = !isNaN(numA);
    const isNumB = !isNaN(numB);

    if (isNumA && isNumB) {
      if (numA !== numB) return numA - numB;
    } else if (isNumA && !isNumB) {
      return -1; // 数値ありを優先
    } else if (!isNumA && isNumB) {
      return 1;
    }
  }

  // 自然順（文字・数字混在の比較、例: "1号機", "2号機", "10号機"）
  return strA.localeCompare(strB, 'ja', { numeric: true, sensitivity: 'base' });
};

/**
 * 月間予定表・予定表グリッド共通のスケジュールソート比較関数
 * スプレッドシート運用準拠の並び順:
 *   1. キャンセル予定は最下部
 *   2. 未割当仮想空行（temp-unassigned）は最下部直前
 *   3. 第1ソートキー: コース（course）昇順（コース番号あり優先、空欄は末尾）
 *      同じコースの中では担当者のいる予定を先にし、担当者ごとにまとめる
 *   4. 第2ソートキー: エリア（area）昇順（空欄は末尾）
 *   5. 第3ソートキー: 号機（unit_number）昇順（自然順ソート、空欄は末尾）
 *   6. タイブレーク: 指定時間（target_time / time_limit）昇順
 *   7. タイブレーク: 物件名（property_name）昇順
 *   8. タイブレーク: ID昇順
 */
export const compareSchedules = (a: Schedule, b: Schedule): number => {
  // 1. キャンセルは最下部（予定がキャンセル、または結果がキャンセル。貼り付けなどで結果だけキャンセルになった行も下へ）
  const isCancelled = (s: Schedule) => s.status === 'cancelled' || (s.result || '').trim() === 'キャンセル';
  const aCancelled = isCancelled(a);
  const bCancelled = isCancelled(b);
  if (aCancelled !== bCancelled) {
    return aCancelled ? 1 : -1;
  }

  // 2. 仮想空行（temp-unassigned）は最下部直前
  const aTemp = typeof a.id === 'string' && a.id.startsWith('temp-unassigned');
  const bTemp = typeof b.id === 'string' && b.id.startsWith('temp-unassigned');
  if (aTemp !== bTemp) {
    return aTemp ? 1 : -1;
  }

  // 2b. 区分が委託の予定は、FTS などの予定のあとにまとめる（コースのある委託の人の予定も含む）。
  //     担当の決まっていない FTS の予定（コース空欄）が、委託の行のあいだに並ばず、FTS の一番下に来るように
  //     （2026-12-21 上田さん「FTSの対応者未設定が委託と委託に挟まれてるけど、FTSの一番下では？」）
  const aDivItaku = (a.division || '').trim() === '委託';
  const bDivItaku = (b.division || '').trim() === '委託';
  if (aDivItaku !== bDivItaku) return aDivItaku ? 1 : -1;

  // 3. 第1キー: コース（course）昇順（空欄は末尾）
  const courseCmp = compareValuesWithEmptyLast(a.course, b.course, true);
  if (courseCmp !== 0) return courseCmp;

  // 3b. 同じコース（コース空欄どうしを含む）の中では、担当者のいる予定を先にし、同じ担当者の予定をまとめる。
  //     コースが空欄の担当者の予定が、委託や担当なしの予定の間にエリア順で散らばらないようにする
  const aHasStaff = a.staff_id !== null && a.staff_id !== undefined;
  const bHasStaff = b.staff_id !== null && b.staff_id !== undefined;
  if (aHasStaff !== bHasStaff) return aHasStaff ? -1 : 1;
  if (aHasStaff && bHasStaff && a.staff_id !== b.staff_id) return Number(a.staff_id) - Number(b.staff_id);

  // 3c. 担当者のいない予定（委託の会社名だけの行など）は、種別が「委託」の予定を「設置」などのあとにまとめる（2026-12-15 富本さん）
  if (!aHasStaff && !bHasStaff) {
    // 委託でない予定の中では、名前だけ入っている予定（名簿に当たらない人）を先にし、担当未設定を一番下に
    if (!aDivItaku) {
      const aNamed = (a.staff_name || '').trim() !== '';
      const bNamed = (b.staff_name || '').trim() !== '';
      if (aNamed !== bNamed) return aNamed ? -1 : 1;
    }
    const aItaku = a.work_type === '委託';
    const bItaku = b.work_type === '委託';
    if (aItaku !== bItaku) return aItaku ? 1 : -1;
  }

  // 4. 第2キー: エリア（area）昇順（空欄は末尾）
  const areaCmp = compareValuesWithEmptyLast(a.area, b.area, false);
  if (areaCmp !== 0) return areaCmp;

  // 5. 第3キー: 号機（unit_number）昇順（空欄は末尾）
  const unitCmp = compareValuesWithEmptyLast(a.unit_number, b.unit_number, true);
  if (unitCmp !== 0) return unitCmp;

  // 6. タイブレーク: 指定時間（target_time または time_limit）昇順
  const aTime = a.target_time || a.time_limit || '';
  const bTime = b.target_time || b.time_limit || '';
  const timeCmp = compareValuesWithEmptyLast(aTime, bTime, false);
  if (timeCmp !== 0) return timeCmp;

  // 7. タイブレーク: 物件名（property_name）昇順
  const propCmp = compareValuesWithEmptyLast(a.property_name, b.property_name, false);
  if (propCmp !== 0) return propCmp;

  // 8. タイブレーク: ID昇順
  return compareValuesWithEmptyLast(a.id, b.id, true);
};



