import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SOFFICE = "/Applications/LibreOffice.app/Contents/MacOS/soffice";
export const hasSpreadsheet = () => fs.existsSync(SOFFICE);

// Tab-separated, quoted with ", UTF-8, from line 1, columns 1–3 as text, so
// that "001" stays as it is.
const PASTE = "Text - txt - csv (StarCalc):9,34,76,1,1/2/2/2/3/2";
// Comma-separated with every text cell quoted: shows exactly where cells end.
const CELLS = "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,true";

/**
 * The cells LibreOffice reads from an Excel file, or from copied text. It
 * runs without a window and with its own profile, apart from the user's.
 */
export function readCells(source: { file: string } | { copied: string }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "csv-viewer-spreadsheet-"));
  try {
    const input = path.join(dir, "file" in source ? "input.xlsx" : "input.csv");
    if ("file" in source) fs.copyFileSync(source.file, input);
    else fs.writeFileSync(input, source.copied);
    execFileSync(
      SOFFICE,
      [
        `-env:UserInstallation=${pathToFileURL(path.join(dir, "profile"))}`,
        "--headless",
        ...("copied" in source ? [`--infilter=${PASTE}`] : []),
        "--convert-to",
        CELLS,
        "--outdir",
        path.join(dir, "out"),
        input,
      ],
      { stdio: "pipe", timeout: 60_000 },
    );
    return fs.readFileSync(path.join(dir, "out", "input.csv"), "utf8");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
