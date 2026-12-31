const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("cutda", {
  selectMediaFiles: () => ipcRenderer.invoke("dialog:openMedia"),
  selectProjectOpen: () => ipcRenderer.invoke("dialog:openProject"),
  selectProjectSave: (defaultName) => ipcRenderer.invoke("dialog:saveProject", defaultName),
  selectExportPath: (defaultName) => ipcRenderer.invoke("dialog:exportPath", defaultName),
  selectMarkdownPath: (defaultName) => ipcRenderer.invoke("dialog:exportMarkdown", defaultName),
  selectFolder: () => ipcRenderer.invoke("dialog:openFolder"),
  listMediaInFolder: (dirPath) => ipcRenderer.invoke("fs:listMedia", dirPath),

  probeMedia: (filePath) => ipcRenderer.invoke("media:probe", filePath),
  prepareMedia: (payload) => ipcRenderer.invoke("media:prepare", payload),
  exportTimeline: (payload) => ipcRenderer.invoke("export:timeline", payload),
  captureFrame: (payload) => ipcRenderer.invoke("media:captureFrame", payload),
  writeFile: (filePath, contents) => ipcRenderer.invoke("fs:write", { filePath, contents }),
  writeBinary: (filePath, base64) => ipcRenderer.invoke("fs:writeBinary", { filePath, base64 }),
  readFile: (filePath) => ipcRenderer.invoke("fs:read", filePath),
  exists: (filePath) => ipcRenderer.invoke("fs:exists", filePath),
  ensureDir: (dirPath) => ipcRenderer.invoke("fs:ensureDir", dirPath),
  pathJoin: (...parts) => ipcRenderer.invoke("path:join", parts),
  getUserData: () => ipcRenderer.invoke("app:userData"),
  getVersion: () => ipcRenderer.invoke("app:version"),
  showItemInFolder: (filePath) => ipcRenderer.invoke("shell:showItem", filePath),
  mediaUrl: (filePath) => ipcRenderer.invoke("media:url", filePath),
  createSampleProject: () => ipcRenderer.invoke("sample:create"),
  transcribe: (payload) => ipcRenderer.invoke("asr:transcribe", payload),
  asrStatus: () => ipcRenderer.invoke("asr:status"),
  ensureAsrModels: () => ipcRenderer.invoke("asr:ensure"),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onExportProgress: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on("export:progress", listener);
    return () => ipcRenderer.removeListener("export:progress", listener);
  },
  onAsrProgress: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on("asr:progress", listener);
    return () => ipcRenderer.removeListener("asr:progress", listener);
  },
  launchProject: () => ipcRenderer.invoke("app:launchProject"),
  platform: process.platform,
});
