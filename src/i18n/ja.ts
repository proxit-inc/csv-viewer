import type { BackendErrorTexts } from "./backendError";
import type { Text } from "./en";

const n = (count: number) => count.toLocaleString("en-US");

function atLines(count: number, lines: number[]) {
  if (!lines.length) return "";
  const more = count - lines.length;
  return `（ファイルの${lines.join("、")}行目${more > 0 ? `、ほか${n(more)}か所` : ""}）`;
}

const PROBLEMS: Record<Parameters<Text["diagnosis"]["finding"]>[0], string> = {
  unreadable: "に、読み取れない文字があります",
  leadingZeros: "は、Excel で先頭の0が消えることがあります",
  longNumber: "は、15桁を超えるため Excel で丸められます",
  plusSign: "は、Excel で先頭の＋が消えます",
  exponent: "は、Excel で数値に変わることがあります",
  date: "は、Excel で日付に変わります",
  monthName: "は、Excel で日付に変わることがあります",
  formula: "は、Excel で数式として実行されます",
};

const UNREADABLE = {
  notFound: "ファイルが見つかりません。",
  permissionDenied: "ファイルを読む権限がありません。",
};

// What DuckDB and the system say stays in English: there is too much of it to
// translate, and it is easier to look up.
const backendErrors: BackendErrorTexts = {
  tabNotFound: () => "タブが見つかりません。",
  duckDb: ({ detail }) => `DuckDB のエラー：${detail}`,
  internal: ({ detail }) => `内部エラー：${detail}`,
  invalidRequest: ({ detail }) => `内部エラー：${detail}`,
  fileUnreadable: ({ reason, detail }) =>
    reason === "other" ? `ファイルを読み取れません（${detail}）` : UNREADABLE[reason],
  loadFailed: ({ detail }) => `DuckDB で読み込めませんでした：${detail}`,
  tempFile: ({ detail }) => `一時ファイルを書き込めません（${detail}）`,
  noSuchLine: ({ line, lines }) =>
    `${n(line)}行目からは読み込めません。ファイルは${n(lines)}行です。`,
  invalidRegex: ({ detail }) => `正規表現が正しくありません：${detail}`,
  invalidQuery: ({ detail }) => `実行できない条件または SQL です：${detail}`,
  severalStatements: ({ count }) =>
    `実行できる SQL 文は1つだけです（${count}個あります）。余分なセミコロンがないか確かめてください。`,
  textInDoubleQuotes: ({ name }) =>
    `"${name}" は、文字ではなく列の名前として扱われます。文字を指定するときは、'${name}' のように半角の ' で囲んでください。`,
  textAsNumber: () =>
    "列の値はすべて文字として読み込まれます。数値として使うときは、amount::DOUBLE > 1000 のように、列の名前の後ろに ::DOUBLE を付けてください。",
  queryTimeout: ({ ms }) => `${ms / 1000}秒以内に終わらなかったため、中止しました。`,
  copyViewChanged: () => "コピーの途中で表の内容が変わりました。セルを選び直してください。",
  copyTooManyCells: ({ cells, max }) =>
    `コピーできません。${n(cells)}個のセルが選ばれていますが、一度にコピーできるのは${n(max)}個までです。選ぶ範囲を狭めるか、先に行を絞り込んでください。`,
  exportViewChanged: () => "書き出しの途中で表の内容が変わりました。もう一度書き出してください。",
  exportRowsMissing: () => "書き出せません。読み取れない行がありました。",
  exportNotWritten: ({ detail }) => `ファイルに書き込めませんでした（${detail}）`,
  exportTooManyFiles: ({ count, max }) =>
    `書き出せません。${n(count)}個のファイルになりますが、作れるのは${n(max)}個までです。1ファイルの行数を増やしてください。`,
  exportFileOpen: ({ name }) =>
    `書き出せません。${name} はタブで開いています。別の名前を選んでください。`,
  exportFileExists: ({ name }) =>
    `書き出せません。${name} はすでにあります。別の名前を選んでください。`,
};

export const ja: Text = {
  cancel: "キャンセル",
  dismiss: "閉じる",
  copy: "コピー",
  copied: "コピーしました",
  copyError: "エラーをコピー",
  reload: "読み込み直す",
  emptyValue: "（空）",
  rows: (count) => `${n(count)}行`,

  toolbar: {
    open: "開く",
    openHint: "ファイルを開く（⌘O）",
    search: "検索",
    searchHint: "検索（⌘F）",
    sort: "並べ替え",
    sortHint: "並べ替え：列の見出しをクリック",
    clearSortHint: "並べ替えを解除",
    filter: "絞り込み",
    details: "詳細",
    detailsHint: "選んだ行の値をすべて表示（⌘I）",
    export: "書き出し",
    exportHint: "表示中の行を新しいファイルに保存（⌘E）",
  },

  tabs: {
    close: "タブを閉じる",
    open: "新しいファイルを開く",
    connectionError: "接続エラー",
    showInFinder: "Finder で表示",
    copyPath: "パスをコピー",
  },

  emptyState: {
    title: "ファイルが開かれていません",
    hint: "CSV ファイルをここにドラッグするか、「ファイルを開く」をクリックしてください",
    recentFiles: "最近使ったファイル",
  },

  errors: {
    title: "エラーが発生しました",
    open: (reason) => `ファイルを開けませんでした：${reason}`,
    filesGone: (names) =>
      `前回開いていた次のファイルは、見つからないため開いていません：${names.join("、")}`,
    showInFinder: (reason) => `Finder で表示できませんでした：${reason}`,
    reload: (reason) => `ファイルを読み込み直せませんでした：${reason}`,
    applyAgain: (reason) =>
      `ファイルを読み込み直しましたが、絞り込み・並べ替え・SQL をもう一度適用できませんでした：${reason}`,
    search: (reason) => `検索できませんでした：${reason}`,
    sort: (reason) => `並べ替えできませんでした：${reason}`,
    clear: (reason) => `元の表に戻せませんでした：${reason}`,
    copy: (reason) => `コピーできませんでした：${reason}`,
    row: (reason) => `この行を表示できません：${reason}`,
  },

  backendErrors,

  status: {
    loadingFile: (filename) => `${filename} を読み込み中…`,
    loading: "読み込み中…",
    ready: "準備完了",
    running: "実行中…",
    noFile: "ファイルなし",
    totalRows: (count) => `全${n(count)}行`,
    tabs: (count) => `${n(count)}個のタブ`,
    selected: (cells) => `${n(cells)}個のセルを選択`,
    withValue: (count) => `値あり：${n(count)}`,
    sum: (sum) => `合計：${sum}`,
    average: (average) => `平均：${average}`,
    onlyNumbers: (count) => `（数値${n(count)}個）`,
  },

  stats: {
    title: "列の統計",
    titleFor: (column) => `${column} の統計`,
    rows: "行数",
    empty: "空の値",
    distinct: "値の種類",
    min: "最小",
    max: "最大",
    sum: "合計",
    average: "平均",
    top: "多い値",
    close: "閉じる",
  },

  goTo: {
    title: "行・列へ移動",
    row: "行番号",
    column: "列",
    columnHint: "名前の一部",
    columns: "列の一覧",
    go: "移動",
    noSuchRow: (row) => `${n(row)}行目は、表示中の行にありません。`,
  },

  fileInfo: {
    columns: (count) => `${count}列`,
    noHeader: "見出しなし",
    options: "読み込み設定…",
    optionsHint: "このファイルの文字コード、区切り文字、見出し、開始行",
  },

  delimiters: {
    ",": "カンマ（,）",
    "\t": "タブ",
    ";": "セミコロン（;）",
    "|": "縦棒（|）",
  },

  encodings: {
    "utf-8": "UTF-8",
    shift_jis: "Shift_JIS（CP932）",
    "x-mac-japanese": "Shift_JIS（Mac）",
    "euc-jp": "EUC-JP",
    "iso-2022-jp": "ISO-2022-JP",
    "utf-16le": "UTF-16 LE",
    "utf-16be": "UTF-16 BE",
    "windows-1252": "Windows-1252（Latin-1）",
    gbk: "GBK（簡体字中国語）",
    big5: "Big5（繁体字中国語）",
    "euc-kr": "EUC-KR（韓国語）",
  },

  notices: {
    encodingChosen: (encoding) =>
      `⚠ 選ばれた ${encoding} で読み込んでいます。文字化けしている場合は、別の文字コードを試してください。`,
    encodingUncertain: (encoding) =>
      `⚠ 文字コードをはっきり判定できなかったため、${encoding} として読み込んでいます。`,
    reopenAs: "文字コード",
    largeFile: (rows) =>
      `⚠ ${n(rows)}行の大きなファイルです。スクロールや検索が遅くなることがあります。`,
    closeFile: "ファイルを閉じる",
    linesLeftOut: (last) =>
      last === 1
        ? "読み込み設定により、ファイルの1行目を除いています。"
        : `読み込み設定により、ファイルの1〜${n(last)}行目を除いています。`,
  },

  diagnosis: {
    skippedRows: (count, lines) =>
      `${n(count)}行を読み取れず、表示していません${atLines(count, lines)}`,
    brokenQuotes: (count) => `閉じていない引用符が${n(count)}個あります`,
    unreadable: (count) => `読み取れない文字を含む値が${n(count)}個あります`,
    excelColumn: (name) => `「${name}」列の値は、Excel で変わることがあります`,
    excelColumns: (count) => `${count}列の値は、Excel で変わることがあります`,
    show: "詳細を表示",
    hide: "詳細を隠す",
    list: "データの問題",
    quoteFinding: (count, lines) =>
      `${n(count)}個の値で、引用符が閉じていません${atLines(count, lines)}。ファイルにあるとおりに表示しています。`,
    finding: (kind, count, example) => `${n(count)}個の値${PROBLEMS[kind]}（例：${example}）`,
    goToRow: (row) => `${n(row)}行目へ移動`,
    excelAsks:
      "Excel でデータを変換するか聞かれたら、「変換しない」を選ぶと、上で「ことがあります」「丸められます」とした値はそのまま残ります。それ以外の値は変わります。",
    incomplete: "ファイルが大きいため、一部の列は調べていません。",
    clearsView: "行へ移動すると、絞り込み、並べ替え、SQL の結果は解除されます。",
  },

  search: {
    modes: { text: "テキスト", where: "条件", sql: "SQL" },
    placeholder: "検索…",
    noResults: "0件",
    running: "検索中…",
    regex: "正規表現",
    regexTitle: "正規表現で検索（例：^\\d{3}-\\d{4}$）",
    loose: "表記ゆれ",
    looseTitle: "全角と半角、ひらがなとカタカナを区別しない",
    applying: "実行中…",
    applyHint: "⌘Enter で実行",
    previous: "前へ（Shift+Enter）",
    next: "次へ（Enter）",
    close: "閉じる（Esc）",
    loadingEditor: "エディタを読み込み中…",
  },

  preview: {
    busy: "処理中…",
    noRows: "該当する行はありません",
    rows: (count) => `${count}行（プレビュー）`,
    copy: "TSV でコピー",
  },

  hiddenColumns: {
    count: (count) => `隠した列：${n(count)}`,
    title: "隠した列を表示",
    showAll: "すべて表示",
  },

  result: {
    // Sorting alone also makes a "filtered" view.
    kinds: { csv_data: "csv_data", filtered: "絞り込み・並べ替え", sql: "SQL の結果" },
    truncated: (rows) => `${n(rows)}行で打ち切り`,
    reset: "元に戻す",
  },

  menu: {
    copyWithHeaders: "見出しを付けてコピー",
    copyAsMarkdown: "Markdown の表でコピー",
    rowDetails: "行の詳細を表示",
    filterByValue: "値で絞り込む…",
    statistics: "列の統計…",
    pin: "左に固定",
    unpin: "固定を解除",
    hide: "列を隠す",
    filterBy: (value) => (value === "" ? "空の値で絞り込む" : `「${value}」で絞り込む`),
    exclude: (value) => (value === "" ? "空の値を除く" : `「${value}」を除く`),
    counting: "集計中…",
    topValues: (shown, all) => `全${n(all)}種類のうち、多い順に${shown}種類`,
  },

  detail: {
    title: "行の詳細",
    row: (row) => `${n(row)}行目`,
    close: "行の詳細を閉じる（⌘I）",
    hint: "行をクリックすると、ここに値を表示します。",
    jsonHint: "読みやすいように字下げしています。コピーすると元の値になります。",
  },

  options: {
    title: "読み込み設定",
    titleFor: (filename) => `読み込み設定：${filename}`,
    encoding: "文字コード",
    delimiter: "区切り文字",
    detect: "自動判定",
    detected: (value) => `自動判定：${value}`,
    other: "その他",
    otherDelimiter: "その他の区切り文字",
    oneCharacter: "1文字",
    firstLine: "開始行",
    header: "見出し",
    headerHint: "最初に読む行を列の名前にする",
    losesView: "読み込み直すと、絞り込み、並べ替え、SQL の結果は解除されます。",
    defaultHint: "これから開くファイルで、文字コードをはっきり判定できないとき：",
    defaultEncoding: "使う文字コード",
  },

  export: {
    label: "書き出し",
    title: (rows) => `${n(rows)}行を書き出す`,
    excelSettings: "Excel 向けの設定にする",
    resultCutOff: (rows) => `結果は${n(rows)}行で打ち切られています。残りは書き出されません。`,
    rowsSkipped: (rows) =>
      `このファイルには、列の数が合わない行がほかに${n(rows)}行あります。書き出されません。`,
    format: "形式",
    formats: { csv: "CSV（カンマ区切り）", tsv: "TSV（タブ区切り）" },
    encoding: "文字コード",
    encodings: { utf8: "UTF-8", utf8Bom: "UTF-8（BOM 付き）", shiftJis: "Shift_JIS（CP932）" },
    quotes: "引用符",
    quoteChoices: { needed: "必要な値だけに付ける", all: "すべての値に付ける" },
    lineEndings: "改行コード",
    columns: "列",
    shownColumns: (shown, hidden) => `表示中の${shown}列（隠した${hidden}列を除く）`,
    allColumns: (count) => `すべて（${count}列）`,
    selectedColumns: (names) => `選んだ${names.length}列：${names.join("、")}`,
    split: "ファイルを分ける",
    rowsPerFile: "1ファイルの行数",
    rowsPerFileUnit: "行ずつ",
    run: "書き出す…",
    progress: (rows, total) => `${n(total)}行のうち${n(rows)}行`,
    unmappable: (count) => `Shift_JIS にない文字が${n(count)}個あります`,
    firstUnmappable: (character, column, row) =>
      `最初の文字は、${
        row === null ? `列の名前「${column}」` : `${n(row)}行目の「${column}」列`
      }にある「${character}」です。まだ何も書き出していません。`,
    unmappableHint:
      "戻って UTF-8 を選ぶと、すべての文字を書き出せます。このまま書き出すと、「?」か、見た目の近い文字に置き換わります（「〜」は「～」、「¥」は「\\」など）。",
    back: "戻る",
    replace: "置き換えて書き出す",
    done: (rows, files) =>
      files.length === 1
        ? `${n(rows)}行を ${files[0]} に書き出しました。`
        : `${n(rows)}行を${files.length}個のファイルに書き出しました（${files[0]} から ${files[files.length - 1]} まで）。`,
    close: "完了",
  },
};
