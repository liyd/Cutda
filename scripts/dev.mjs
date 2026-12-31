import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

fs.mkdirSync("dist-electron", { recursive: true });
for (const f of ["main.js", "preload.js", "ffmpeg.js", "transcribe.js"]) {
  fs.copyFileSync(path.join("electron", f), path.join("dist-electron", f));
}

const vite = spawn("npx", ["vite"], { stdio: "inherit", shell: true });
await new Promise((r) => setTimeout(r, 1500));
const electron = spawn("npx", ["electron", "."], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, CUTDA_DEV: "1" },
});

const shutdown = () => {
  vite.kill();
  electron.kill();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

electron.on("exit", shutdown);
