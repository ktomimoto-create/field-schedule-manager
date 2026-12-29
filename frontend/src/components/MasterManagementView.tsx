import React, { useState, useEffect } from 'react';
import type { Staff, WorkType, UserRole, Branch } from '../types';
import { normalizeRole, resolveStaffBranch, BRANCH_SHORT, BRANCH_NAMES, ENG_DEPARTMENTS, branchFromDepartment, splitKnownSurname } from '../types';
import { AuditLogView } from './AuditLogView';
import { Users, Sliders, History, Plus, Trash2, Edit2, Check, X, Shield, ChevronUp, ChevronDown, Database, RefreshCw, Building2, Eye } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { fetchStaffDirectory, type DirectoryProfile } from '../utils/staffDirectory';

import './MasterManagementView.css';
import { Spinner } from './shared/Spinner';
import { Select } from './shared/Select';
import { compareStaffByCode } from '../utils/laneOrder';
import { PRESENCE_LABEL, presenceOf, type PersonPresence } from '../utils/presenceState';
import { PresenceDot } from './shared/PresenceDot';
import { formatLastLogin, lastLoginMap, lastLoginOf, lastLoginTitle, type LastLoginRow } from '../utils/lastLogin';

// 同期・自動入力の対象（エンジニアリング事業部の在籍者）
const isActiveEngMember = (p: DirectoryProfile) =>
  (ENG_DEPARTMENTS as readonly string[]).includes(p.department ?? '') && p.status !== 'retired' && p.is_active !== false;

interface MasterManagementViewProps {
  currentUserRole: UserRole;
  staff: Staff[];
  workTypes: WorkType[];
  onRefresh: () => void;
  onClearSchedules: () => Promise<void>;
  /** いま Waypoint を開いている人の状態（メールで引く）。まだ届いていないときは null */
  presence?: Map<string, PersonPresence> | null;
}

export const MasterManagementView: React.FC<MasterManagementViewProps> = ({
  currentUserRole,
  staff,
  workTypes,
  onRefresh,
  onClearSchedules,
  presence,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'staff' | 'work_types' | 'audit_logs' | 'data_maintenance'>('staff');

  // スタッフ管理用のローカル状態
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffCourse, setNewStaffCourse] = useState('');
  const [newStaffEmpCode, setNewStaffEmpCode] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<UserRole>('staff');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // データメンテナンス用の状態
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  // インライン編集用状態
  const [editingStaffId, setEditingStaffId] = useState<number | null>(null);
  const [editStaffName, setEditStaffName] = useState('');
  const [editStaffEmail, setEditStaffEmail] = useState('');
  const [editStaffCourse, setEditStaffCourse] = useState('');
  const [editStaffEmpCode, setEditStaffEmpCode] = useState('');
  const [editStaffActive, setEditStaffActive] = useState<number>(1);
  const [editStaffRole, setEditStaffRole] = useState<UserRole>('staff');

  // 予定項目（種別）管理用状態
  const [newTypeName, setNewTypeName] = useState('');
  const [isInternal, setIsInternal] = useState(true);
  const [editingTypeId, setEditingTypeId] = useState<number | null>(null);
  const [editTypeName, setEditTypeName] = useState('');

  const [isSyncing, setIsSyncing] = useState(false);

  // 最終ログイン（開発者だけ。sql/last_login.sql の fsm_staff_last_logins が無い・呼べないときは null）
  const [lastLogins, setLastLogins] = useState<Map<string, string | null> | null>(null);
  useEffect(() => {
    if (currentUserRole !== 'developer' || activeSubTab !== 'staff') return;
    let alive = true;
    const load = () => supabase.rpc('fsm_staff_last_logins').then(({ data, error }) => {
      if (!alive) return;
      if (error || !Array.isArray(data)) {
        if (error) console.warn('最終ログインを読めませんでした', error.message);
        setLastLogins(null);
        return;
      }
      setLastLogins(lastLoginMap(data as LastLoginRow[]));
    });
    void load();
    // 開いている間に閉じた人の時刻も新しくする
    const timer = window.setInterval(() => void load(), 60 * 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [currentUserRole, activeSubTab]);

  if (currentUserRole !== 'developer') {
    return (
      <div className="card text-center" style={{ padding: '3rem' }}>
        <h3>アクセス権限がありません</h3>
        <p>この画面は開発者専用です。</p>
      </div>
    );
  }

  const normalizeName = (str: string) => {
    return str
      .replace(/﨑/g, '崎')
      .replace(/髙/g, '高')
      .replace(/邊/g, '辺')
      .replace(/邉/g, '辺')
      .replace(/\s+/g, '') // 空白除去
      .toLowerCase()
      .trim();
  };

  // エンジニアリング事業部の社員リスト（自動入力用）
  const [engMembers, setEngMembers] = useState<any[]>([]);
  const [loadingEngMembers, setLoadingEngMembers] = useState(false);

  useEffect(() => {
    if (activeSubTab === 'staff') {
      setLoadingEngMembers(true);
      fetchStaffDirectory()
        .then(all => {
          const activeOnly = all.filter(isActiveEngMember);
          activeOnly.sort((a, b) => String(a.employee_id ?? '').localeCompare(String(b.employee_id ?? '')));
          setEngMembers(activeOnly);
        })
        .catch(e => console.warn('社員の候補を読み込めませんでした', e))
        .finally(() => setLoadingEngMembers(false));
    }
  }, [activeSubTab]);

  // 候補には、まだ名簿に入っていない人だけを出す（社員番号・メール・氏名のどれかが同じ人は登録済み。使用停止の人も含む）
  //   早期 return のあとなのでフックは使わない（毎回数十人を見るだけ）
  const engCandidates = (() => {
    const nameKey = (v: string | null | undefined) => (v || '').replace(/[\s\u3000]/g, '');
    const codes = new Set(staff.map(st => String(st.employee_code || '').trim()).filter(Boolean));
    const emails = new Set(staff.map(st => (st.email || '').toLowerCase().trim()).filter(Boolean));
    const names = new Set(staff.map(st => nameKey(st.name)).filter(Boolean));
    return engMembers.filter(m => {
      const code = String(m.employee_id || '').trim();
      const email = (m.email || '').toLowerCase().trim();
      const name = nameKey(m.display_name);
      return !(code && codes.has(code)) && !(email && emails.has(email)) && !(name && names.has(name));
    });
  })();

  const handleSyncMicrosoftAccounts = async () => {
    const proceed = window.confirm(
      "【エンジニアリング事業部 社員マスタ同期】\n\n" +
      "外部の社員管理ポータル（Employee Master）と照合し、\n" +
      "部署が「エンジニアリング事業部」「エンジニアリング事業部（大阪）」の社員のみを対象に氏名・メールアドレス・社員番号・アバター画像を同期します。\n\n" +
      "※同期処理を開始してもよろしいですか？"
    );
    if (!proceed) return;

    setIsSyncing(true);
    try {
      // 1. 外部 profiles の取得（エンジニアリング事業部・在籍者のみ）
      const profiles = await fetchStaffDirectory().catch((e: Error) => {
        throw new Error(`外部プロフィールの取得に失敗しました: ${e.message}`);
      });
      const activeProfiles = profiles.filter(isActiveEngMember);

      if (activeProfiles.length === 0) {
        throw new Error('エンジニアリング事業部の社員データが見つかりませんでした。');
      }

      // 2. 現在のスタッフリストを取得（最新の状態）
      const { data: currentStaff, error: staffError } = await supabase
        .from('staff')
        .select('id, name, email, employee_code, default_course');

      if (staffError) {
        throw new Error(`メンバーリストの取得に失敗しました: ${staffError.message}`);
      }

      let matchedCount = 0;
      let skippedCount = 0;
      const updatePromises = [];

      for (const st of currentStaff || []) {
        // 外注メンバー（FE, SF, FR で始まる、またはコース番号が90以降）は同期対象外としてスキップ
        const isOutsourceName = /^(FE|SF|FR)/i.test(st.name);
        const isOutsourceCourse = st.default_course ? parseInt(st.default_course, 10) >= 90 : false;
        if (isOutsourceName || isOutsourceCourse) {
          skippedCount++;
          continue;
        }

        // 社員番号が設定されている場合は、社員番号ベースで最優先マッチ
        const stEmpCode = st.employee_code ? String(st.employee_code).trim() : '';
        let matchedProfile = null;

        if (stEmpCode) {
          matchedProfile = activeProfiles.find(p => p.employee_id && String(p.employee_id).trim() === stEmpCode);
        }

        // 社員番号でマッチしない、または社員番号が未設定の場合は名前でマッチ
        if (!matchedProfile) {
          // prefix (FE, SF, FR) を取り除いたクリーンな苗字
          const cleanName = st.name.replace(/^(FE|SF|FR)/i, '').trim();
          if (!cleanName) {
            skippedCount++;
            continue;
          }

          const normCleanName = normalizeName(cleanName);

          // フーギー / ナルマンダフ・フスレンバヤル 用の特別マッチング
          const isStHoogy = normCleanName.includes('フーギー') || normCleanName.includes('ナルマンダフ') || normCleanName.includes('フスレンバヤル');
          if (isStHoogy) {
            matchedProfile = activeProfiles.find(p => {
              if (!p.display_name) return false;
              const normDispName = normalizeName(p.display_name);
              return normDispName.includes('フーギー') || normDispName.includes('ナルマンダフ') || normDispName.includes('フスレンバヤル') || (p.email && p.email.toLowerCase().includes('n_khus'));
            });
          } else {
            // 完全一致するプロフィールをすべて抽出（被り検出のため）
            const exactMatches = activeProfiles.filter(p => {
              if (!p.display_name) return false;
              const normDispName = normalizeName(p.display_name);
              return normDispName === normCleanName;
            });

            // 完全一致が「唯一」存在する場合のみマッチとする（佐藤などの名前被りでの誤判定を防ぐ）
            if (exactMatches.length === 1) {
              matchedProfile = exactMatches[0];
            } else if (exactMatches.length > 1) {
              console.warn(`名前被りが発生したため同期をスキップしました: ${st.name}`, exactMatches);
            }
          }
        }

        if (matchedProfile && matchedProfile.email) {
          const profileEmail = matchedProfile.email.toLowerCase().trim();
          let profileName = matchedProfile.display_name ? matchedProfile.display_name.trim() : '';
          const profileEmpCode = matchedProfile.employee_id ? String(matchedProfile.employee_id).trim() : '';

          // 苗字と名前の間に半角スペースを挿入する（getShortNameが正しく機能するようにするため）
          if (profileName) {
            profileName = splitKnownSurname(profileName);
          }

          const updateData: any = {};

          if (!st.email || st.email.toLowerCase().trim() !== profileEmail) {
            updateData.email = profileEmail;
          }

          if (profileName && st.name.trim() !== profileName) {
            updateData.name = profileName;
          }

          if (!st.employee_code && profileEmpCode) {
            updateData.employee_code = profileEmpCode;
          }

          if (Object.keys(updateData).length === 0) {
            skippedCount++;
            continue;
          }

          // 更新クエリを準備
          updatePromises.push(
            supabase
              .from('staff')
              .update(updateData)
              .eq('id', st.id)
              .then(({ error }) => {
                if (error) {
                  console.error(`Failed to update ${st.name}:`, error.message);
                  return false;
                }
                matchedCount++;
                return true;
              })
          );
        } else {
          skippedCount++;
        }
      }

      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }

      alert(
        `エンジニアリング事業部マスタとの同期が完了しました！\n\n` +
        `・更新完了: ${matchedCount} 名\n` +
        `・スキップ（既に最新または未マッチ）: ${skippedCount} 名`
      );

      onRefresh();
    } catch (err: any) {
      alert(err.message || '同期中にエラーが発生しました。');
    } finally {
      setIsSyncing(false);
    }
  };

  // --- スタッフ管理操作 ---

  // 拠点（東／西）はここでは持たず、エンジ名簿（Employee Master）の部署から決まる（App.tsx の fetchData）
  const branchTitle = (st: Staff) =>
    `${BRANCH_NAMES[resolveStaffBranch(st)]}（エンジ名簿の部署から自動。変えるときはエンジ名簿の部署を直す）`;

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim()) return;

    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('staff').insert([
        {
          name: newStaffName.trim(),
          email: newStaffEmail.trim() || null,
          default_course: newStaffCourse.trim() || null,
          employee_code: newStaffEmpCode.trim() || null,
          is_active: 1,
          role: newStaffRole,
        }
      ]);

      if (error) {
        throw new Error(error.message || 'メンバーの追加に失敗しました。');
      }

      setNewStaffName('');
      setNewStaffEmail('');
      setNewStaffCourse('');
      setNewStaffEmpCode('');
      setNewStaffRole('staff');
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartEditStaff = (st: Staff) => {
    setEditingStaffId(st.id);
    setEditStaffName(st.name);
    setEditStaffEmail(st.email || '');
    setEditStaffCourse(st.default_course || '');
    setEditStaffEmpCode(st.employee_code || '');
    setEditStaffActive(st.is_active !== undefined ? st.is_active : 1);
    setEditStaffRole(normalizeRole(st.role));
  };

  const handleCancelEditStaff = () => {
    setEditingStaffId(null);
  };

  const handleUpdateStaff = async (id: number) => {
    if (!editStaffName.trim()) return;

    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('staff').update({
        name: editStaffName.trim(),
        email: editStaffEmail.trim() || null,
        default_course: editStaffCourse.trim() || null,
        employee_code: editStaffEmpCode.trim() || null,
        is_active: editStaffActive,
        role: editStaffRole,
      }).eq('id', id);

      if (error) {
        throw new Error(error.message || 'メンバーの更新に失敗しました。');
      }

      setEditingStaffId(null);
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  // スモール対象メンバーの切り替え（シートの取り込み ⇄ システムで入力）
  const handleToggleSystemManaged = async (st: Staff, next: boolean) => {
    const msg = next
      ? `${st.name} さんを「システムで入力」にします。\nこの人の予定はシートから取り込まず、システムで管理します。よろしいですか？`
      : `${st.name} さんの予定を、シートからの取り込みに戻します。よろしいですか？`;
    if (!window.confirm(msg)) return;
    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('staff').update({ system_managed: next }).eq('id', st.id);
      if (error) throw new Error(error.message);
      onRefresh();
    } catch (err: any) {
      alert(`${err.message || '更新に失敗しました。'}\n（DB に system_managed の列が無いときは、sql/sheet_sync.sql を流してください）`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteStaff = async (id: number, name: string) => {
    if (!window.confirm(`メンバー「${name}」を完全に削除してもよろしいですか？`)) {
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('staff').delete().eq('id', id);

      if (error) {
        throw new Error(error.message || 'メンバーの削除に失敗しました。');
      }

      onRefresh();
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- 予定項目（種別）操作 ---
  const handleAddType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTypeName.trim()) return;

    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('work_types').insert([
        {
          name: newTypeName.trim(),
          is_internal: isInternal ? 1 : 0,
        }
      ]);

      if (error) {
        throw new Error(error.message || '項目の追加に失敗しました。');
      }

      setNewTypeName('');
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteType = async (id: number, name: string) => {
    if (!window.confirm(`項目「${name}」を削除してもよろしいですか？\n※既存の予定データは削除されませんが、新規候補から除外されます。`)) {
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('work_types').delete().eq('id', id);

      if (error) {
        throw new Error(error.message || '項目の削除に失敗しました。');
      }

      onRefresh();
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartEditType = (t: WorkType) => {
    setEditingTypeId(t.id);
    setEditTypeName(t.name);
  };

  const handleCancelEditType = () => {
    setEditingTypeId(null);
  };

  const handleUpdateType = async (id: number) => {
    if (!editTypeName.trim()) return;

    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('work_types').update({
        name: editTypeName.trim()
      }).eq('id', id);

      if (error) {
        throw new Error(error.message || '項目の更新に失敗しました。');
      }

      setEditingTypeId(null);
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMoveType = async (t: WorkType, direction: 'up' | 'down') => {
    const list = t.is_internal === 1 ? internalTypes : fieldTypes;
    const index = list.findIndex(item => item.id === t.id);
    if (index === -1) return;

    const neighborIndex = direction === 'up' ? index - 1 : index + 1;
    if (neighborIndex < 0 || neighborIndex >= list.length) return;

    const neighbor = list[neighborIndex];

    const currentOrder = t.sort_order ?? 0;
    const neighborOrder = neighbor.sort_order ?? 0;

    setIsSubmitting(true);
    try {
      const { error: error1 } = await supabase.from('work_types').update({ sort_order: neighborOrder }).eq('id', t.id);
      const { error: error2 } = await supabase.from('work_types').update({ sort_order: currentOrder }).eq('id', neighbor.id);

      if (error1 || error2) {
        throw new Error('並び替えの保存に失敗しました。');
      }

      onRefresh();
    } catch (err: any) {
      alert(err.message || 'エラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClearSchedulesConfirm = async () => {
    if (deleteConfirmText !== '削除') {
      alert('確認用のテキストが正しくありません。');
      return;
    }

    if (!window.confirm('【最終確認】本当にすべてのスケジュールデータを完全に削除してよろしいですか？\nこの操作は元に戻せません。')) {
      return;
    }

    setIsSubmitting(true);
    try {
      await onClearSchedules();
      setDeleteConfirmText('');
      alert('スケジュールデータをすべて削除しました。');
    } catch (err: any) {
      alert(err.message || '削除中にエラーが発生しました。');
    } finally {
      setIsSubmitting(false);
    }
  };


  const internalTypes = workTypes.filter(t => t.is_internal === 1);
  const fieldTypes = workTypes.filter(t => t.is_internal === 0);

  // スタッフをコース番号の数値昇順でソート
  // 社員は社員番号順（追加した順ではなく）、そのあと委託（コース順）
  const sortedStaff = React.useMemo(() => [...staff].sort(compareStaffByCode), [staff]);

  // 名簿を拠点（東／西）で絞り込む。件数はボタンに出す
  const [branchFilter, setBranchFilter] = useState<'all' | Branch>('all');
  const branchCounts = React.useMemo(() => {
    const c = { all: staff.length, tokyo: 0, osaka: 0 };
    staff.forEach(st => { c[resolveStaffBranch(st)] += 1; });
    return c;
  }, [staff]);
  const visibleStaff = branchFilter === 'all'
    ? sortedStaff
    : sortedStaff.filter(st => resolveStaffBranch(st) === branchFilter);

  return (

    <div className="master-mgmt-container">
      {/* マスタ管理専用サブヘッダー（タブ切り替え） */}
      <div className="master-mgmt-tabs">
        <button
          className={`master-tab-btn ${activeSubTab === 'staff' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('staff')}
        >
          <Users size={16} />
          メンバー設定
        </button>
        <button
          className={`master-tab-btn ${activeSubTab === 'work_types' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('work_types')}
        >
          <Sliders size={16} />
          予定項目（種別）設定
        </button>
        <button
          className={`master-tab-btn ${activeSubTab === 'audit_logs' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('audit_logs')}
        >
          <History size={16} />
          変更履歴（監査ログ）
        </button>
        <button
          className={`master-tab-btn ${activeSubTab === 'data_maintenance' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('data_maintenance')}
        >
          <Database size={16} />
          データ管理
        </button>
      </div>

      <div className="master-mgmt-content">
        {/* --- 1. スタッフ設定 --- */}
        {activeSubTab === 'staff' && (
          <div className="master-section">
            <div className="master-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h3>メンバー（対応者）マスタ管理</h3>
                <p className="helper-text">
                  予定表や担当者選択ドロップダウンに表示されるメンバー情報を管理します（連携元: エンジニアリング事業部）。
                </p>
              </div>
              <button 
                className="btn btn-secondary"
                onClick={handleSyncMicrosoftAccounts}
                disabled={isSyncing}
                title="エンジニアリング事業部の社員マスタ（Employee Master）と照合し、氏名・メールアドレス・社員番号・アバター画像を自動同期します"
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap' }}
              >
                {isSyncing ? <Spinner size={16} /> : <RefreshCw size={16} />}
                {isSyncing ? 'エンジニアリング事業部と同期中...' : 'エンジニアリング事業部マスタ同期 (アバター・メール連携)'}
              </button>
            </div>


            {/* 新規追加フォーム */}
            <form onSubmit={handleAddStaff} className="master-add-form card">
              <h4>新規メンバーの登録</h4>
              <div className="form-grid">
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--primary)', fontWeight: 600 }}>
                    <Building2 size={15} />
                    エンジニアリング事業部の社員から自動入力（候補から選択）
                  </label>
                  <Select
                    className="form-control"
                    value=""
                    aria-label="エンジニアリング事業部の社員から選択"
                    onChange={(selectedEmpId) => {
                      const mem = engMembers.find(m => m.employee_id === selectedEmpId);
                      if (mem) {
                        let formattedName = mem.display_name ? mem.display_name.trim() : '';
                        formattedName = splitKnownSurname(formattedName);
                        setNewStaffName(formattedName);
                        setNewStaffEmail(mem.email || '');
                        setNewStaffEmpCode(mem.employee_id || '');
                      }
                    }}
                    disabled={isSubmitting}
                    loading={loadingEngMembers}
                    placeholder={engCandidates.length || loadingEngMembers ? "-- エンジニアリング事業部から社員を選択して自動セット --" : "-- 名簿に入っていない社員はいません --"}
                    options={engCandidates.map(m => {
                      const br = branchFromDepartment(m.department);
                      return {
                        value: m.employee_id || '',
                        label: `${m.display_name} ${m.employee_id ? `(${m.employee_id})` : ''} ${m.section ? `[${m.section}]` : ''}`.trim(),
                        icon: (
                          <span className="eng-candidate-icon">
                            {m.avatar_url ? (
                              <img src={m.avatar_url} alt="" className="eng-candidate-avatar" loading="lazy" />
                            ) : (
                              <span className="eng-candidate-avatar is-empty">{(m.display_name || '?').trim().charAt(0)}</span>
                            )}
                            {br ? (
                              <span className={`badge-branch is-${br} is-small`} title={BRANCH_NAMES[br]}>{BRANCH_SHORT[br]}</span>
                            ) : (
                              <span className="badge-branch is-small is-none" aria-hidden />
                            )}
                          </span>
                        ),
                      };
                    })}
                  />
                </div>
                <div className="form-group">
                  <label>氏名 <span className="text-danger">*</span></label>
                  <input
                    type="text"
                    className="form-control"
                    value={newStaffName}
                    onChange={(e) => setNewStaffName(e.target.value)}
                    required
                    disabled={isSubmitting}
                  />
                </div>
                <div className="form-group">
                  <label>メールアドレス</label>
                  <input
                    type="email"
                    className="form-control"
                    value={newStaffEmail}
                    onChange={(e) => setNewStaffEmail(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>
                <div className="form-group">
                  <label>デフォルトコース</label>
                  <input
                    type="text"
                    className="form-control"
                    value={newStaffCourse}
                    onChange={(e) => setNewStaffCourse(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>
                <div className="form-group">
                  <label>社員番号</label>
                  <input
                    type="text"
                    className="form-control"
                    value={newStaffEmpCode}
                    onChange={(e) => setNewStaffEmpCode(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>
                <div className="form-group">
                  <label>アクセス権限</label>
                  <Select
                    className="form-control"
                    value={newStaffRole}
                    onChange={(v) => setNewStaffRole(v as UserRole)}
                    disabled={isSubmitting}
                    aria-label="権限"
                    options={[
                      { value: 'staff', label: '一般ユーザー' },
                      { value: 'viewer', label: '閲覧者（見るだけ）' },
                      { value: 'manager', label: '予定管理者' },
                      { value: 'developer', label: '開発者' },
                    ]}
                  />
                </div>
              </div>
              <div className="form-actions-right">
                <button type="submit" className="btn btn-primary" disabled={isSubmitting || !newStaffName.trim()}>
                  <Plus size={16} /> 追加する
                </button>
              </div>
            </form>

            {/* 拠点で絞り込み */}
            <div className="branch-filter" role="group" aria-label="拠点で絞り込み">
              {(['all', 'tokyo', 'osaka'] as const).map(b => (
                <button
                  key={b}
                  type="button"
                  className={`branch-filter-btn is-${b}${branchFilter === b ? ' active' : ''}`}
                  aria-pressed={branchFilter === b}
                  title={b === 'all' ? '全員を表示' : `${BRANCH_NAMES[b]}の人だけ表示`}
                  onClick={() => setBranchFilter(b)}
                >
                  <span className="branch-filter-label">{b === 'all' ? '全員' : BRANCH_SHORT[b]}</span>
                  <span className="branch-filter-count">{branchCounts[b]}</span>
                </button>
              ))}
            </div>

            {/* スタッフ一覧テーブル */}
            <div className="master-table-wrapper card">
              <table className="master-table">
                <thead>
                  <tr>
                    {/* 全部の列に幅を決めておく。決めていない列があると、広い画面で余った幅がそこだけに寄る（2026-12-25 上田さん）。
                        minWidth は、狭い画面で編集を押したときに入力欄の字が切れない幅 */}
                    <th style={{ width: '170px' }}>氏名</th>
                    <th style={{ width: '40px', textAlign: 'center' }}>拠点</th>
                    <th style={{ width: '210px' }}>メールアドレス</th>
                    <th style={{ width: '92px', minWidth: '92px' }}>社員番号</th>
                    <th style={{ width: '110px' }}>デフォルトコース</th>
                    <th style={{ width: '128px', minWidth: '122px' }}>アクセス権限</th>
                    <th
                      style={{ width: '88px', textAlign: 'center' }}
                      title="オンライン: 開いていて 15 分以内に操作した人／退席中: 15 分以上操作なし／オフライン: 30 分以上操作なし、または画面を閉じている"
                    >
                      オンライン
                    </th>
                    <th
                      style={{ width: '88px', textAlign: 'center' }}
                      title={lastLogins ? 'オンラインだった最後の日時（日本時間・5 分おきに記録）。いまオンラインの人は「いま」' : '最終ログインを読む関数（sql/last_login.sql）がまだ入っていません'}
                    >
                      最終ログイン
                    </th>
                    <th style={{ width: '92px', minWidth: '84px', textAlign: 'center' }}>状態</th>
                    <th style={{ width: '98px', textAlign: 'center' }} title="スモール対象メンバー。印のある人の予定はシートから取り込まず、システムで入力します">システム入力</th>
                    <th style={{ width: '64px', textAlign: 'center' }}>アクション</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleStaff.map((st) => {
                    const isEditing = editingStaffId === st.id;

                    const isActive = st.is_active !== 0;

                    return (
                      <tr key={st.id} className={`master-table-row ${!isActive ? 'row-disabled' : ''}`}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            {st.avatar_url ? (
                              <img 
                                src={st.avatar_url} 
                                alt={st.name} 
                                className="master-staff-avatar" 
                                style={{ width: '26px', height: '26px', borderRadius: '50%', objectFit: 'cover' }}
                              />
                            ) : (
                              <div className="master-staff-avatar-placeholder" style={{ 
                                backgroundColor: 'var(--primary)', 
                                width: '26px', 
                                height: '26px', 
                                borderRadius: '50%', 
                                display: 'flex', 
                                alignItems: 'center', 
                                justifyContent: 'center', 
                                color: 'white', 
                                fontSize: '0.8rem', 
                                fontWeight: 'bold' 
                              }}>
                                {st.name.replace(/^(FE|SF|FR)/i, '').trim().charAt(0) || st.name.charAt(0)}
                              </div>
                            )}
                            {isEditing ? (
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                value={editStaffName}
                                onChange={(e) => setEditStaffName(e.target.value)}
                                style={{ flex: 1 }}
                              />
                            ) : (
                              <span className="staff-name-text">{st.name}</span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span
                            className={`badge-branch is-${resolveStaffBranch(st)}`}
                            title={branchTitle(st)}
                          >
                            {BRANCH_SHORT[resolveStaffBranch(st)]}
                          </span>
                        </td>
                        <td>
                          {isEditing ? (
                            <input
                              type="email"
                              className="form-control form-control-sm"
                              value={editStaffEmail}
                              onChange={(e) => setEditStaffEmail(e.target.value)}
                            />
                          ) : (
                            st.email || <span className="text-muted">なし</span>
                          )}
                        </td>
                        <td>
                          {isEditing ? (
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={editStaffEmpCode}
                              onChange={(e) => setEditStaffEmpCode(e.target.value)}
                            />
                          ) : (
                            st.employee_code || <span className="text-muted">なし</span>
                          )}
                        </td>
                        <td>
                          {isEditing ? (
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={editStaffCourse}
                              onChange={(e) => setEditStaffCourse(e.target.value)}
                            />
                          ) : (
                            st.default_course || <span className="text-muted">なし</span>
                          )}
                        </td>
                        <td>
                          {isEditing ? (
                            <Select
                              className="form-control form-control-sm"
                              value={editStaffRole}
                              onChange={(v) => setEditStaffRole(v as UserRole)}
                              aria-label="権限"
                              options={[
                                { value: 'staff', label: '一般' },
                                { value: 'viewer', label: '閲覧者' },
                                { value: 'manager', label: '予定管理者' },
                                { value: 'developer', label: '開発者' },
                              ]}
                            />
                          ) : normalizeRole(st.role) === 'developer' ? (
                            <span className="badge-admin">
                              <Shield size={12} />
                              開発者
                            </span>
                          ) : normalizeRole(st.role) === 'manager' ? (
                            <span className="badge-admin" style={{ opacity: 0.85 }}>
                              <Shield size={12} />
                              予定管理者
                            </span>
                          ) : normalizeRole(st.role) === 'viewer' ? (
                            <span className="text-muted master-role-viewer" title="予定管理者の画面を見るだけ（直せない）。予定の担当者の一覧には出ない">
                              <Eye size={12} />
                              閲覧者
                            </span>
                          ) : (
                            <span className="text-muted">一般</span>
                          )}
                        </td>
                        <td className="master-live-cell">
                          {presence ? (
                            <span className={`master-presence is-${presenceOf(presence, st.email).state}`}>
                              <PresenceDot state={presenceOf(presence, st.email).state} />
                              {PRESENCE_LABEL[presenceOf(presence, st.email).state]}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="master-live-cell">
                          {(() => {
                            const live = presence ? presenceOf(presence, st.email) : null;
                            if (live?.state === 'online') return <span className="master-last-login">いま</span>;
                            // 開いたまま離席している人は、本人の画面が送ってきた最後の操作の時刻
                            if (!lastLogins && live?.activeAt == null) return <span className="text-muted">—</span>;
                            const at = live?.activeAt != null ? new Date(live.activeAt).toISOString() : lastLoginOf(lastLogins!, st.email);
                            const label = formatLastLogin(at);
                            if (!label) return <span className="text-muted" title={lastLoginTitle(null)}>なし</span>;
                            return (
                              <span className="master-last-login" title={lastLoginTitle(at)}>
                                {label.split(' ').map((part, i) => (
                                  <span key={i} className={/^[\d/:]+$/.test(part) ? 'master-num' : undefined}>
                                    {i > 0 ? ' ' : ''}{part}
                                  </span>
                                ))}
                              </span>
                            );
                          })()}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {isEditing ? (
                            <Select
                              className="form-control form-control-sm"
                              value={String(editStaffActive)}
                              onChange={(v) => setEditStaffActive(Number(v))}
                              aria-label="状態"
                              options={[
                                { value: '1', label: '有効' },
                                { value: '0', label: '無効' },
                              ]}
                            />
                          ) : isActive ? (
                            <span className="badge-active">有効</span>
                          ) : (
                            <span className="badge-inactive">無効</span>
                          )}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={!!st.system_managed}
                            disabled={isSubmitting}
                            aria-label={`${st.name} さんをシステムで入力する`}
                            onChange={(e) => handleToggleSystemManaged(st, e.target.checked)}
                          />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div className="table-actions">
                            {isEditing ? (
                              <>
                                <button
                                  className="icon-btn btn-success"
                                  onClick={() => handleUpdateStaff(st.id)}
                                  title="保存"
                                >
                                  <Check size={14} />
                                </button>
                                <button
                                  className="icon-btn btn-secondary"
                                  onClick={handleCancelEditStaff}
                                  title="キャンセル"
                                >
                                  <X size={14} />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  className="icon-btn btn-primary-light"
                                  onClick={() => handleStartEditStaff(st)}
                                  title="編集"
                                >
                                  <Edit2 size={14} />
                                </button>
                                <button
                                  className="icon-btn btn-danger-light"
                                  onClick={() => handleDeleteStaff(st.id, st.name)}
                                  title="削除"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* --- 2. 予定項目設定 --- */}
        {activeSubTab === 'work_types' && (
          <div className="master-section">
            <div className="master-section-header">
              <h3>予定項目（種別）設定</h3>
              <p className="helper-text">
                通常予定の登録モーダルや月間予定表の簡易フォーム（フリースペース）で選択する項目マスタです。
              </p>
              <p className="helper-text-warning" style={{ color: '#ef4444', fontSize: '0.82rem', marginTop: '0.25rem', fontWeight: 600 }}>
                ※注意: 「休暇」などの初期から存在する主要な項目名を変更または削除すると、カレンダーのグレーアウト表示や一部の自動入力機能が動作しなくなる場合があります。
              </p>
            </div>

            {/* 追加フォーム */}
            <form onSubmit={handleAddType} className="master-add-form card">
              <h4>新規項目の追加</h4>
              <div className="form-grid-row">
                <div className="form-group flex-1">
                  <label>項目（種別）名 <span className="text-danger">*</span></label>
                  <input
                    type="text"
                    className="form-control"
                    value={newTypeName}
                    onChange={(e) => setNewTypeName(e.target.value)}
                    required
                    disabled={isSubmitting}
                  />
                </div>
                <div className="form-group select-group">
                  <label id="work-type-kind-label">項目の分類</label>
                  <div className="quick-type-toggle" role="group" aria-labelledby="work-type-kind-label">
                    <button
                      type="button"
                      className="type-toggle-btn"
                      aria-pressed={isInternal}
                      onClick={() => setIsInternal(true)}
                      disabled={isSubmitting}
                    >
                      社内予定（フリースペース用）
                    </button>
                    <button
                      type="button"
                      className="type-toggle-btn"
                      aria-pressed={!isInternal}
                      onClick={() => setIsInternal(false)}
                      disabled={isSubmitting}
                    >
                      現場作業（通常グリッド用）
                    </button>
                  </div>
                </div>
                <div className="form-group button-group">
                  <button type="submit" className="btn btn-primary" disabled={isSubmitting || !newTypeName.trim()}>
                    <Plus size={16} /> 追加する
                  </button>
                </div>
              </div>
            </form>

            {/* 左右2カラムの一覧 */}
            <div className="worktype-lists-container">
              {/* 社内予定項目 */}
              <div className="worktype-list-column card">
                <h4>社内予定（フリースペースに表示）</h4>
                <div className="worktype-items-list">
                  {internalTypes.length === 0 ? (
                    <p className="no-items-text">項目が登録されていません</p>
                  ) : (
                    internalTypes.map((t, idx) => {
                      const isEditing = editingTypeId === t.id;
                      const isFirst = idx === 0;
                      const isLast = idx === internalTypes.length - 1;

                      return (
                        <div key={t.id} className="worktype-item-card">
                          {isEditing ? (
                            <div className="worktype-item-edit-mode">
                              <input
                                type="text"
                                className="form-control form-control-sm edit-type-input"
                                value={editTypeName}
                                onChange={(e) => setEditTypeName(e.target.value)}
                                disabled={isSubmitting}
                                autoFocus
                              />
                              <div className="worktype-item-actions">
                                <button
                                  type="button"
                                  className="icon-btn btn-success"
                                  onClick={() => handleUpdateType(t.id)}
                                  disabled={isSubmitting || !editTypeName.trim()}
                                  title="保存"
                                >
                                  <Check size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn btn-secondary"
                                  onClick={handleCancelEditType}
                                  disabled={isSubmitting}
                                  title="キャンセル"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="worktype-item-view-mode">
                              <span className="worktype-name-label">{t.name}</span>
                              <div className="worktype-item-actions">
                                <button
                                  type="button"
                                  className="icon-btn btn-secondary-light"
                                  onClick={() => handleMoveType(t, 'up')}
                                  disabled={isSubmitting || isFirst}
                                  title="上へ移動"
                                >
                                  <ChevronUp size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn btn-secondary-light"
                                  onClick={() => handleMoveType(t, 'down')}
                                  disabled={isSubmitting || isLast}
                                  title="下へ移動"
                                >
                                  <ChevronDown size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn btn-primary-light"
                                  onClick={() => handleStartEditType(t)}
                                  disabled={isSubmitting}
                                  title="編集"
                                >
                                  <Edit2 size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn btn-danger-light"
                                  onClick={() => handleDeleteType(t.id, t.name)}
                                  disabled={isSubmitting}
                                  title="削除"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* 現場作業予定項目 */}
              <div className="worktype-list-column card">
                <h4>現場作業（通常の予定グリッドに表示）</h4>
                <div className="worktype-items-list">
                  {fieldTypes.length === 0 ? (
                    <p className="no-items-text">項目が登録されていません</p>
                  ) : (
                    fieldTypes.map((t, idx) => {
                      const isEditing = editingTypeId === t.id;
                      const isFirst = idx === 0;
                      const isLast = idx === fieldTypes.length - 1;

                      return (
                        <div key={t.id} className="worktype-item-card">
                          {isEditing ? (
                            <div className="worktype-item-edit-mode">
                              <input
                                type="text"
                                className="form-control form-control-sm edit-type-input"
                                value={editTypeName}
                                onChange={(e) => setEditTypeName(e.target.value)}
                                disabled={isSubmitting}
                                autoFocus
                              />
                              <div className="worktype-item-actions">
                                <button
                                  type="button"
                                  className="icon-btn btn-success"
                                  onClick={() => handleUpdateType(t.id)}
                                  disabled={isSubmitting || !editTypeName.trim()}
                                  title="保存"
                                >
                                  <Check size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn btn-secondary"
                                  onClick={handleCancelEditType}
                                  disabled={isSubmitting}
                                  title="キャンセル"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="worktype-item-view-mode">
                              <span className="worktype-name-label">{t.name}</span>
                              <div className="worktype-item-actions">
                                <button
                                  type="button"
                                  className="icon-btn btn-secondary-light"
                                  onClick={() => handleMoveType(t, 'up')}
                                  disabled={isSubmitting || isFirst}
                                  title="上へ移動"
                                >
                                  <ChevronUp size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn btn-secondary-light"
                                  onClick={() => handleMoveType(t, 'down')}
                                  disabled={isSubmitting || isLast}
                                  title="下へ移動"
                                >
                                  <ChevronDown size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn btn-primary-light"
                                  onClick={() => handleStartEditType(t)}
                                  disabled={isSubmitting}
                                  title="編集"
                                >
                                  <Edit2 size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn btn-danger-light"
                                  onClick={() => handleDeleteType(t.id, t.name)}
                                  disabled={isSubmitting}
                                  title="削除"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* --- 3. 変更履歴（監査ログ） --- */}
        {activeSubTab === 'audit_logs' && (
          <div className="master-section">
            <AuditLogView currentUserRole={currentUserRole} staff={staff} />
          </div>
        )}

        {/* --- 4. データ管理 --- */}
        {activeSubTab === 'data_maintenance' && (
          <div className="master-section">
            <div className="master-section-header">
              <h3>データメンテナンス</h3>
              <p className="helper-text">
                システム全体のデータクリーンアップや初期化を行います。
              </p>
            </div>

            <div className="card data-maintenance-card" style={{ padding: '2rem', border: '1px solid var(--danger-light, #fee2e2)' }}>
              <h4 style={{ color: 'var(--danger, #dc2626)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Trash2 size={20} />
                スケジュールデータの一括削除
              </h4>
              <p style={{ fontSize: '0.9rem', lineHeight: '1.6', marginBottom: '1.5rem' }}>
                データベース内のすべての予定データ（`schedules`）を完全に消去します。<br />
                ※物件マスタ, メンバーマスタ, 予定項目マスタ, および変更履歴（監査ログ）は<strong>削除されません</strong>。<br />
                <strong>この操作は取り消せません。本番環境で実行する際は十分に注意してください。</strong>
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '450px' }}>
                <div className="form-group">
                  <label style={{ fontWeight: 600, marginBottom: '0.5rem', display: 'block' }}>
                    確認のため、下の入力欄に「<span style={{ color: 'var(--danger, #dc2626)' }}>削除</span>」と入力してください。
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="削除と入力してください"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>
                
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleClearSchedulesConfirm}
                  disabled={isSubmitting || deleteConfirmText !== '削除'}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', alignSelf: 'flex-start' }}
                >
                  <Trash2 size={16} />
                  すべてのスケジュールデータを削除する
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
