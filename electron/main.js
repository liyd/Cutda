const { app, BrowserWindow, dialog, ipcMain, shell, protocol, net } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const ffmpeg = require("./ffmpeg");
const transcribe = require("./transcribe");

protocol.registerSchemesAsPrivileged([
  {
    scheme: "cutda",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
      corsEnabled: true,
    },
  },
]);

const isDev = !app.isPackaged && process.env.CUTDA_DEV === "1";

/** @type {BrowserWindow | null} */
let mainWindow = null;

const MEDIA_EXT = new Set([
  ".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi",
  ".mp3", ".wav", ".aac", ".m4a", ".flac",
  ".png", ".jpg", ".jpeg", ".webp", ".gif",
]);

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: "cutda · 咔嗒",
    backgroundColor: "#0f1115",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  if (isDev) {
    mainWindow.loadURL("http://127.0.0.1:5173");
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function registerMediaProtocol() {
  protocol.handle("cutda", async (request) => {
    try {
      const url = new URL(request.url);
      const filePath = url.searchParams.get("p");
      if (!filePath || !path.isAbsolute(filePath) || !fs.existsSync(filePath)) {
        return new Response("missing", { status: 404 });
      }
      return net.fetch(pathToFileURL(filePath).href, {
        headers: request.headers,
        bypassCustomProtocolHandlers: true,
      });
    } catch (err) {
      return new Response(String(err), { status: 500 });
    }
  });
}

app.whenReady().then(() => {
  registerMediaProtocol();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

const mediaFilters = [
  {
    name: "媒体",
    extensions: [
      "mp4", "mov", "mkv", "webm", "m4v", "avi",
      "mp3", "wav", "aac", "m4a", "flac",
      "png", "jpg", "jpeg", "webp", "gif",
    ],
  },
];

ipcMain.handle("dialog:openMedia", async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    title: "导入素材",
    properties: ["openFile", "multiSelections"],
    filters: mediaFilters,
  });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle("dialog:openFolder", async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    title: "导入文件夹",
    properties: ["openDirectory"],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle("dialog:openProject", async () => {
  if (process.env.CUTDA_AUTO_OPEN) return process.env.CUTDA_AUTO_OPEN;
  const r = await dialog.showOpenDialog(mainWindow, {
    title: "打开工程",
    properties: ["openFile"],
    filters: [{ name: "cutda 工程", extensions: ["cutda", "json"] }],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle("dialog:saveProject", async (_e, defaultName) => {
  if (process.env.CUTDA_AUTO_SAVE) return process.env.CUTDA_AUTO_SAVE;
  const r = await dialog.showSaveDialog(mainWindow, {
    title: "保存工程",
    defaultPath: defaultName || "untitled.cutda",
    filters: [{ name: "cutda 工程", extensions: ["cutda"] }],
  });
  return r.canceled ? null : r.filePath;
});

ipcMain.handle("dialog:exportPath", async (_e, defaultName) => {
  if (process.env.CUTDA_AUTO_EXPORT) return process.env.CUTDA_AUTO_EXPORT;
  const r = await dialog.showSaveDialog(mainWindow, {
    title: "导出视频",
    defaultPath: defaultName || "export.mp4",
    filters: [{ name: "MP4", extensions: ["mp4"] }],
  });
  return r.canceled ? null : r.filePath;
});

ipcMain.handle("dialog:exportMarkdown", async (_e, defaultName) => {
  if (process.env.CUTDA_AUTO_MD) return process.env.CUTDA_AUTO_MD;
  const r = await dialog.showSaveDialog(mainWindow, {
    title: "导出审片清单",
    defaultPath: defaultName || "审片意见.md",
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
  return r.canceled ? null : r.filePath;
});

ipcMain.handle("media:probe", async (_e, filePath) => ffmpeg.probe(filePath));

ipcMain.handle("media:url", async (_e, filePath) => {
  if (!filePath) return "";
  return "cutda://media/?p=" + encodeURIComponent(filePath);
});

ipcMain.handle("media:prepare", async (_e, { filePath, cacheDir, id }) => {
  fs.mkdirSync(cacheDir, { recursive: true });
  const info = await ffmpeg.probe(filePath);
  const thumb = path.join(cacheDir, `${id}-thumb.jpg`);
  const wave = path.join(cacheDir, `${id}-wave.png`);
  const proxy = path.join(cacheDir, `${id}-proxy.mp4`);
  const result = { ...info, thumbPath: null, waveformPath: null, proxyPath: null };
  if (info.hasVideo) {
    try {
      await ffmpeg.makeThumbnail(filePath, thumb, Math.min(0.4, Math.max(0, info.duration / 3)));
      result.thumbPath = thumb;
    } catch (err) {
      console.warn("thumbnail failed", err);
    }
    try {
      await ffmpeg.makeProxy(filePath, proxy);
      result.proxyPath = proxy;
    } catch (err) {
      console.warn("proxy failed", err);
    }
  }
  if (info.hasAudio) {
    try {
      await ffmpeg.makeWaveform(filePath, wave);
      result.waveformPath = wave;
    } catch (err) {
      console.warn("waveform failed", err);
    }
  }
  return result;
});

ipcMain.handle("media:captureFrame", async (_e, { filePath, atSec, outPath }) => {
  return ffmpeg.captureFrame(filePath, atSec, outPath);
});

ipcMain.handle("export:timeline", async (_event, payload) => {
  return ffmpeg.exportTimeline({
    ...payload,
    onProgress: (p) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("export:progress", p);
      }
    },
  });
});

ipcMain.handle("fs:write", async (_e, { filePath, contents }) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents, "utf8");
  return true;
});

ipcMain.handle("fs:writeBinary", async (_e, { filePath, base64 }) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
  return true;
});

ipcMain.handle("fs:read", async (_e, filePath) => fs.readFileSync(filePath, "utf8"));
ipcMain.handle("fs:exists", async (_e, filePath) => fs.existsSync(filePath));

ipcMain.handle("fs:ensureDir", async (_e, dirPath) => {
  fs.mkdirSync(dirPath, { recursive: true });
  return dirPath;
});

ipcMain.handle("fs:listMedia", async (_e, dirPath) => {
  const out = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith(".")) continue;
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      if (st.isDirectory()) walk(full);
      else if (MEDIA_EXT.has(path.extname(name).toLowerCase())) out.push(full);
    }
  };
  walk(dirPath);
  return out;
});

ipcMain.handle("path:join", async (_e, parts) => path.join(...parts));
ipcMain.handle("app:userData", async () => app.getPath("userData"));
ipcMain.handle("app:version", async () => app.getVersion());
ipcMain.handle("app:launchProject", async () => process.env.CUTDA_OPEN_PROJECT || null);
ipcMain.handle("shell:showItem", async (_e, filePath) => {
  shell.showItemInFolder(filePath);
  return true;
});

ipcMain.handle("asr:status", async () => transcribe.modelStatus(app.getPath("userData")));
ipcMain.handle("asr:ensure", async () => {
  const dir = await transcribe.ensureModels(app.getPath("userData"), (p) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("asr:progress", p);
  });
  return transcribe.modelStatus(app.getPath("userData")) && dir;
});
ipcMain.handle("asr:transcribe", async (_e, payload) => {
  return transcribe.transcribeFile({
    ...payload,
    userData: app.getPath("userData"),
    onProgress: (p) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("asr:progress", p);
    },
  });
});

ipcMain.handle("sample:create", async () => {
  const root = path.join(app.getPath("userData"), "sample-project");
  fs.mkdirSync(root, { recursive: true });
  const speech = path.join(root, "speech.wav");
  const talk = path.join(root, "口播-测试.mp4");
  const broll = path.join(root, "实拍-空镜.mp4");
  const music = path.join(root, "配乐.wav");

  const bundledSpeech = process.env.CUTDA_SAMPLE_SPEECH;
  if (bundledSpeech && fs.existsSync(bundledSpeech)) {
    fs.copyFileSync(bundledSpeech, speech);
  } else if (!fs.existsSync(speech)) {
    await ffmpeg.run(await ffmpeg.findFfmpeg(), [
      "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=6",
      "-ac", "1", "-ar", "16000", speech,
    ]);
  }

  if (!fs.existsSync(talk)) {
    await ffmpeg.makeSampleClip({
      outPath: talk,
      seconds: 6,
      label: "口播测试",
      audioPath: speech,
    });
  }
  if (!fs.existsSync(broll)) {
    await ffmpeg.makeSampleClip({
      outPath: broll,
      seconds: 4,
      label: "实拍空镜",
      hue: 660,
    });
  }
  if (!fs.existsSync(music)) {
    await ffmpeg.run(await ffmpeg.findFfmpeg(), [
      "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=8",
      "-ac", "2", "-ar", "48000", music,
    ]);
  }

  const cacheDir = path.join(root, "cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const items = [];
  for (const [filePath, category, id] of [
    [talk, "口播", "sample-talk"],
    [broll, "实拍", "sample-broll"],
    [music, "音乐", "sample-music"],
  ]) {
    const prepared = await prepareOne(filePath, cacheDir, id);
    items.push({ filePath, category, id, prepared });
  }
  return { root, cacheDir, items, speechPath: speech };
});

async function prepareOne(filePath, cacheDir, id) {
  const info = await ffmpeg.probe(filePath);
  const thumb = path.join(cacheDir, `${id}-thumb.jpg`);
  const wave = path.join(cacheDir, `${id}-wave.png`);
  const proxy = path.join(cacheDir, `${id}-proxy.mp4`);
  const result = { ...info, thumbPath: null, waveformPath: null, proxyPath: null };
  if (info.hasVideo) {
    await ffmpeg.makeThumbnail(filePath, thumb, 0.3);
    result.thumbPath = thumb;
    await ffmpeg.makeProxy(filePath, proxy);
    result.proxyPath = proxy;
  }
  if (info.hasAudio) {
    try {
      await ffmpeg.makeWaveform(filePath, wave);
      result.waveformPath = wave;
    } catch {
      /* audio-only waveform can fail on some builds; preview still works */
    }
  }
  return result;
}
