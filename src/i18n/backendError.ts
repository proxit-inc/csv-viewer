/** `CsvError` in types.rs: the `code` of an error and the fields it comes with. */
interface Fields {
  tabNotFound: { tabId: string };
  duckDb: { detail: string };
  internal: { detail: string };
  invalidRequest: { detail: string };
  fileUnreadable: { reason: "notFound" | "permissionDenied" | "other"; detail: string };
  loadFailed: { detail: string };
  tempFile: { detail: string };
  noSuchLine: { line: number; lines: number };
  invalidQuery: { detail: string };
  severalStatements: { count: number };
  textInDoubleQuotes: { name: string };
  textAsNumber: object;
  queryTimeout: { ms: number };
  invalidRegex: { detail: string };
  copyViewChanged: object;
  copyTooManyCells: { cells: number; max: number };
  exportViewChanged: object;
  exportRowsMissing: object;
  exportNotWritten: { detail: string };
  exportTooManyFiles: { count: number; max: number };
  exportFileOpen: { name: string };
  exportFileExists: { name: string };
}

/** The text for each error. One without a text shows the backend's, in English. */
export type BackendErrorTexts = { [Code in keyof Fields]: (error: Fields[Code]) => string };

/** What to show for something that a command, or anything else, was rejected with. */
export function describeError(err: unknown, texts: Partial<BackendErrorTexts>): string {
  if (typeof err !== "object" || err === null) return String(err);
  const { code, message } = err as { code?: unknown; message?: unknown };
  const describe =
    typeof code === "string" && code in texts
      ? (texts[code as keyof Fields] as (error: unknown) => string)
      : undefined;
  return describe ? describe(err) : typeof message === "string" ? message : String(err);
}
