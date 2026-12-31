import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "screenshots");
fs.mkdirSync(outDir, { recursive: true });

const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4173"], {
  cwd: root,
  stdio: "pipe",
  shell: true,
});

await new Promise((r) => setTimeout(r, 2500));

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(outDir, "01-welcome.png"), fullPage: false });

await page.goto("http://127.0.0.1:4173/?demo=1", { waitUntil: "networkidle" });
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(outDir, "02-edit.png"), fullPage: false });

await page.getByRole("button", { name: "放映", exact: true }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, "03-screen.png"), fullPage: false });

await page.getByRole("button", { name: "审片", exact: true }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(outDir, "04-review.png"), fullPage: false });

await browser.close();
server.kill();
console.log("shots written to", outDir);
console.log(fs.readdirSync(outDir).join("\n"));
