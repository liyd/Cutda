import type { ProjectData, Track } from "../vite-env";

export const CATEGORIES = ["口播", "实拍", "AI素材", "动效", "音乐", "音效"] as const;

export const DEFAULT_TRACKS: Track[] = [
  { id: "v-sub", name: "字幕", type: "subtitle", color: "#fbbf24" },
  { id: "v-fx", name: "动效", type: "video", color: "#c084fc" },
  { id: "v-broll", name: "B-roll / AI", type: "video", color: "#60a5fa" },
  { id: "v-main", name: "实拍 / 口播", type: "video", color: "#34d399" },
  { id: "a-vo", name: "人声", type: "audio", color: "#2dd4bf" },
  { id: "a-music", name: "配乐", type: "audio", color: "#fb7185" },
  { id: "a-sfx", name: "音效", type: "audio", color: "#a3a3a3" },
];

export function createEmptyProject(name = "未命名工程"): ProjectData {
  const now = new Date().toISOString();
  return {
    version: 1,
    name,
    createdAt: now,
    updatedAt: now,
    fps: 30,
    width: 1920,
    height: 1080,
    media: [],
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips: [],
    transcript: [],
    subtitles: [],
    notes: [],
  };
}

export function guessCategory(fileName: string): (typeof CATEGORIES)[number] {
  const n = fileName.toLowerCase();
  if (/\.(mp3|wav|aac|m4a|flac)$/.test(n)) {
    if (/sfx|音效|effect/.test(n)) return "音效";
    if (/bgm|music|配乐|曲/.test(n)) return "音乐";
    return "音乐";
  }
  if (/ai|生成|midjourney|runway|seedance/.test(n)) return "AI素材";
  if (/口播|vo|talking|selfie|自拍/.test(n)) return "口播";
  if (/fx|动效|motion|title/.test(n)) return "动效";
  return "实拍";
}

export function pathToFileUrl(p: string): string {
  if (!p) return "";
  if (p.startsWith("cutda:") || p.startsWith("file://") || p.startsWith("blob:") || p.startsWith("data:")) return p;
  return "cutda://media/?p=" + encodeURIComponent(p);
}

export const FILLER_RE = /^(嗯+|呃+|啊+|额+|唔+|那个|就是|然后|对吧|好吧)+[，。！？、]?$/u;
