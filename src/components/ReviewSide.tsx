import { useState } from "react";
import { useProjectStore } from "../store/projectStore";
import { formatTimecode, frameOf } from "../lib/timecode";
import { pathToFileUrl } from "../lib/defaults";

async function composePreviewShot(): Promise<string | null> {
  const video = document.querySelector("[data-testid=preview-video]") as HTMLVideoElement | null;
  const overlay = document.querySelector("canvas.overlay") as HTMLCanvasElement | null;
  if (!video || video.videoWidth < 2) return null;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  if (overlay) ctx.drawImage(overlay, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL("image/png");
  return data.split(",")[1] || null;
}

export function ReviewSide() {
  const project = useProjectStore((s) => s.project);
  const notes = project.notes;
  const selectedNoteId = useProjectStore((s) => s.ui.selectedNoteId);
  const playhead = useProjectStore((s) => s.playback.playhead);
  const inPoint = useProjectStore((s) => s.playback.inPoint);
  const outPoint = useProjectStore((s) => s.playback.outPoint);
  const setSelectedNoteId = useProjectStore((s) => s.setSelectedNoteId);
  const setPlayhead = useProjectStore((s) => s.setPlayhead);
  const addNote = useProjectStore((s) => s.addNote);
  const updateNote = useProjectStore((s) => s.updateNote);
  const deleteNote = useProjectStore((s) => s.deleteNote);
  const setStatus = useProjectStore((s) => s.setStatus);
  const setInOut = useProjectStore((s) => s.setInOut);
  const drawTool = useProjectStore((s) => s.ui.drawTool);
  const setDrawTool = useProjectStore((s) => s.setDrawTool);
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "done">("all");

  const visible = notes.filter((n) => filter === "all" || n.status === filter);

  const submit = async () => {
    const text = draft.trim();
    if (!text) return;
    const time = inPoint != null ? inPoint : playhead;
    const endTime = inPoint != null && outPoint != null && outPoint > inPoint ? outPoint : undefined;
    let screenshotPath: string | undefined;
    try {
      if (window.cutda) {
        const dir = project.cacheDir || (await window.cutda.pathJoin(await window.cutda.getUserData(), "cache", project.name || "untitled"));
        await window.cutda.ensureDir(dir);
        const outPath = await window.cutda.pathJoin(dir, `note-${Date.now()}.png`);
        const composed = await composePreviewShot();
        if (composed) {
          await window.cutda.writeBinary(outPath, composed);
          screenshotPath = outPath;
        } else {
          const clip = useProjectStore.getState().getClipAtPlayhead();
          const media = clip && project.media.find((m) => m.id === clip.mediaId);
          if (media) {
            const mediaTime = clip ? clip.inPoint + (time - clip.start) : time;
            await window.cutda.captureFrame({ filePath: media.path, atSec: Math.max(0, mediaTime), outPath });
            screenshotPath = outPath;
          }
        }
      }
    } catch {
      /* screenshot optional */
    }
    addNote({ text, time, endTime, screenshotPath });
    setDraft("");
    setInOut("clear");
  };

  const exportMarkdown = async () => {
    const lines: string[] = [
      `# cutda 审片意见 — ${project.name}`,
      "",
      `导出时间：${new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}（Asia/Shanghai）`,
      `工程帧率：${project.fps} fps`,
      "",
      "## 意见列表",
      "",
    ];
    const sorted = [...notes].sort((a, b) => a.time - b.time);
    if (sorted.length === 0) lines.push("_暂无意见_");
    for (const n of sorted) {
      const range =
        n.endTime != null
          ? `${formatTimecode(n.time, project.fps)} – ${formatTimecode(n.endTime, project.fps)}`
          : formatTimecode(n.time, project.fps);
      lines.push(`### ${range}（帧 ${frameOf(n.time, project.fps)}）· ${n.status === "done" ? "已完成" : "待修改"}`);
      lines.push("");
      lines.push(n.text);
      lines.push("");
      if (n.screenshotPath) {
        lines.push(`![](${n.screenshotPath})`);
        lines.push("");
        lines.push(`- 截图路径：\`${n.screenshotPath}\``);
        lines.push("");
      }
      if (n.anchor) {
        lines.push(`- 画面落点：(${n.anchor.x.toFixed(3)}, ${n.anchor.y.toFixed(3)})`);
        lines.push("");
      }
    }
    const md = lines.join("\n");
    if (!window.cutda) {
      await navigator.clipboard.writeText(md);
      setStatus("已复制 Markdown 清单到剪贴板（浏览器预览模式）");
      return;
    }
    const base = project.projectPath?.replace(/\.cutda$/i, "") || project.name;
    let out = await window.cutda.selectMarkdownPath(`${base}-审片意见.md`);
    if (!out && project.cacheDir) {
      out = await window.cutda.pathJoin(project.cacheDir, `${project.name}-审片意见.md`);
    }
    if (!out) {
      setStatus("未选择导出路径");
      return;
    }
    if (!out.endsWith(".md")) out += ".md";
    await window.cutda.writeFile(out, md);
    setStatus(`已导出审片清单：${out}`);
    await window.cutda.showItemInFolder(out);
  };

  const jump = (dir: 1 | -1) => {
    if (notes.length === 0) return;
    const sorted = [...notes].sort((a, b) => a.time - b.time);
    let idx = sorted.findIndex((n) => n.id === selectedNoteId);
    if (idx < 0) idx = sorted.findIndex((n) => n.time >= playhead) - (dir < 0 ? 1 : 0);
    idx = Math.min(sorted.length - 1, Math.max(0, (idx < 0 ? 0 : idx) + dir));
    const n = sorted[idx];
    setSelectedNoteId(n.id);
    setPlayhead(n.time);
  };

  return (
    <div className="review-side">
      <div className="panel-header">
        <h3>修改清单</h3>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => jump(-1)}>上一条</button>
          <button onClick={() => jump(1)}>下一条</button>
        </div>
      </div>
      <div style={{ padding: 10, borderBottom: "1px solid var(--border)", display: "grid", gap: 8 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(["point", "rect", "arrow", "freehand"] as const).map((t) => (
            <button key={t} className={drawTool === t ? "active" : ""} onClick={() => setDrawTool(t)}>
              {{ point: "落点", rect: "画框", arrow: "箭头", freehand: "手绘" }[t]}
            </button>
          ))}
          <button onClick={() => setInOut("in")}>打入点 I</button>
          <button onClick={() => setInOut("out")}>打出点 O</button>
        </div>
        <textarea
          rows={3}
          placeholder="写修改意见…（Enter 提交，Shift+Enter 换行）"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <div style={{ display: "flex", gap: 8 }}>
          <button className="primary" onClick={() => void submit()}>添加意见</button>
          <button onClick={() => void exportMarkdown()}>导出 Markdown</button>
        </div>
        <div className="chips" style={{ padding: 0 }}>
          {([
            ["all", "全部"],
            ["pending", "待修改"],
            ["done", "已完成"],
          ] as const).map(([k, label]) => (
            <span key={k} className={`chip ${filter === k ? "active" : ""}`} onClick={() => setFilter(k)}>
              {label}
            </span>
          ))}
        </div>
      </div>
      <div className="note-list">
        {visible.length === 0 ? (
          <div className="empty-hint">暂停画面，在右侧写意见；可在画面上落点/画框。意见会显示在时间线上。</div>
        ) : (
          visible.map((n) => (
            <div
              key={n.id}
              className={`note-card ${selectedNoteId === n.id ? "selected" : ""}`}
              onClick={() => {
                setSelectedNoteId(n.id);
                setPlayhead(n.time);
              }}
            >
              <div className="row">
                <span>
                  {formatTimecode(n.time, project.fps)}
                  {n.endTime != null ? ` – ${formatTimecode(n.endTime, project.fps)}` : ""}
                </span>
                <span className={`badge ${n.status}`}>{n.status === "done" ? "已完成" : "待修改"}</span>
              </div>
              <div className="body">{n.text}</div>
              {n.screenshotPath ? <img src={pathToFileUrl(n.screenshotPath)} alt="" /> : null}
              <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    updateNote(n.id, { status: n.status === "done" ? "pending" : "done" });
                  }}
                >
                  {n.status === "done" ? "标为待改" : "标为完成"}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteNote(n.id);
                  }}
                >
                  删除
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
