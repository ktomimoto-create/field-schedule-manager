import { AlertCircle } from 'lucide-react';
import './DayCloseReminderBar.css';

interface Props {
  /** LRT の予定を読めなかった理由（status: HTTP の番号。通信できなかったときは null） */
  error: { status: number | null; message: string };
  /** 読み直す */
  onReload: () => void;
  /** ログインし直す（401 のとき。この端末だけログアウトしてログイン画面へ） */
  onRelogin: () => void;
}

/**
 * LRT の予定を読めなかったときの帯。完了確定していない日の帯と同じ形で、その上に並べる（2026-12-22 上田さん）。
 * 401 はログインが切れているとき（ほかの端末でログアウトしたときなど）で、読み直しても直らないのでログインし直してもらう。
 */
export function LrtErrorBar({ error, onReload, onRelogin }: Props) {
  const expired = error.status === 401;
  const detail = expired
    ? 'ログインが切れています。ログインし直すと読み込めます'
    : error.status == null
      ? 'LRT に接続できませんでした'
      : `LRT の予定は表示されていません（エラー ${error.status}）`;
  return (
    <div className="dcr-bar dcr-bar--danger" role="status">
      <span className="dcr-head" title={error.message}>
        <AlertCircle size={16} aria-hidden="true" />
        <span>LRT の予定を読み込めません</span>
      </span>
      <span className="dcr-note">{detail}</span>
      <span className="dcr-days">
        {expired ? (
          <button type="button" className="dcr-day" onClick={onRelogin} title="この端末だけログアウトして、ログイン画面に戻ります">
            ログインし直す
          </button>
        ) : (
          <button type="button" className="dcr-day" onClick={onReload} title="LRT の予定をもう一度読み込みます">
            再読み込み
          </button>
        )}
      </span>
    </div>
  );
}
