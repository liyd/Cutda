const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      ...opts,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} exited ${code}: ${stderr.slice(-1200)}`));
    });
  });
}

let cachedFfmpeg = null;
let cachedFfprobe = null;

async function findFfmpeg() {
  if (cachedFfmpeg) return cachedFfmpeg;
  const candidates = [
    process.env.CUTDA_FFMPEG,
    "ffmpeg",
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/usr/bin/ffmpeg",
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      await run(c, ["-version"]);
      cachedFfmpeg = c;
      return c;
    } catch {
      /* try next */
    }
  }
  throw new Error("未找到 ffmpeg。请先安装：brew install ffmpeg");
}

async function findFfprobe() {
  if (cachedFfprobe) return cachedFfprobe;
  const candidates = [
    process.env.CUTDA_FFPROBE,
    "ffprobe",
    "/opt/homebrew/bin/ffprobe",
    "/usr/local/bin/ffprobe",
    "/usr/bin/ffprobe",
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      await run(c, ["-version"]);
      cachedFfprobe = c;
      return c;
    } catch {
      /* try next */
    }
  }
  throw new Error("未找到 ffprobe。请先安装：brew install ffmpeg");
}

function parseFps(rate) {
  if (!rate || rate === "0/0") return 30;
  const [a, b] = String(rate).split("/").map(Number);
  if (!b) return Number(rate) || 30;
  const fps = a / b;
  return Number.isFinite(fps) && fps > 1 ? fps : 30;
}

async function probe(filePath) {
  const ffprobe = await findFfprobe();
  const { stdout } = await run(ffprobe, [
    "-v", "quiet",
    "-print_format", "json",
    "-show_format",
    "-show_streams",
    filePath,
  ]);
  const data = JSON.parse(stdout);
  const video = (data.streams || []).find((s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
  const audio = (data.streams || []).find((s) => s.codec_type === "audio");
  const duration = Number(data.format?.duration || video?.duration || audio?.duration || 0);
  return {
    duration,
    width: video?.width || 0,
    height: video?.height || 0,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    fps: parseFps(video?.avg_frame_rate || video?.r_frame_rate),
    codec: video?.codec_name || audio?.codec_name || "",
    audioCodec: audio?.codec_name || "",
  };
}

async function makeThumbnail(filePath, outPath, atSec = 0.5) {
  const ffmpeg = await findFfmpeg();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await run(ffmpeg, [
    "-y", "-ss", String(Math.max(0, atSec)),
    "-i", filePath,
    "-frames:v", "1",
    "-vf", "scale=320:-2",
    outPath,
  ]);
  return outPath;
}

async function videoEncoderArgs() {
  if (process.platform === "darwin") {
    try {
      const ffmpeg = await findFfmpeg();
      const { stdout } = await run(ffmpeg, ["-hide_banner", "-encoders"]);
      if (stdout.includes("h264_videotoolbox")) {
        return ["-c:v", "h264_videotoolbox", "-b:v", "6M", "-pix_fmt", "yuv420p"];
      }
    } catch {
      /* fall through */
    }
  }
  return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"];
}

async function makeProxy(filePath, outPath) {
  const ffmpeg = await findFfmpeg();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const venc = await videoEncoderArgs();
  await run(ffmpeg, [
    "-y", "-i", filePath,
    "-vf", "scale='min(1280,iw)':-2,format=yuv420p",
    ...venc,
    "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000",
    "-movflags", "+faststart",
    outPath,
  ]);
  return outPath;
}

async function makeWaveform(filePath, outPath) {
  const ffmpeg = await findFfmpeg();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await run(ffmpeg, [
    "-y", "-i", filePath,
    "-filter_complex", "aformat=channel_layouts=mono,showwavespic=s=800x80:colors=#6ee7b7",
    "-frames:v", "1",
    outPath,
  ]);
  return outPath;
}

async function extractWav16k(filePath, outPath) {
  const ffmpeg = await findFfmpeg();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await run(ffmpeg, [
    "-y", "-i", filePath,
    "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
    outPath,
  ]);
  return outPath;
}

function assTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const whole = Math.floor(rest);
  const cs = Math.round((rest - whole) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAss(text) {
  return String(text || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\N").replace(/\{/g, "\\{").replace(/\}/g, "\\}");
}

function writeAss(filePath, subtitles, width, height) {
  const font = process.platform === "darwin" ? "PingFang SC" : "WenQuanYi Micro Hei";
  const lines = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${font},${Math.round(height * 0.045)},&H00FFFFFF,&H000000FF,&H80000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,40,40,${Math.round(height * 0.08)},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  for (const cue of subtitles || []) {
    if (!cue.text || cue.end <= cue.start) continue;
    lines.push(`Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Default,,0,0,0,,${escapeAss(cue.text)}`);
  }
  fs.writeFileSync(filePath, lines.join("\n"), "utf8");
}

function clipDuration(clip) {
  return Math.max(0.04, clip.outPoint - clip.inPoint);
}

/**
 * Composite the timeline:
 * - video tracks painted from bottom to top
 * - audio tracks mixed, with per-clip delay
 * - optional burned subtitles
 */
async function exportTimeline({
  clips,
  fps,
  width,
  height,
  outPath,
  subtitles,
  burnSubtitles,
  onProgress,
}) {
  const ffmpeg = await findFfmpeg();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const usable = (clips || []).filter((c) => c.path && fs.existsSync(c.path) && clipDuration(c) > 0.03);
  if (usable.length === 0) throw new Error("时间线上没有可导出的片段，或素材文件已丢失");

  const duration = Math.max(...usable.map((c) => c.timelineStart + clipDuration(c)));
  const videoClips = usable
    .filter((c) => c.hasVideo && c.trackType !== "audio")
    .sort((a, b) => (b.trackIndex || 0) - (a.trackIndex || 0) || a.timelineStart - b.timelineStart);
  const audioClips = usable.filter((c) => {
    if (!c.hasAudio) return false;
    if (c.trackType === "audio" || c.includeVideoAudio) return true;
    return !c.trackType;
  });

  const tmpDir = path.join(path.dirname(outPath), ".cutda-export-" + Date.now());
  fs.mkdirSync(tmpDir, { recursive: true });

  try {
    const args = ["-y"];
    const filters = [];
    let inputIndex = 0;

    args.push("-f", "lavfi", "-i", `color=c=black:s=${width}x${height}:r=${fps}:d=${duration.toFixed(3)}`);
    const baseIndex = inputIndex++;
    filters.push(`[${baseIndex}:v]format=yuv420p,setsar=1[base]`);

    let lastVideo = "base";
    videoClips.forEach((clip, i) => {
      args.push("-i", clip.path);
      const idx = inputIndex++;
      const dur = clipDuration(clip);
      const start = Math.max(0, clip.timelineStart);
      const end = start + dur;
      const label = `v${i}`;
      filters.push(
        `[${idx}:v]trim=start=${clip.inPoint}:end=${clip.outPoint},setpts=PTS-STARTPTS,` +
          `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${fps},setsar=1,format=yuv420p,` +
          `setpts=PTS+${start.toFixed(3)}/TB[${label}]`
      );
      const out = `b${i}`;
      filters.push(
        `[${lastVideo}][${label}]overlay=eof_action=pass:repeatlast=0:enable='gte(t,${start.toFixed(3)})*lt(t,${end.toFixed(3)})'[${out}]`
      );
      lastVideo = out;
    });

    if (burnSubtitles && subtitles && subtitles.length) {
      const assPath = path.join(tmpDir, "subs.ass");
      writeAss(assPath, subtitles, width, height);
      const escaped = assPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
      filters.push(`[${lastVideo}]subtitles='${escaped}'[vout]`);
      lastVideo = "vout";
    } else {
      filters.push(`[${lastVideo}]format=yuv420p[vout]`);
      lastVideo = "vout";
    }

    const audioLabels = [];
    audioClips.forEach((clip, i) => {
      args.push("-i", clip.path);
      const idx = inputIndex++;
      const startMs = Math.round(Math.max(0, clip.timelineStart) * 1000);
      const label = `a${i}`;
      filters.push(
        `[${idx}:a]atrim=start=${clip.inPoint}:end=${clip.outPoint},asetpts=PTS-STARTPTS,` +
          `aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,` +
          `adelay=${startMs}|${startMs}[${label}]`
      );
      audioLabels.push(`[${label}]`);
    });

    if (audioLabels.length === 0) {
      args.push("-f", "lavfi", "-i", `anullsrc=r=48000:cl=stereo`);
      const idx = inputIndex++;
      filters.push(`[${idx}:a]atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS[aout]`);
    } else if (audioLabels.length === 1) {
      filters.push(`${audioLabels[0]}apad=whole_dur=${duration.toFixed(3)},atrim=0:${duration.toFixed(3)}[aout]`);
    } else {
      filters.push(
        `${audioLabels.join("")}amix=inputs=${audioLabels.length}:duration=longest:dropout_transition=0:normalize=0,` +
          `apad=whole_dur=${duration.toFixed(3)},atrim=0:${duration.toFixed(3)}[aout]`
      );
    }

    const venc = process.platform === "darwin"
      ? ["-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p"]
      : ["-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p"];

    args.push(
      "-filter_complex", filters.join(";"),
      "-map", "[vout]",
      "-map", "[aout]",
      ...venc,
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
      "-movflags", "+faststart",
      "-t", duration.toFixed(3),
      outPath
    );

    if (onProgress) onProgress(8);
    await run(ffmpeg, args);
    if (onProgress) onProgress(100);
    return outPath;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

async function captureFrame(filePath, atSec, outPath) {
  const ffmpeg = await findFfmpeg();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await run(ffmpeg, [
    "-y", "-ss", String(Math.max(0, atSec)),
    "-i", filePath,
    "-frames:v", "1",
    outPath,
  ]);
  return outPath;
}

async function makeSampleClip({ outPath, seconds, label, hue, audioPath }) {
  const ffmpeg = await findFfmpeg();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const font = "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc";
  const fontOpt = fs.existsSync(font) ? `:fontfile=${font}` : "";
  const vf =
    `drawtext=text='${label}':fontsize=64:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2-40${fontOpt},` +
    `drawtext=text='%{pts\\:hms}':fontsize=42:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2+50${fontOpt},` +
    `drawbox=x=40:y=40:w=180:h=80:color=white@0.85:t=fill`;
  const args = [
    "-y",
    "-f", "lavfi", "-i", `testsrc2=size=1280x720:rate=30:duration=${seconds}`,
  ];
  if (audioPath) {
    args.push("-i", audioPath);
  } else {
    args.push("-f", "lavfi", "-i", `sine=frequency=${hue || 440}:duration=${seconds}`);
  }
  args.push(
    "-vf", vf,
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast",
    "-c:a", "aac", "-ar", "48000", "-ac", "2",
    "-shortest",
    "-movflags", "+faststart",
    outPath
  );
  await run(ffmpeg, args);
  return outPath;
}

module.exports = {
  findFfmpeg,
  findFfprobe,
  probe,
  makeThumbnail,
  makeProxy,
  makeWaveform,
  extractWav16k,
  exportTimeline,
  captureFrame,
  makeSampleClip,
  run,
};
