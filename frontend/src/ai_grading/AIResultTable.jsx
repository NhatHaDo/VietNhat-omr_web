export default function AIResultTable({ result }) {
  if (!result) {
    return (
      <div style={styles.empty}>
        Chưa có kết quả AI.
      </div>
    );
  }

  const answers = Object.entries(result.answers || {}).sort((a, b) => Number(a[0]) - Number(b[0]));
  const trueFalse = Object.entries(result.true_false || {}).sort((a, b) => Number(a[0]) - Number(b[0]));

  return (
    <div style={styles.panel}>
      <h3 style={styles.title}>Kết quả AI</h3>
      <div style={styles.summaryGrid}>
        <div style={styles.summaryCard}>
          <div style={styles.label}>SBD</div>
          <div style={styles.value}>{result.student_id || "—"}</div>
        </div>
        <div style={styles.summaryCard}>
          <div style={styles.label}>Mã đề</div>
          <div style={styles.value}>{result.exam_code || "—"}</div>
        </div>
        <div style={styles.summaryCard}>
          <div style={styles.label}>Confidence</div>
          <div style={styles.value}>{Math.round(Number(result.confidence || 0) * 100)}%</div>
        </div>
      </div>

      {!!result.warnings?.length && (
        <div style={styles.warningBox}>
          {result.warnings.map((warning, idx) => <div key={idx}>{warning}</div>)}
        </div>
      )}

      <h4 style={styles.subTitle}>Trắc nghiệm</h4>
      <div style={styles.answerGrid}>
        {answers.length ? answers.map(([q, answer]) => (
          <div key={q} style={styles.answerCell}>
            <span>Câu {q}</span>
            <b>{answer || "—"}</b>
          </div>
        )) : <div style={styles.muted}>AI chưa đọc được đáp án trắc nghiệm.</div>}
      </div>

      <h4 style={styles.subTitle}>Đúng / Sai</h4>
      <div style={styles.answerGrid}>
        {trueFalse.length ? trueFalse.map(([q, answer]) => (
          <div key={q} style={styles.answerCell}>
            <span>Câu {q}</span>
            <b>{answer || "—"}</b>
          </div>
        )) : <div style={styles.muted}>AI chưa đọc được phần đúng/sai.</div>}
      </div>
    </div>
  );
}

const styles = {
  panel: { background: "#fff", border: "1px solid #d8e1ec", borderRadius: 10, padding: 18, boxShadow: "0 2px 12px #0001" },
  empty: { background: "#fff", border: "1px solid #d8e1ec", borderRadius: 10, padding: 24, color: "#667085", textAlign: "center" },
  title: { margin: "0 0 12px", color: "#1f2937", fontSize: 16 },
  summaryGrid: { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 },
  summaryCard: { background: "#f8fafc", border: "1px solid #e4e7ec", borderRadius: 8, padding: 12 },
  label: { color: "#667085", fontSize: 12 },
  value: { color: "#1f2937", fontWeight: 800, fontSize: 18, marginTop: 4 },
  warningBox: { marginTop: 12, padding: 10, background: "#fff8e1", border: "1px solid #f9a825", borderRadius: 8, color: "#7a4f00", fontSize: 13, lineHeight: 1.5 },
  subTitle: { margin: "18px 0 8px", color: "#b71c1c", fontSize: 14 },
  answerGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))", gap: 8 },
  answerCell: { display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 10px", background: "#f8fafc", border: "1px solid #e4e7ec", borderRadius: 6, fontSize: 13 },
  muted: { color: "#667085", fontSize: 13 },
};
