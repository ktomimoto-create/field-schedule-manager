import type { ComponentProps } from 'react';
import { StaffAvatar } from '../ScheduleCards';
import type { LeaveGroup, LeavePerson } from '../../utils/leavePeople';
import { PersonHover } from './PersonHover';
import './LeaveGroups.css';

type HoverProps = Omit<ComponentProps<typeof PersonHover>, 'children'>;

/** 公休の人（外勤・内勤の枠に分けて顔＋名前）。行動予定と月間予定で同じ見た目にする（2026-12-28 上田さん） */
export const LeaveGroups = ({ groups, hoverProps }: {
  groups: LeaveGroup[];
  /** 情報カードに出すもの（その日の件数など）。省略すると名簿の情報だけ */
  hoverProps?: (p: LeavePerson) => HoverProps;
}) => (
  <>
    {groups.map(g => (
      <span key={g.key} className="leave-group" role="group" aria-label={`公休（${g.label}）`}>
        <span className="leave-group-label">{g.label}</span>
        {g.people.map(p => (
          <PersonHover key={p.name} {...(hoverProps?.(p) ?? { member: p.member, profile: p.profile, name: p.member?.name || p.name })}>
            <StaffAvatar member={p.member} name={p.name} size={18} faceUrl={p.profile?.avatar_url} />
            <span className="leave-group-name">{p.name}</span>
          </PersonHover>
        ))}
      </span>
    ))}
  </>
);
