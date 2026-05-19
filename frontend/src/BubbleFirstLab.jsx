import { useCallback, useRef, useState } from "react";

const API = process.env.REACT_APP_API_BASE || "http://localhost:8000";

const statusColor = status => {
  if (status === "FILLED") return "#16a34a";
  if (status === "UNCERTAIN") return "#eab308";
  return "#f97316";
};

const fileToDataUrl = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

export default function BubbleFirstLab() {
  const imgRef = useRef(null);
  const dragStartRef = useRef(null);
  const [imageBase64, setImageBase64] = useState("");
  const [fileName, setFileName] = useState("");
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [display, setDisplay] = useState({ w: 0, h: 0 });
  const [bbox, setBbox] = useState(null);
  const [draftBox, setDraftBox] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [threshold, setThreshold] = useState(0.4);
  const [minRadius, setMinRadius] = useState(4);
  const [maxRadius, setMaxRadius] = useState(30);
  const [mode, setMode] = useState("raw");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const updateDisplay = useCallback(() => {
    const rect = imgRef.current?.getBoundingClientRect();
    if (rect) setDisplay({ w: rect.width, h: rect.height });
  }, []);

  const loadFile = async file => {
    if (!file) return;
    setError("");
    setResult(null);
    setBbox(null);
    setDraftBox(null);
    setFileName(file.name);
    try {
      if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch(`${API}/pdf-preview`, { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Không preview được PDF");
        setImageBase64(data.image);
      } else {
        setImageBase64(await fileToDataUrl(file));
      }
    } catch (err) {
      setError(err.message || "Không đọc được file");
    }
  };

  const onFile = e => {
    loadFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const imagePoint = e => {
    const rect = imgRef.current.getBoundingClientRect();
    const sx = natural.w / Math.max(1, rect.width);
    const sy = natural.h / Math.max(1, rect.height);
    return {
      x: Math.max(0, Math.min(natural.w, (e.clientX - rect.left) * sx)),
      y: Math.max(0, Math.min(natural.h, (e.clientY - rect.top) * sy)),
    };
  };

  const toDisplayBox = box => {
    if (!box || !natural.w || !natural.h) return null;
    const sx = display.w / natural.w;
    const sy = display.h / natural.h;
    return { left: box.x * sx, top: box.y * sy, width: box.w * sx, height: box.h * sy };
  };

  const beginDrag = e => {
    if (!imageBase64 || !natural.w) return;
    const point = imagePoint(e);
    dragStartRef.current = point;
    setDragging(true);
    setDraftBox({ x: point.x, y: point.y, w: 1, h: 1 });
  };

  const moveDrag = e => {
    if (!dragging || !dragStartRef.current) return;
    const point = imagePoint(e);
    const start = dragStartRef.current;
    const next = {
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    };
    setDraftBox(next);
  };

  const endDrag = () => {
    if (!dragging) return;
    setDragging(false);
    dragStartRef.current = null;
    if (draftBox && draftBox.w > 4 && draftBox.h > 4) {
      setBbox({
        x: Math.round(draftBox.x),
        y: Math.round(draftBox.y),
        w: Math.round(draftBox.w),
        h: Math.round(draftBox.h),
      });
    }
  };

  const detect = async () => {
    if (!imageBase64) { setError("Chưa upload ảnh/PDF"); return; }
    if (!bbox) { setError("Hãy kéo bbox quanh vùng bubble trước"); return; }
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API}/bubble-first/detect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_base64: imageBase64,
          bbox,
          mode,
          threshold,
          min_radius: Number(minRadius),
          max_radius: Number(maxRadius),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Detect lỗi");
      setResult(data);
    } catch (err) {
      setError(err.message || "Detect lỗi");
    } finally {
      setLoading(false);
    }
  };

  const activeBox = toDisplayBox(draftBox || bbox);
  const sx = natural.w ? display.w / natural.w : 1;
  const sy = natural.h ? display.h / natural.h : 1;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 360px", gap: 16 }}>
      <div>
        <div style={{ marginBottom: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ background: "#b71c1c", color: "#fff", borderRadius: 8, padding: "9px 14px", fontWeight: 700, cursor: "pointer" }}>
            Upload ảnh/PDF
            <input type="file" accept="image/*,.pdf,application/pdf" onChange={onFile} style={{ display: "none" }} />
          </label>
          <span style={{ fontSize: 13, color: "#555" }}>{fileName || "Chưa chọn file"}</span>
        </div>

        <div
          style={{ position: "relative", border: "1px solid #e2e8f0", borderRadius: 10, overflow: "auto", background: "#f8fafc", minHeight: 320 }}
          onMouseDown={beginDrag}
          onMouseMove={moveDrag}
          onMouseUp={endDrag}
          onMouseLeave={endDrag}
        >
          {imageBase64 ? (
            <>
              <img
                ref={imgRef}
                src={imageBase64}
                alt="Bubble first source"
                style={{ display: "block", width: "100%", height: "auto", userSelect: "none" }}
                draggable={false}
                onLoad={e => {
                  setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
                  setTimeout(updateDisplay, 0);
                }}
              />
              <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", overflow: "visible" }}>
                {result?.bubbles?.map((bubble, idx) => {
                  const color = statusColor(bubble.status);
                  const cx = bubble.cx * sx;
                  const cy = bubble.cy * sy;
                  const r = bubble.r * Math.min(sx, sy);
                  return (
                    <g key={`${bubble.cx}-${bubble.cy}-${idx}`}>
                      <circle cx={cx} cy={cy} r={r} fill={`${color}33`} stroke={color} strokeWidth="2" />
                      {bubble.status === "FILLED" && <circle cx={cx} cy={cy} r={Math.max(2, r * 0.3)} fill={color} />}
                    </g>
                  );
                })}
              </svg>
              {activeBox && (
                <div style={{
                  position: "absolute",
                  left: activeBox.left,
                  top: activeBox.top,
                  width: activeBox.width,
                  height: activeBox.height,
                  border: "2px dashed #2563eb",
                  background: "rgba(37,99,235,0.08)",
                  pointerEvents: "none",
                }} />
              )}
            </>
          ) : (
            <div style={{ padding: 60, textAlign: "center", color: "#64748b" }}>Upload ảnh hoặc PDF để bắt đầu kéo bbox.</div>
          )}
        </div>
      </div>

      <aside style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 14, background: "#fff", alignSelf: "start" }}>
        <h3 style={{ margin: "0 0 6px", color: "#7f0000" }}>Bubble-First Lab</h3>
        <p style={{ margin: "0 0 14px", fontSize: 13, color: "#64748b" }}>Tool debug độc lập, detect bubble thật trước, không nối vào chấm điểm.</p>

        <label style={labelStyle}>Mode</label>
        <select style={inputStyle} value={mode} onChange={e => setMode(e.target.value)}>
          <option value="raw">raw</option>
          <option value="mcq">mcq</option>
          <option value="digit">digit</option>
          <option value="true_false">true_false</option>
        </select>

        <label style={labelStyle}>Darkness threshold: {threshold.toFixed(2)}</label>
        <input style={{ width: "100%" }} type="range" min="0.05" max="0.95" step="0.01" value={threshold} onChange={e => setThreshold(Number(e.target.value))} />

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>
          <label style={labelStyle}>min_radius<input style={inputStyle} type="number" min="2" value={minRadius} onChange={e => setMinRadius(e.target.value)} /></label>
          <label style={labelStyle}>max_radius<input style={inputStyle} type="number" min="3" value={maxRadius} onChange={e => setMaxRadius(e.target.value)} /></label>
        </div>

        <div style={{ marginTop: 10, fontSize: 12, color: "#475569" }}>
          bbox: {bbox ? `${bbox.x},${bbox.y},${bbox.w},${bbox.h}` : "chưa chọn"}
        </div>

        <button onClick={detect} disabled={loading} style={{ width: "100%", marginTop: 12, background: "#b71c1c", color: "#fff", border: "none", borderRadius: 8, padding: "10px 12px", fontWeight: 800, cursor: "pointer" }}>
          {loading ? "Đang detect..." : "Detect"}
        </button>

        {error && <div style={{ marginTop: 10, color: "#b91c1c", background: "#fee2e2", border: "1px solid #fecaca", borderRadius: 8, padding: 8, fontSize: 13 }}>{error}</div>}

        {result && (
          <>
            <div style={{ marginTop: 14, padding: 10, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: 12 }}>
              <div><b>raw:</b> {result.debug?.raw_candidates}</div>
              <div><b>kept:</b> {result.debug?.kept_candidates}</div>
              <div><b>filled:</b> {result.debug?.filled_count}</div>
              <div><b>empty:</b> {result.debug?.empty_count}</div>
              <div><b>rows/cols:</b> {result.rows?.length || 0}/{result.cols?.length || 0}</div>
              {result.debug?.reject_stats && (
                <div style={{ marginTop: 8 }}>
                  <b>reject:</b>{" "}
                  {Object.entries(result.debug.reject_stats).map(([key, value]) => `${key}=${value}`).join(", ")}
                </div>
              )}
            </div>
            <div style={{ marginTop: 12, maxHeight: 360, overflow: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead><tr style={{ background: "#f1f5f9" }}>
                  {["row", "col", "ratio", "status", "source"].map(h => <th key={h} style={cellStyle}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {(result.bubbles || []).map((bubble, idx) => (
                    <tr key={idx}>
                      <td style={cellStyle}>{bubble.row}</td>
                      <td style={cellStyle}>{bubble.col}</td>
                      <td style={cellStyle}>{bubble.fill_ratio}</td>
                      <td style={{ ...cellStyle, color: statusColor(bubble.status), fontWeight: 800 }}>{bubble.status}</td>
                      <td style={cellStyle}>{bubble.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.overlay_image_base64 && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: "#334155", marginBottom: 6 }}>Backend overlay debug</div>
                <img src={result.overlay_image_base64} alt="Backend overlay debug" style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8 }} />
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}

const labelStyle = { display: "block", fontSize: 12, fontWeight: 800, color: "#334155", margin: "10px 0 4px" };
const inputStyle = { width: "100%", boxSizing: "border-box", border: "1px solid #cbd5e1", borderRadius: 7, padding: "8px 10px", fontSize: 13 };
const cellStyle = { padding: "6px 8px", borderBottom: "1px solid #e2e8f0", textAlign: "left" };
