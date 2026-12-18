// 予定の画面（ScheduleModal）で使う、画面に依らない処理

/** 畳んだ「詳細」に入れている項目（号機から自動で入る・たまにしか使わないもの） */
export interface DetailsFields {
  box: string;
  type: string;
  area: string;
  prefecture: string;
  division: string;
  transport: string;
}

/**
 * 畳んだ「詳細」に 1 行で出す中身。入っている項目だけを「・」でつなぐ。
 * 例: 「BOX 5・H・江東区・東京都・FTS・車」
 */
export const detailsSummaryText = (f: DetailsFields): string => {
  const t = (v: string) => (v || '').trim();
  return [t(f.box) && `BOX ${t(f.box)}`, t(f.type), t(f.area), t(f.prefecture), t(f.division), t(f.transport)]
    .filter(Boolean)
    .join('・');
};
