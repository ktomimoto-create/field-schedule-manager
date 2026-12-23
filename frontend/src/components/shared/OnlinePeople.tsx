import React from 'react';
import type { OnlineGroups, OnlinePerson } from '../../utils/onlinePeople';
import { formatLastLogin } from '../../utils/lastLogin';
import { PRESENCE_LABEL } from '../../utils/presenceState';
import { PersonHover } from './PersonHover';
import { PresenceDot } from './PresenceDot';
import './OnlinePeople.css';

/**
 * いま Waypoint を開いている人の顔のアイコン（見ている拠点の側だけ。東＝東京・西＝大阪）。行動予定の表示の切り替えの段の右（本日の残件数の上）に置く。
 * 顔の右下の丸が状態（緑＝オンライン・琥珀＝退席中）。自分も他の人も同じ付け方（2026-12-23）。
 * 顔にカーソルを乗せると、人の情報カード（PersonHover）が出る。並びきらない分は「+3」にまとめ、乗せると名前を出す
 */
const MAX_FACES = 8;

const Face: React.FC<{ p: OnlinePerson }> = ({ p }) => (
  <PersonHover
    member={p.member}
    name={p.name}
    presence={{
      state: p.state,
      detail: p.state === 'away' && p.activeAt != null ? `最後の操作 ${formatLastLogin(new Date(p.activeAt).toISOString())}` : undefined,
    }}
  >
    <span className="online-face-wrap" role="img" aria-label={`${p.shortName}${p.isMe ? '（自分）' : ''} ${PRESENCE_LABEL[p.state]}`}>
      <span className={`online-face${p.state === 'away' ? ' is-away' : ''}`}>
        {p.member?.avatar_url ? (
          <img src={p.member.avatar_url} alt="" />
        ) : (
          <span className="online-face-initial" aria-hidden>{p.shortName.substring(0, 1)}</span>
        )}
      </span>
      <PresenceDot state={p.state} className="online-face-dot" />
    </span>
  </PersonHover>
);

const Group: React.FC<{ label: string; title: string; people: OnlinePerson[] }> = ({ label, title, people }) => {
  const shown = people.slice(0, MAX_FACES);
  const rest = people.slice(MAX_FACES);
  const away = people.filter(p => p.state === 'away').length;
  return (
    <div className={`online-group${people.length ? '' : ' is-empty'}`} title={people.length ? undefined : `${title}：いまオンラインの人はいません`}>
      <span className="online-group-label" title={`${title}：オンライン ${people.length - away} 人・退席中 ${away} 人`}>
        <span className="online-dot" aria-hidden />
        {label}
        <span className="online-count">{people.length}</span>
      </span>
      {shown.length > 0 && (
        <span className="online-faces">
          {shown.map(p => <Face key={p.key} p={p} />)}
          {rest.length > 0 && (
            <span className="online-face online-more" title={rest.map(p => (p.state === 'away' ? `${p.shortName}（退席中）` : p.shortName)).join('、')}>+{rest.length}</span>
          )}
        </span>
      )}
    </div>
  );
};

/** 見ている拠点の側だけを出す（東京を見ているときは東だけ、大阪は西だけ。2026-12-21 上田さん「東開いてるときは西見えなくて良い」） */
export const OnlinePeople: React.FC<{ groups: OnlineGroups; branch: 'tokyo' | 'osaka' }> = ({ groups, branch }) => (
  <div className="online-people" aria-label="いまオンラインの人">
    {branch === 'osaka'
      ? <Group label="西" title="大阪" people={groups.west} />
      : <Group label="東" title="東京" people={groups.east} />}
  </div>
);
