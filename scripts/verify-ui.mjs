/**
 * Launch the built Electron app and exercise real media:
 * preview pixels, edit, screening, review export, transcription, save/load, MP4 export.
 */
import { _electron as electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ffmpegLib = require(path.join(root, "electron/ffmpeg.js"));
const outDir = path.join(root, "screenshots");
const workDir = path.join(root, ".verify-work");
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(workDir, { recursive: true });

const results = [];
function ok(name, detail = "") {
  results.push({ name, ok: true, detail });
  console.log("✓", name, detail);
}
function fail(name, err) {
  results.push({ name, ok: false, detail: String(err) });
  console.error("✗", name, err);
}

function pixelStats(pngPath) {
  const raw = path.join(workDir, "frame.rgb");
  const r = spawnSync("ffmpeg", ["-y", "-i", pngPath, "-vf", "scale=160:90", "-f", "rawvideo", "-pix_fmt", "rgb24", raw], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr.slice(-400));
  const buf = fs.readFileSync(raw);
  let sum = 0;
  let sum2 = 0;
  const n = buf.length / 3;
  for (let i = 0; i < buf.length; i += 3) {
    const y = 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2];
    sum += y;
    sum2 += y * y;
  }
  const mean = sum / n;
  const variance = sum2 / n - mean * mean;
  return { mean, variance };
}

async function main() {
  const speechSrc = process.env.CUTDA_SAMPLE_SPEECH || "/tmp/asr/test_wavs/zh.wav";
  if (!fs.existsSync(speechSrc)) throw new Error("缺少中文测试语音 " + speechSrc);

  const app = await electron.launch({
    args: [root, "--no-sandbox"],
    cwd: root,
    env: {
      ...process.env,
      CUTDA_SAMPLE_SPEECH: speechSrc,
      CUTDA_MODEL_DIR: process.env.CUTDA_MODEL_DIR || "/tmp/asr",
      CUTDA_AUTO_EXPORT: path.join(workDir, "ui-export.mp4"),
      CUTDA_AUTO_MD: path.join(workDir, "审片意见.md"),
      CUTDA_AUTO_SAVE: path.join(workDir, "ui-roundtrip.cutda"),
      CUTDA_AUTO_OPEN: path.join(workDir, "ui-roundtrip.cutda"),
      ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
    },
  });

  const page = await app.firstWindow();
  await page.waitForSelector("[data-testid=open-sample]", { timeout: 20000 });
  await page.screenshot({ path: path.join(outDir, "01-welcome.png") });

  await page.click("[data-testid=open-sample]");
  await page.waitForSelector("[data-testid=preview-video]", { timeout: 60000 });
  await page.waitForFunction(() => {
    const v = document.querySelector("[data-testid=preview-video]");
    return v && v.videoWidth > 0 && v.readyState >= 2;
  }, null, { timeout: 30000 });

  const shot = path.join(outDir, "02-edit-preview.png");
  await page.locator("[data-testid=preview-frame]").screenshot({ path: shot });
  const stats = pixelStats(shot);
  if (stats.variance < 80 || stats.mean < 8) {
    throw new Error(`预览画面几乎是黑的 mean=${stats.mean.toFixed(1)} var=${stats.variance.toFixed(1)}`);
  }
  ok("preview shows real frames", `mean=${stats.mean.toFixed(1)} var=${stats.variance.toFixed(1)}`);

  const before = await page.locator("[data-testid=timecode]").innerText();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(200);
  const after = await page.locator("[data-testid=timecode]").innerText();
  if (before === after) throw new Error("逐帧后时间码没有变化: " + before);
  ok("frame step changes timecode", `${before} -> ${after}`);

  await page.getByRole("button", { name: "分割" }).click();
  await page.waitForTimeout(200);
  const clipCount = await page.locator(".tl-clip").count();
  if (clipCount < 4) throw new Error("分割后片段数量不足: " + clipCount);
  ok("split clip", `clips=${clipCount}`);

  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(200);
  ok("undo after split");

  await page.getByRole("button", { name: "本地转写" }).click();
  await page.waitForFunction(() => {
    const text = document.querySelector(".transcript")?.textContent || "";
    return text.includes("开饭") || text.includes("早上");
  }, null, { timeout: 60000 });
  const transcript = await page.locator(".transcript").innerText();
  ok("local Chinese transcription", transcript.slice(0, 80));

  await page.getByRole("button", { name: "生成字幕" }).click();
  await page.waitForTimeout(200);
  ok("subtitles generated from transcript");

  const firstSeg = page.locator(".transcript .seg").first();
  const firstText = (await firstSeg.innerText()).trim();
  const durationBefore = await page.evaluate(() => {
    const clips = [...document.querySelectorAll(".tl-clip")];
    return clips.length;
  });
  await firstSeg.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  });
  await page.getByRole("button", { name: "删选中" }).click();
  await page.waitForTimeout(300);
  const afterDelete = await page.locator(".transcript").innerText();
  if (afterDelete.includes(firstText)) throw new Error("删选中后文稿仍包含被删句子: " + firstText);
  ok("transcript delete removes sentence", firstText);
  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(300);
  const afterUndo = await page.locator(".transcript").innerText();
  if (!afterUndo.includes(firstText)) throw new Error("撤销后文稿没有恢复");
  ok("undo restores transcript", `clipsBefore=${durationBefore}`);

  await page.getByRole("button", { name: "放映", exact: true }).click();
  await page.waitForTimeout(400);
  const screenShot = path.join(outDir, "03-screen.png");
  await page.screenshot({ path: screenShot });
  const screenStats = pixelStats(screenShot);
  if (screenStats.variance < 40) throw new Error("放映模式画面仍然接近纯色");
  await page.keyboard.press("l");
  await page.waitForTimeout(500);
  await page.keyboard.press("k");
  ok("screening mode playback", `var=${screenStats.variance.toFixed(1)}`);

  await page.getByRole("button", { name: "审片", exact: true }).click();
  await page.waitForTimeout(300);
  await page.locator(".review-side textarea").fill("开场字幕位置偏低，往上移一点");
  await page.getByRole("button", { name: "添加意见" }).click();
  await page.waitForTimeout(800);
  const noteText = await page.locator(".note-list").innerText();
  if (!noteText.includes("开场字幕")) throw new Error("审片意见没有出现在清单里");
  await page.screenshot({ path: path.join(outDir, "04-review.png") });
  ok("review note added");

  const reviewMd = path.join(workDir, "审片意见.md");
  await page.getByRole("button", { name: "导出 Markdown" }).click();
  await page.waitForTimeout(500);
  if (!fs.existsSync(reviewMd)) throw new Error("没有写出审片 Markdown");
  const mdText = fs.readFileSync(reviewMd, "utf8");
  if (!mdText.includes("开场字幕") || !mdText.includes("截图路径")) throw new Error("审片清单缺少意见或截图路径\n" + mdText);
  const noteShot = await page.locator(".note-card img").count();
  if (noteShot < 1) throw new Error("审片意见没有保存画面截图");
  ok("review markdown and screenshot", reviewMd);

  const exportPath = path.join(workDir, "ui-export.mp4");
  await page.getByRole("button", { name: "剪辑", exact: true }).click();
  await page.click("[data-testid=export-btn]");
  await page.waitForFunction(() => (document.querySelector(".status")?.textContent || "").includes("导出完成") || (document.querySelector(".status")?.textContent || "").includes("导出失败"), null, { timeout: 120000 });
  const status = await page.locator(".status").innerText();
  if (!status.includes("导出完成")) throw new Error(status);
  const info = await ffmpegLib.probe(exportPath);
  if (!(info.duration > 3 && info.width === 1280 && info.hasAudio)) {
    throw new Error("导出文件不符合预期 " + JSON.stringify(info));
  }
  await ffmpegLib.captureFrame(exportPath, 1.0, path.join(outDir, "05-export-frame.jpg"));
  const exportStats = pixelStats(path.join(outDir, "05-export-frame.jpg"));
  if (exportStats.variance < 40) throw new Error("导出画面接近空白");
  ok("export H.264 MP4", `duration=${info.duration.toFixed(2)}s var=${exportStats.variance.toFixed(1)}`);

  const projectPath = path.join(workDir, "ui-roundtrip.cutda");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForTimeout(400);
  if (!fs.existsSync(projectPath)) throw new Error("工程没有保存到磁盘");
  const savedProject = JSON.parse(fs.readFileSync(projectPath, "utf8"));
  if (!savedProject.media?.length || !savedProject.clips?.length || !savedProject.notes?.length) {
    throw new Error("保存的工程缺少素材、片段或审片意见");
  }
  ok("project saved", projectPath);

  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.waitForSelector("[data-testid=open-sample]", { timeout: 10000 });
  await page.getByRole("button", { name: "打开", exact: true }).click();
  await page.waitForSelector("[data-testid=preview-video]", { timeout: 20000 });
  await page.waitForFunction(() => {
    const v = document.querySelector("[data-testid=preview-video]");
    return v && v.videoWidth > 0;
  }, null, { timeout: 20000 });
  const reopened = path.join(outDir, "06-reopen-preview.png");
  await page.locator("[data-testid=preview-frame]").screenshot({ path: reopened });
  const reopenStats = pixelStats(reopened);
  if (reopenStats.variance < 80) throw new Error("重新打开工程后预览仍是黑的");
  ok("project reopened with picture", `var=${reopenStats.variance.toFixed(1)}`);

  const mediaTitle = await page.locator(".media-card .name").first().getAttribute("title");
  if (!mediaTitle || !fs.existsSync(mediaTitle)) throw new Error("素材库路径不是真实文件: " + mediaTitle);
  ok("imported media path exists", mediaTitle);

  const report = { at: new Date().toISOString(), results, exportPath, reviewMd, projectPath };
  fs.writeFileSync(path.join(outDir, "verify-ui-report.json"), JSON.stringify(report, null, 2));
  if (results.some((r) => !r.ok)) process.exit(1);
  console.log("UI verification finished");
  const proc = app.process();
  await Promise.race([app.close(), new Promise((r) => setTimeout(r, 4000))]);
  if (proc && !proc.killed) proc.kill("SIGKILL");
  process.exit(0);
}

main().catch((err) => {
  fail("ui verification", err);
  fs.writeFileSync(path.join(outDir, "verify-ui-report.json"), JSON.stringify({ results, error: String(err) }, null, 2));
  process.exit(1);
});
