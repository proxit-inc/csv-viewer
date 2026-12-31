import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const dir = fs.mkdtempSync(path.join(os.tmpdir(), "csv-viewer-demo-data-"));

/** Made-up orders; the same on every run, so the pictures only change with the app. */
export function writeOrders(
  name: string,
  rows: number,
  header: string,
  cities: string[],
  products: string[],
) {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const lines = [header];
  for (let i = 1; i <= rows; i++) {
    const code = String(i * 7).padStart(6, "0");
    const amount = 100 + next(9900);
    const date = `2026-${String(1 + next(12)).padStart(2, "0")}-${String(1 + next(28)).padStart(2, "0")}`;
    lines.push(
      [code, products[next(products.length)], cities[next(cities.length)], amount, date].join(","),
    );
  }
  const file = path.join(dir, name);
  fs.writeFileSync(file, lines.join("\n") + "\n");
  return file;
}
