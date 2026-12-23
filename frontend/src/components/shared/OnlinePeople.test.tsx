import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { OnlinePeople } from './OnlinePeople'
import { groupOnline } from '../../utils/onlinePeople'
import type { Staff } from '../../types'

const st = (o: Partial<Staff>) => ({ id: 1, name: '', email: '', is_active: 1, role: 'staff', ...o }) as Staff

it('自分でも他の人でも、オンラインなら緑・退席中なら琥珀の丸を付ける', () => {
  const staff = [
    st({ id: 1, name: '農山 剛司', email: 'n@fts.co.jp', branch: 'osaka' }),
    st({ id: 2, name: '川上 秀一郎', email: 'k@fts.co.jp', branch: 'osaka' }),
  ]
  const groups = groupOnline([
    { email: 'n@fts.co.jp', state: 'online' },
    { email: 'k@fts.co.jp', state: 'away', activeAt: Date.now() - 16 * 60 * 1000 },
  ], staff, 'k@fts.co.jp')
  render(<OnlinePeople groups={groups} branch="osaka" />)
  expect(screen.getByLabelText('農山 オンライン').querySelector('.presence-dot.is-online')).toBeTruthy()
  expect(screen.getByLabelText('川上（自分） 退席中').querySelector('.presence-dot.is-away')).toBeTruthy()
  expect(screen.getByTitle('大阪：オンライン 1 人・退席中 1 人')).toBeTruthy()
})
