import React from 'react';
import { Pencil, Plus } from 'lucide-react';
import type { Staff } from '../../types';
import { getFullName, getShortName } from '../../types';
import { companyLabel, textEm } from '../../utils/halfKana';
import { fcPropertyUrl, fcRequestUrl } from '../../utils/fcLink';
import { placeToneTitle, prefShortLabel } from '../../utils/placeTone';
import { workTypeKey } from '../../utils/scheduleDisplay';
import type { PlaceLabel } from '../../utils/usePlaceLabel';
import { placeKeyOf } from '../../utils/areaNeighbors';
import type { TypeBox } from '../../utils/unitSpec';

// 表の 1 行のセルの中身（行動予定表と月間予定表で同じ見た目にするための共通の部品。2026-12-22 上田さん
// 「月間予定表は行動予定表をベースにしたい」）。見た目の CSS は GridView.css（.grid-chip・.name-badge など）。

/** 予定に入っていない値を物件マスタから出しているときの、ツールチップの添え書き */
const masterNote = (fromMaster: boolean): string => (fromMaster ? '（物件マスタから）' : '');

/** タイプのバッジ。予定が空なら物件マスタの値、それも無ければ何も出さない */
export const TypeChip: React.FC<{ value: TypeBox }> = ({ value: { type, typeFromMaster } }) =>
  type ? <span className="grid-chip" title={`タイプ: ${type}${masterNote(typeFromMaster)}`}>{type}</span> : null;

/** BOX のバッジ（「追加」の印の BOX は出さない。追加は物件名の横の AddedBadge で出す） */
export const BoxChip: React.FC<{ value: TypeBox }> = ({ value: { box, boxFromMaster } }) =>
  box ? <span className="grid-chip is-box" title={`BOX: ${box}${masterNote(boxFromMaster)}`}>{box}</span> : null;

/** 種別のバッジ（障害＝橙・2 次＝紫などの色分け） */
export const WorkTypeChip: React.FC<{ workType: string | null | undefined }> = ({ workType }) => {
  const t = (workType || '').trim();
  return t ? (
    <span className={`grid-chip wt-chip wt-${workTypeKey(workType)}`} title={`種別: ${workType}`}>{workType}</span>
  ) : null;
};

/** エリアのバッジ（県ごとの色の丸・枠・薄い地。カードと同じ色）。押すと隣の区・市も目立つ（AreaFocus）。noFocus は、ほかの物を押すための行の中に出すとき */
export const PlaceChip: React.FC<{ place: PlaceLabel; noFocus?: boolean }> = ({ place, noFocus }) =>
  place ? (
    <span className="grid-place-chip" data-place={(!noFocus && placeKeyOf(place)) || undefined} title={placeToneTitle(place)} style={{ '--place-color': place.color } as React.CSSProperties}>
      <span className="grid-place-dot" aria-hidden="true" />
      <span className="grid-place-text">{place.areaLabel || place.prefLabel}</span>
    </span>
  ) : null;

/** 県別のバッジ（色はエリアのバッジと同じ県の色。丸いエリアの札と見分けられるよう、四角で丸印なし） */
export const PrefChip: React.FC<{ place: PlaceLabel }> = ({ place }) =>
  place?.prefLabel ? (
    <span className="grid-chip pref-chip" title={`県別: ${place.prefLabel}`} style={{ '--chip': place.color } as React.CSSProperties}>{prefShortLabel(place.prefLabel)}</span>
  ) : null;

/**
 * 人の札（顔写真と名前を 1 つのバッジに。写真が無ければ頭文字）。
 * fitReservePx を渡すと、列に入らない長い名前の文字を小さくする（親に container-type: inline-size が要る。
 * 値は札の中の名前以外の幅＝顔・すき間・余白と、札の横に並べるものの幅）。
 * full を付けると姓名で出す（行動予定表の対応者。2026-12-22 上田さん「大阪のほうが名前出ていない（名字だけ）」）。
 * 姓名は 11px より小さくせず、入らなければ姓と名で 2 行にする（.name-badge-text の word-break: keep-all）
 * compact は細い列（行動予定表の同行者）用。すき間を詰めて文字を列の幅に合わせ、それでも入らない狭さでは顔を省いて名前を全部見せる
 * （.name-badge.is-compact。親に container-type: inline-size が要る。2026-12-25 上田さん「同行者見切れてる、枠と名前が触れてる」）
 * 名簿に無い長い名前（委託の会社名）のカタカナは半角で出す（companyLabel。2026-12-23 上田さん「委託に行を広く使わせたくない」）
 */
export const NameBadge: React.FC<{ name: string; member?: Staff; fitReservePx?: number; full?: boolean; compact?: boolean }> = ({ name, member, fitReservePx, full, compact }) => {
  const shortName = getShortName(name);
  const fullLabel = full ? getFullName(name) : shortName;
  const label = member ? fullLabel : companyLabel(fullLabel);
  const fit = `min(0.8rem, calc((100cqw - ${fitReservePx}px) / ${textEm(label)}))`;
  const len = textEm(label);
  const style = compact
    ? ({ '--len': len } as React.CSSProperties)
    : fitReservePx === undefined
    ? undefined
    : { fontSize: full ? `max(11px, ${fit})` : fit };
  return (
    <span className={`name-badge${full ? ' is-full' : ''}${compact ? ' is-compact' : ''}${compact && len >= 3 ? ' is-long' : ''}`} style={style} title={label !== fullLabel ? fullLabel : undefined}>
      {member?.avatar_url ? (
        <img className="name-badge-face" src={member.avatar_url} alt="" />
      ) : (
        <span className="name-badge-face is-initial" aria-hidden>{shortName.substring(0, 1)}</span>
      )}
      <span className="name-badge-text">{label}</span>
    </span>
  );
};

// リンクを押したときに、セルの選択・編集（mousedown・ダブルクリック）を始めない
const stopCellEvents = {
  onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
  onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
};

/** 依頼番号。押すと FC の依頼の画面を別のタブで開く（社内ネットのみ）。開けない番号は文字だけ */
export const FcRequestNumber: React.FC<{ requestNumber: string | null | undefined; unitNumber?: string | null }> = ({ requestNumber, unitNumber }) => {
  const url = fcRequestUrl(requestNumber, unitNumber);
  return url ? (
    <a className="fc-request-link" href={url} target="_blank" rel="noopener noreferrer" title="FC でこの依頼を開く（社内ネットのみ）" {...stopCellEvents}>
      {requestNumber}
    </a>
  ) : (
    <>{requestNumber}</>
  );
};

/** 物件名。号機があれば押すと FC の物件情報を開く（社内ネットのみ）。LRT の予定はリンクにしない */
export const FcPropertyName: React.FC<{ propertyName: string | null | undefined; unitNumber?: string | null; isLrt?: boolean }> = ({ propertyName, unitNumber, isLrt }) => {
  const url = !isLrt ? fcPropertyUrl(unitNumber) : null;
  return url && propertyName ? (
    <a className="fc-property-link" href={url} target="_blank" rel="noopener noreferrer" title={`FC でこの物件（号機 ${unitNumber}）を開く（社内ネットのみ）`} {...stopCellEvents}>
      {propertyName}
    </a>
  ) : (
    <>{propertyName}</>
  );
};

/** 区分（FTS・委託・未定）の札 */
export const DivisionChip: React.FC<{ division: string }> = ({ division: d }) => (
  <span className={`grid-chip division-chip${d === '委託' ? ' is-consign' : d === '未定' ? ' is-undecided' : ''}`} title={`区分: ${d}`}>{d}</span>
);

/**
 * 「人ごとにまとめる」表示の、左端の人の枠の見出し（顔写真と名前・区分のバッジ・その人の予定の追加）。
 * 行動予定表（GridView）と月間予定表（CalendarView）で同じ見た目。
 * wrapName を渡すと、名前を包む（行動予定表は人の情報の吹き出し PersonHover で包む）。担当の無い枠（担当なし・キャンセル）は包まない
 */
export const PersonBlockHead: React.FC<{
  member?: Staff;
  /** 枠の人の名前（担当の名前。担当なし・キャンセルの枠は空） */
  name: string;
  kind: 'staff' | 'name' | 'none' | 'cancel';
  divisions: string[];
  /** 区分の札の右に並べる移動（車両の番号・電車など。枠なし） */
  transports?: React.ReactNode[];
  /** 姓名で出す（NameBadge の full と同じ。2026-12-22 上田さん「大阪のほうが名前出ていない（名字だけ）」） */
  full?: boolean;
  /** 渡したときだけ、名前の右に「この人の予定を追加」の＋を出す */
  onAdd?: () => void;
  /** 渡したときだけ、名簿に無い人の名前を押して、枠の予定の対応者をまとめて直せる */
  onRename?: (anchor: HTMLElement) => void;
  wrapName?: (node: React.ReactNode, member: Staff | undefined, name: string) => React.ReactNode;
}> = ({ member, name, kind, divisions, transports = [], full, onAdd, onRename, wrapName }) => {
  const short = name ? getShortName(name) : '';
  const shown = name ? (full ? getFullName(name) : short) : '';
  const label = kind === 'cancel' ? 'キャンセル' : kind === 'none' ? '担当なし' : shown;
  const wrap = (node: React.ReactNode) => (wrapName ? wrapName(node, member, member?.name || name) : node);
  return (
    <div className="person-block-head">
      {member ? (
        wrap(
          <span className="person-block-name">
            {member.avatar_url ? (
              <img className="name-badge-face" src={member.avatar_url} alt="" />
            ) : (
              <span className="name-badge-face is-initial" aria-hidden>{short.substring(0, 1)}</span>
            )}
            <span className="person-block-name-text">{shown}</span>
          </span>
        )
      ) : kind === 'name' ? (
        // 名簿に無い人（委託の会社名・「トーヨー」など）も、頭文字の丸を付けて名簿の人と同じ形の札にする
        // （2026-12-22 上田さん「トーヨーとかもアイコン、名前にしたほうがよいのでは？」）。
        // 長い会社名のカタカナは半角にし、それでも枠に入らなければ 10px まで小さくして 1 段に収める（2026-12-23 上田さん「委託に行を広く使わせたくない」）
        wrap(
          <span
            className={`person-block-name${onRename ? ' is-editable' : ''}`}
            title={[companyLabel(shown) !== shown ? shown : '', onRename ? '押すと、この枠の対応者をまとめて直せます' : ''].filter(Boolean).join('\n') || undefined}
            {...(onRename ? {
              role: 'button',
              tabIndex: 0,
              'aria-label': `${shown} の対応者の名前をまとめて直す`,
              onClick: (e: React.MouseEvent<HTMLElement>) => { e.stopPropagation(); onRename(e.currentTarget); },
              onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
              onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onRename(e.currentTarget); }
              },
            } : {})}
            style={{ fontSize: `max(10px, min(13px, calc((100cqw - ${onAdd ? 53 : 27}px) / ${textEm(companyLabel(shown))})))` }}
          >
            <span className="name-badge-face is-initial" aria-hidden>
              <span className="person-block-initial">{short.substring(0, 1)}</span>
              {onRename && <Pencil size={12} className="person-block-pencil" />}
            </span>
            <span className="person-block-name-text">{companyLabel(shown)}</span>
          </span>
        )
      ) : (
        <span className="person-block-name is-muted"><span className="person-block-name-text">{label}</span></span>
      )}
      {divisions.length + transports.length > 0 && (
        <span className="person-block-meta">
          {divisions.map(d => <DivisionChip key={d} division={d} />)}
          {transports}
        </span>
      )}
      {onAdd && (
        <button
          type="button"
          className="grid-add-same"
          title={`${short} さんの予定を追加`}
          aria-label={`${short} さんの予定を追加`}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onAdd(); }}
        >
          <Plus size={12} />
        </button>
      )}
    </div>
  );
};
