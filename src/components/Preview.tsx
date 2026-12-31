import { useEffect, useMemo, useRef, useState } from "react";
import { useProjectStore } from "../store/projectStore";
import { pathToFileUrl } from "../lib/defaults";
import { formatTimecode, frameOf } from "../lib/timecode";
import type { Clip, MediaItem, ReviewAnnotation } from "../vite-env";

type Props = {
  immersive?: boolean;
  enableAnnotate?: boolean;
  onAnnotate?: (ann: ReviewAnnotation, anchor?: { x: number; y: number }) => void;
};

function clipEnd(c: Clip) {
  return c.start + (c.outPoint - c.inPoint);
}

export function Preview({ immersive, enableAnnotate, onAnnotate }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioHostRef = useRef<HTMLDivElement>(null);
  const drawing = useRef<{ points: number[] } | null>(null);
  const [mediaError, setMediaError] = useState("");
  const [frameReady, setFrameReady] = useState(false);

  const project = useProjectStore((s) => s.project);
  const playhead = useProjectStore((s) => s.playback.playhead);
  const playing = useProjectStore((s) => s.playback.playing);
  const rate = useProjectStore((s) => s.playback.rate);
  const loop = useProjectStore((s) => s.playback.loop);
  const inPoint = useProjectStore((s) => s.playback.inPoint);
  const outPoint = useProjectStore((s) => s.playback.outPoint);
  const setPlaying = useProjectStore((s) => s.setPlaying);
  const getClipAtPlayhead = useProjectStore((s) => s.getClipAtPlayhead);
  const activeSubtitle = useProjectStore((s) => s.activeSubtitle);
  const showSubtitles = useProjectStore((s) => s.ui.showSubtitles);
  const drawTool = useProjectStore((s) => s.ui.drawTool);
  const selectedNoteId = useProjectStore((s) => s.ui.selectedNoteId);
  const notes = project.notes;
  const stepFrame = useProjectStore((s) => s.stepFrame);
  const togglePlay = useProjectStore((s) => s.togglePlay);
  const setRate = useProjectStore((s) => s.setRate);
  const setPlayhead = useProjectStore((s) => s.setPlayhead);

  const clip = getClipAtPlayhead();
  const media = clip ? project.media.find((m) => m.id === clip.mediaId) : null;
  const playbackPath = media ? media.proxyPath || media.path : "";
  const src = useMemo(() => pathToFileUrl(playbackPath), [playbackPath]);
  const mediaTime = clip && media ? clip.inPoint + (playhead - clip.start) : 0;

  const audioClips = useMemo(() => {
    const audioTrackIds = new Set(project.tracks.filter((t) => t.type === "audio").map((t) => t.id));
    return project.clips.filter((c) => audioTrackIds.has(c.trackId) && playhead >= c.start && playhead < clipEnd(c));
  }, [project.clips, project.tracks, playhead]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    setMediaError("");
    setFrameReady(false);
    if (!src) {
      v.removeAttribute("src");
      v.load();
      return;
    }
    if (v.dataset.src !== src) {
      v.dataset.src = src;
      v.src = src;
      v.load();
    }
  }, [src]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !src) return;
    const target = Math.max(0, mediaTime);
    const drift = Math.abs((v.currentTime || 0) - target);
    if (!playing || drift > 0.12) {
      try {
        v.currentTime = target;
      } catch {
        /* ignore seek errors */
      }
    }
    v.muted = audioClips.length > 0;
    if (playing && rate > 0) {
      v.playbackRate = Math.min(4, Math.max(0.25, rate));
      v.play().catch((err) => {
        setPlaying(false);
        setMediaError(err?.message || "无法播放");
      });
    } else {
      v.pause();
    }
  }, [src, mediaTime, playing, rate, setPlaying, audioClips.length]);

  useEffect(() => {
    const host = audioHostRef.current;
    if (!host) return;
    const wanted = new Map(audioClips.map((c) => [c.id, c]));
    for (const el of Array.from(host.querySelectorAll("audio"))) {
      if (!wanted.has(el.dataset.clip || "")) el.remove();
    }
    for (const c of audioClips) {
      const item = project.media.find((m) => m.id === c.mediaId);
      if (!item) continue;
      let el = host.querySelector(`audio[data-clip="${c.id}"]`) as HTMLAudioElement | null;
      const url = pathToFileUrl(item.proxyPath || item.path);
      if (!el) {
        el = document.createElement("audio");
        el.dataset.clip = c.id;
        el.preload = "auto";
        host.appendChild(el);
      }
      if (el.dataset.src !== url) {
        el.dataset.src = url;
        el.src = url;
      }
      const target = Math.max(0, c.inPoint + (playhead - c.start));
      if (!playing || Math.abs((el.currentTime || 0) - target) > 0.15) {
        try { el.currentTime = target; } catch { /* ignore */ }
      }
      if (playing && rate > 0) {
        el.playbackRate = Math.min(4, Math.max(0.25, rate));
        el.play().catch(() => undefined);
      } else {
        el.pause();
      }
    }
  }, [audioClips, playing, rate, playhead, project.media]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const s = useProjectStore.getState();
      let next = s.playback.playhead + dt * s.playback.rate;
      const dur = s.timelineDuration();
      if (s.playback.loop && s.playback.inPoint != null && s.playback.outPoint != null) {
        if (next >= s.playback.outPoint || next < s.playback.inPoint) next = s.playback.inPoint;
      } else if (next >= dur) {
        next = dur;
        s.setPlaying(false);
      }
      if (next < 0) {
        next = 0;
        s.setPlaying(false);
      }
      s.setPlayhead(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, rect.width * devicePixelRatio);
    canvas.height = Math.max(1, rect.height * devicePixelRatio);
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    const visible = notes.filter((n) => {
      const end = n.endTime ?? n.time + 0.25;
      return playhead >= n.time - 0.05 && playhead <= end + 0.4;
    });
    const selected = notes.find((n) => n.id === selectedNoteId);
    const list = selected ? [selected, ...visible.filter((n) => n.id !== selected.id)] : visible;
    for (const n of list) {
      if (n.anchor) {
        ctx.fillStyle = "#fbbf24";
        ctx.beginPath();
        ctx.arc(n.anchor.x * rect.width, n.anchor.y * rect.height, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const a of n.annotations || []) {
        ctx.strokeStyle = a.color || "#f87171";
        ctx.fillStyle = a.color || "#f87171";
        ctx.lineWidth = 2;
        const pts = a.points;
        if (a.kind === "point" && pts.length >= 2) {
          ctx.beginPath();
          ctx.arc(pts[0] * rect.width, pts[1] * rect.height, 6, 0, Math.PI * 2);
          ctx.fill();
        } else if (a.kind === "rect" && pts.length >= 4) {
          ctx.strokeRect(
            pts[0] * rect.width,
            pts[1] * rect.height,
            (pts[2] - pts[0]) * rect.width,
            (pts[3] - pts[1]) * rect.height
          );
        } else if ((a.kind === "arrow" || a.kind === "freehand") && pts.length >= 4) {
          ctx.beginPath();
          ctx.moveTo(pts[0] * rect.width, pts[1] * rect.height);
          for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] * rect.width, pts[i + 1] * rect.height);
          ctx.stroke();
        }
      }
    }
  }, [notes, playhead, selectedNoteId, src, frameReady]);

  const subtitle = activeSubtitle();

  const toNorm = (e: React.PointerEvent) => {
    const canvas = canvasRef.current!;
    const r = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!enableAnnotate || !drawTool || !onAnnotate) return;
    setPlaying(false);
    const p = toNorm(e);
    if (drawTool === "point") {
      onAnnotate({ kind: "point", points: [p.x, p.y], color: "#fbbf24" }, p);
      return;
    }
    drawing.current = { points: [p.x, p.y] };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const p = toNorm(e);
    if (drawTool === "freehand") drawing.current.points.push(p.x, p.y);
    else drawing.current.points = [drawing.current.points[0], drawing.current.points[1], p.x, p.y];
  };
  const onPointerUp = () => {
    if (!drawing.current || !drawTool || !onAnnotate) return;
    const pts = drawing.current.points;
    drawing.current = null;
    if (pts.length < 4) return;
    onAnnotate({ kind: drawTool, points: pts, color: "#f87171" }, { x: pts[0], y: pts[1] });
  };

  const missing = Boolean(media && !playbackPath);

  return (
    <div className={immersive ? "screen-stage" : "preview-panel"} style={immersive ? { width: "100%", height: "100%" } : undefined}>
      <div className="preview-stage" style={immersive ? { width: "100%", height: "100%" } : undefined}>
        <div className="preview-frame" data-testid="preview-frame" style={immersive ? { width: "min(96vw, calc(90vh * 16 / 9))", maxHeight: "90vh" } : undefined}>
          <video
            ref={videoRef}
            playsInline
            preload="auto"
            data-testid="preview-video"
            onLoadedData={() => setFrameReady(true)}
            onError={() => setMediaError("画面加载失败，请确认素材文件还在，并已生成预览代理")}
          />
          <canvas
            ref={canvasRef}
            className="overlay"
            style={{ pointerEvents: enableAnnotate ? "auto" : "none", cursor: enableAnnotate ? "crosshair" : "default" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          />
          {showSubtitles && subtitle ? <div className="subtitle-burn">{subtitle}</div> : null}
          {!media ? (
            <div className="preview-empty">时间线上还没有画面。导入素材后双击，或拖到轨道上。</div>
          ) : null}
          {missing || mediaError ? (
            <div className="preview-empty">{mediaError || "素材路径为空，无法显示画面"}</div>
          ) : null}
          <div ref={audioHostRef} hidden />
        </div>
      </div>
      <div className={immersive ? "screen-controls" : "preview-controls"}>
        <button onClick={() => stepFrame(-1)} title="上一帧 ←">|&lt;</button>
        <button className="primary" onClick={() => togglePlay()}>{playing ? "暂停" : "播放"}</button>
        <button onClick={() => stepFrame(1)} title="下一帧 →">&gt;|</button>
        <button onClick={() => { setRate(-1); setPlaying(true); }} title="J 后退">J</button>
        <button onClick={() => { setPlaying(false); setRate(1); }} title="K 暂停">K</button>
        <button onClick={() => { setRate(rate <= 0 ? 1 : Math.min(8, rate * 2)); setPlaying(true); }} title="L 前进/加速">L</button>
        <button onClick={() => setPlayhead(0)} title="回到开头">开头</button>
        <select value={rate} onChange={(e) => setRate(Number(e.target.value))} title="倍速">
          {[-2, -1, 0.25, 0.5, 1, 1.5, 2, 4].map((r) => (
            <option key={r} value={r}>{r}x</option>
          ))}
        </select>
        <span className="spacer" />
        <span className="tc" data-testid="timecode">
          {formatTimecode(playhead, project.fps)} · f{frameOf(playhead, project.fps)}
          {inPoint != null ? ` · I ${formatTimecode(inPoint, project.fps)}` : ""}
          {outPoint != null ? ` · O ${formatTimecode(outPoint, project.fps)}` : ""}
          {loop ? " · 循环" : ""}
        </span>
      </div>
    </div>
  );
}

export function previewMediaOf(clip: Clip | null, media: MediaItem[]) {
  if (!clip) return null;
  return media.find((m) => m.id === clip.mediaId) || null;
}
