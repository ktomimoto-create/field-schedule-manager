import { describe, expect, it } from 'vitest'
import { formatTsvCell, parsePastedText, parseTSV, toClipboardText } from './gridClipboard'

describe('toClipboardText', () => {
  it('1 マスだけなら改行があってもそのまま（"..." で囲まない）', () => {
    expect(toClipboardText([['外部着荷表示ユニット\n※現地。\n"至急"']])).toBe('外部着荷表示ユニット\n※現地。\n"至急"')
  })

  it('1 マスが空なら空文字', () => {
    expect(toClipboardText([[null]])).toBe('')
    expect(toClipboardText([[undefined]])).toBe('')
  })

  it('2 マス以上は TSV（改行を含むセルは "..." で囲む）', () => {
    expect(toClipboardText([['FTS', 'a\nb'], ['委託', 'c']])).toBe('FTS\t"a\nb"\n委託\tc')
  })

  it('数字もそのまま文字にする', () => {
    expect(toClipboardText([[1592]])).toBe('1592')
  })
})

describe('formatTsvCell', () => {
  it('" は "" にして囲む', () => {
    expect(formatTsvCell('a"b')).toBe('"a""b"')
  })
  it('null は空', () => {
    expect(formatTsvCell(null)).toBe('')
  })
})

describe('parsePastedText', () => {
  it('直前に 1 マスだけコピーした文字なら、改行があっても 1 マス', () => {
    const t = '1行目\n2行目'
    expect(parsePastedText(t, t)).toEqual([['1行目\n2行目']])
  })

  it('別の文字なら TSV として分ける', () => {
    expect(parsePastedText('a\tb\nc\td', '1行目\n2行目')).toEqual([['a', 'b'], ['c', 'd']])
    expect(parsePastedText('a\nb', null)).toEqual([['a'], ['b']])
  })

  it('TSV の "..." の中の改行はセルの中身', () => {
    expect(parseTSV('"a\nb"\tc')).toEqual([['a\nb', 'c']])
  })

  it('空の 1 マスは何も貼らない', () => {
    expect(parsePastedText('  ', '  ')).toEqual([])
  })
})
