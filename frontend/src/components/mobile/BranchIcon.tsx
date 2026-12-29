import type { Branch } from '../../types'

/** 拠点の印。東＝東京タワー、西＝大阪城。ボトムタブのアイコン（tabIcons.ts）と同じ塗りつぶしにそろえる。
    小さく出してもつぶれないよう、段は少なく太くする */
const PATHS: Record<Branch, string> = {
  // 先端と塔・展望台・脚
  tokyo:
    'M11.2 1h1.6v3.3h.6l1.1 6.3H9.5l1.1-6.3h.6z' +
    'M8 11.6h8v2.3H8z' +
    'M8.2 14.9h7.6l3.7 8.1h-4.2c-.3-2.1-1.6-3.4-3.3-3.4S9 20.9 8.7 23H4.5z',
  // しゃちほこの付いた屋根・壁・下の屋根・石垣と門
  osaka:
    'M6.5 1.8l2.2 1.5h6.6l2.2-1.5-.3 3 2.8 3.5H4l2.8-3.5z' +
    'M7 9.3h10v2.5H7z' +
    'M5.7 12.8h12.6l3.7 3.9H2z' +
    'M4 17.7h16V23h-5.5v-1.8a2.5 2.5 0 0 0-5 0V23H4z',
}

export default function BranchIcon({ branch, size = 30 }: { branch: Branch; size?: number }) {
  return (
    <svg className={`m-branch-ico is-${branch}`} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={PATHS[branch]} />
    </svg>
  )
}
