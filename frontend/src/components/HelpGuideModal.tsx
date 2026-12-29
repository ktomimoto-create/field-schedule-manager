import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Search, 
  X, 
  ChevronDown, 
  ChevronUp, 
  Lightbulb, 
  Info,
  CheckCircle2,
  MessageSquare,
  Sparkles,
  Send,
  BookOpen,
  ExternalLink
} from 'lucide-react';
import './HelpGuideModal.css';

export interface HelpGuideItem {
  id: string;
  title: string;
  category: 'screens' | 'bulk' | 'schedule' | 'import' | 'print' | 'coworker' | 'rules';
  categoryName: string;
  targetScreen: string;
  summary: string;
  steps: string[];
  tips?: string;
  keywords: string[];
  intents?: string[]; // 自然言語の意図タグ
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  matchedGuides?: HelpGuideItem[];
  timestamp: string;
}

export const HELP_GUIDE_DATA: HelpGuideItem[] = [
  // === 新しい画面（行動予定・月間予定） ===
  {
    id: 'action-start-complete',
    title: '現地で作業を始めた・終わったことを記録したい（開始・完了）',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: 'FE画面（上の携帯のアイコン）',
    summary: '上の携帯のアイコン「FE画面」で、大きなボタンを順に押すと、時刻と場所が記録され、管理側の画面にもすぐ知らされます。',
    steps: [
      '上の携帯のアイコンを押して「FE画面」を開き、「勤務を開始する」を押します。',
      '訪問は「出発する」→「到着した」→「作業を完了した」の順に押します。研修・会議など社内の予定は「開始する」→「完了する」だけです。',
      '全部終わったら「勤務を終了する」を押します。押し間違えたら「取り消す」で直前の記録を消せます。',
      '名前の横の表のアイコン（予定の詳細）を押すと、今日の予定を表で見られます。最初は自分の予定だけで、人のアイコンで全員に切り替えられます。'
    ],
    tips: '作業者の「行動予定」は表だけです（時間軸やカードは予定管理者の画面です）。',
    keywords: ['行動予定', '開始', '完了', '記録', '現地', 'カード', '押す', '報告', 'スマホ', '携帯'],
    intents: ['開始を押す', '完了を押す', '作業記録', '結果記録']
  },
  {
    id: 'action-report-fix',
    title: '押し間違えた「開始」「完了」を直したい・結果にメモを書きたい',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: '行動予定',
    summary: 'カード右下のペンのアイコン（結果を報告・直す）から、結果報告の画面を開いて直せます。',
    steps: [
      '直したい予定のカードで、ペンのアイコン（結果を報告・直す）を押します。',
      '結果（完了・作業中・キャンセルなど）、開始・完了の時刻、メモを直して保存します。'
    ],
    tips: '進み具合は結果欄で決まります。結果を空に戻すと、カードは未着手（灰）に戻ります。',
    keywords: ['押し間違い', '訂正', '直す', '取り消し', 'メモ', '結果報告', '修正', 'ペン'],
    intents: ['開始取り消し', '完了取り消し', '結果修正']
  },
  {
    id: 'day-gantt',
    title: '全員の 1 日の動きを時間軸で見たい',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: '行動予定 ➔ カード ➔ 時間軸ボタン（PC・予定管理者）',
    summary: '「行動予定」の「カード」で、人のアイコンの右の時間軸ボタンを押すと、担当ごとに訪問のカードが時刻の位置に並びます。もう一度押すと順番どおりに詰めた並びに戻ります。',
    steps: [
      '上の「行動予定」のアイコンを押し、下のタブで「カード」を選び、時間軸ボタンを押します（携帯では「自分の予定」のカード）。',
      '実線の枠: 時刻が決まっている予定です。点線の枠: 時間の決まっていない予定を、並び順と移動の見込みから置いたものです（1 件 60 分とみなします）。',
      'カードの上の点線は移動の見込み、帯は実績（青＝移動、緑＝作業）、赤枠は指定の時刻・締切に間に合わない見込み、赤い縦線は今の時刻です。見出しの ⓘ に乗せると見方が出ます。',
      'カードをダブルクリックすると予定が開きます。'
    ],
    keywords: ['ガント', 'タイムライン', '時間軸', '全員', '1日', '帯', '点線', '実線', '赤枠', '移動', '目安', '当日'],
    intents: ['全員の予定を見る', '1日の流れ', 'ガントの見方']
  },
  {
    id: 'month-view',
    title: '月間予定で予定を見る・追加する・行動予定へ移したい',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: '月間予定（予定管理者）',
    summary: '「月間予定」では、下のタブで担当×日のカレンダーと、混み具合のヒートマップを切り替えて見られます。',
    steps: [
      '上の「月間予定」のアイコンを押し、下のタブで「カレンダー（予定の中身を見る）」か「ヒートマップ（人ごとの混み具合を見る）」を選びます。',
      'カレンダーで点線の予定は、まだ行動予定に移していない予定です。日付の見出しの矢印アイコンで、その日の分をまとめて行動予定へ移します。移す前にキャンセルになった予定は移りません。',
      '空いているマスを押すか、右上の「＋」で予定を追加します。右上のクリップボードのアイコンでスプレッドシートから貼り付けて登録できます。',
      'ヒートマップのマスを押すと内訳が出ます。内訳の右上のボタン（またはマスのダブルクリック）で、その日・その人の行動予定へ飛びます。'
    ],
    tips: '担当がメンバー一覧に無い予定は「未割当」の行に出ます。',
    keywords: ['月間予定', 'カレンダー', 'ヒートマップ', '混み具合', '行動予定へ移す', '移行', '追加', '未割当'],
    intents: ['月間の見方', '行動予定へ移す', 'ヒートマップの見方']
  },
  {
    id: 'day-close',
    title: 'その日の予定を「完了確定」して、変更できないようにするには？',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: '行動予定（表）・月間予定（完了確定）',
    summary: '予定管理者が、行動予定の表の右上の「完了確定」を押すと、確定を取り消すまで、その日・その拠点の予定は誰も変更できなくなります（管理者も同じ）。',
    steps: [
      '行動予定の表で日付を選び、右上の「完了確定」を押します。まだ終わっていない件数と管理者未確認の件数が出るので、確かめて「完了確定する」を押します。',
      '確定すると「完了確定 時刻 名前」の札が出ます。結果・時刻・内容の変更、管理者確認、追加・削除、FE画面の到着・作業完了ができなくなり、予定は見るだけで開きます。シートからの取り込みも止まります。管理者も同じです。',
      '直す必要があるときは、予定管理者が札の鍵のボタンで確定を取り消してから直し、終わったらもう一度「完了確定」を押します。',
      '月間予定の「完了確定」で、月のカレンダーに日ごと・東京／大阪ごとの確定（緑）・未確定（オレンジ）・予定なしが出ます。押すとその日の表へ移ります。'
    ],
    tips: '確定は拠点ごとです。東京の画面で押すと東京の予定だけが確定します。',
    keywords: ['完了確定', '確定', 'ロック', '締め', '変更できない', '取り消し', '月間'],
    intents: ['その日を締める', '予定をロックする', '確定した日を見る']
  },
  {
    id: 'send-back',
    title: '対応結果に不備があるとき、対応者に「差し戻す」には？',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: '行動予定（表）・スマホの今日',
    summary: '予定管理者が、完了・NG の予定にコメントを付けて対応者へ差し戻せます。対応者が「直しました」を押すと、管理者の未確認に戻ります。',
    steps: [
      '行動予定の表で結果のボタンを押し、「差し戻す」を選んで、直してほしいことを書きます。スマホは、予定を押した画面の「差し戻す」です。',
      '対応者のスマホの「今日」のいちばん上に、差し戻しとコメントが出ます。直したら「直しました」を押します（ひとことも書けます）。',
      '対応者は、スマホの「今日」の「通知を受け取る」を押しておくと、差し戻しがスマホの通知で届きます。iPhone は、ホーム画面に追加した Waypoint から開いて押します。右上の写真のメニューから、いつでも入れたり止めたりできます。',
      '管理者の未確認に戻り、結果の下に「直し済み」と出ます。よければ「確認する」、足りなければもう一度「差し戻す」を押します。',
      '表の右上の「差し戻し」を押すと、前の日の分も含めた一覧が出ます。'
    ],
    tips: '対応者に通知できなかったときは、差し戻したあとに画面でお知らせします。電話などで伝えてください。完了確定した日の予定は、確定を取り消してから差し戻します。',
    keywords: ['差し戻し', '差戻し', '通知', 'ホーム画面', '不備', 'コメント', '直しました', '確認', '報告'],
    intents: ['報告の不備を伝える', '対応者に直してもらう', '差し戻しに答える']
  },
  {
    id: 'progress-notice',
    title: '現地の「開始」「完了」の知らせはどこで見る？',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: '全画面（予定管理者）',
    summary: 'ほかの人が開始・完了を押すと、画面右下に 5 秒だけ知らせが出て、ヘッダーのベルにも履歴が残ります。',
    steps: [
      'ベルの右上の赤い数字が、まだ見ていない知らせの件数です。',
      'ベルを押すと履歴が開きます。履歴や右下の知らせを押すと、行動予定の「表」に移り、その予定の「結果」のセルに選択の枠が合います（行が少し光ります）。',
      'そのまま結果のボタンを押せば、結果を選んだり管理者確認をしたりできます。絞り込みで隠れていた予定は、絞り込みを外して出します。'
    ],
    tips: '自分の操作・別の拠点・お試しモード中の知らせは出ません。予定の画面を開いている間は右下の知らせを出しません。',
    keywords: ['通知', 'ベル', '知らせ', 'お知らせ', 'トースト', '開始', '完了', '未読'],
    intents: ['通知の見方', '完了の知らせ']
  },
  {
    id: 'view-tabs',
    title: '画面や表示を切り替えたい（カード・時間軸・表など）',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: '全画面',
    summary: '上のアイコンで画面（行動予定・月間予定・動態マップ）を選び、その下のタブで表示を切り替えます。前の表の画面も、下のタブの「表」で開けます。',
    steps: [
      '上のアイコン: 行動予定（チェックリスト）・月間予定（カレンダー）・動態マップ（ピン）。右に離れたスマホのアイコンは FE画面です。アイコンにマウスを乗せると名前が出ます。',
      '行動予定の下の切り替え（予定管理者だけ。アイコンのスイッチ）: カード（担当ごとに訪問を順番どおり横に並べる。中の時間軸ボタンで、訪問を時刻の位置に置く表示に切り替わる）／表（前の予定表）。携帯では「自分の予定」のカードもあります。作業者の「行動予定」は表だけです。',
      '月間予定の下のタブ: 「表」（月間予定表。開いたときはここ）／「カレンダー」／「ヒートマップ」／「完了確定」。',
      '月間予定表の見出しの右の切り替え: 表／カード（行動予定のカードと同じく、日ごとに担当ごとの訪問を横に並べる）。',
      '選んだタブはブラウザに覚えておくので、次に開いたときも同じ表示になります。行動予定のタブは、どれを選んでも同じ日を表示します。'
    ],
    tips: '一括操作・コピー＆ペースト・印刷・Excel 出力など、このガイドで「◯◯ ➔ 表」と書いた手順は、その下のタブで行います。前の「当日行動予定表」の担当ごとの表示は、行動予定の「カード」の時間軸ボタンに移りました。月間予定・動態マップは予定管理者だけに出ます。',
    keywords: ['切り替え', 'タブ', 'アイコン', '表示', 'ガント', 'カード', '時間軸', '表', 'カレンダー', 'ヒートマップ', 'マス目', '旧画面', '旧', '前の画面', 'グリッド', '予定表', '当日行動予定表', '月間予定表', '戻したい', '時計'],
    intents: ['表示を切り替える', '前の画面に戻す', '旧画面を出す', '表で見たい']
  },
  {
    id: 'mobile-more-menu',
    title: '更新・ダークモード・操作ガイドなどのボタンが見当たらない',
    category: 'screens',
    categoryName: '新しい画面',
    targetScreen: 'ヘッダー',
    summary: 'ダークモード・操作ガイド・拠点（東京／大阪）の切り替え・設定は、右上のアカウントのアイコンのメニューにあります。携帯の幅では、更新・お試しモードもヘッダー右上の「⋯」にまとめています。',
    steps: [
      '右上のアカウントのアイコン（自分の顔写真）を押すと、ダークモードの切り替え（名前の横のスイッチ）・管理画面（東京／大阪）・設定（開発者のみ）・更新のお知らせ・操作ガイド・ログアウトが並びます。まだ見ていない更新のお知らせがあると、顔写真の右上にオレンジの印が付きます。',
      '携帯の幅では、ヘッダー右上の「⋯」を押すと、データを更新・お試しモード（予定管理者は集計分析も）が並びます。'
    ],
    keywords: ['携帯', 'スマホ', 'ボタンがない', '更新', 'ダークモード', 'テーマ', 'メニュー', '⋯', '三点', 'アカウント', '拠点', '東京', '大阪', '設定'],
    intents: ['携帯のメニュー', 'ボタンが見つからない']
  },

  // === 複数選択・一括操作 ===
  {
    id: 'bulk-status',
    title: '複数の予定をまとめて「確定」「仮」「キャンセル」にしたい',
    category: 'bulk',
    categoryName: '複数選択・一括操作',
    targetScreen: '月間予定 ➔ 表',
    summary: 'CtrlキーやShiftキーを押しながら複数の予定行を選択し、画面下部のボタンからワンクリックでステータスを一括更新できます。',
    steps: [
      'カレンダー上で Ctrl キー（Macは Cmd）を押しながら、対象の予定行をクリックします（離れた行をいくつでも追加・解除可能）。',
      '連続する範囲を選択する場合は、最初の行をクリックした後、Shift キーを押しながら最後の行をクリックします。',
      '選択すると、画面下部の中央に「一括操作バー」が表示されます。',
      '「一括【確定】（緑）」「一括【仮】（黄）」「一括【キャンセル】（グレー）」のボタンをクリックすると、選択した予定が一括更新されます。'
    ],
    tips: '選択した行の上で右クリックして表示されるコンテキストメニューからも、一括ステータス変更が可能です。',
    keywords: ['複数選択', '一括', 'まとめて', '確定', '仮', 'キャンセル', 'ctrl', 'shift', '複数行', '選択', 'ステータス', '変更'],
    intents: ['一括確定', '一括キャンセル', '一括仮', 'まとめて変更', '複数変更', 'ステータス変更']
  },
  {
    id: 'bulk-move',
    title: '予定をキャンセルして別の日付に移動（振替）したい',
    category: 'bulk',
    categoryName: '複数選択・一括操作',
    targetScreen: '月間予定 ➔ 表',
    summary: '予定をキャンセルした際、同じ内容（物件名、号機、種別、時間、担当者等）を保ったままスムーズに別の日付へ移動・振替できます。',
    steps: [
      '移動したい予定を右クリックするか、複数選択して画面下部の一括バーの「別日へ移動」ボタンをクリックします。',
      '「別日へ移動」ダイアログが表示されます。',
      '「移動先の日付」カレンダーピッカーから、移動先の日付を選択します。',
      '「元の予定を【キャンセル】として残す（振替・履歴保持）」のチェックボックスを確認します。',
      '「別日へ移動を実行」をクリックすると、移動処理が完了します。'
    ],
    tips: 'チェックON（推奨）の場合、元の予定はキャンセルとして最下部に残り、備考欄に自動で「〇/〇へ移動」が記録されます。移動先には元の備考を引き継いだ同一内容の新規フリー予定が作成されます。チェックOFFにすると日付のみが直接スライド移動します。',
    keywords: ['別日へ移動', '移動', '別日', '振替', 'スライド', '日程変更', 'キャンセル', '日付変更', '履歴', '延期', '日延べ', '備考'],
    intents: ['別日移動', '振替', 'スライド', '延期', '日付変更', '日延べ']
  },
  {
    id: 'bulk-delete',
    title: '複数の予定をまとめて一括削除したい',
    category: 'bulk',
    categoryName: '複数選択・一括操作',
    targetScreen: '月間予定 ➔ 表',
    summary: '不要になった複数の予定を一度の操作でまとめて安全に削除できます。',
    steps: [
      'Ctrl キーまたは Shift キーを押しながら、削除したい予定行をクリックして複数選択します。',
      '画面下部の一括操作バーの「一括削除」ボタン、または右クリックメニューの「選択した予定を一括削除」をクリックします。',
      '削除確認のメッセージが表示されたら「OK」をクリックすると、一括削除されます。'
    ],
    tips: '削除前に確認ダイアログが表示されるため、誤って削除してしまう心配を防ぎます。',
    keywords: ['一括削除', 'まとめて削除', '複数削除', '削除', 'クリア', '消去', '消す'],
    intents: ['一括削除', 'まとめて消す', '消去']
  },

  // === 予定の登録・編集 ===
  {
    id: 'schedule-new',
    title: '新しい予定を追加・登録したい',
    category: 'schedule',
    categoryName: '予定の登録・編集',
    targetScreen: '月間予定 ➔ 表 / 行動予定 ➔ カード・表',
    summary: '画面右上のボタンから、物件名、号機、種別、対応者、時間などの情報を入力して新しい予定を登録できます。',
    steps: [
      '画面右上にある青い「＋ 予定を追加」ボタンをクリックします。表の対応者の欄・カード表示や時間軸の人の名前の横の「＋」から開くと、その人が最初から入っています（時間軸の空いている所をダブルクリックすると、その時刻も入ります）。',
      '右側に予定の入力欄が開きます。',
      '号機か依頼番号を入れると、物件名・エリアなどが自動で入ります。日付・時間・対応者・種別・同行者・作業内容などを入れます。',
      '「予定を保存」（Ctrl+Enter）で登録します。続けて入れるときは「保存して次を追加」（Ctrl+Shift+Enter）を押すと、日付・対応者・同行者はそのままで次の予定を入れられます。'
    ],
    tips: '対応者・同行者は、名前を打つと候補が出ます（↑↓で選んで Enter）。だれに頼むか迷ったら、対応者の右の「入れられそうな人」（スマホは「候補」）を押すと、近くを回っていて空きのある人が出ます。BOX・タイプ・エリア・県別・区分・移動手段は「詳細」を開くと直せます。',
    keywords: ['新規作成', '予定追加', '登録', '予定を入れる', '入れる', '追加', '作成', '新規', 'どうやって入れる'],
    intents: ['予定登録', '予定追加', '予定作成', '新規予定', '予定入れる']
  },
  {
    id: 'grid-person-block',
    title: '行動予定の表を人ごとにまとめて見たい',
    category: 'schedule',
    categoryName: '予定の登録・編集',
    targetScreen: '行動予定 ➔ 表',
    summary: '表の右上の人のアイコンを押すと、対応者を左端の 1 枠にまとめ、その人の予定を枠の中に並べて表示します。',
    steps: [
      '行動予定の「表」で、右上の人のアイコン（人ごとにまとめる）を押します。',
      '左端の枠に、顔写真と名前・進み具合のバー・残りの件数が出ます。キャンセルの予定は一番下の「キャンセル」の枠にまとまります。',
      'もう一度押すと、1 行ずつの表示に戻ります。選んだ表示はこの端末に覚えます。',
      '月間予定表でも、見出しの右の同じ人のアイコンで、日ごとに人ごとにまとめられます（枠には顔写真と名前・区分・件数・移動・回るエリアが出ます）。'
    ],
    tips: '号機・物件名・時間などで並べ替えている間は、1 行ずつの表示になります（並べ替えを戻すとまとまります）。対応者を直すときは、予定を開いて直してください。名前の右の＋で、その人のその日の予定を追加できます。',
    keywords: ['人ごと', 'まとめる', '担当ごと', '対応者ごと', '見やすく', 'グループ'],
    intents: ['人ごとに表示', '担当ごとに見る', '表をまとめる']
  },
  {
    id: 'inline-edit',
    title: 'カレンダー上で予定の内容（物件名や作業内容等）を直接すばやく編集したい',
    category: 'schedule',
    categoryName: '予定の登録・編集',
    targetScreen: '月間予定 ➔ 表',
    summary: 'セルをダブルクリック（または選んで F2・Enter）すると、Excelのようにその場で直接テキストや種別を書き換えられます。行動予定の表と同じ操作です。',
    steps: [
      '編集したいセル（物件名、作業内容、時間、備考、対応者など）を「ダブルクリック」します。セルを選んで F2 か Enter を押しても始められます。',
      'セルの枠が入力ボックスまたは選択プルダウンに切り替わります。',
      '内容をキーボードで入力・修正します。',
      'Enter・Tab を押すか、枠外の別の場所をクリックすると、変える前と後を並べた確認が出ます。「更新する」で保存されます。'
    ],
    tips: 'Esc キーを押すと、変更を保存せずに元の値に戻す（編集キャンセル）ことができます。保存したあとも Ctrl+Z で元に戻し、Ctrl+Y（Ctrl+Shift+Z）でやり直せます。',
    keywords: ['インライン編集', '直接入力', 'ダブルクリック', '文字入力', '修正', '編集', '物件名', '作業内容', '備考', '直す', 'F2', '元に戻す', 'Ctrl+Z'],
    intents: ['直接編集', 'セル編集', '名前変更', '内容修正']
  },
  {
    id: 'modal-edit',
    title: '予定の詳細情報（エリア・県別・依頼番号など）をモーダルで編集したい',
    category: 'schedule',
    categoryName: '予定の登録・編集',
    targetScreen: '月間予定 ➔ 表 / 行動予定 ➔ カード・表',
    summary: '予定の全項目を一覧できる編集モーダルを開き、詳細情報をまとめて編集・確認できます。',
    steps: [
      'カレンダーの「物件名」セルにマウスを合わせると、右端に小さな「鉛筆アイコン」が表示されるのでクリックします。',
      'または、対象の予定を右クリックして「詳細を編集 (モーダル)」を選択します。',
      '予定の詳細編集モーダルが開きます。',
      '同行者・依頼番号・備考などを直し、「予定を保存」をクリックします。エリア・県別・移動手段・区分などは「詳細」を開くと直せます。'
    ],
    tips: '「詳細」の一番下で、この予定を誰がいつ作成し、誰が最後に更新したかを確認できます。',
    keywords: ['詳細編集', 'モーダル', '鉛筆', 'アイコン', 'エリア', '県別', '移動', '依頼番号', '同行者', '修正', '詳細'],
    intents: ['詳細編集', 'モーダル編集', '依頼番号入力', 'エリア設定']
  },
  {
    id: 'quick-add',
    title: '休暇や社内予定（会議・健康診断など）を手軽にクイック登録したい',
    category: 'schedule',
    categoryName: '予定の登録・編集',
    targetScreen: '月間予定 ➔ 表',
    summary: 'カレンダー各日の上部にあるクイック追加ボタンから、複数メンバーの休暇や会議等を一度に登録できます。',
    steps: [
      'カレンダーの各日付ヘッダー（曜日・日付の直下）にある「＋ 休暇・社内予定を追加」ボタンをクリックします。',
      '簡易登録フォームが開きます。',
      '予定種別（休暇、有休、会議、健康診断、その他など）を選択します。',
      '対象メンバーのチェックボックスにチェックを入れます（複数人の同時チェックが可能です）。',
      '「登録」ボタンを押すと、チェックした全員の行に予定が一括登録されます。'
    ],
    tips: '「その他」を選択すると、独自の予定名を自由に入力して登録することも可能です。',
    keywords: ['休暇', '有休', '社内予定', '会議', '健康診断', 'クイック登録', '簡易登録', '休み', '追加', '休暇登録'],
    intents: ['休暇登録', '有給申請', '会議追加', '社内予定']
  },
  {
    id: 'calendar-search',
    title: 'カレンダー内で特定の物件名や対応者、号機番号を検索・ハイライトしたい',
    category: 'schedule',
    categoryName: '予定の登録・編集',
    targetScreen: '月間予定 ➔ 表',
    summary: 'カレンダー右上の検索窓に入力するだけで、一致する予定が黄色くハイライトされ、該当の予定を瞬時に見つけ出せます。',
    steps: [
      'カレンダー右上の「号機・物件名・対応者」と書かれた検索ボックスをクリックします。',
      '探したい物件名、号機、メンバーの苗字などを入力します（リアルタイムで反映されます）。',
      '一致する文字が含まれるセルが黄色くハイライトされ、一致しない行は自動的に薄くフェード表示されます。',
      '検索窓の右端にある「✕」ボタンを押すか、文字を消去すると検索状態が解除されます。'
    ],
    tips: '文字入力後、Escape キーを押すと検索窓からフォーカスを外せます。',
    keywords: ['検索', 'ハイライト', '探す', '号機', '物件名', '対応者', '絞り込み', '黄色', 'フィルター', '見つからない'],
    intents: ['予定検索', 'メンバー検索', '物件検索', 'ハイライト']
  },

  // === インポート・コピペ ===
  {
    id: 'paste-import',
    title: 'Googleスプレッドシートから予定を一括で貼り付けたい（インポート）',
    category: 'import',
    categoryName: 'インポート・コピペ',
    targetScreen: '月間予定 ➔ 表',
    summary: 'スプレッドシートやExcelの表データをコピーして貼り付けるだけで、システムに予定を一括取り込みできます。',
    steps: [
      'Googleスプレッドシート等で、取り込みたい予定行のセル範囲をコピー（Ctrl+C）します。',
      '本システムの画面右上にある「スプレッドシートから貼り付け」ボタンをクリックします。',
      'モーダルが開くので、大きなテキストボックス内で Ctrl+V（貼り付け）を押します。',
      '表のプレビューが表示され、日付、対応者名、号機などが正しく自動認識されているか確認します。',
      '右下の「インポートを実行」ボタンをクリックすると、カレンダーに一括反映されます。'
    ],
    tips: '同一メンバーに同日複数件の予定がある場合でも、号機番号を識別して上書きされずに正しく複数件取り込まれます。',
    keywords: ['スプレッドシート', 'エクセル', '貼り付け', 'コピペ', 'インポート', '取込', '一括登録', 'excel', 'スプシ', '取り込み'],
    intents: ['スプレッドシート取込', 'インポート', 'コピペ一括', '外部データ取込']
  },
  {
    id: 'cell-direct-paste',
    title: 'スプレッドシートの担当者名を、カレンダーのセルに直接貼り付けたい',
    category: 'import',
    categoryName: 'インポート・コピペ',
    targetScreen: '月間予定 ➔ 表',
    summary: 'セルを選択して Ctrl+V を押すだけで、スプレッドシート上のテキストがマスタと照合されて自動入力されます。',
    steps: [
      'スプレッドシート等から対応者名（例:「吉沼」）を Ctrl+C でコピーします。',
      'カレンダー上の対応者セルをクリックして選択状態（枠線表示）にします。',
      'キーボードの Ctrl+V（貼り付け）を押します。',
      'メンバーマスタと自動照合され、正式な氏名・ID・区分（並び順に使う番号も内部で）が自動でセットされます。',
      '貼り付けたセルは黄色の点線になり、まだ保存されていません。そのセルを出るとき（ほかのセルを押す・矢印キー・Enter）に、変える前と後を並べた確認が出ます。「更新する」で保存されます（行動予定の表と同じ）。'
    ],
    tips: 'マスタに登録されている氏名であれば、苗字だけのコピーでも正しく自動照合されます。保存する前なら Esc か Ctrl+Z で貼り付けを取り消せます。保存したあとも Ctrl+Z で元に戻せます（予定の無い空き行に貼って新しく作った予定は、Ctrl+Z では消えません）。',
    keywords: ['セル貼り付け', '直貼り', 'ctrl+v', 'ショートカット', '対応者コピペ', 'ペースト', '直接ペースト'],
    intents: ['セル直接貼り付け', 'ショートカットペースト']
  },
  {
    id: 'schedule-copy-paste',
    title: '登録済みの予定を別の枠や別の日付にコピー＆ペーストしたい',
    category: 'import',
    categoryName: 'インポート・コピペ',
    targetScreen: '月間予定 ➔ 表',
    summary: 'カレンダー内の予定を右クリックでコピーし、別のセルへ貼り付けることで、同じ予定を素早く複製できます。',
    steps: [
      'コピーしたい予定を右クリックし、「予定をコピー」を選択します（または選択して Ctrl+C）。',
      '画面下部に「コピー中: 物件名」というインジケーターが表示されます。',
      '貼り付け先の日付・枠のセルを右クリックし、「コピーした予定を貼り付け」を選択します（または選択して Ctrl+V）。',
      '同一内容の予定が貼り付け先に複製されます。'
    ],
    tips: '画面下部インジケーターの「解除」ボタンを押すと、コピー状態をクリアできます。',
    keywords: ['予定コピー', '複製', 'コピペ', 'ペースト', '貼り付け', 'コピー', '同じ予定'],
    intents: ['予定複製', '予定コピー']
  },

  // === 印刷・Excel出力 ===
  {
    id: 'personal-print',
    title: '自分の予定だけを絞り込んで紙に印刷したい（個人用印刷プレビュー）',
    category: 'print',
    categoryName: '印刷・Excel出力',
    targetScreen: '行動予定 ➔ カード・表',
    summary: '全体の予定表から自分の担当分だけを抽出し、A4用紙に最適化された綺麗なレイアウトで印刷できます。',
    steps: [
      '上の「行動予定」のアイコンを押し、下のタブで「カード」か「表」を選びます（カードは中のボタンで時間軸に切り替えられます）。',
      '上部の「担当者」プルダウンで自分の名前を選択し、自分の予定のみを表示させます。',
      '画面右上の「印刷プレビュー」ボタンをクリックします。',
      '全画面の印刷プレビューモーダルが起動し、選択したメンバーの予定のみが一覧表示されます。',
      'プレビュー画面右上の「印刷する」ボタンをクリックすると、ブラウザの印刷ダイアログが開きます。'
    ],
    tips: '他の人の予定を誤って書き換える心配がなく、各自で安心して自分の予定だけを出力できます。',
    keywords: ['印刷', 'プリント', 'プレビュー', '個人印刷', '自分の予定', '紙', '出力', 'A4', '印刷したい'],
    intents: ['印刷', 'プリントアウト', '自分の予定印刷']
  },
  {
    id: 'temporary-memo-print',
    title: '印刷用紙にだけ一時的な連絡メモや手書き事項を添えて印刷したい',
    category: 'print',
    categoryName: '印刷・Excel出力',
    targetScreen: '行動予定 ➔ カード・表 ➔ 印刷プレビュー',
    summary: '共有データベースを一切汚さずに、印刷用紙にだけ反映される「印刷用使い捨てメモ」を入力できます。',
    steps: [
      '「印刷プレビュー」モーダルを開きます。',
      'プレビュー表の右端にある「印刷用備考（使い捨て）」列の入力欄に、自由に連絡事項やメモを入力します。',
      '「印刷する」ボタンをクリックします。',
      '印刷時は入力枠線が消え、綺麗なインラインテキストとして用紙に印刷されます。'
    ],
    tips: 'このメモは画面を閉じると自動で消去され、サーバーや他のユーザーの共有データには一切保存されないため、100%安全です。',
    keywords: ['使い捨てメモ', '印刷メモ', 'メモ', '手書き', '連絡事項', '備考', '印刷用メモ', 'メモ書き'],
    intents: ['メモ印刷', '印刷用メモ', '手書きメモ']
  },
  {
    id: 'excel-export',
    title: '予定データをExcelで開きたい / ダウンロードしたい',
    category: 'print',
    categoryName: '印刷・Excel出力',
    targetScreen: '行動予定 ➔ カード・表',
    summary: '表示中の日付、または選んだ期間の予定一覧を、今の絞り込み（担当者・区分など）のままExcelファイルで出力できます。',
    steps: [
      '上の「行動予定」のアイコンを押し、下のタブで「カード」か「表」を選びます（カードは中のボタンで時間軸に切り替えられます）。',
      '必要に応じて、担当者や区分の絞り込みを行います。',
      '画面右上の「Excelで開く」ボタンを押すと、期間を選ぶ窓が開きます（はじめは表示中の日付）。',
      '「この日」「この週」「この月」を押すか、はじめとおわりの日付を選び、件数を確かめて「出す」を押します。',
      'Excel対応ファイルが自動でダウンロードされるので、ファイルを開きます。'
    ],
    tips: '2日以上の期間では、1枚のシートの左端に「日付」の列が付き、日付順に並びます（見出しで絞り込みもできます）。1日だけのときは今までと同じ形です。対応者や同行者の氏名は見やすい苗字表記に自動統一されます。',
    keywords: ['excel', 'エクセル', 'ダウンロード', '出力', 'スプレッドシート', '開く', '表', '保存', '期間', '一括', 'まとめて', '月'],
    intents: ['Excel出力', 'エクセル保存', 'データ出力', '期間指定で出力']
  },

  // === 同行者・連携 ===
  {
    id: 'coworker-sync',
    title: '他のメンバーを同行者として登録し、相手のカレンダーにも自動反映させたい',
    category: 'coworker',
    categoryName: '同行者・連携',
    targetScreen: '月間予定 ➔ 表 / 行動予定 ➔ カード・表',
    summary: '同行者を指定すると、相手の予定表にも同じ物件名・内容の予定が「同行」バッジ付きで自動登録されます。',
    steps: [
      '予定の追加または編集モーダルを開きます。',
      '「同行者」の欄に名前を打ち、出てきた候補から選びます（何人でも足せます。札の × で外せます。マスタに無い人はそのまま Enter で入れられます）。',
      '同行者の欄の右上の「相手の予定表にも入れる」にチェックが入っていることを確認します。',
      '「保存」をクリックします。',
      '同行者に指定されたメンバーのカレンダー行にも、同一内容の予定が自動的に登録されます。'
    ],
    tips: '親のメイン予定を更新・削除すると、連動登録された同行予定も自動的に一緒に連動して更新・削除されます。',
    keywords: ['同行者', '同行', '相番', 'ペア', '連動登録', '自動登録', '相手の予定', 'バッジ', '同乗'],
    intents: ['同行登録', '連動登録', '同行者追加']
  },
  {
    id: 'coworker-no-sync',
    title: '1日同行などの際に、相手の予定表を埋めないようにしたい（連動登録の解除）',
    category: 'coworker',
    categoryName: '同行者・連携',
    targetScreen: '月間予定 ➔ 表 / 行動予定 ➔ カード・表',
    summary: '「連動登録」チェックをOFFにすることで、自分の予定の同行者欄に名前を残しつつ、相手のカレンダーに予定を増やさない運用ができます。',
    steps: [
      '予定の追加または編集モーダルを開きます。',
      '同行者を指定します。',
      '同行者の欄の右上の「相手の予定表にも入れる」のチェックを外します。',
      '「保存」をクリックします。',
      '自分の予定表には同行者名が表示されますが、相手のカレンダーには新規行は作成されません。'
    ],
    tips: '既に自動作成されていた同行予定がある場合でも、チェックを外して保存すると不要な同行予定が自動で削除されます。',
    keywords: ['連動解除', '自動登録しない', '連動オフ', '同行者', '行数を増やさない', '1日同行'],
    intents: ['連動解除', '同行者登録しない']
  },
  {
    id: 'coworker-badge',
    title: '物件名の横にある紫色の「同行」バッジは何を意味している？',
    category: 'coworker',
    categoryName: '同行者・連携',
    targetScreen: '月間予定 ➔ 表',
    summary: '他のメンバーがメイン担当の予定に、自分が同行者として参加している予定であることを示しています。',
    steps: [
      'カレンダーの物件名左側に紫色の「同行」バッジが付いている予定は、自動連動された同行予定です。',
      'この予定の内容は、メイン担当者（親予定）の更新に自動で追従します。',
      'メイン担当者が予定を変更または削除した際、こちらの同行予定も自動的に反映されます。'
    ],
    tips: '同行予定をダブルクリックまたはモーダル編集した際も、内部の連携データは保護されるため親子関係が壊れる心配はありません。',
    keywords: ['同行バッジ', '紫バッジ', 'マーク', '同行', '意味', '親子', '紫'],
    intents: ['同行バッジ意味']
  },

  // === 画面の見方・基本ルール ===
  {
    id: 'status-colors',
    title: 'カレンダーの予定の色（緑、黄、グレー等）にはどんな意味がある？',
    category: 'rules',
    categoryName: '画面の見方・基本ルール',
    targetScreen: '全画面',
    summary: '予定の進行状態（ステータス）が一目でわかるよう、色分けで管理されています。',
    steps: [
      '【確定（緑色）】: 左端に緑帯が付き、背景が薄い緑になります。日時や担当者が本決まりした確定予定です。',
      '【仮（黄色）】: 左端に黄帯が付き、斜線ストライプが入ります。日程調整中や依頼確認待ちの状態です。',
      '【フリー（通常）】: 通常の背景色です。通常予定や枠のみ確保された状態です。',
      '【キャンセル（グレー）】: テキストに打ち消し線が入り、グレーアウト表示されます。中止・キャンセルされた予定です。'
    ],
    tips: '画面下部の一括操作バーやコンテキストメニューのボタン色も、このステータス色（確定: 緑、仮: 黄、キャンセル: グレー）と完全に一致しています。',
    keywords: ['色', 'カラー', '緑', '赤', '黄色', 'グレー', 'ステータス', '確定', '仮', 'フリー', 'キャンセル', '意味', '配色の違い'],
    intents: ['色意味', 'ステータス違い', '緑黄色意味', '赤黄色意味']
  },
  {
    id: 'audit-tracking',
    title: 'この予定を「誰が登録したか」「最後に誰が変更したか」を確認したい',
    category: 'rules',
    categoryName: '画面の見方・基本ルール',
    targetScreen: '全画面',
    summary: '各予定には作成者と最終更新者のアカウント名・日時が自動記録されており、いつでも確認できます。',
    steps: [
      '確認したい予定の編集モーダルを開きます。',
      'モーダル最下部の「管理情報」セクションを確認します。',
      '「登録者」: 予定を最初に登録したユーザーの氏名・メールアドレス・日時が表示されます。',
      '「最終更新」: 直近で変更を加えたユーザーの氏名・メールアドレス・日時が表示されます。'
    ],
    tips: 'スプレッドシートからインポートした予定についても、取り込み操作を行ったユーザーが記録されます。',
    keywords: ['登録者', '更新者', '履歴', '誰が', '変更者', '監査ログ', '作成者', 'トラッキング'],
    intents: ['変更履歴確認', '作成者確認', '誰が登録したか']
  }
];

// 日本語ストップワード（助詞・疑問詞・語尾・フィラー）
const STOP_WORDS = [
  'どうやって', 'どうすれば', 'どうしたら', 'どうやるの', 'どうやってやるの',
  'やり方', '方法', '仕方', '教えて', 'したい', 'したいんだけど', 'したいです',
  'できる', 'できますか', 'できるの', 'ことって', 'んだけど', 'ですか', 'ますか',
  '入れるの', '入れる', 'やりたい', '知りたい', 'について', 'には', 'って',
  'あるけど', 'これ', 'それ', 'あれ', '何', 'なに', 'なんですか', 'どのような',
  'ください', 'お願いします', 'ちょっと', 'おすすめ', 'とか', 'など', 'みたいな',
  'の', 'に', 'を', 'は', 'が', 'で', 'と', 'へ', 'から', 'まで', 'より', 'や'
];

// 文章からコアキーワードと意図を抽出する自然言語スコアリング
function matchGuidesByNaturalLanguage(input: string): { guides: HelpGuideItem[]; replyText: string } {
  const cleanInput = input.trim().toLowerCase();
  if (!cleanInput) return { guides: [], replyText: '' };

  // 1. 特徴的なインテント・キーワードの検出
  let terms = cleanInput
    .replace(/[？\?！!。、,]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  // ストップワードを除去したクリーン語句
  let coreKeywords: string[] = [];
  for (const term of terms) {
    let word = term;
    for (const stop of STOP_WORDS) {
      if (word.includes(stop) && word.length > stop.length) {
        word = word.replace(stop, '');
      }
    }
    if (word && !STOP_WORDS.includes(word)) {
      coreKeywords.push(word);
    }
  }

  // もしストップワード除去で空になった場合は元の語句を使う
  if (coreKeywords.length === 0) {
    coreKeywords = terms;
  }

  // 2. 各ガイドアイテムへのスコアリング計算
  const scored = HELP_GUIDE_DATA.map(item => {
    let score = 0;
    const fullText = [
      item.title,
      item.summary,
      item.targetScreen,
      item.categoryName,
      item.tips || '',
      ...item.steps,
      ...item.keywords,
      ...(item.intents || [])
    ].join(' ').toLowerCase();

    // 完全入力テキストが含まれているか
    if (fullText.includes(cleanInput)) {
      score += 50;
    }

    // 意図（intent）の合致チェック
    if (item.intents) {
      for (const intent of item.intents) {
        if (cleanInput.includes(intent.toLowerCase())) {
          score += 30;
        }
      }
    }

    // キーワードの合致チェック
    for (const kw of item.keywords) {
      if (cleanInput.includes(kw.toLowerCase())) {
        score += 15;
      }
    }

    // コアキーワードの合致チェック
    for (const ck of coreKeywords) {
      if (fullText.includes(ck)) {
        score += 10;
      }
      if (item.title.toLowerCase().includes(ck)) {
        score += 15;
      }
    }

    // 語彙特有のマッピング加点
    if (cleanInput.includes('入れる') || cleanInput.includes('追加') || cleanInput.includes('登録') || cleanInput.includes('作る')) {
      if (item.id === 'schedule-new') score += 35;
      if (item.id === 'quick-add') score += 25;
      if (item.id === 'paste-import') score += 20;
    }
    if (cleanInput.includes('印刷') || cleanInput.includes('プリント') || cleanInput.includes('紙') || cleanInput.includes('a4')) {
      if (item.id === 'personal-print') score += 40;
      if (item.id === 'temporary-memo-print') score += 30;
    }
    if (cleanInput.includes('メモ') || cleanInput.includes('手書き')) {
      if (item.id === 'temporary-memo-print') score += 45;
    }
    if (cleanInput.includes('移動') || cleanInput.includes('別日') || cleanInput.includes('振替') || cleanInput.includes('スライド') || cleanInput.includes('延期')) {
      if (item.id === 'bulk-move') score += 45;
    }
    if (cleanInput.includes('まとめて') || cleanInput.includes('一括') || cleanInput.includes('複数') || cleanInput.includes('ctrl') || cleanInput.includes('shift')) {
      if (item.id === 'bulk-status') score += 35;
      if (item.id === 'bulk-move') score += 25;
      if (item.id === 'bulk-delete') score += 25;
    }
    if (cleanInput.includes('確定') || cleanInput.includes('仮') || cleanInput.includes('赤') || cleanInput.includes('緑') || cleanInput.includes('黄色') || cleanInput.includes('色')) {
      if (item.id === 'status-colors') score += 35;
      if (item.id === 'bulk-status') score += 30;
    }
    if (cleanInput.includes('コピペ') || cleanInput.includes('貼り付け') || cleanInput.includes('スプシ') || cleanInput.includes('エクセル') || cleanInput.includes('excel')) {
      if (item.id === 'paste-import') score += 35;
      if (item.id === 'cell-direct-paste') score += 30;
      if (item.id === 'excel-export') score += 25;
    }
    if (cleanInput.includes('同行') || cleanInput.includes('相番') || cleanInput.includes('ペア') || cleanInput.includes('紫')) {
      if (item.id === 'coworker-sync') score += 35;
      if (item.id === 'coworker-badge') score += 30;
      if (item.id === 'coworker-no-sync') score += 25;
    }
    if (cleanInput.includes('誰が') || cleanInput.includes('更新') || cleanInput.includes('履歴') || cleanInput.includes('作成者')) {
      if (item.id === 'audit-tracking') score += 45;
    }

    return { item, score };
  });

  // スコア順にソートし、スコアが一定以上のものを抽出
  const filtered = scored
    .filter(s => s.score >= 10)
    .sort((a, b) => b.score - a.score)
    .map(s => s.item)
    .slice(0, 3); // 最大3件まで

  // AIからの親切な返答テキストを動的構築
  let reply = '';
  if (filtered.length === 0) {
    reply = '申し訳ありません。ご質問いただいた内容に該当する操作手順が見つかりませんでした。「予定の入れ方」「別日へ移動」「印刷」「確定の変更」などのキーワードを含めてもう一度お尋ねください。';
  } else {
    const top = filtered[0];
    if (cleanInput.includes('予定') && (cleanInput.includes('入れる') || cleanInput.includes('追加') || cleanInput.includes('登録'))) {
      reply = '予定の追加・登録ですね！画面右上の「＋ 予定を追加」ボタンから通常登録できるほか、休暇のクイック登録やスプレッドシートからの一括貼り付けも可能です。以下の手順をご確認ください：';
    } else if (cleanInput.includes('移動') || cleanInput.includes('別日') || cleanInput.includes('振替') || cleanInput.includes('スライド')) {
      reply = '予定の別日への移動・振替ですね！右クリックメニューまたは複数選択時の「別日へ移動」から、元の予定の備考に「〇/〇へ移動」と自動記録してキャンセル履歴を残しつつ、新しい日付へスムーズに振替できます：';
    } else if (cleanInput.includes('印刷') || cleanInput.includes('プリント')) {
      reply = '印刷機能についてですね！「行動予定」の下のタブ（カード・表）で自分の予定を絞り込んで「印刷プレビュー」を開くことで、A4用紙に最適化された綺麗な印刷ができます。使い捨てメモも添えられますよ：';
    } else if (cleanInput.includes('まとめて') || cleanInput.includes('一括') || cleanInput.includes('複数')) {
      reply = '複数予定の一括操作ですね！カレンダー上で Ctrl キーを押しながら複数行をクリックすると、画面下に一括操作バーが表示され、まとめて確定・仮・キャンセルや移動が行えます：';
    } else if (cleanInput.includes('色') || cleanInput.includes('赤') || cleanInput.includes('緑') || cleanInput.includes('黄色')) {
      reply = 'カレンダーの配色の意味についてですね！緑は【確定】、黄色ストライプは【仮】、グレー打ち消し線は【キャンセル】を表しています：';
    } else if (cleanInput.includes('コピペ') || cleanInput.includes('貼り付け') || cleanInput.includes('スプシ')) {
      reply = 'スプレッドシートからのコピペ・貼り付けですね！右上の「スプレッドシートから貼り付け」ボタンから一括取込ができるほか、カレンダーのセルに直接 Ctrl+V で対応者名を貼ることも可能です：';
    } else if (cleanInput.includes('同行') || cleanInput.includes('相番')) {
      reply = '同行者の設定についてですね！予定編集モーダルで同行者バッジを選ぶと、相手のカレンダーにも「同行」バッジ付きで同一予定が自動連動登録されます：';
    } else {
      reply = `「${top.title}」に関する手順が見つかりました！以下の手順を参考に操作してみてください：`;
    }
  }

  return { guides: filtered, replyText: reply };
}

interface HelpGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({ isOpen, onClose }) => {
  // モード切替: 'chat' (AI対話形式) | 'manual' (一覧・検索)
  const [activeMode, setActiveMode] = useState<'chat' | 'manual'>('chat');
  
  // チャット用ステート
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-msg',
      sender: 'ai',
      text: 'こんにちは！Waypoint（現地対応予定・行動管理システム）のAI操作アシスタントです。\n「どうやって予定入れるの？」「まとめてキャンセルしたい」「自分の予定だけ印刷できる？」など、知りたい操作を普段の言葉で気軽に入力してくださいね。',
      timestamp: 'たった今'
    }
  ]);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  // マニュアル一覧用ステート
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const manualSearchInputRef = useRef<HTMLInputElement>(null);

  // モーダルオープン時のフォーカス
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        if (activeMode === 'chat') {
          chatInputRef.current?.focus();
        } else {
          manualSearchInputRef.current?.focus();
        }
      }, 100);
    }
  }, [isOpen, activeMode]);

  // チャットメッセージ追加時の自動スクロール
  useEffect(() => {
    if (activeMode === 'chat') {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, activeMode]);

  // Escキーで閉じる
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // チャット送信処理
  const handleSendChat = (textToSend?: string) => {
    const text = (textToSend || chatInput).trim();
    if (!text) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    // 自然言語マッチング実行
    const { guides, replyText } = matchGuidesByNaturalLanguage(text);

    const aiMsg: ChatMessage = {
      id: `ai-${Date.now() + 1}`,
      sender: 'ai',
      text: replyText,
      matchedGuides: guides,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setChatMessages(prev => [...prev, userMsg, aiMsg]);
    setChatInput('');
  };

  // よくある質問クイックチップ
  const quickQuestions = [
    '開始・完了はどこで押す？',
    '前の表の画面はどこ？',
    'どうやって予定入れるの？',
    'まとめて確定やキャンセルにしたい',
    '予定を別日に移動（振替）したい',
    '自分の予定だけメモ付きで印刷したい',
    'スプレッドシートからコピペしたい',
    'カレンダーの赤や黄色の意味は？',
    '相手の予定表にも同行者を入れたい'
  ];

  // カテゴリ一覧定義
  const categories = [
    { id: 'all', label: 'すべて' },
    { id: 'screens', label: '新しい画面' },
    { id: 'bulk', label: '複数選択・一括操作' },
    { id: 'schedule', label: '予定の登録・編集' },
    { id: 'import', label: 'インポート・コピペ' },
    { id: 'print', label: '印刷・Excel出力' },
    { id: 'coworker', label: '同行者・連携' },
    { id: 'rules', label: '画面の見方・基本ルール' }
  ];

  // マニュアルモードのフィルタリング（自然言語スマートスコアリング対応）
  const filteredGuides = useMemo(() => {
    let list = HELP_GUIDE_DATA;

    if (selectedCategory !== 'all') {
      list = list.filter(item => item.category === selectedCategory);
    }

    const q = searchQuery.trim();
    if (!q) return list;

    // 文章入力にも対応した自然言語マッチング
    const { guides } = matchGuidesByNaturalLanguage(q);
    if (guides.length > 0) {
      return guides;
    }

    // フォールバック: 通常のキーワード照合
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return list.filter(item => {
      const targetText = [
        item.title,
        item.summary,
        item.targetScreen,
        item.categoryName,
        item.tips || '',
        ...item.steps,
        ...item.keywords
      ].join(' ').toLowerCase();

      return terms.every(term => targetText.includes(term));
    });
  }, [searchQuery, selectedCategory]);

  const toggleExpand = (id: string) => {
    setExpandedId(prev => (prev === id ? null : id));
  };

  if (!isOpen) return null;

  return (
    <div className="help-modal-overlay" onClick={onClose}>
      <div className="help-modal-content" onClick={(e) => e.stopPropagation()}>
        {/* ヘッダー */}
        <div className="help-modal-header">
          <div className="help-header-title">
            <div className="help-ai-avatar">
              <Sparkles size={20} className="help-sparkle-icon" />
            </div>
            <div>
              <h3>操作ガイド・AIヘルプアシスタント</h3>
              <p className="help-header-sub">自然な文章や質問で、操作手順ややりたいことを即座に案内します</p>
            </div>
          </div>
          
          <div className="help-header-actions">
            {/* モード切替タブ */}
            <div className="help-mode-toggle">
              <button
                type="button"
                className={`help-mode-btn ${activeMode === 'chat' ? 'active' : ''}`}
                onClick={() => setActiveMode('chat')}
              >
                <MessageSquare size={14} />
                <span>AIチャット質問</span>
              </button>
              <button
                type="button"
                className={`help-mode-btn ${activeMode === 'manual' ? 'active' : ''}`}
                onClick={() => setActiveMode('manual')}
              >
                <BookOpen size={14} />
                <span>操作マニュアル一覧</span>
              </button>
            </div>

            <a
              href="/release_guide.html"
              target="_blank"
              rel="noopener noreferrer"
              className="help-release-doc-btn"
              title="改善点や新機能の説明資料（全体ガイド）を別タブで開きます"
            >
              <ExternalLink size={13} />
              <span>リリース説明資料</span>
            </a>

            <button type="button" className="help-modal-close-btn" onClick={onClose} title="閉じる (Esc)">
              <X size={20} />
            </button>
          </div>
        </div>

        {/* ========== モード1: AI対話チャット ========== */}
        {activeMode === 'chat' && (
          <div className="help-chat-container">
            {/* メッセージスクロール領域 */}
            <div className="help-chat-messages">
              {chatMessages.map(msg => (
                <div key={msg.id} className={`help-chat-bubble-row ${msg.sender}`}>
                  {msg.sender === 'ai' && (
                    <div className="help-chat-avatar ai">
                      <Sparkles size={16} />
                    </div>
                  )}
                  <div className={`help-chat-bubble ${msg.sender}`}>
                    <p className="help-chat-text">{msg.text}</p>
                    
                    {/* マッチした操作ガイドカード（手順付き） */}
                    {msg.matchedGuides && msg.matchedGuides.length > 0 && (
                      <div className="help-chat-guides-list">
                        {msg.matchedGuides.map(guide => (
                          <div key={guide.id} className="help-chat-guide-card">
                            <div className="help-chat-card-header">
                              <span className="help-badge-screen">画面: {guide.targetScreen}</span>
                              <span className="help-badge-category">{guide.categoryName}</span>
                            </div>
                            <h4 className="help-chat-card-title">{guide.title}</h4>
                            <p className="help-chat-card-summary">{guide.summary}</p>
                            
                            <div className="help-chat-steps">
                              <div className="help-chat-steps-title">
                                <CheckCircle2 size={14} color="#16a34a" />
                                <strong>操作手順:</strong>
                              </div>
                              <ol className="help-chat-steps-ol">
                                {guide.steps.map((step, sidx) => (
                                  <li key={sidx}>{step}</li>
                                ))}
                              </ol>
                            </div>

                            {guide.tips && (
                              <div className="help-chat-card-tips">
                                💡 <strong>Tips:</strong> {guide.tips}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <span className="help-chat-time">{msg.timestamp}</span>
                  </div>
                </div>
              ))}
              <div ref={chatBottomRef} />
            </div>

            {/* クイック質問チップス */}
            <div className="help-quick-chips-area">
              <span className="help-quick-label">よくある質問:</span>
              <div className="help-quick-chips-scroll">
                {quickQuestions.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="help-quick-chip-btn"
                    onClick={() => handleSendChat(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* チャット入力バー */}
            <div className="help-chat-input-area">
              <input
                ref={chatInputRef}
                type="text"
                className="help-chat-input"
                placeholder="質問ややりたいことを自由に入力（例: どうやって予定入れるの？、印刷したい、まとめてキャンセルしたい）..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendChat();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-primary help-chat-send-btn"
                onClick={() => handleSendChat()}
                disabled={!chatInput.trim()}
              >
                <Send size={16} />
                <span>質問する</span>
              </button>
            </div>
          </div>
        )}

        {/* ========== モード2: マニュアル一覧・自然言語検索 ========== */}
        {activeMode === 'manual' && (
          <div className="help-manual-container">
            {/* 検索バーエリア */}
            <div className="help-search-section">
              <div className="help-search-box">
                <Search size={18} className="help-search-icon" />
                <input
                  ref={manualSearchInputRef}
                  type="text"
                  className="help-search-input"
                  placeholder="文章やキーワードで検索（例: どうやって予定入れるの？、印刷、振替、まとめて確定）..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button 
                    type="button" 
                    className="help-search-clear" 
                    onClick={() => {
                      setSearchQuery('');
                      manualSearchInputRef.current?.focus();
                    }}
                    title="クリア"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              {/* カテゴリクイックタブ */}
              <div className="help-category-tabs">
                {categories.map(cat => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`help-cat-btn ${selectedCategory === cat.id ? 'active' : ''}`}
                    onClick={() => setSelectedCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* ガイド一覧ボディ */}
            <div className="help-modal-body">
              <div className="help-results-info">
                <span>該当する操作ガイド: <strong>{filteredGuides.length}件</strong></span>
                {searchQuery && <span className="help-search-query-tag">「{searchQuery}」の検索結果</span>}
              </div>

              {filteredGuides.length === 0 ? (
                <div className="help-no-results">
                  <Info size={36} className="help-no-results-icon" />
                  <p className="help-no-results-text">一致する操作ガイドが見つかりませんでした。</p>
                  <p className="help-no-results-sub">「AIチャット質問」タブで質問していただくか、別のキーワードでお試しください。</p>
                </div>
              ) : (
                <div className="help-accordion-list">
                  {filteredGuides.map(item => {
                    const isExpanded = expandedId === item.id;
                    return (
                      <div key={item.id} className={`help-accordion-item ${isExpanded ? 'is-open' : ''}`}>
                        <div 
                          className="help-item-header" 
                          onClick={() => toggleExpand(item.id)}
                        >
                          <div className="help-item-title-col">
                            <div className="help-item-badges">
                              <span className="help-badge-category">{item.categoryName}</span>
                              <span className="help-badge-screen">対象: {item.targetScreen}</span>
                            </div>
                            <h4 className="help-item-title">{item.title}</h4>
                          </div>
                          <div className="help-item-arrow">
                            {isExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="help-item-content">
                            <p className="help-item-summary">{item.summary}</p>
                            
                            <div className="help-steps-container">
                              <h5 className="help-steps-heading">
                                <CheckCircle2 size={16} className="help-steps-icon" />
                                操作手順
                              </h5>
                              <ol className="help-steps-list">
                                {item.steps.map((step, idx) => (
                                  <li key={idx}>
                                    <span className="help-step-number">{idx + 1}</span>
                                    <span className="help-step-text">{step}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>

                            {item.tips && (
                              <div className="help-tips-box">
                                <Lightbulb size={18} className="help-tips-icon" />
                                <div className="help-tips-text">
                                  <strong>💡 便利なポイント / Tips:</strong>
                                  <p>{item.tips}</p>
                                </div>
                              </div>
                            )}

                            <div className="help-keywords-box">
                              <span className="help-keywords-label">関連キーワード:</span>
                              {item.keywords.map((kw, kidx) => (
                                <span 
                                  key={kidx} 
                                  className="help-kw-tag"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSearchQuery(kw);
                                  }}
                                >
                                  #{kw}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* フッター */}
        <div className="help-modal-footer">
          <span className="help-footer-hint">
            キーボードの <strong>?</strong> キーでいつでも呼び出せます（Escで閉じます）
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
