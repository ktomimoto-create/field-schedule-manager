// FE動態（fe-dotai）の src/lib/alcohol/names.ts をそのまま移したもの（判定を FE動態と同じにするため、中身は変えない。origin/main 01d946b の版）。
/* eslint-disable no-irregular-whitespace -- 文面と正規表現で全角スペースを使う（FE動態と同じ中身） */
// 元データの名前の表記（姓だけ・氏名・異体字まじり）を、スリーゼロの運転者に割り当てる。副作用なし。
// 同じ姓が 2 人以上いるときは自動で決めない（行動予定表の「伊藤」で別人を数えた前例があるため）。
// 人が一度紐付けた表記は fd_ac_name_links に残り、以後はそれを優先する。

import type { AcDriver, AcNameLink, AcSource, AcUnresolved } from './types'

/** NFKC で全角英数をそろえ、空白を外し、名簿でよく混ざる異体字を常用字にそろえる */
export function normalizeName(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[\s　]/g, '')
    .replace(/髙/g, '高')
    .replace(/﨑/g, '崎')
    .replace(/邊|邉/g, '辺')
    .replace(/齋|齊/g, '斎')
}

export type Resolved =
  | { kind: 'ok'; driverId: string }
  | { kind: 'ambiguous'; candidates: string[] }
  | { kind: 'unknown' }

const fullName = (d: AcDriver) => normalizeName(d.last_name + d.first_name)

export function resolveName(raw: string, source: AcSource, drivers: AcDriver[], links: AcNameLink[]): Resolved {
  const key = normalizeName(raw)
  if (!key) return { kind: 'unknown' }
  const link = links.find(l => l.active && l.source === source && normalizeName(l.raw_name) === key)
  if (link && drivers.some(d => d.id === link.driver_id && d.status !== 'missing')) {
    return { kind: 'ok', driverId: link.driver_id }
  }
  const alive = drivers.filter(d => d.status !== 'missing')
  const byFull = alive.filter(d => fullName(d) === key)
  if (byFull.length === 1 && byFull[0]) return { kind: 'ok', driverId: byFull[0].id }
  const bySurname = alive.filter(d => normalizeName(d.last_name) === key)
  if (byFull.length === 0 && bySurname.length === 1 && bySurname[0]) return { kind: 'ok', driverId: bySurname[0].id }
  // 姓と名の頭だけ（「杉本龍」= 杉本 龍哉）。1 人に決まるときだけ
  if (byFull.length === 0 && bySurname.length === 0) {
    const byPrefix = alive.filter(d => {
      const last = normalizeName(d.last_name)
      return last && key.startsWith(last) && key.length > last.length && normalizeName(d.first_name).startsWith(key.slice(last.length))
    })
    if (byPrefix.length === 1 && byPrefix[0]) return { kind: 'ok', driverId: byPrefix[0].id }
  }
  const candidates = [...new Set([...byFull, ...bySurname].map(d => d.id))]
  return candidates.length > 1 ? { kind: 'ambiguous', candidates } : { kind: 'unknown' }
}

/** Fun-navi の利用目的のような自由な文から名前を拾う。区切り文字で分け、敬称を外して 1 語ずつ割り当てる */
export function findNamesInText(
  text: string,
  source: AcSource,
  drivers: AcDriver[],
  links: AcNameLink[],
): { driverIds: string[]; unresolved: AcUnresolved[]; others?: string[] } {
  const trimmed = text.trim()
  if (!trimmed) return { driverIds: [], unresolved: [] }
  // Fun-navi の利用目的は「E事業部施工班 佐藤使用」のように部署名と「使用」が付くので外してから分ける
  const tokens = trimmed
    .normalize('NFKC')
    .replace(/エンジニアリング事業部|コーポレート本部|E\s*事業部|事業部|施工班|障害班|班/g, ' ')
    .split(/[\s　、,，・/／()（）［］[\]＋+&＆：:]+/)
    .map(t => t.replace(/(使用|利用|さん|様|君|氏)$/, ''))
    // 「予約：杉本龍」の「予約」のような見出しの語は外す
    .filter(t => !/^(予約|使用者|利用者|運転者)$/.test(t))
    .filter(Boolean)
  const driverIds: string[] = []
  const unresolved: AcUnresolved[] = []
  // 運転者に当たらなかった語（他部署の人の名前など）。予約を基本利用者に付けるかどうかの判断に使う
  const others: string[] = []
  for (const t of tokens) {
    const r = resolveName(t, source, drivers, links)
    if (r.kind === 'ok') {
      if (!driverIds.includes(r.driverId)) driverIds.push(r.driverId)
    } else if (r.kind === 'ambiguous') {
      unresolved.push({ source, raw: t, candidates: r.candidates })
    } else {
      others.push(t)
    }
  }
  // 運転者が誰も見つからない文（他部署の予約・荷物運びなど）は未解決に出さない。画面のお知らせが増えすぎるため
  return others.length ? { driverIds, unresolved, others } : { driverIds, unresolved }
}
