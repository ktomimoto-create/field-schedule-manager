import { supabase } from '../supabaseClient';

export const NO_SESSION_MESSAGE = 'ログインを確かめられませんでした。通信を確かめて「データを更新」を押すか、ログインし直してください。';

/**
 * 予定・名簿を読む前に、ログインが生きているかを確かめる。無ければ投げる。
 * ログインの無い読み込みは、エラーではなく 0 件で返る（DB の権限で行が見えないだけ）ので、
 * 確かめずに読むと「予定が全部消えた」と受け取って一覧を空にしてしまう。
 * 開発の画面（npm run dev）はデモログインで見るので確かめない。
 */
export const requireSession = async (skip: boolean = import.meta.env.DEV): Promise<void> => {
  if (skip) return;
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error(NO_SESSION_MESSAGE);
};
