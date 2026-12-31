const fs = require("node:fs");
const path = require("node:path");
const { extractWav16k } = require("./ffmpeg");

const MODEL_FILES = {
  model: "model.int8.onnx",
  tokens: "tokens.txt",
  vad: "silero_vad.onnx",
};

const DOWNLOADS = [
  {
    file: MODEL_FILES.model,
    urls: [
      "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/model.int8.onnx",
      "https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/model.int8.onnx",
    ],
  },
  {
    file: MODEL_FILES.tokens,
    urls: [
      "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/tokens.txt",
      "https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/tokens.txt",
    ],
  },
  {
    file: MODEL_FILES.vad,
    urls: [
      "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx",
      "https://hf-mirror.com/csukuangfj/vad/resolve/main/silero_vad.onnx",
    ],
  },
];

function candidateDirs(userData) {
  return [
    process.env.CUTDA_MODEL_DIR,
    userData ? path.join(userData, "models", "sense-voice") : null,
    path.join(process.cwd(), "models", "sense-voice"),
  ].filter(Boolean);
}

function findModelDir(userData) {
  for (const dir of candidateDirs(userData)) {
    if (
      fs.existsSync(path.join(dir, MODEL_FILES.model)) &&
      fs.existsSync(path.join(dir, MODEL_FILES.tokens))
    ) {
      return dir;
    }
  }
  return null;
}

function modelStatus(userData) {
  const dir = findModelDir(userData);
  return {
    ready: Boolean(dir),
    dir,
    engine: "sherpa-onnx SenseVoice",
    language: "zh",
  };
}

async function downloadFile(url, dest, onProgress) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`下载失败 ${res.status} ${url}`);
  const total = Number(res.headers.get("content-length") || 0);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + ".part";
  const file = fs.createWriteStream(tmp);
  let received = 0;
  const reader = res.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    file.write(Buffer.from(value));
    if (onProgress && total) onProgress(received / total);
  }
  await new Promise((resolve, reject) => {
    file.end(() => resolve());
    file.on("error", reject);
  });
  fs.renameSync(tmp, dest);
}

async function ensureModels(userData, onProgress) {
  const existing = findModelDir(userData);
  if (existing) return existing;
  const dir = path.join(userData, "models", "sense-voice");
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < DOWNLOADS.length; i++) {
    const item = DOWNLOADS[i];
    const dest = path.join(dir, item.file);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) continue;
    let lastErr = null;
    for (const url of item.urls) {
      try {
        await downloadFile(url, dest, (p) => {
          if (onProgress) onProgress({ file: item.file, index: i, total: DOWNLOADS.length, progress: p });
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (lastErr) throw lastErr;
  }
  return dir;
}

function groupTokens(result, timeOffset) {
  const tokens = result.tokens || [];
  const timestamps = result.timestamps || [];
  if (!tokens.length) {
    const text = String(result.text || "").trim();
    if (!text) return [];
    return [{ text, start: timeOffset, end: timeOffset + 1 }];
  }
  const segments = [];
  let buf = [];
  let start = null;
  for (let i = 0; i < tokens.length; i++) {
    const tok = String(tokens[i] || "").replace(/▁/g, "");
    const t = Number(timestamps[i] ?? (start ?? 0));
    if (start == null) start = t;
    if (tok) buf.push(tok);
    const next = timestamps[i + 1];
    const pause = next != null && next - t > 0.55;
    const punct = /[。！？!?；;]$/.test(tok);
    if (punct || pause || i === tokens.length - 1) {
      const text = buf.join("").replace(/\s+/g, "").trim();
      if (text) {
        const end = (next != null ? next : t + 0.28);
        segments.push({
          text,
          start: timeOffset + start,
          end: timeOffset + Math.max(end, start + 0.2),
        });
      }
      buf = [];
      start = null;
    }
  }
  return segments;
}

let recognizerCache = null;

function getRecognizer(modelDir) {
  if (recognizerCache && recognizerCache.dir === modelDir) return recognizerCache.recognizer;
  const sherpa = require("sherpa-onnx-node");
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: {
        model: path.join(modelDir, MODEL_FILES.model),
        language: "zh",
        useInverseTextNormalization: 1,
      },
      tokens: path.join(modelDir, MODEL_FILES.tokens),
      numThreads: 2,
      provider: "cpu",
      debug: 0,
    },
  });
  recognizerCache = { dir: modelDir, recognizer };
  return recognizer;
}

async function transcribeFile({ filePath, userData, cacheDir, timeOffset = 0, onProgress }) {
  const modelDir = await ensureModels(userData, onProgress);
  const wavPath = path.join(cacheDir || path.dirname(filePath), `asr-${Date.now()}.wav`);
  await extractWav16k(filePath, wavPath);
  const wave = readPcm16Wav(wavPath);
  const recognizer = getRecognizer(modelDir);
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: wave.sampleRate, samples: wave.samples });
  recognizer.decode(stream);
  const result = recognizer.getResult(stream);
  try { fs.unlinkSync(wavPath); } catch { /* ignore */ }
  const segments = groupTokens(result, timeOffset);
  return {
    text: result.text || segments.map((s) => s.text).join(""),
    segments,
    engine: "sherpa-onnx SenseVoice",
  };
}

function readPcm16Wav(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.toString("ascii", 0, 4) !== "RIFF") throw new Error("转写音频不是 WAV");
  let offset = 12;
  let dataStart = -1;
  let dataSize = 0;
  let sampleRate = 16000;
  let channels = 1;
  let bits = 16;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "fmt ") {
      channels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      bits = buf.readUInt16LE(offset + 22);
    } else if (id === "data") {
      dataStart = offset + 8;
      dataSize = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (dataStart < 0) throw new Error("WAV 缺少 data");
  if (bits !== 16) throw new Error("只支持 16-bit PCM");
  const frameBytes = (bits / 8) * channels;
  const count = Math.floor(dataSize / frameBytes);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = buf.readInt16LE(dataStart + i * frameBytes) / 32768;
  }
  return { sampleRate, samples };
}

module.exports = {
  modelStatus,
  ensureModels,
  transcribeFile,
  findModelDir,
  readPcm16Wav,
};
