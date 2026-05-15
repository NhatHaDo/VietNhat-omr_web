import { useRef } from "react";

export default function AIUploadPanel({ file, previewUrl, loading, onPick, onSubmit, onClear }) {
  const inputRef = useRef(null);

  return (
    <div style={styles.panel}>
      <h3 style={styles.title}>Upload ảnh phiếu</h3>
      <div
        style={styles.dropzone}
        onClick={() => inputRef.current?.click()}
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault();
          const nextFile = e.dataTransfer.files?.[0];
          if (nextFile) onPick(nextFile);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={e => {
            const nextFile = e.target.files?.[0];
            if (nextFile) onPick(nextFile);
          }}
        />
        <div style={{ fontWeight: 800, color: "#7f0000" }}>
          Kéo ảnh vào đây hoặc bấm để chọn
        </div>
        <div style={{ fontSize: 12, color: "#667085", marginTop: 6 }}>
          Chấm bằng Gemini Vision, tách riêng với pipeline OMR hiện tại.
        </div>
      </div>

      {file && (
        <div style={styles.fileRow}>
          <span>{file.name}</span>
          <button style={styles.linkButton} onClick={onClear} disabled={loading}>Xóa</button>
        </div>
      )}

      {previewUrl && (
        <div style={styles.previewBox}>
          <img src={previewUrl} alt="AI upload preview" style={styles.previewImage} />
        </div>
      )}

      <button style={{ ...styles.primaryButton, ...(loading || !file ? styles.disabled : {}) }} onClick={onSubmit} disabled={loading || !file}>
        {loading ? "Đang chấm bằng AI..." : "Chấm bằng AI"}
      </button>
    </div>
  );
}

const styles = {
  panel: { background: "#fff", border: "1px solid #f2b8b8", borderRadius: 10, padding: 18, boxShadow: "0 2px 12px #0001" },
  title: { margin: "0 0 12px", color: "#b71c1c", fontSize: 16 },
  dropzone: { border: "2px dashed #c62828", borderRadius: 10, padding: "32px 18px", background: "#fff7f7", textAlign: "center", cursor: "pointer" },
  fileRow: { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, padding: 10, background: "#f8fafc", borderRadius: 8, fontSize: 13 },
  linkButton: { border: "none", background: "transparent", color: "#b71c1c", fontWeight: 700, cursor: "pointer" },
  previewBox: { marginTop: 14, border: "1px solid #e4e7ec", borderRadius: 8, overflow: "hidden", background: "#f8fafc", textAlign: "center" },
  previewImage: { maxWidth: "100%", maxHeight: 520, objectFit: "contain", display: "block", margin: "0 auto" },
  primaryButton: { marginTop: 14, width: "100%", padding: "12px 16px", borderRadius: 8, border: "none", background: "#b71c1c", color: "#fff", fontWeight: 800, cursor: "pointer" },
  disabled: { opacity: 0.55, cursor: "not-allowed" },
};
