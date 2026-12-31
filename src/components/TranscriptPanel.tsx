import { useMemo, useRef, useState, type ReactNode } from "react";
import { useProjectStore } from "../store/projectStore";
import { v4 as uuid } from "uuid";
import { formatClock } from "../lib/timecode";
import { FILLER_RE } from "../lib/defaults";

export function TranscriptPanel() {
  const transcript = useProjectStore((s) => s.project.transcript);
  const subtitles = useProjectStore((s) => s.project.subtitles);
  const playhead = useProjectStore((s) => s.playback.playhead);
  const setPlayhead = useProjectStore((s) => s.setPlayhead);
  const updateText = useProjectStore((s) => s.updateTranscriptText);
  const deleteRange = useProjectStore((s) => s.deleteTranscriptRange);
  const setTranscript = useProjectStore((s) => s.setTranscript);
  const setSubtitles = useProjectStore((s) => s.setSubtitlesFromTranscript);
  const updateSubtitle = useProjectStore((s) => s.updateSubtitle);
  const setStatus = useProjectStore((s) => s.setStatus);
  const media = useProjectStore((s) => s.project.media);
  const clips = useProjectStore((s) => s.project.clips);
  const selectedMediaId = useProjectStore((s) => s.ui.selectedMediaId);
  const cacheDir = useProjectStore((s) => s.project.cacheDir);
  const areaRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  const activeId = useMemo(() => {
    const hit = transcript.find((t) => playhead >= t.start && playhead < t.end);
    return hit?.id;
  }, [transcript, playhead]);

  const onDeleteSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !areaRef.current) {
      setStatus("请选中文稿中的句子再删除");
      return;
    }
    const ids: string[] = [];
    for (const seg of transcript) {
      const el = areaRef.current.querySelector(`[data-id="${seg.id}"]`);
      if (!el) continue;
      if (sel.containsNode(el, true)) ids.push(seg.id);
    }
    if (ids.length === 0) {
      setStatus("请选中文稿中的句子再删除");
      return;
    }
    deleteRange(ids);
    sel.removeAllRanges();
  };

  const addManualLine = () => {
    const text = prompt("输入一句文稿（可之后改时间）", "");
    if (text == null || !text.trim()) return;
    const start = playhead;
    const end = playhead + Math.max(1, text.length * 0.12);
    setTranscript([...transcript, { id: uuid(), text: text.trim(), start, end }]);
  };

  const markFillers = () => {
    const ids = transcript.filter((t) => FILLER_RE.test(t.text.trim())).map((t) => t.id);
    if (!ids.length) {
      setStatus("没有单独成句的语气词。可手动选中后再删。");
      return;
    }
    const root = areaRef.current;
    if (!root) return;
    const sel = window.getSelection();
    sel?.removeAllRanges();
    const range = document.createRange();
    const first = root.querySelector(`[data-id="${ids[0]}"]`);
    const last = root.querySelector(`[data-id="${ids[ids.length - 1]}"]`);
    if (first && last) {
      range.setStartBefore(first);
      range.setEndAfter(last);
      sel?.addRange(range);
      setStatus(`已选中 ${ids.length} 句语气词，确认后点「删选中」`);
    }
  };

  const runTranscribe = async () => {
    if (!window.cutda) {
      setStatus("本地转写需要桌面端");
      return;
    }
    const selected = media.find((m) => m.id === selectedMediaId) || media.find((m) => m.hasAudio);
    if (!selected) {
      setStatus("请先导入带声音的素材");
      return;
    }
    setBusy(true);
    setStatus("正在本地转写，首次可能需要下载模型…");
    const unsub = window.cutda.onAsrProgress((p) => {
      setStatus(`下载转写模型 ${p.file} ${(p.progress * 100).toFixed(0)}%`);
    });
    try {
      const dir = cacheDir || (await window.cutda.pathJoin(await window.cutda.getUserData(), "cache", "asr"));
      await window.cutda.ensureDir(dir);
      const clip = clips.find((c) => c.mediaId === selected.id && c.trackId === "v-main")
        || clips.find((c) => c.mediaId === selected.id);
      const offset = clip ? clip.start - clip.inPoint : 0;
      const result = await window.cutda.transcribe({ filePath: selected.path, cacheDir: dir, timeOffset: offset });
      const segments = result.segments.map((s) => ({ id: uuid(), text: s.text, start: s.start, end: s.end, clipId: clip?.id }));
      setTranscript(segments);
      setStatus(`转写完成：${segments.length} 句（${result.engine}）`);
    } catch (err) {
      setStatus(`转写失败：${(err as Error).message}。仍可手动编辑文稿。`);
    } finally {
      unsub();
      setBusy(false);
    }
  };

  const exportSrt = async () => {
    const cues = subtitles.length ? subtitles : transcript.map((t) => ({ ...t }));
    const body = cues
      .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
      .join("\n");
    if (!window.cutda) {
      await navigator.clipboard.writeText(body);
      setStatus("已复制 SRT");
      return;
    }
    const out = await window.cutda.selectMarkdownPath("字幕.srt");
    if (!out) return;
    const path = out.endsWith(".srt") ? out : out.replace(/\.md$/i, "") + ".srt";
    await window.cutda.writeFile(path, body);
    setStatus(`已导出字幕：${path}`);
  };

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column" }}>
      <div className="panel-header">
        <h3>文稿 / 字幕</h3>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button disabled={busy} onClick={() => void runTranscribe()}>本地转写</button>
          <button onClick={addManualLine}>加一句</button>
          <button onClick={markFillers}>选语气词</button>
          <button onClick={onDeleteSelection} title="选中文字后删除，时间线同步">删选中</button>
          <button onClick={setSubtitles}>生成字幕</button>
          <button onClick={() => void exportSrt()}>导出 SRT</button>
        </div>
      </div>
      <div className="transcript-empty" style={{ borderBottom: "1px solid var(--border)" }}>
        本地转写使用 SenseVoice，模型和识别都在本机完成，不需要账号。选中句子后点「删选中」，时间线会波纹闭合。转写失败时仍可手动改文稿。
      </div>
      <div className="transcript selectable" ref={areaRef}>
        {transcript.length === 0 ? (
          <div className="empty-hint">还没有文稿。点「本地转写」，或「加一句」手写。删字即删片。</div>
        ) : (
          transcript.map((seg) => (
            <span
              key={seg.id}
              data-id={seg.id}
              className={`seg ${activeId === seg.id ? "active" : ""} ${FILLER_RE.test(seg.text.trim()) ? "filler" : ""}`}
              contentEditable
              suppressContentEditableWarning
              onBlur={(e) => updateText(seg.id, e.currentTarget.textContent || "")}
              onClick={() => setPlayhead(seg.start)}
              title={`${formatClock(seg.start)} – ${formatClock(seg.end)}`}
            >
              {seg.text}
            </span>
          )).reduce<ReactNode[]>((acc, node, i) => {
            if (i > 0) acc.push(" ");
            acc.push(node);
            return acc;
          }, [])
        )}
      </div>
      {subtitles.length > 0 ? (
        <div style={{ borderTop: "1px solid var(--border)", padding: 10 }}>
          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>字幕（可改）</div>
          <div style={{ display: "grid", gap: 6, maxHeight: 160, overflow: "auto" }}>
            {subtitles.map((s) => (
              <div key={s.id} style={{ display: "grid", gridTemplateColumns: "70px 1fr", gap: 6, fontSize: 12 }}>
                <span style={{ fontFamily: "var(--mono)", color: "var(--muted)" }}>{formatClock(s.start)}</span>
                <input
                  value={s.text}
                  onChange={(e) => updateSubtitle(s.id, { text: e.target.value })}
                  onFocus={() => setPlayhead(s.start)}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function srtTime(sec: number) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const whole = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(whole)},${pad(ms, 3)}`;
}
