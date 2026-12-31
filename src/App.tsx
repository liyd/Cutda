import { useCallback, useEffect, useState } from "react";
import { MediaLibrary } from "./components/MediaLibrary";
import { Preview } from "./components/Preview";
import { Timeline } from "./components/Timeline";
import { TranscriptPanel } from "./components/TranscriptPanel";
import { ReviewSide } from "./components/ReviewSide";
import { mediaFromPath, useProjectStore } from "./store/projectStore";
import { formatTimecode, frameOf } from "./lib/timecode";
import type { MediaCategory, MediaItem, ProjectData, ReviewAnnotation } from "./vite-env";

export default function App() {
  const project = useProjectStore((s) => s.project);
  const mode = useProjectStore((s) => s.ui.mode);
  const status = useProjectStore((s) => s.ui.statusMessage);
  const exportProgress = useProjectStore((s) => s.ui.exportProgress);
  const playhead = useProjectStore((s) => s.playback.playhead);
  const setMode = useProjectStore((s) => s.setMode);
  const setName = useProjectStore((s) => s.setName);
  const newProject = useProjectStore((s) => s.newProject);
  const loadProject = useProjectStore((s) => s.loadProject);
  const setProjectPath = useProjectStore((s) => s.setProjectPath);
  const addMedia = useProjectStore((s) => s.addMedia);
  const setStatus = useProjectStore((s) => s.setStatus);
  const setExportProgress = useProjectStore((s) => s.setExportProgress);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const togglePlay = useProjectStore((s) => s.togglePlay);
  const stepFrame = useProjectStore((s) => s.stepFrame);
  const setRate = useProjectStore((s) => s.setRate);
  const setPlaying = useProjectStore((s) => s.setPlaying);
  const setInOut = useProjectStore((s) => s.setInOut);
  const setLoop = useProjectStore((s) => s.setLoop);
  const deleteSelected = useProjectStore((s) => s.deleteSelectedClips);
  const splitClip = useProjectStore((s) => s.splitClip);
  const selectedClipIds = useProjectStore((s) => s.ui.selectedClipIds);
  const addNote = useProjectStore((s) => s.addNote);
  const addAnnotationToNote = useProjectStore((s) => s.addAnnotationToNote);
  const selectedNoteId = useProjectStore((s) => s.ui.selectedNoteId);
  const setShowSubtitles = useProjectStore((s) => s.setShowSubtitles);
  const showSubtitles = useProjectStore((s) => s.ui.showSubtitles);
  const addClipFromMedia = useProjectStore((s) => s.addClipFromMedia);
  const [busy, setBusy] = useState(false);
  const [burnSubs, setBurnSubs] = useState(true);

  const ensureCacheDir = useCallback(async () => {
    if (!window.cutda) return null;
    const userData = await window.cutda.getUserData();
    const cacheDir = project.cacheDir || (await window.cutda.pathJoin(userData, "cache", project.name || "untitled"));
    await window.cutda.ensureDir(cacheDir);
    if (!project.cacheDir) setProjectPath(project.projectPath || "", cacheDir);
    return cacheDir;
  }, [project.cacheDir, project.name, project.projectPath, setProjectPath]);

  const importPaths = useCallback(async (files: string[]) => {
    if (!window.cutda || !files.length) return;
    setBusy(true);
    setStatus(`正在导入 ${files.length} 个素材并生成预览…`);
    try {
      const cacheDir = await ensureCacheDir();
      if (!cacheDir) throw new Error("无法创建缓存目录");
      const items: MediaItem[] = [];
      for (const filePath of files) {
        const id = crypto.randomUUID();
        const prepared = await window.cutda.prepareMedia({ filePath, cacheDir, id });
        const item = mediaFromPath(filePath, prepared);
        item.id = id;
        items.push(item);
      }
      addMedia(items);
      const firstVideo = items.find((m) => m.hasVideo && m.width);
      if (firstVideo && useProjectStore.getState().project.media.length === items.length) {
        useProjectStore.setState((s) => ({
          project: {
            ...s.project,
            width: firstVideo.width || s.project.width,
            height: firstVideo.height || s.project.height,
            fps: Math.round(firstVideo.fps) || s.project.fps,
          },
        }));
      }
      if (items.length === 1) addClipFromMedia(items[0].id);
    } catch (err) {
      setStatus(`导入失败：${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }, [addClipFromMedia, addMedia, ensureCacheDir, setStatus]);

  const importMedia = useCallback(async () => {
    if (!window.cutda) {
      setStatus("导入需要桌面端");
      return;
    }
    const files = await window.cutda.selectMediaFiles();
    await importPaths(files);
  }, [importPaths, setStatus]);

  const importFolder = useCallback(async () => {
    if (!window.cutda) return;
    const dir = await window.cutda.selectFolder();
    if (!dir) return;
    const files = await window.cutda.listMediaInFolder(dir);
    if (!files.length) {
      setStatus("这个文件夹里没有可导入的媒体");
      return;
    }
    await importPaths(files);
  }, [importPaths, setStatus]);

  const openSample = useCallback(async () => {
    if (!window.cutda) {
      setStatus("示例工程需要桌面端");
      return;
    }
    setBusy(true);
    setStatus("正在生成示例素材…");
    try {
      const sample = await window.cutda.createSampleProject();
      newProject("示例工程");
      setProjectPath("", sample.cacheDir);
      const items: MediaItem[] = sample.items.map((entry) => {
        const item = mediaFromPath(entry.filePath, entry.prepared);
        item.id = entry.id;
        item.category = entry.category as MediaCategory;
        return item;
      });
      addMedia(items);
      const talk = items.find((m) => m.category === "口播");
      const broll = items.find((m) => m.category === "实拍");
      const music = items.find((m) => m.category === "音乐");
      if (talk) {
        useProjectStore.setState((s) => ({
          project: {
            ...s.project,
            width: talk.width || s.project.width,
            height: talk.height || s.project.height,
            fps: Math.round(talk.fps) || s.project.fps,
          },
        }));
        addClipFromMedia(talk.id, "v-main", 0);
      }
      if (broll) addClipFromMedia(broll.id, "v-broll", 2);
      if (music) addClipFromMedia(music.id, "a-music", 0);
      const state = useProjectStore.getState();
      state.setSubtitlesFromTranscript();
      setStatus("示例工程已打开，预览应显示测试画面");
    } catch (err) {
      setStatus(`示例工程失败：${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }, [addClipFromMedia, addMedia, newProject, setProjectPath, setStatus]);

  const saveProject = useCallback(async (saveAs = false) => {
    const data = useProjectStore.getState().serialize();
    if (!window.cutda) {
      localStorage.setItem("cutda-project", JSON.stringify(data));
      setStatus("已保存到浏览器本地");
      return;
    }
    let path = data.projectPath;
    if (!path || saveAs) {
      path = (await window.cutda.selectProjectSave(`${data.name}.cutda`)) || undefined;
      if (!path) return;
    }
    const cacheDir = data.cacheDir || (await window.cutda.pathJoin(await window.cutda.getUserData(), "cache", data.name));
    await window.cutda.ensureDir(cacheDir);
    const payload: ProjectData = { ...data, projectPath: path, cacheDir };
    await window.cutda.writeFile(path, JSON.stringify(payload, null, 2));
    loadProject(payload);
    setStatus(`已保存：${path}`);
  }, [loadProject, setStatus]);

  const openProjectPath = useCallback(async (path: string) => {
    if (!window.cutda) return;
    const raw = await window.cutda.readFile(path);
    const data = JSON.parse(raw) as ProjectData;
    data.projectPath = path;
    const missing: string[] = [];
    for (const m of data.media) {
      if (m.path && !(await window.cutda.exists(m.path))) missing.push(m.name);
    }
    loadProject(data);
    if (missing.length) setStatus(`已打开，但有素材找不到：${missing.join("、")}`);
  }, [loadProject, setStatus]);

  const openProject = useCallback(async () => {
    if (!window.cutda) {
      const raw = localStorage.getItem("cutda-project");
      if (!raw) {
        setStatus("没有可打开的本地预览工程");
        return;
      }
      loadProject(JSON.parse(raw) as ProjectData);
      return;
    }
    const path = await window.cutda.selectProjectOpen();
    if (!path) return;
    await openProjectPath(path);
  }, [loadProject, openProjectPath, setStatus]);

  const exportVideo = useCallback(async () => {
    if (!window.cutda) {
      setStatus("导出需要桌面端与本机 ffmpeg");
      return;
    }
    const state = useProjectStore.getState();
    const p = state.project;
    if (p.clips.length === 0) {
      setStatus("时间线为空，无法导出");
      return;
    }
    const forced = (window as unknown as { __CUTDA_EXPORT_PATH?: string }).__CUTDA_EXPORT_PATH;
    const outPath = forced || (await window.cutda.selectExportPath(`${p.name}.mp4`));
    if (!outPath) return;
    setBusy(true);
    setExportProgress(0);
    setStatus("正在导出 H.264 MP4…");
    const unsub = window.cutda.onExportProgress((n) => setExportProgress(n));
    try {
      const audioMedia = new Set(
        p.clips.filter((c) => p.tracks.find((t) => t.id === c.trackId)?.type === "audio").map((c) => c.mediaId)
      );
      const clips = p.clips.map((c) => {
        const media = p.media.find((m) => m.id === c.mediaId)!;
        const track = p.tracks.find((t) => t.id === c.trackId);
        const trackIndex = p.tracks.findIndex((t) => t.id === c.trackId);
        const trackType = track?.type === "audio" ? "audio" : "video";
        return {
          path: media.path,
          timelineStart: c.start,
          inPoint: c.inPoint,
          outPoint: c.outPoint,
          trackIndex,
          trackType,
          hasVideo: Boolean(media.hasVideo && trackType === "video"),
          hasAudio: Boolean(media.hasAudio && trackType === "audio"),
          includeVideoAudio: Boolean(media.hasAudio && trackType === "video" && !audioMedia.has(media.id)),
        };
      });
      await window.cutda.exportTimeline({
        clips,
        fps: p.fps,
        width: p.width,
        height: p.height,
        outPath,
        subtitles: p.subtitles,
        burnSubtitles: burnSubs,
      });
      setStatus(`导出完成：${outPath}`);
      if (!forced) await window.cutda.showItemInFolder(outPath);
    } catch (err) {
      setStatus(`导出失败：${(err as Error).message}`);
    } finally {
      unsub();
      setExportProgress(null);
      setBusy(false);
    }
  }, [burnSubs, setExportProgress, setStatus]);

  useEffect(() => {
    const boot = async () => {
      if (!window.cutda) return;
      const launch = await window.cutda.launchProject();
      if (launch) await openProjectPath(launch);
    };
    void boot();
  }, [openProjectPath]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const data = useProjectStore.getState().serialize();
      if (!window.cutda || !data.projectPath || data.media.length === 0) return;
      void window.cutda.writeFile(data.projectPath, JSON.stringify(data, null, 2));
    }, 20000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveProject(e.shiftKey);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void openProject();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i") {
        e.preventDefault();
        void importMedia();
        return;
      }
      if (typing) return;
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepFrame(1);
      } else if (e.key.toLowerCase() === "j") {
        setRate(-1);
        setPlaying(true);
      } else if (e.key.toLowerCase() === "k") {
        setPlaying(false);
        setRate(1);
      } else if (e.key.toLowerCase() === "l") {
        const r = useProjectStore.getState().playback.rate;
        setRate(r <= 0 ? 1 : Math.min(8, r * 2));
        setPlaying(true);
      } else if (e.key.toLowerCase() === "i") {
        setInOut("in");
      } else if (e.key.toLowerCase() === "o") {
        setInOut("out");
      } else if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) {
        if (selectedClipIds[0]) splitClip(selectedClipIds[0]);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        deleteSelected(e.shiftKey);
      } else if (e.key === "/") {
        setLoop(!useProjectStore.getState().playback.loop);
      } else if (e.key === "1") setMode("edit");
      else if (e.key === "2") setMode("screen");
      else if (e.key === "3") setMode("review");
      else if (e.key.toLowerCase() === "c" && mode === "review") {
        const el = document.querySelector(".review-side textarea") as HTMLTextAreaElement | null;
        el?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    deleteSelected, importMedia, mode, openProject, redo, saveProject,
    selectedClipIds, setInOut, setLoop, setMode, setPlaying, setRate,
    splitClip, stepFrame, togglePlay, undo,
  ]);

  const onAnnotate = (ann: ReviewAnnotation, anchor?: { x: number; y: number }) => {
    setPlaying(false);
    if (selectedNoteId) {
      addAnnotationToNote(selectedNoteId, ann);
      if (anchor) useProjectStore.getState().updateNote(selectedNoteId, { anchor });
      setStatus("已标注到当前意见");
      return;
    }
    const id = addNote({
      text: "画面标注",
      time: playhead,
      anchor,
      annotations: [ann],
    });
    setStatus(`已新建意见 ${id.slice(0, 8)}`);
  };

  const hasMedia = project.media.length > 0 || project.clips.length > 0;

  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!window.cutda) return;
        const files = Array.from(e.dataTransfer.files)
          .map((f) => window.cutda!.pathForFile(f))
          .filter(Boolean);
        if (files.length) void importPaths(files);
      }}
    >
      <header className="topbar">
        <div className="brand">
          <div className="logo" />
          <div>cutda <small>咔嗒</small></div>
        </div>
        <input className="project-name" value={project.name} onChange={(e) => setName(e.target.value)} title="工程名" />
        <div className="mode-switch">
          <button className={mode === "edit" ? "active" : ""} onClick={() => setMode("edit")}>剪辑</button>
          <button className={mode === "screen" ? "active" : ""} onClick={() => setMode("screen")}>放映</button>
          <button className={mode === "review" ? "active" : ""} onClick={() => setMode("review")}>审片</button>
        </div>
        <div className="top-actions">
          <button disabled={busy} onClick={() => newProject()}>新建</button>
          <button disabled={busy} onClick={() => void openProject()}>打开</button>
          <button disabled={busy} onClick={() => void saveProject(false)}>保存</button>
          <button disabled={busy} onClick={() => void importMedia()}>导入</button>
          <button disabled={busy} onClick={() => setShowSubtitles(!showSubtitles)}>{showSubtitles ? "字幕开" : "字幕关"}</button>
          <label className="burn" title="导出时把字幕烧进画面">
            <input type="checkbox" checked={burnSubs} onChange={(e) => setBurnSubs(e.target.checked)} />
            烧字幕
          </label>
          <button className="primary" disabled={busy} onClick={() => void exportVideo()} data-testid="export-btn">导出 MP4</button>
          <span className="tc">{formatTimecode(playhead, project.fps)} · f{frameOf(playhead, project.fps)}</span>
        </div>
      </header>

      <main style={{ minHeight: 0, height: "100%" }}>
        {!hasMedia && mode === "edit" ? (
          <div className="welcome">
            <div className="card">
              <h1>cutda · 咔嗒</h1>
              <p>
                一个窗口，三种模式：剪辑、放映、审片。导入本机素材后会生成可播放的预览代理。
                文稿删字即删片，审片意见落到时间线，并可导出带截图的修改清单。
              </p>
              <div className="actions">
                <button className="primary" onClick={() => void importMedia()}>导入本地素材</button>
                <button onClick={() => void importFolder()}>导入文件夹</button>
                <button onClick={() => void openProject()}>打开工程</button>
                <button onClick={() => void openSample()} data-testid="open-sample">打开示例工程</button>
              </div>
            </div>
          </div>
        ) : null}

        {mode === "edit" && hasMedia ? (
          <div className="edit-layout">
            <MediaLibrary />
            <Preview />
            <TranscriptPanel />
            <Timeline />
          </div>
        ) : null}

        {mode === "screen" ? (
          <div className="screen-mode">
            <Preview immersive />
          </div>
        ) : null}

        {mode === "review" ? (
          <div className="review-layout">
            <div style={{ minHeight: 0, display: "flex", flexDirection: "column" }}>
              <Preview enableAnnotate onAnnotate={onAnnotate} />
              <div style={{ height: 180, borderTop: "1px solid var(--border)" }}>
                <Timeline />
              </div>
            </div>
            <ReviewSide />
          </div>
        ) : null}
      </main>

      <footer className="status">
        <span className="grow">{status}{busy ? "…" : ""}</span>
        {exportProgress != null ? (
          <span className="progress" title={`${exportProgress}%`}>
            <i style={{ width: `${exportProgress}%` }} />
          </span>
        ) : null}
        <span>{project.width}×{project.height} · {project.fps}fps</span>
        <span>{window.cutda ? "桌面端" : "预览"}</span>
      </footer>
    </div>
  );
}

