import fs from "node:fs";
import path from "node:path";

const outdir = "dist-electron";
fs.mkdirSync(outdir, { recursive: true });

for (const f of ["main.js", "preload.js", "ffmpeg.js", "transcribe.js"]) {
  fs.copyFileSync(path.join("electron", f), path.join(outdir, f));
}
console.log("electron bundle ->", outdir);
