// 予定の画面（ScheduleModal）で使う、画面に依らない処理

export interface DetailsFields {
  box: string;
  type: string;
  area: string;
  prefecture: string;
  division: string;
  transport: string;
  timeLimit: string;
  disorderType: string;
  level: string;
  level3: string;
}

/**
 * 畳んだ「詳細」に 1 行で出す中身。入っている項目だけを「・」でつなぐ。
 * 例: 「BOX 5・H・江東区・東京都・FTS・TIME 1h・停止関連（B）」
 */
export const detailsSummaryText = (f: DetailsFields): string => {
  const t = (v: string) => (v || '').trim();
  const lv = t(f.level3) || t(f.level);
  return [
    t(f.box) && `BOX ${t(f.box)}`,
    t(f.type),
    t(f.area),
    t(f.prefecture),
    t(f.division),
    t(f.transport),
    t(f.timeLimit) && `TIME ${t(f.timeLimit)}`,
    t(f.disorderType) && (lv ? `${t(f.disorderType)}（${lv}）` : t(f.disorderType)),
  ]
    .filter(Boolean)
    .join('・');
};
