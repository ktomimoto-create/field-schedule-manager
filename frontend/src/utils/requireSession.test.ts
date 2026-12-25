import { beforeEach, describe, expect, it, vi } from 'vitest';

const getSession = vi.hoisted(() => vi.fn());
vi.mock('../supabaseClient', () => ({ supabase: { auth: { getSession } } }));

import { NO_SESSION_MESSAGE, requireSession } from './requireSession';

describe('requireSession', () => {
  beforeEach(() => { getSession.mockReset(); });
  it('ログインしていれば通す', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'x' } } } });
    await expect(requireSession(false)).resolves.toBeUndefined();
  });
  it('ログインが無ければ、0 件として読ませずに止める', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(requireSession(false)).rejects.toThrow(NO_SESSION_MESSAGE);
  });
  it('開発の画面では確かめない', async () => {
    await requireSession(true);
    expect(getSession).not.toHaveBeenCalled();
  });
});
