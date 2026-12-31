import { create } from "zustand";
import { v4 as uuid } from "uuid";
import type {
  AppMode,
  Clip,
  MediaCategory,
  MediaItem,
  ProjectData,
  ReviewAnnotation,
  ReviewNote,
  SubtitleCue,
  TranscriptSegment,
} from "../vite-env";
import { createEmptyProject, guessCategory } from "../lib/defaults";
import { HistoryStack } from "../lib/history";
import { snapToFrame } from "../lib/timecode";

type ClipSnapshot = {
  clips: Clip[];
  transcript: TranscriptSegment[];
  subtitles: SubtitleCue[];
};

const history = new HistoryStack<ClipSnapshot>();

function snapOf(p: ProjectData): ClipSnapshot {
  return {
    clips: structuredClone(p.clips),
    transcript: structuredClone(p.transcript),
    subtitles: structuredClone(p.subtitles),
  };
}

interface PlaybackState {
  playing: boolean;
  playhead: number;
  rate: number;
  inPoint: number | null;
  outPoint: number | null;
  loop: boolean;
}

interface UIState {
  mode: AppMode;
  selectedClipIds: string[];
  selectedMediaId: string | null;
  selectedNoteId: string | null;
  mediaFilter: MediaCategory | "全部";
  mediaQuery: string;
  exportProgress: number | null;
  statusMessage: string;
  drawTool: "point" | "rect" | "arrow" | "freehand" | null;
  showSubtitles: boolean;
}

interface Actions {
  newProject: (name?: string) => void;
  loadProject: (data: ProjectData) => void;
  setName: (name: string) => void;
  setMode: (mode: AppMode) => void;
  setPlayhead: (t: number) => void;
  setPlaying: (v: boolean) => void;
  setRate: (r: number) => void;
  togglePlay: () => void;
  stepFrame: (dir: 1 | -1) => void;
  setInOut: (which: "in" | "out" | "clear") => void;
  setLoop: (v: boolean) => void;
  setStatus: (msg: string) => void;
  setExportProgress: (p: number | null) => void;
  setMediaFilter: (f: MediaCategory | "全部") => void;
  setMediaQuery: (q: string) => void;
  setSelectedClipIds: (ids: string[]) => void;
  setSelectedMediaId: (id: string | null) => void;
  setSelectedNoteId: (id: string | null) => void;
  setDrawTool: (t: UIState["drawTool"]) => void;
  setShowSubtitles: (v: boolean) => void;
  setProjectPath: (p: string, cacheDir: string) => void;
  addMedia: (items: MediaItem[]) => void;
  setMediaCategory: (id: string, category: MediaCategory) => void;
  addClipFromMedia: (mediaId: string, trackId?: string, at?: number) => string | null;
  moveClip: (clipId: string, start: number, trackId?: string, recordHistory?: boolean) => void;
  trimClip: (clipId: string, edge: "in" | "out", value: number, recordHistory?: boolean) => void;
  beginGesture: () => void;
  splitClip: (clipId: string, atPlayhead?: number) => void;
  deleteSelectedClips: (ripple?: boolean) => void;
  deleteClipsByTimeRange: (start: number, end: number, ripple?: boolean, recordHistory?: boolean) => void;
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;
  setTranscript: (segments: TranscriptSegment[]) => void;
  updateTranscriptText: (id: string, text: string) => void;
  deleteTranscriptRange: (ids: string[]) => void;
  setSubtitlesFromTranscript: () => void;
  updateSubtitle: (id: string, patch: Partial<SubtitleCue>) => void;
  addNote: (partial: Partial<ReviewNote> & { text: string; time: number }) => string;
  updateNote: (id: string, patch: Partial<ReviewNote>) => void;
  deleteNote: (id: string) => void;
  addAnnotationToNote: (id: string, ann: ReviewAnnotation) => void;
  timelineDuration: () => number;
  activeSubtitle: () => string | null;
  getClipAtPlayhead: () => Clip | null;
  serialize: () => ProjectData;
}

type Store = {
  project: ProjectData;
  playback: PlaybackState;
  ui: UIState;
} & Actions;

const initialPlayback: PlaybackState = {
  playing: false,
  playhead: 0,
  rate: 1,
  inPoint: null,
  outPoint: null,
  loop: false,
};

const initialUI: UIState = {
  mode: "edit",
  selectedClipIds: [],
  selectedMediaId: null,
  selectedNoteId: null,
  mediaFilter: "全部",
  mediaQuery: "",
  exportProgress: null,
  statusMessage: "就绪",
  drawTool: "point",
  showSubtitles: true,
};

export const useProjectStore = create<Store>((set, get) => ({
  project: createEmptyProject(),
  playback: { ...initialPlayback },
  ui: { ...initialUI },

  newProject: (name) => {
    history.clear();
    set({
      project: createEmptyProject(name),
      playback: { ...initialPlayback },
      ui: { ...initialUI, statusMessage: "已新建工程" },
    });
  },

  loadProject: (data) => {
    history.clear();
    set({
      project: data,
      playback: { ...initialPlayback },
      ui: { ...initialUI, statusMessage: `已打开：${data.name}` },
    });
  },

  setName: (name) =>
    set((s) => ({ project: { ...s.project, name, updatedAt: new Date().toISOString() } })),

  setMode: (mode) => set((s) => ({ ui: { ...s.ui, mode } })),
  setPlayhead: (t) =>
    set((s) => ({
      playback: { ...s.playback, playhead: Math.max(0, snapToFrame(t, s.project.fps)) },
    })),
  setPlaying: (v) => set((s) => ({ playback: { ...s.playback, playing: v } })),
  setRate: (r) => set((s) => ({ playback: { ...s.playback, rate: r } })),
  togglePlay: () => set((s) => ({ playback: { ...s.playback, playing: !s.playback.playing } })),
  stepFrame: (dir) =>
    set((s) => ({
      playback: {
        ...s.playback,
        playing: false,
        playhead: Math.max(0, s.playback.playhead + dir / s.project.fps),
      },
    })),
  setInOut: (which) =>
    set((s) => {
      if (which === "clear") return { playback: { ...s.playback, inPoint: null, outPoint: null } };
      if (which === "in") return { playback: { ...s.playback, inPoint: s.playback.playhead } };
      return { playback: { ...s.playback, outPoint: s.playback.playhead } };
    }),
  setLoop: (v) => set((s) => ({ playback: { ...s.playback, loop: v } })),
  setStatus: (msg) => set((s) => ({ ui: { ...s.ui, statusMessage: msg } })),
  setExportProgress: (p) => set((s) => ({ ui: { ...s.ui, exportProgress: p } })),
  setMediaFilter: (f) => set((s) => ({ ui: { ...s.ui, mediaFilter: f } })),
  setMediaQuery: (q) => set((s) => ({ ui: { ...s.ui, mediaQuery: q } })),
  setSelectedClipIds: (ids) => set((s) => ({ ui: { ...s.ui, selectedClipIds: ids } })),
  setSelectedMediaId: (id) => set((s) => ({ ui: { ...s.ui, selectedMediaId: id } })),
  setSelectedNoteId: (id) => set((s) => ({ ui: { ...s.ui, selectedNoteId: id } })),
  setDrawTool: (t) => set((s) => ({ ui: { ...s.ui, drawTool: t } })),
  setShowSubtitles: (v) => set((s) => ({ ui: { ...s.ui, showSubtitles: v } })),

  setProjectPath: (projectPath, cacheDir) =>
    set((s) => ({ project: { ...s.project, projectPath, cacheDir } })),

  addMedia: (items) =>
    set((s) => ({
      project: {
        ...s.project,
        media: [...s.project.media, ...items],
        updatedAt: new Date().toISOString(),
      },
      ui: { ...s.ui, statusMessage: `已导入 ${items.length} 个素材` },
    })),

  setMediaCategory: (id, category) =>
    set((s) => ({
      project: {
        ...s.project,
        media: s.project.media.map((m) => (m.id === id ? { ...m, category } : m)),
      },
    })),

  pushHistory: () => {
    history.push(snapOf(get().project));
  },

  undo: () => {
    const cur = snapOf(get().project);
    const prev = history.undo(cur);
    if (!prev) return;
    set((s) => ({
      project: { ...s.project, ...prev, updatedAt: new Date().toISOString() },
      ui: { ...s.ui, statusMessage: "已撤销" },
    }));
  },

  redo: () => {
    const cur = snapOf(get().project);
    const next = history.redo(cur);
    if (!next) return;
    set((s) => ({
      project: { ...s.project, ...next, updatedAt: new Date().toISOString() },
      ui: { ...s.ui, statusMessage: "已重做" },
    }));
  },

  addClipFromMedia: (mediaId, trackId, at) => {
    const { project, playback } = get();
    const media = project.media.find((m) => m.id === mediaId);
    if (!media) return null;
    get().pushHistory();
    let track = trackId
      ? project.tracks.find((t) => t.id === trackId)
      : undefined;
    if (!track) {
      if (media.category === "音乐") track = project.tracks.find((t) => t.id === "a-music");
      else if (media.category === "音效") track = project.tracks.find((t) => t.id === "a-sfx");
      else if (media.category === "动效") track = project.tracks.find((t) => t.id === "v-fx");
      else if (media.category === "AI素材") track = project.tracks.find((t) => t.id === "v-broll");
      else if (media.hasVideo) track = project.tracks.find((t) => t.id === "v-main");
      else track = project.tracks.find((t) => t.id === "a-vo");
    }
    if (!track) return null;
    const start = at ?? playback.playhead;
    const linkId = media.hasVideo && media.hasAudio && track.id === "v-main" ? uuid() : undefined;
    const clip: Clip = {
      id: uuid(),
      mediaId,
      trackId: track.id,
      start,
      inPoint: 0,
      outPoint: media.duration || 1,
      label: media.name,
      linkId,
    };
    const clips = [...project.clips, clip];
    if (linkId) {
      const vo = project.tracks.find((t) => t.id === "a-vo");
      if (vo) {
        clips.push({
          id: uuid(),
          mediaId,
          trackId: vo.id,
          start,
          inPoint: 0,
          outPoint: media.duration || 1,
          label: media.name + " · 声",
          linkId,
        });
      }
    }
    set({
      project: { ...project, clips, updatedAt: new Date().toISOString() },
      ui: { ...get().ui, selectedClipIds: [clip.id], statusMessage: `已放入时间线：${media.name}` },
    });
    return clip.id;
  },

  beginGesture: () => {
    get().pushHistory();
  },

  moveClip: (clipId, start, trackId, recordHistory = true) => {
    if (recordHistory) get().pushHistory();
    set((s) => {
      const target = s.project.clips.find((c) => c.id === clipId);
      if (!target) return s;
      const nextStart = Math.max(0, start);
      const delta = nextStart - target.start;
      return {
        project: {
          ...s.project,
          clips: s.project.clips.map((c) => {
            if (c.id === clipId) return { ...c, start: nextStart, trackId: trackId || c.trackId };
            if (target.linkId && c.linkId === target.linkId) return { ...c, start: Math.max(0, c.start + delta) };
            return c;
          }),
          updatedAt: new Date().toISOString(),
        },
      };
    });
  },

  trimClip: (clipId, edge, value, recordHistory = true) => {
    if (recordHistory) get().pushHistory();
    set((s) => {
      const target = s.project.clips.find((c) => c.id === clipId);
      if (!target) return s;
      const apply = (c: Clip): Clip => {
        if (edge === "in") {
          const newIn = Math.max(0, Math.min(value, c.outPoint - 1 / s.project.fps));
          const delta = newIn - c.inPoint;
          return { ...c, inPoint: newIn, start: Math.max(0, c.start + delta) };
        }
        const media = s.project.media.find((m) => m.id === c.mediaId);
        const maxOut = media?.duration || value;
        const newOut = Math.max(c.inPoint + 1 / s.project.fps, Math.min(value, maxOut));
        return { ...c, outPoint: newOut };
      };
      return {
        project: {
          ...s.project,
          clips: s.project.clips.map((c) => {
            if (c.id === clipId || (target.linkId && c.linkId === target.linkId)) return apply(c);
            return c;
          }),
          updatedAt: new Date().toISOString(),
        },
      };
    });
  },

  splitClip: (clipId, atPlayhead) => {
    const { project, playback } = get();
    const clip = project.clips.find((c) => c.id === clipId);
    if (!clip) return;
    const t = atPlayhead ?? playback.playhead;
    const local = clip.inPoint + (t - clip.start);
    if (local <= clip.inPoint + 0.04 || local >= clip.outPoint - 0.04) return;
    get().pushHistory();
    const ids = new Set(
      project.clips.filter((c) => c.id === clipId || (clip.linkId && c.linkId === clip.linkId)).map((c) => c.id)
    );
    const rightIds: string[] = [];
    const clips = project.clips.flatMap((c) => {
      if (!ids.has(c.id)) return [c];
      const localAt = c.inPoint + (t - c.start);
      if (localAt <= c.inPoint + 0.04 || localAt >= c.outPoint - 0.04) return [c];
      const right: Clip = { ...c, id: uuid(), start: t, inPoint: localAt, linkId: c.linkId ? uuid() : undefined };
      rightIds.push(right.id);
      return [{ ...c, outPoint: localAt }, right];
    });
    // Keep the new right-hand pieces linked to each other.
    const rightLink = rightIds.length > 1 ? uuid() : undefined;
    const linked = clips.map((c) => (rightIds.includes(c.id) && rightLink ? { ...c, linkId: rightLink } : c));
    set({
      project: {
        ...project,
        clips: linked,
        updatedAt: new Date().toISOString(),
      },
      ui: { ...get().ui, selectedClipIds: rightIds.length ? [rightIds[0]] : [clipId], statusMessage: "已分割片段" },
    });
  },

  deleteSelectedClips: (ripple = false) => {
    const { project, ui } = get();
    if (ui.selectedClipIds.length === 0) return;
    get().pushHistory();
    const removing = new Set(ui.selectedClipIds);
    for (const c of project.clips) {
      if (removing.has(c.id) && c.linkId) {
        for (const other of project.clips) if (other.linkId === c.linkId) removing.add(other.id);
      }
    }
    let clips = project.clips.filter((c) => !removing.has(c.id));
    if (ripple) {
      // Simple ripple: for each deleted clip, shift later clips on same track left
      const deleted = project.clips.filter((c) => removing.has(c.id));
      for (const d of deleted) {
        const dur = d.outPoint - d.inPoint;
        clips = clips.map((c) =>
          c.trackId === d.trackId && c.start >= d.start ? { ...c, start: Math.max(0, c.start - dur) } : c
        );
      }
    }
    set({
      project: { ...project, clips, updatedAt: new Date().toISOString() },
      ui: { ...ui, selectedClipIds: [], statusMessage: ripple ? "已波纹删除" : "已删除片段" },
    });
  },

  deleteClipsByTimeRange: (start, end, ripple = true, recordHistory = true) => {
    const { project } = get();
    if (recordHistory) get().pushHistory();
    const next: Clip[] = [];
    for (const c of project.clips) {
      const cEnd = c.start + (c.outPoint - c.inPoint);
      if (cEnd <= start || c.start >= end) {
        next.push(c);
        continue;
      }
      // overlap — split around [start,end]
      if (c.start < start) {
        const local = c.inPoint + (start - c.start);
        next.push({ ...c, outPoint: local });
      }
      if (cEnd > end) {
        const local = c.inPoint + (end - c.start);
        next.push({
          ...c,
          id: uuid(),
          start: ripple ? start : end,
          inPoint: local,
        });
      }
    }
    if (ripple) {
      const gap = end - start;
      const shifted = next.map((c) => (c.start >= end - 0.001 ? { ...c, start: Math.max(0, c.start - gap) } : c));
      const shiftTime = (t: number) => (t >= end - 0.001 ? Math.max(0, t - gap) : t);
      set({
        project: {
          ...project,
          clips: shifted,
          transcript: project.transcript.map((t) => ({ ...t, start: shiftTime(t.start), end: shiftTime(t.end) })),
          subtitles: project.subtitles.map((t) => ({ ...t, start: shiftTime(t.start), end: shiftTime(t.end) })),
          notes: project.notes.map((n) => ({
            ...n,
            time: shiftTime(n.time),
            endTime: n.endTime != null ? shiftTime(n.endTime) : undefined,
          })),
          updatedAt: new Date().toISOString(),
        },
        ui: { ...get().ui, statusMessage: "已按文稿删除并闭合空隙" },
      });
      return;
    }
    set({
      project: { ...project, clips: next, updatedAt: new Date().toISOString() },
      ui: { ...get().ui, statusMessage: "已按文稿删除" },
    });
  },

  setTranscript: (segments) =>
    set((s) => ({
      project: { ...s.project, transcript: segments, updatedAt: new Date().toISOString() },
    })),

  updateTranscriptText: (id, text) =>
    set((s) => ({
      project: {
        ...s.project,
        transcript: s.project.transcript.map((t) => (t.id === id ? { ...t, text } : t)),
      },
    })),

  deleteTranscriptRange: (ids) => {
    const { project } = get();
    if (ids.length === 0) return;
    const setIds = new Set(ids);
    const doomed = project.transcript.filter((t) => setIds.has(t.id));
    if (doomed.length === 0) return;
    const start = Math.min(...doomed.map((t) => t.start));
    const end = Math.max(...doomed.map((t) => t.end));
    get().pushHistory();
    const transcript = project.transcript.filter((t) => !setIds.has(t.id));
    const subtitles = project.subtitles.filter((s) => !(s.end > start && s.start < end));
    set({
      project: { ...project, transcript, subtitles, updatedAt: new Date().toISOString() },
    });
    get().deleteClipsByTimeRange(start, end, true, false);
  },

  setSubtitlesFromTranscript: () => {
    const { project } = get();
    const subtitles: SubtitleCue[] = project.transcript
      .filter((t) => t.text.trim())
      .map((t) => ({ id: uuid(), text: t.text, start: t.start, end: t.end }));
    set({
      project: { ...project, subtitles, updatedAt: new Date().toISOString() },
      ui: { ...get().ui, statusMessage: `已从文稿生成 ${subtitles.length} 条字幕` },
    });
  },

  updateSubtitle: (id, patch) =>
    set((s) => ({
      project: {
        ...s.project,
        subtitles: s.project.subtitles.map((x) => (x.id === id ? { ...x, ...patch } : x)),
      },
    })),

  addNote: (partial) => {
    const id = uuid();
    const note: ReviewNote = {
      id,
      time: partial.time,
      endTime: partial.endTime,
      text: partial.text,
      status: partial.status || "pending",
      screenshotPath: partial.screenshotPath,
      anchor: partial.anchor,
      annotations: partial.annotations || [],
      createdAt: new Date().toISOString(),
    };
    set((s) => ({
      project: {
        ...s.project,
        notes: [...s.project.notes, note].sort((a, b) => a.time - b.time),
        updatedAt: new Date().toISOString(),
      },
      ui: { ...s.ui, selectedNoteId: id, statusMessage: "已添加审片意见" },
    }));
    return id;
  },

  updateNote: (id, patch) =>
    set((s) => ({
      project: {
        ...s.project,
        notes: s.project.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
      },
    })),

  deleteNote: (id) =>
    set((s) => ({
      project: { ...s.project, notes: s.project.notes.filter((n) => n.id !== id) },
      ui: {
        ...s.ui,
        selectedNoteId: s.ui.selectedNoteId === id ? null : s.ui.selectedNoteId,
      },
    })),

  addAnnotationToNote: (id, ann) =>
    set((s) => ({
      project: {
        ...s.project,
        notes: s.project.notes.map((n) =>
          n.id === id ? { ...n, annotations: [...(n.annotations || []), ann] } : n
        ),
      },
    })),

  timelineDuration: () => {
    const { clips } = get().project;
    if (clips.length === 0) return 10;
    return Math.max(
      10,
      ...clips.map((c) => c.start + (c.outPoint - c.inPoint))
    );
  },

  activeSubtitle: () => {
    const { project, playback, ui } = get();
    if (!ui.showSubtitles) return null;
    const t = playback.playhead;
    const cue = project.subtitles.find((s) => t >= s.start && t < s.end);
    return cue?.text ?? null;
  },

  getClipAtPlayhead: () => {
    const { project, playback } = get();
    const t = playback.playhead;
    const videoTracks = project.tracks.filter((tr) => tr.type === "video").map((tr) => tr.id);
    // Prefer topmost (earlier in track list among video that is not subtitle)
    const candidates = project.clips
      .filter((c) => {
        if (!videoTracks.includes(c.trackId) || c.trackId === "v-sub") return false;
        const end = c.start + (c.outPoint - c.inPoint);
        return t >= c.start && t < end;
      })
      .sort((a, b) => {
        const ai = project.tracks.findIndex((tr) => tr.id === a.trackId);
        const bi = project.tracks.findIndex((tr) => tr.id === b.trackId);
        return ai - bi;
      });
    return candidates[0] || null;
  },

  serialize: () => {
    const p = get().project;
    return { ...p, updatedAt: new Date().toISOString() };
  },
}));

export function mediaFromPath(
  filePath: string,
  info: {
    duration: number;
    width: number;
    height: number;
    hasVideo: boolean;
    hasAudio: boolean;
    fps: number;
    thumbPath?: string | null;
    waveformPath?: string | null;
    proxyPath?: string | null;
  }
): MediaItem {
  const name = filePath.split(/[/\\]/).pop() || filePath;
  return {
    id: uuid(),
    path: filePath,
    name,
    category: guessCategory(name),
    duration: info.duration,
    width: info.width,
    height: info.height,
    hasVideo: info.hasVideo,
    hasAudio: info.hasAudio,
    fps: info.fps || 30,
    thumbPath: info.thumbPath,
    waveformPath: info.waveformPath,
    proxyPath: info.proxyPath,
  };
}
