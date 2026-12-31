import { CATEGORIES, pathToFileUrl } from "../lib/defaults";
import { formatClock } from "../lib/timecode";
import { useProjectStore } from "../store/projectStore";
import type { MediaCategory } from "../vite-env";

export function MediaLibrary() {
  const media = useProjectStore((s) => s.project.media);
  const filter = useProjectStore((s) => s.ui.mediaFilter);
  const query = useProjectStore((s) => s.ui.mediaQuery);
  const selected = useProjectStore((s) => s.ui.selectedMediaId);
  const setFilter = useProjectStore((s) => s.setMediaFilter);
  const setQuery = useProjectStore((s) => s.setMediaQuery);
  const setSelected = useProjectStore((s) => s.setSelectedMediaId);
  const setCategory = useProjectStore((s) => s.setMediaCategory);
  const addClip = useProjectStore((s) => s.addClipFromMedia);
  const transcript = useProjectStore((s) => s.project.transcript);

  const filtered = media.filter((m) => {
    if (filter !== "全部" && m.category !== filter) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    if (m.name.toLowerCase().includes(q)) return true;
    return transcript.some((t) => t.text.toLowerCase().includes(q));
  });

  return (
    <div className="panel">
      <div className="panel-header">
        <h3>素材库</h3>
        <span style={{ color: "var(--muted)", fontSize: 12 }}>{media.length}</span>
      </div>
      <div style={{ padding: "0 12px 8px" }}>
        <input
          type="search"
          placeholder="搜索文件名 / 文稿…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: "100%" }}
        />
      </div>
      <div className="chips">
        <span className={`chip ${filter === "全部" ? "active" : ""}`} onClick={() => setFilter("全部")}>全部</span>
        {CATEGORIES.map((c) => (
          <span key={c} className={`chip ${filter === c ? "active" : ""}`} onClick={() => setFilter(c as MediaCategory)}>{c}</span>
        ))}
      </div>
      <div className="media-list">
        {filtered.length === 0 ? (
          <div className="empty-hint">点顶部「导入」添加本地视频 / 音频。可按分类打标签。</div>
        ) : (
          filtered.map((m) => (
            <div
              key={m.id}
              className={`media-card ${selected === m.id ? "selected" : ""}`}
              onClick={() => setSelected(m.id)}
              onDoubleClick={() => addClip(m.id)}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/x-cutda-media", m.id);
                e.dataTransfer.effectAllowed = "copy";
              }}
            >
              {m.thumbPath ? (
                <img src={pathToFileUrl(m.thumbPath)} alt="" />
              ) : (
                <div className="ph">{m.hasVideo ? "视频" : "音频"}</div>
              )}
              <div className="meta">
                <div className="name" title={m.path}>{m.name}</div>
                <div className="sub">{formatClock(m.duration)} · {m.width ? `${m.width}×${m.height}` : "音频"}</div>
                <select
                  value={m.category}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setCategory(m.id, e.target.value as MediaCategory)}
                  style={{ marginTop: 4, width: "100%", fontSize: 11, padding: "2px 6px" }}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
