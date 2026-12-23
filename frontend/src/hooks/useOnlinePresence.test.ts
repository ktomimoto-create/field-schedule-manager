import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useOnlinePresence } from './useOnlinePresence'
import type { MyPresence } from './usePresenceState'

type Handler = (m: { payload: unknown }) => void

const fakeClient = () => {
  const handlers: Record<string, Handler> = {}
  let presence: Record<string, object[]> = {}
  let onStatus: (s: string) => void = () => undefined
  const channel = {
    on: (type: string, filter: { event: string }, fn: Handler) => { handlers[`${type}:${filter.event}`] = fn; return channel },
    subscribe: (fn: (s: string) => void) => { onStatus = fn; return channel },
    presenceState: () => presence,
    track: vi.fn().mockResolvedValue('ok'),
    send: vi.fn().mockResolvedValue('ok'),
    unsubscribe: vi.fn(),
  }
  return {
    channel,
    client: { channel: () => channel } as unknown as Parameters<typeof useOnlinePresence>[4],
    subscribed: () => act(() => onStatus('SUBSCRIBED')),
    sync: (p: Record<string, object[]>) => act(() => { presence = p; handlers['presence:sync']({ payload: null }) }),
    receive: (event: string, payload: unknown) => act(() => handlers[`broadcast:${event}`]({ payload })),
    sentStates: () => channel.send.mock.calls.map(c => c[0]).filter(m => m.event === 'state').map(m => m.payload),
  }
}

const setup = () => {
  const f = fakeClient()
  const h = renderHook(({ mine }) => useOnlinePresence('me@fts.co.jp', '自分', 'tab-me', mine, f.client), {
    initialProps: { mine: { state: 'online', activeAt: 1 } as MyPresence },
  })
  f.subscribed()
  return { f, h }
}

describe('useOnlinePresence', () => {
  it('登録は 1 回だけで、状態が変わったら broadcast で送る', () => {
    const { f, h } = setup()
    h.rerender({ mine: { state: 'away', activeAt: 1 } })
    h.rerender({ mine: { state: 'offline', activeAt: 1 } })
    expect(f.channel.track).toHaveBeenCalledTimes(1)
    expect(f.sentStates()).toEqual([
      { key: 'tab-me', state: 'away', activeAt: 1 },
      { key: 'tab-me', state: 'offline', activeAt: 1 },
    ])
  })

  it('一覧に、知らせの届いたタブの状態と自分の状態を付ける。閉じた人は消える', () => {
    const { f, h } = setup()
    expect(h.result.current).toBeNull()
    f.sync({ 'tab-a': [{ email: 'a@fts.co.jp' }], 'tab-old': [{ email: 'old@fts.co.jp' }], 'tab-me': [{ email: 'me@fts.co.jp' }] })
    f.receive('state', { key: 'tab-a', state: 'away', activeAt: 5 })
    h.rerender({ mine: { state: 'away', activeAt: 1 } })
    expect(h.result.current?.map(p => [p.email, p.state])).toEqual([
      ['a@fts.co.jp', 'away'], ['old@fts.co.jp', undefined], ['me@fts.co.jp', 'away'],
    ])
    f.sync({ 'tab-me': [{ email: 'me@fts.co.jp' }] })
    expect(h.result.current?.map(p => p.email)).toEqual(['me@fts.co.jp'])
  })

  it('あとから開いた人の hello には、オンラインではないときだけ答える', () => {
    const { f, h } = setup()
    f.receive('hello', {})
    expect(f.sentStates()).toEqual([])
    h.rerender({ mine: { state: 'away', activeAt: 1 } })
    f.receive('hello', {})
    expect(f.sentStates()).toHaveLength(2)
  })
})
