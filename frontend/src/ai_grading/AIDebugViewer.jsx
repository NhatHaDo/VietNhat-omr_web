export default function AIDebugViewer({ result }) {
  if (!result) return null;
  return (
    <div style={styles.panel}>
      <h3 style={styles.title}>Debug AI</h3>
      <div style={styles.links}>
        {result.debug?.input && <a href={`http://localhost:8000${result.debug.input}`} target="_blank" rel="noreferrer">Ảnh gửi Gemini</a>}
        {result.debug?.raw && <a href={`http://localhost:8000${result.debug.raw}`} target="_blank" rel="noreferrer">Raw response</a>}
        {result.debug?.parsed && <a href={`http://localhost:8000${result.debug.parsed}`} target="_blank" rel="noreferrer">Parsed JSON</a>}
      </div>
      <pre style={styles.pre}>{JSON.stringify(result.raw || result, null, 2)}</pre>
    </div>
  );
}

const styles = {
  panel: { background: "#fff", border: "1px solid #d8e1ec", borderRadius: 10, padding: 18, boxShadow: "0 2px 12px #0001" },
  title: { margin: "0 0 12px", color: "#1f2937", fontSize: 16 },
  links: { display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12, fontSize: 13 },
  pre: { margin: 0, padding: 12, background: "#111827", color: "#e5e7eb", borderRadius: 8, maxHeight: 360, overflow: "auto", fontSize: 12 },
};
