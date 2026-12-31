import { useMemo, useRef, useState } from "react";
import { useProjectStore } from "../store/projectStore";
import { formatTimecode } from "../lib/timecode";
import { pathToFileUrl } from "../lib/defaults";

const PX_PER_SEC = 64;

export function Timeline() {
  const project = useProjectStore((s) => s.project);
  const playhead = useProjectStore((s) => s.playback.playhead);
  const selected = useProjectStore((s) => s.ui.selectedClipIds);
  const setPlayhead = useProjectStore((s) => s.setPlayhead);
  const setSelected = useProjectStore((s) => s.setSelectedClipIds);
  const moveClip = useProjectStore((s) => s.moveClip);
  const trimClip = useProjectStore((s) => s.trimClip);
  const beginGesture = useProjectStore((s) => s.beginGesture);
  const splitClip = useProjectStore((s) => s.splitClip);
  const deleteSelected = useProjectStore((s) => s.deleteSelectedClips);
  const addClipFromMedia = useProjectStore((s) => s.addClipFromMedia);
  const setSelectedNoteId = useProjectStore((s) => s.setSelectedNoteId);
  const setMode = useProjectStore((s) => s.setMode);
  const duration = useProjectStore((s) => s.timelineDuration());
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(PX_PER_SEC);

  const width = Math.max(800, duration * scale + 200);

  const ticks = useMemo(() => {
    const step = scale >= 48 ? 1 : scale >= 24 ? 2 : 5;
    const out: number[] = [];
    for (let t = 0; t <= duration + step; t += step) out.push(t);
    return out;
  }, [duration, scale]);

  const onBackgroundClick = (e: React.MouseEvent) => {
    const el = wrapRef.current;
    if (!el) return;
    const x = e.clientX - el.getBoundingClientRect().left + el.scrollLeft;
    setPlayhead(Math.max(0, x / scale));
    setSelected([]);
  };

  const dragState = useRef<
    | { kind: "move"; id: string; originX: number; originStart: number }
    | { kind: "trim"; id: string; edge: "in" | "out"; originX: number; originIn: number; originOut: number; originStart: number }
    | null
  >(null);

  return (
    <div className="timeline-panel">
      <div className="tl-toolbar">
        <button onClick={() => selected[0] && splitClip(selected[0])} title="S 分割">分割</button>
        <button onClick={() => deleteSelected(false)} title="Delete">删除</button>
        <button onClick={() => deleteSelected(true)} title="Shift+Delete 波纹删除">波纹删</button>
        <button onClick={() => setScale((s) => Math.max(16, s - 12))}>缩小</button>
        <button onClick={() => setScale((s) => Math.min(160, s + 12))}>放大</button>
        <span style={{ color: "var(--muted)", fontSize: 12 }}>
          拖片段移动 · 拖两端修剪 · 黄标是审片意见
        </span>
      </div>
      <div className="tl-body">
        <div className="tl-labels">
          <div className="tl-label" style={{ height: 24 }} />
          {project.tracks.map((t) => (
            <div key={t.id} className="tl-label">
              <span className="dot" style={{ background: t.color }} />
              {t.name}
            </div>
          ))}
        </div>
        <div
          className="tl-canvas-wrap"
          ref={wrapRef}
          onClick={onBackgroundClick}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const mediaId = e.dataTransfer.getData("application/x-cutda-media");
            if (!mediaId) return;
            const el = wrapRef.current!;
            const x = e.clientX - el.getBoundingClientRect().left + el.scrollLeft;
            const at = Math.max(0, x / scale);
            const y = e.clientY - el.getBoundingClientRect().top + el.scrollTop - 24;
            const idx = Math.floor(y / 36);
            const track = project.tracks[idx];
            addClipFromMedia(mediaId, track?.type === "subtitle" ? undefined : track?.id, at);
          }}
        >
          <div style={{ width, position: "relative" }}>
            <div className="tl-ruler" onClick={(e) => e.stopPropagation()}>
              <div
                style={{ position: "relative", height: 24, width }}
                onClick={(e) => {
                  const el = e.currentTarget;
                  const x = e.clientX - el.getBoundingClientRect().left;
                  setPlayhead(Math.max(0, x / scale));
                }}
              >
                {ticks.map((t) => (
                  <span key={t} style={{ position: "absolute", left: t * scale + 4, top: 4 }}>
                    {formatTimecode(t, project.fps).slice(3, 8)}
                  </span>
                ))}
                {project.notes.map((n) => (
                  <span
                    key={n.id}
                    className="tl-note-mark"
                    style={{ left: n.time * scale - 5 }}
                    title={n.text}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPlayhead(n.time);
                      setSelectedNoteId(n.id);
                      setMode("review");
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="tl-tracks" style={{ width }}>
              {project.tracks.map((track) => (
                <div key={track.id} className="tl-track" style={{ width }}>
                  {track.type === "subtitle"
                    ? project.subtitles.map((cue) => (
                        <div
                          key={cue.id}
                          className="tl-clip subtitle"
                          style={{ left: cue.start * scale, width: Math.max(4, (cue.end - cue.start) * scale), background: track.color + "cc" }}
                          title={cue.text}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPlayhead(cue.start);
                          }}
                        >
                          {cue.text}
                        </div>
                      ))
                    : project.clips
                        .filter((c) => c.trackId === track.id)
                        .map((c) => {
                          const w = Math.max(8, (c.outPoint - c.inPoint) * scale);
                          const left = c.start * scale;
                          const media = project.media.find((m) => m.id === c.mediaId);
                          return (
                            <div
                              key={c.id}
                              className={`tl-clip ${selected.includes(c.id) ? "selected" : ""}`}
                              style={{ left, width: w, background: track.color + "cc" }}
                              title={c.label || c.id}
                              data-clip-id={c.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected(e.shiftKey ? [...new Set([...selected, c.id])] : [c.id]);
                              }}
                              onPointerDown={(e) => {
                                if ((e.target as HTMLElement).dataset.trim) return;
                                e.stopPropagation();
                                beginGesture();
                                dragState.current = { kind: "move", id: c.id, originX: e.clientX, originStart: c.start };
                                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                              }}
                              onPointerMove={(e) => {
                                const drag = dragState.current;
                                if (!drag || drag.id !== c.id) return;
                                const dx = (e.clientX - drag.originX) / scale;
                                if (drag.kind === "move") {
                                  moveClip(c.id, Math.max(0, drag.originStart + dx), undefined, false);
                                } else if (drag.edge === "in") {
                                  trimClip(c.id, "in", Math.max(0, drag.originIn + dx), false);
                                } else {
                                  trimClip(c.id, "out", Math.max(drag.originIn + 1 / project.fps, drag.originOut + dx), false);
                                }
                              }}
                              onPointerUp={() => {
                                dragState.current = null;
                              }}
                            >
                              {media?.waveformPath && track.type === "audio" ? (
                                <img className="tl-wave" src={pathToFileUrl(media.waveformPath)} alt="" />
                              ) : null}
                              <span className="tl-handle left" data-trim="in" onPointerDown={(e) => {
                                e.stopPropagation();
                                beginGesture();
                                dragState.current = { kind: "trim", id: c.id, edge: "in", originX: e.clientX, originIn: c.inPoint, originOut: c.outPoint, originStart: c.start };
                                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                              }} />
                              <span className="tl-label-text">{c.label || "片段"}</span>
                              <span className="tl-handle right" data-trim="out" onPointerDown={(e) => {
                                e.stopPropagation();
                                beginGesture();
                                dragState.current = { kind: "trim", id: c.id, edge: "out", originX: e.clientX, originIn: c.inPoint, originOut: c.outPoint, originStart: c.start };
                                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                              }} />
                            </div>
                          );
                        })}
                </div>
              ))}
              <div className="tl-playhead" style={{ left: playhead * scale }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
