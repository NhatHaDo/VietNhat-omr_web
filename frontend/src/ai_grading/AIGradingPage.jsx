import { useEffect, useState } from "react";
import AIDebugViewer from "./AIDebugViewer";
import AIResultTable from "./AIResultTable";
import AIUploadPanel from "./AIUploadPanel";

const API_BASE = "http://localhost:8000";

export default function AIGradingPage() {
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const pickFile = (nextFile) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(nextFile);
    setPreviewUrl(URL.createObjectURL(nextFile));
    setResult(null);
    setError("");
  };

  const clearFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl("");
    setResult(null);
    setError("");
  };

  const submit = async () => {
    if (!file) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch(`${API_BASE}/ai-grading/grade`, {
        method: "POST",
        body: fd,
      });
      const text = await res.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { detail: text };
      }
      if (!res.ok) throw new Error(data.detail || data.error || `AI backend lỗi ${res.status}`);
      setResult(data);
    } catch (e) {
      setError(e.message || "Không chấm được bằng AI");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.wrap}>
      <div style={styles.notice}>
        Tính năng này dùng Gemini Vision và chạy tách riêng với VJU/OMRChecker. Kết quả AI nên được xem như kênh thử nghiệm để đối chiếu.
      </div>
      <div style={styles.grid}>
        <AIUploadPanel
          file={file}
          previewUrl={previewUrl}
          loading={loading}
          onPick={pickFile}
          onSubmit={submit}
          onClear={clearFile}
        />
        <AIResultTable result={result} />
      </div>
      {error && <div style={styles.error}>{error}</div>}
      <AIDebugViewer result={result} />
    </div>
  );
}

const styles = {
  wrap: { display: "grid", gap: 16 },
  notice: { padding: "10px 14px", background: "#f0f7ff", border: "1px solid #bbdefb", borderRadius: 8, color: "#1f4e79", fontSize: 13 },
  grid: { display: "grid", gridTemplateColumns: "minmax(280px, 0.9fr) minmax(320px, 1.1fr)", gap: 16, alignItems: "start" },
  error: { padding: "10px 14px", background: "#fff5f5", border: "1px solid #f2b8b8", borderRadius: 8, color: "#9c0006", fontSize: 13, whiteSpace: "pre-wrap" },
};
