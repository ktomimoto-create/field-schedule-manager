import { beforeEach, describe, expect, it, vi } from 'vitest';

const getSession = vi.hoisted(() => vi.fn());
const invoke = vi.hoisted(() => vi.fn());
vi.mock('../supabaseClient', () => ({ supabase: { auth: { getSession } }, talkScriptSupabase: { functions: { invoke } } }));

const row = { email: 'a@example.com', display_name: '見本 太郎', department: 'エンジニアリング事業部' };
const load = async () => { vi.resetModules(); return import('./staffDirectory'); };

describe('staffDirectory', () => {
  beforeEach(() => {
    getSession.mockReset().mockResolvedValue({ data: { session: { access_token: 'tok' } } });
    invoke.mockReset().mockResolvedValue({ data: { profiles: [row] }, error: null });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('Waypoint のログインを付けて中継に頼む', async () => {
    const { fetchStaffDirectory } = await load();
    await expect(fetchStaffDirectory()).resolves.toEqual([row]);
    expect(invoke).toHaveBeenCalledWith('fsm-staff-directory', expect.objectContaining({ headers: expect.objectContaining({ 'x-waypoint-token': 'tok' }) }));
  });
  it('ログインが無ければ頼まずに止める', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const { fetchStaffDirectory } = await load();
    await expect(fetchStaffDirectory()).rejects.toThrow('ログイン');
    expect(invoke).not.toHaveBeenCalled();
  });
  it('中継が返した理由を出す', async () => {
    invoke.mockResolvedValue({ data: null, error: { message: 'non-2xx', context: new Response(JSON.stringify({ error: '予定表のメンバーだけが見られます' })) } });
    const { fetchStaffDirectory } = await load();
    await expect(fetchStaffDirectory()).rejects.toThrow('予定表のメンバーだけが見られます');
  });
  it('予定の画面では、途中で読めなくなっても前の名簿を使う', async () => {
    const { loadStaffDirectory } = await load();
    await loadStaffDirectory();
    invoke.mockResolvedValue({ data: null, error: { message: 'down' } });
    await expect(loadStaffDirectory()).resolves.toEqual([row]);
  });
  it('一度も読めていなければ空で返す', async () => {
    invoke.mockResolvedValue({ data: null, error: { message: 'down' } });
    const { loadStaffDirectory } = await load();
    await expect(loadStaffDirectory()).resolves.toEqual([]);
  });
});
