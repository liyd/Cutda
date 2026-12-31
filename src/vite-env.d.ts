/// <reference types="vite/client" />

export type MediaCategory = "口播" | "实拍" | "AI素材" | "动效" | "音乐" | "音效";

export interface MediaItem {
  id: string;
  path: string;
  name: string;
  category: MediaCategory;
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

export interface Track {
  id: string;
  name: string;
  type: "video" | "audio" | "subtitle";
  color: string;
}

export interface Clip {
  id: string;
  mediaId: string;
  trackId: string;
  start: number;
  inPoint: number;
  outPoint: number;
  label?: string;
  /** 同一素材拆到画面轨和人声轨时共用，移动/分割/删除一起走 */
  linkId?: string;
}

export interface TranscriptSegment {
  id: string;
  text: string;
  start: number;
  end: number;
  clipId?: string;
}

export interface SubtitleCue {
  id: string;
  text: string;
  start: number;
  end: number;
}

export type NoteStatus = "pending" | "done";

export interface ReviewAnnotation {
  kind: "point" | "rect" | "arrow" | "freehand";
  points: number[]; // normalized 0-1 flat [x,y,...]
  color: string;
}

export interface ReviewNote {
  id: string;
  time: number;
  endTime?: number;
  text: string;
  status: NoteStatus;
  screenshotPath?: string;
  anchor?: { x: number; y: number };
  annotations?: ReviewAnnotation[];
  createdAt: string;
}

export interface ProjectData {
  version: 1;
  name: string;
  createdAt: string;
  updatedAt: string;
  fps: number;
  width: number;
  height: number;
  media: MediaItem[];
  tracks: Track[];
  clips: Clip[];
  transcript: TranscriptSegment[];
  subtitles: SubtitleCue[];
  notes: ReviewNote[];
  projectPath?: string;
  cacheDir?: string;
}

export type AppMode = "edit" | "screen" | "review";

export interface CutdaAPI {
  selectMediaFiles: () => Promise<string[]>;
  selectProjectOpen: () => Promise<string | null>;
  selectProjectSave: (defaultName?: string) => Promise<string | null>;
  selectExportPath: (defaultName?: string) => Promise<string | null>;
  selectMarkdownPath: (defaultName?: string) => Promise<string | null>;
  selectFolder: () => Promise<string | null>;
  listMediaInFolder: (dirPath: string) => Promise<string[]>;
  probeMedia: (filePath: string) => Promise<{
    duration: number; width: number; height: number;
    hasVideo: boolean; hasAudio: boolean; fps: number; codec: string;
  }>;
  prepareMedia: (payload: { filePath: string; cacheDir: string; id: string }) => Promise<{
    duration: number; width: number; height: number;
    hasVideo: boolean; hasAudio: boolean; fps: number;
    thumbPath: string | null; waveformPath: string | null; proxyPath: string | null;
  }>;
  exportTimeline: (payload: unknown) => Promise<string>;
  captureFrame: (payload: { filePath: string; atSec: number; outPath: string }) => Promise<string>;
  writeFile: (filePath: string, contents: string) => Promise<boolean>;
  writeBinary: (filePath: string, base64: string) => Promise<boolean>;
  readFile: (filePath: string) => Promise<string>;
  exists: (filePath: string) => Promise<boolean>;
  ensureDir: (dirPath: string) => Promise<string>;
  pathJoin: (...parts: string[]) => Promise<string>;
  getUserData: () => Promise<string>;
  getVersion: () => Promise<string>;
  showItemInFolder: (filePath: string) => Promise<boolean>;
  mediaUrl: (filePath: string) => Promise<string>;
  createSampleProject: () => Promise<{
    root: string;
    cacheDir: string;
    speechPath: string;
    items: Array<{
      filePath: string;
      category: MediaCategory;
      id: string;
      prepared: {
        duration: number; width: number; height: number;
        hasVideo: boolean; hasAudio: boolean; fps: number;
        thumbPath: string | null; waveformPath: string | null; proxyPath: string | null;
      };
    }>;
  }>;
  transcribe: (payload: { filePath: string; cacheDir: string; timeOffset?: number }) => Promise<{
    text: string;
    engine: string;
    segments: Array<{ text: string; start: number; end: number }>;
  }>;
  asrStatus: () => Promise<{ ready: boolean; dir: string | null; engine: string; language: string }>;
  ensureAsrModels: () => Promise<string>;
  pathForFile: (file: File) => string;
  launchProject: () => Promise<string | null>;
  onExportProgress: (cb: (p: number) => void) => () => void;
  onAsrProgress: (cb: (p: { file: string; index: number; total: number; progress: number }) => void) => () => void;
  platform: string;
}

declare global {
  interface Window {
    cutda?: CutdaAPI;
  }
}

export {};
