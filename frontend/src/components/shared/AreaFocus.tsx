import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { areaFocusCss, areaNameOfKey, loadAreaNeighbors, neighborsOf, type AreaNeighbors } from '../../utils/areaNeighbors';
import './AreaFocus.css';

type Focus = { key: string; color: string; near: AreaNeighbors | null; failed?: boolean };

/**
 * エリアの札（data-place の付いたもの）を押すと、そのエリアと隣の区・市の札を目立たせ、ほかを薄くする。
 * 2026-12-28 上田さん「エリアで、押したら隣の区とかが強調するようにしたい」「行動予定と月間予定ね」。
 * もう一度押す・×・Esc で戻す。日付を変えても、行動予定と月間予定を行き来しても残す（空いている日を探せるように）
 */
export const AreaFocus: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const [focus, setFocus] = useState<Focus | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const onClick = (e: MouseEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || !(e.target instanceof Element)) return;
      const chip = e.target.closest<HTMLElement>('[data-place]');
      const key = chip?.dataset.place;
      if (!chip || !key) return;
      // カードの札を押したときに、カードを押した扱いにしない（表のセルの選択はマウスを押した時に済んでいる）
      e.stopPropagation();
      const color = chip.style.getPropertyValue('--place-color');
      setFocus(prev => (prev?.key === key ? null : { key, color, near: null }));
      loadAreaNeighbors().then(
        index => setFocus(prev => (prev?.key === key ? { ...prev, near: neighborsOf(key, index) } : prev)),
        () => setFocus(prev => (prev?.key === key ? { ...prev, failed: true } : prev)),
      );
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // 予定の画面を開いているとき・文字を打っているときの Esc は、そちらのもの
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
      setFocus(null);
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [enabled]);

  if (!enabled || !focus) return null;
  const { near } = focus;
  return (
    <>
      <style>{areaFocusCss(focus.key, near?.keys ?? [])}</style>
      <div className="area-focus-bar" role="status" style={{ '--place-color': focus.color } as React.CSSProperties}>
        <span className="area-focus-name"><span className="area-focus-dot" aria-hidden />{areaNameOfKey(focus.key)}</span>
        <span className="area-focus-near">
          {near ? (near.names.length ? <><b>隣</b>{near.names.join('・')}</> : '隣の区・市が見つかりません')
            : focus.failed ? '隣の一覧を読めませんでした' : ''}
        </span>
        <button type="button" className="area-focus-close" onClick={() => setFocus(null)} title="強調をやめる（Esc）" aria-label="強調をやめる">
          <X size={16} aria-hidden />
        </button>
      </div>
    </>
  );
};
