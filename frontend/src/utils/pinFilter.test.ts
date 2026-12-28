import { describe, expect, it } from 'vitest';
import { isPinShown, type PinFilter } from './pinFilter';

const shown = (stage: Parameters<typeof isPinShown>[1], result: string | null) =>
  (['all', 'open', 'done'] as PinFilter[]).filter(f => isPinShown(f, stage, result));

describe('訪問先のピンの絞り込み', () => {
  it('これから・移動中・作業中は未完了に出す', () => {
    expect(shown('todo', null)).toEqual(['all', 'open']);
    expect(shown('moving', '')).toEqual(['all', 'open']);
    expect(shown('working', null)).toEqual(['all', 'open']);
  });
  it('完了と NG は完了に出す', () => {
    expect(shown('done', '完了')).toEqual(['all', 'done']);
    expect(shown('done', null)).toEqual(['all', 'done']);
    expect(shown('todo', 'NG')).toEqual(['all', 'done']);
  });
  it('キャンセルは「すべて」のときだけ出す', () => {
    expect(shown('todo', 'キャンセル')).toEqual(['all']);
  });
});
