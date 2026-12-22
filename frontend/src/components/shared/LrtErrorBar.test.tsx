import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LrtErrorBar } from './LrtErrorBar';
import { LrtLoadError } from '../../utils/lrtSchedules';

describe('LrtLoadError', () => {
  it('HTTP の番号と理由を持つ', () => {
    const e = new LrtLoadError(401, 'unauthorized');
    expect(e.status).toBe(401);
    expect(e.message).toBe('LRT の予定を読み込めませんでした (401: unauthorized)');
    expect(new LrtLoadError(500, null).message).toBe('LRT の予定を読み込めませんでした (500)');
  });
});

describe('LrtErrorBar', () => {
  it('401 はログインが切れているので、再読み込みではなくログインし直すを出す', () => {
    const onReload = vi.fn();
    const onRelogin = vi.fn();
    render(<LrtErrorBar error={{ status: 401, message: 'x' }} onReload={onReload} onRelogin={onRelogin} />);
    expect(screen.getByText('ログインが切れています。ログインし直すと読み込めます')).toBeTruthy();
    expect(screen.queryByText('再読み込み')).toBeNull();
    fireEvent.click(screen.getByText('ログインし直す'));
    expect(onRelogin).toHaveBeenCalledTimes(1);
    expect(onReload).not.toHaveBeenCalled();
  });

  it('ほかのエラーは番号を出して再読み込みできる', () => {
    const onReload = vi.fn();
    render(<LrtErrorBar error={{ status: 500, message: 'x' }} onReload={onReload} onRelogin={vi.fn()} />);
    expect(screen.getByText('LRT の予定は表示されていません（エラー 500）')).toBeTruthy();
    fireEvent.click(screen.getByText('再読み込み'));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('通信できなかったときはそう出す', () => {
    render(<LrtErrorBar error={{ status: null, message: 'x' }} onReload={vi.fn()} onRelogin={vi.fn()} />);
    expect(screen.getByText('LRT に接続できませんでした')).toBeTruthy();
  });
});
