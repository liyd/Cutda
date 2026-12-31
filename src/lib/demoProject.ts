import type { ProjectData } from "../vite-env";
import { DEFAULT_TRACKS } from "./defaults";

/** Browser-preview demo when no Electron media paths exist */
export function createDemoProject(): ProjectData {
  const now = new Date().toISOString();
  return {
    version: 1,
    name: "示例工程",
    createdAt: now,
    updatedAt: now,
    fps: 30,
    width: 1280,
    height: 720,
    media: [
      {
        id: "demo-m1",
        path: "",
        name: "口播-开场.mp4",
        category: "口播",
        duration: 8,
        width: 1280,
        height: 720,
        hasVideo: true,
        hasAudio: true,
        fps: 30,
      },
      {
        id: "demo-m2",
        path: "",
        name: "实拍-空镜.mp4",
        category: "实拍",
        duration: 5,
        width: 1280,
        height: 720,
        hasVideo: true,
        hasAudio: false,
        fps: 30,
      },
      {
        id: "demo-m3",
        path: "",
        name: "配乐.mp3",
        category: "音乐",
        duration: 20,
        width: 0,
        height: 0,
        hasVideo: false,
        hasAudio: true,
        fps: 30,
      },
    ],
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips: [
      { id: "c1", mediaId: "demo-m1", trackId: "v-main", start: 0, inPoint: 0, outPoint: 6, label: "口播-开场" },
      { id: "c1a", mediaId: "demo-m1", trackId: "a-vo", start: 0, inPoint: 0, outPoint: 6, label: "人声" },
      { id: "c2", mediaId: "demo-m2", trackId: "v-broll", start: 2, inPoint: 0, outPoint: 3, label: "空镜" },
      { id: "c3", mediaId: "demo-m3", trackId: "a-music", start: 0, inPoint: 0, outPoint: 12, label: "配乐" },
    ],
    transcript: [
      { id: "t1", text: "大家好，欢迎来到本期内容。", start: 0, end: 2.2 },
      { id: "t2", text: "今天我们聊聊剪辑、放映和审片怎么放在同一个窗口里。", start: 2.2, end: 5.5 },
      { id: "t3", text: "嗯，那个，接下来看一下示例。", start: 5.5, end: 7.5 },
    ],
    subtitles: [
      { id: "s1", text: "大家好，欢迎来到本期内容。", start: 0, end: 2.2 },
      { id: "s2", text: "今天我们聊聊剪辑、放映和审片。", start: 2.2, end: 5.5 },
    ],
    notes: [
      {
        id: "n1",
        time: 3.1,
        text: "口播节奏偏慢，建议删掉「嗯，那个」",
        status: "pending",
        createdAt: now,
        anchor: { x: 0.52, y: 0.4 },
      },
      {
        id: "n2",
        time: 5.0,
        endTime: 6.2,
        text: "空镜切入太硬，加 6 帧叠化",
        status: "pending",
        createdAt: now,
      },
    ],
  };
}
