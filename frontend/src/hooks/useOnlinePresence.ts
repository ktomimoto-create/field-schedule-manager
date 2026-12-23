import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import type { OnlinePresence, PresenceState } from '../utils/presenceState';
import type { MyPresence } from './usePresenceState';

/** 1 つのタブの状態の知らせ */
interface StateMessage {
  key: string;
  state: PresenceState;
  activeAt: number;
}

type ChannelClient = Pick<typeof supabase, 'channel'>;

/**
 * いま Waypoint を開いている人の一覧と、その人の状態。まだ届いていないときは null。
 * - 開いている・閉じた: Realtime の presence。登録（track）は 1 つのタブにつき 1 回だけ。送り直すと、見ている側に前の中身が残り、
 *   閉じたあとも消えないことがある（2026-12-23 に実測）。
 * - オンライン・退席中・オフライン: broadcast で、変わったときだけ送る。あとから開いた人は hello を送り、オンラインではないタブだけが答える
 *   （何も届かないタブはオンライン。状態を送らない古い画面も同じ）。
 */
export function useOnlinePresence(
  email: string | undefined,
  name: string,
  tabKey: string,
  mine: MyPresence,
  client: ChannelClient = supabase,
): OnlinePresence[] | null {
  const [people, setPeople] = useState<OnlinePresence[] | null>(null);
  const mineRef = useRef(mine);
  const sendRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    mineRef.current = mine;
    sendRef.current?.();
  }, [mine]);

  useEffect(() => {
    if (!email) return;
    const states = new Map<string, StateMessage>();
    const channel = client.channel('waypoint-online', { config: { presence: { key: tabKey } } });
    const refresh = () => {
      const list: OnlinePresence[] = [];
      for (const [key, metas] of Object.entries(channel.presenceState<OnlinePresence>())) {
        const p = metas[metas.length - 1];
        if (!p) continue;
        const s = key === tabKey ? mineRef.current : states.get(key);
        list.push({ email: p.email, name: p.name, state: s?.state, activeAt: s?.activeAt });
      }
      setPeople(list);
    };
    const warn = (err: unknown) => console.warn('Online presence error:', err);
    const sendMine = () => {
      channel.send({ type: 'broadcast', event: 'state', payload: { key: tabKey, ...mineRef.current } satisfies StateMessage }).catch(warn);
    };
    channel
      .on('presence', { event: 'sync' }, refresh)
      .on('broadcast', { event: 'state' }, ({ payload }) => {
        const m = payload as StateMessage;
        if (!m?.key) return;
        states.set(m.key, m);
        refresh();
      })
      .on('broadcast', { event: 'hello' }, () => {
        if (mineRef.current.state !== 'online') sendMine();
      })
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        // つなぎ直したときは、切れている間に変わった分を聞き直す
        states.clear();
        sendRef.current = () => { sendMine(); refresh(); };
        channel.track({ email, name, at: Date.now() }).catch(warn);
        channel.send({ type: 'broadcast', event: 'hello', payload: {} }).catch(warn);
        if (mineRef.current.state !== 'online') sendMine();
      });
    return () => {
      sendRef.current = null;
      channel.unsubscribe();
    };
  }, [email, name, tabKey, client]);

  return people;
}
