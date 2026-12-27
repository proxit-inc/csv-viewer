import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { browser } from "@wdio/globals";

const OUT = path.resolve(import.meta.dirname, "../../docs/assets");
const WIDTH = 900;

let dir = "";
let frames: { file: string; ms: number }[] = [];
let pointer = { x: 0, y: 0 };

/** Adds the current screen to the recording, shown for `ms`. */
export async function shot(ms: number) {
  const file = path.join(dir, `${String(frames.length).padStart(4, "0")}.png`);
  await browser.saveScreenshot(file);
  frames.push({ file, ms });
}

export async function start() {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "csv-viewer-demo-"));
  frames = [];
  pointer = { x: 640, y: 420 };
  // Screenshots have no mouse pointer, and nothing shows which keys are pressed.
  await browser.execute(() => {
    document.getElementById("demo")?.remove();
    const root = document.createElement("div");
    root.id = "demo";
    root.innerHTML = `
      <svg id="demo-pointer" width="20" height="26" viewBox="0 0 20 26">
        <path d="M2 2v18l4.6-4.2 3 7 3.4-1.5-3-6.8h6.4z" fill="#111" stroke="#fff" stroke-width="1.6"/>
      </svg>
      <div id="demo-keys"></div>`;
    // Set from here, because the app's CSP blocks style attributes in the HTML.
    const style = (selector: string, css: string) => {
      root.querySelector<HTMLElement>(selector)!.style.cssText = css;
    };
    root.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9999";
    style("#demo-pointer", "position:absolute");
    style(
      "#demo-keys",
      `position:absolute;left:50%;bottom:44px;transform:translateX(-50%);display:none;
       padding:8px 18px;border-radius:10px;background:rgba(20,20,20,.86);color:#fff;
       font:600 20px -apple-system`,
    );
    document.body.append(root);
  });
  await place(pointer.x, pointer.y);
}

const place = (x: number, y: number) =>
  browser.execute(
    (left, top) => {
      const el = document.getElementById("demo-pointer")!;
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    },
    x,
    y,
  );

/** Glides the pointer to (x, y). `onStep` runs at every point on the way. */
export async function moveTo(
  x: number,
  y: number,
  steps = 7,
  onStep?: (x: number, y: number) => Promise<unknown>,
) {
  const from = pointer;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const eased = t * t * (3 - 2 * t);
    pointer = { x: from.x + (x - from.x) * eased, y: from.y + (y - from.y) * eased };
    await place(pointer.x, pointer.y);
    await onStep?.(pointer.x, pointer.y);
    await shot(40);
  }
}

/** Shows the name of a key press on screen until called with "". */
export const showKeys = (label: string) =>
  browser.execute((text) => {
    const el = document.getElementById("demo-keys")!;
    el.textContent = text;
    el.style.display = text ? "block" : "none";
  }, label);

/** Shows what the app has just copied, which is not visible on its own. */
export const showClipboard = (text: string) =>
  browser.execute((copied) => {
    const card = document.createElement("div");
    card.style.cssText = `position:absolute;right:24px;bottom:48px;padding:12px 16px;
      border-radius:10px;background:rgba(20,20,20,.92);color:#fff;white-space:pre;
      font:13px/1.5 var(--font-mono)`;
    const title = document.createElement("div");
    title.textContent = "Clipboard";
    title.style.cssText = "margin-bottom:6px;font:600 12px -apple-system;opacity:.7";
    card.append(title, copied);
    document.getElementById("demo")!.append(card);
  }, text);

export async function save(name: string) {
  await browser.execute(() => document.getElementById("demo")?.remove());
  const list = path.join(dir, "frames.txt");
  const last = frames.at(-1)!;
  // The concat demuxer ignores the last duration unless the file is repeated.
  fs.writeFileSync(
    list,
    [...frames, last].map((f) => `file '${f.file}'\nduration ${f.ms / 1000}`).join("\n"),
  );
  const out = path.join(OUT, `${name}.gif`);
  execFileSync(
    "ffmpeg",
    [
      ..."-y -v error -f concat -safe 0 -i".split(" "),
      list,
      ..."-fps_mode passthrough -filter_complex".split(" "),
      `scale=${WIDTH}:-1:flags=lanczos,split[a][b];` +
        "[a]palettegen=max_colors=128:stats_mode=diff[p];" +
        "[b][p]paletteuse=dither=none:diff_mode=rectangle",
      out,
    ],
    { stdio: "inherit" },
  );
  fs.rmSync(dir, { recursive: true });
  const seconds = frames.reduce((sum, f) => sum + f.ms, 0) / 1000;
  const size = Math.round(fs.statSync(out).size / 1024);
  console.log(`${name}.gif: ${seconds.toFixed(1)} s, ${frames.length} frames, ${size} KB`);
}
