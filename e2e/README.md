# E2E feature coverage

Every feature reachable from the UI, and the specs that cover it. Specs drive
the real app and backend; run them with `pnpm e2e:build && pnpm e2e`. They run
in English, whatever the language of the Mac.

| Feature                                               | Specs       |
| ----------------------------------------------------- | ----------- |
| Empty state, disabled actions, app version            | F01         |
| Open: empty state, toolbar, `+`, `⌘O`, cancel         | F02 F03     |
| Open by drag and drop, extension filter               | F04         |
| Recent files, one that is gone                        | F14         |
| Names with Japanese, spaces, signs; a long path       | F20         |
| Open from Finder, switch to a file already open       | F15         |
| Restart: same window, same tabs, a file gone          | A01 A02 A03 |
| File info, status bar, cells                          | F05         |
| Path, Show in Finder, Copy path, a file gone          | F19         |
| Delimiter detection: comma, tab, semicolon            | F05 F06     |
| Encoding detection: UTF-8, Shift_JIS, EUC-JP          | F05 F07 F16 |
| Uncertain encoding notice, reopen as, dismiss         | F08         |
| Reload with `⌘R` and the menu, keeping the view       | F17         |
| Reload: a column or the file that is gone             | F18         |
| Loading state, 100k rows in under 3 s                 | F09         |
| The window answers while a file loads or a query runs | F21         |
| Close a tab while its file loads                      | F22         |
| Reading options: header, first line, delimiter        | R01 R02     |
| Reading options: per tab, clears the view             | R03         |
| Reading options: a reload that fails                  | R04         |
| Default encoding for unclear files                    | R05         |
| Values that Excel could change, going to them         | P01 P02     |
| Quotes that are not closed, unreadable characters     | P03 P05     |
| No notice for a file without problems                 | P04         |
| Notice above 1,000,000 rows, dismiss, close           | F10         |
| Unreadable file                                       | F11         |
| Rows that do not fit the columns                      | F13         |
| Language: Japanese and back, same view                | L01         |
| Language: errors, menu bar                            | L02 L03     |
| Dark mode: every text readable, search hits           | Y01         |
| Text size: `⌘+`, `⌘−`, `⌘0`                           | Y02         |
| Window title                                          | F12         |
| Switch tabs by click and `⌘1`–`⌘9`                    | T01         |
| Close tabs by button and `⌘W`, free the session       | T02         |
| Per-tab state, scroll position                        | T03 T04 T05 |
| Virtual scrolling                                     | G01         |
| Sort: numeric, text, clear, with a filter             | G02 G03 G05 |
| Sort: dates by day; numbers aligned to the right      | G12         |
| Sort that fails: says so, keeps the old order         | E04         |
| Sort arrow under the CSP                              | G09         |
| File order after clearing a sort                      | G04         |
| Sorting never applies the Where draft                 | G08         |
| First and last row and column: `⌘` and arrows         | G10         |
| Go to a row by its number, a column by its name       | G11         |
| Resize columns by dragging                            | G06         |
| Auto-fit columns by double-click                      | G07         |
| Pin a column to the left                              | H01         |
| Hide columns and bring them back, per tab             | H02         |
| Copy, export and go to with hidden columns            | H03         |
| Copy cells: click, drag, `⇧`-click, rows, `⌘C`        | C01 C02     |
| Copy menu: headers, Markdown, whole column            | C03 C04     |
| Copy: filtered and sorted views, too many cells       | C05 C06     |
| Copy: pasted into a spreadsheet, same cells           | C07         |
| Row details: open and close, follow the row           | D01 D04     |
| Row details: line breaks, tabs, long text, JSON       | D02 D03     |
| Line breaks marked in the grid                        | D02         |
| Invisible characters marked, and copied as is         | I01         |
| Export: a filtered, sorted view, read back            | X01         |
| Export: Excel settings, selected columns              | X02         |
| Export: Shift_JIS, characters it doesn't have         | X03         |
| Export: several files                                 | X04         |
| Export: progress, cancel, 1,000,000 rows              | X05         |
| Export: never to an open file                         | X06         |
| Text search: open/close, `⌘F`, `Esc`                  | S01         |
| Hits: count, highlight, `Enter`/`⇧Enter`, buttons     | S02 S03     |
| 10,000-hit cap, scroll to a hit                       | S04         |
| Search within a filtered view                         | S05         |
| Regular expression, loose kana and width              | S06 S07     |
| Where: apply, Reset, original row numbers             | W01         |
| Where: live preview, preview errors, copy as TSV      | W02 W07     |
| Where: stacked filters                                | W03         |
| Where: history with `↑`/`↓`                           | W04         |
| Where: smart quotes                                   | W05         |
| Filter by a cell or exclude it, `Reset`, history      | V01 V04     |
| Filter by empty, quotes, `%`, line breaks             | V02         |
| Filter by one of a column's values, with counts       | V03 V04 V05 |
| Column statistics, of the rows shown                  | K01 K02     |
| Count, sum and average of the selected cells          | K03         |
| Query errors: explanation, copy, dismiss              | W06 W07 W09 |
| Query errors: how to compare with a number            | W10         |
| Drafts survive closing and mode switches              | W08 Q08     |
| Paste into Text, Where and SQL                        | S08         |
| SQL: `⌘⇧F`, apply, new columns, Reset                 | Q01         |
| SQL: live preview, `Esc`                              | Q02         |
| SQL: `csv_result` chaining                            | Q03 Q11     |
| SQL: column completion, `csv_data.` prefix            | Q04         |
| SQL: column completion, bare names                    | Q10         |
| SQL: editor and completion styles under the CSP       | Q12         |
| Read-only: writes and other files rejected            | Q05         |
| 1,000,000-row result cap                              | Q06         |
| Progress, 10 s timeout                                | Q07         |
| Busy preview                                          | Q09         |
| Lost connection icon                                  | E01         |
| Search and Reset failure banners                      | E02         |
| Rendering crash screen                                | E03         |

## Recording the README's GIFs and the site's pictures

`pnpm e2e:build && pnpm demo` records `docs/assets/*.gif` and takes the site's
pictures (`site/assets/{open,values,sql}-{en,ja}.png`) from the real app with
made-up data (`e2e/demo/`). Run it after changing how a recorded feature looks;
`--spec e2e/demo/site.ts` does the site only. It needs `ffmpeg`. The mouse
pointer, the key names and the clipboard card are drawn on top; everything else
is the app.

## Checked only up to the native boundary

- The file picker and Finder drag: the specs supply the chosen paths.
- Opening from Finder: `F15` starts where macOS has handed over the paths. To
  check the rest, build the app (`pnpm tauri build --bundles app`) and run
  `open -a <path to the .app> file.csv` twice: with the app closed, and with it
  running and minimized. The file should open in front both times.
- Finder itself: `F19` checks which file it is asked to show.
- The File > Open Recent menu, which shares its list with the start screen.
- The clipboard: writes are captured in the page, so a run leaves the user's
  clipboard alone. `C07` has LibreOffice read the copied text and compares the
  cells with `test-data/copy_cells.xlsx`; it is skipped when LibreOffice is not
  installed. Pasting into Excel and Numbers themselves is not covered.
- Key presses are DOM events, so conflicts with the macOS menu bar or input
  sources (`⌘W`, `Ctrl+Space`) would not show up.
- Closing the export dialog with `Esc` is WebKit's own handling of a key press.
- `E01`–`E04` fake the failing backend response.
- `⌘Q` is macOS's own menu item and is not covered. `A01` quits by
  closing the window.
- The File > Reopen Tabs at Launch menu item; unit tests cover the setting.
