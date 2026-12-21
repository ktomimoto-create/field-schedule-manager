import React from 'react';
import type { OnlineGroups, OnlinePerson } from '../../utils/onlinePeople';
import { PersonHover } from './PersonHover';
import './OnlinePeople.css';

/**
 * いま Waypoint を開いている人の顔のアイコン（見ている拠点の側だけ。東＝東京・西＝大阪）。行動予定の表示の切り替えの段の右（本日の残件数の上）に置く。
 * 顔にカーソルを乗せると、人の情報カード（PersonHover）が出る。並びきらない分は「+3」にまとめ、乗せると名前を出す
 */
const MAX_FACES = 8;

const Face: React.FC<{ p: OnlinePerson }> = ({ p }) => (
  <PersonHover member={p.member} name={p.name}>
    <span className={`online-face${p.isMe ? ' is-me' : ''}`} aria-label={`${p.shortName}${p.isMe ? '（自分）' : ''}`}>
      {p.member?.avatar_url ? (
        <img src={p.member.avatar_url} alt="" />
      ) : (
        <span className="online-face-initial" aria-hidden>{p.shortName.substring(0, 1)}</span>
      )}
    </span>
  </PersonHover>
);

const Group: React.FC<{ label: string; title: string; people: OnlinePerson[] }> = ({ label, title, people }) => {
  const shown = people.slice(0, MAX_FACES);
  const rest = people.slice(MAX_FACES);
  return (
    <div className={`online-group${people.length ? '' : ' is-empty'}`} title={people.length ? undefined : `${title}：いまオンラインの人はいません`}>
      <span className="online-group-label" title={`${title}：いまオンライン ${people.length} 人`}>
        <span className="online-dot" aria-hidden />
        {label}
        <span className="online-count">{people.length}</span>
      </span>
      {shown.length > 0 && (
        <span className="online-faces">
          {shown.map(p => <Face key={p.key} p={p} />)}
          {rest.length > 0 && (
            <span className="online-face online-more" title={rest.map(p => p.shortName).join('、')}>+{rest.length}</span>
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
