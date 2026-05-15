import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import AIGradingPage from "./ai_grading/AIGradingPage";

const API_BASE = process.env.REACT_APP_API_BASE || "http://localhost:8000";
const API = API_BASE;

const SECTIONS = {
  "Toán (Bắt buộc)": Array.from({ length: 15 }, (_, i) => `toan${String(i + 1).padStart(2, "0")}`),
  "PTBV (Bắt buộc)": Array.from({ length: 5 }, (_, i) => `ptbv${String(i + 1).padStart(2, "0")}`),
  "Vật lý": Array.from({ length: 10 }, (_, i) => `vl${String(i + 1).padStart(2, "0")}`),
  "Hóa học": Array.from({ length: 10 }, (_, i) => `hh${String(i + 1).padStart(2, "0")}`),
  "Sinh học": Array.from({ length: 10 }, (_, i) => `sh${String(i + 1).padStart(2, "0")}`),
  "CNNN": Array.from({ length: 10 }, (_, i) => `cnnn${String(i + 1).padStart(2, "0")}`),
};
const ALL_Q = Object.values(SECTIONS).flat();

const normKey = k => String(k || "").trim().toLowerCase().replace(/(\d+)$/, (_, n) => String(parseInt(n)));
const makeEmpty = (questions = ALL_Q) => Object.fromEntries(questions.map(q => [q, ""]));

const expandFieldLabel = label => {
  const match = String(label || "").trim().match(/^(.*?)(\d+)\.\.(\d+)$/);
  if (!match) return label ? [String(label).trim()] : [];
  const [, prefix, startRaw, endRaw] = match;
  const start = parseInt(startRaw, 10);
  const end = parseInt(endRaw, 10);
  const width = startRaw.length;
  const step = start <= end ? 1 : -1;
  const out = [];
  for (let n = start; step > 0 ? n <= end : n >= end; n += step) {
    out.push(`${prefix}${String(n).padStart(width, "0")}`);
  }
  return out;
};

const FIELD_TYPE_OPTIONS = {
  QTYPE_INT: { values: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"], direction: "vertical" },
  QTYPE_INT_FROM_1: { values: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"], direction: "vertical" },
  QTYPE_MCQ4: { values: ["A", "B", "C", "D"], direction: "horizontal" },
  QTYPE_MCQ5: { values: ["A", "B", "C", "D", "E"], direction: "horizontal" },
  QTYPE_MCQ4_RTL: { values: ["D", "C", "B", "A"], direction: "horizontal" },
  QTYPE_MCQ5_RTL: { values: ["E", "D", "C", "B", "A"], direction: "horizontal" },
  QTYPE_TRUE_FALSE: { values: ["Đúng", "Sai"], direction: "horizontal" },
  QTYPE_YES_NO: { values: ["Yes", "No"], direction: "horizontal" },
};

const OMR_PRESETS = {
  CUSTOM: {
    label: "Custom",
    semanticType: "CUSTOM",
    defaultBlockName: "OMR_Block",
    fieldType: "CUSTOM",
    labelPrefix: "q",
    defaultCount: 10,
    bubbleDimensions: [32, 26],
    bubblesGap: 40,
    labelsGap: 29,
    physicalRows: 10,
    physicalCols: 4,
    includeInAnswerKey: true,
  },
  CCCD: {
    label: "CCCD",
    semanticType: "CCCD",
    defaultBlockName: "CCCD",
    fieldType: "QTYPE_INT",
    labelPrefix: "cccd",
    defaultCount: 12,
    bubbleDimensions: [19, 19],
    bubblesGap: 18,
    labelsGap: 21,
    physicalRows: 10,
    physicalCols: 12,
    includeInAnswerKey: false,
  },
  SBD: {
    label: "Số báo danh",
    semanticType: "SBD",
    defaultBlockName: "SoBaoDanh",
    fieldType: "QTYPE_INT",
    labelPrefix: "sbd",
    defaultCount: 4,
    bubbleDimensions: [19, 19],
    bubblesGap: 18,
    labelsGap: 21,
    physicalRows: 10,
    physicalCols: 4,
    includeInAnswerKey: false,
  },
  MA_DE: {
    label: "Mã đề",
    semanticType: "MA_DE",
    defaultBlockName: "MaDe",
    fieldType: "QTYPE_INT",
    labelPrefix: "made",
    defaultCount: 3,
    bubbleDimensions: [19, 19],
    bubblesGap: 18,
    labelsGap: 21,
    physicalRows: 10,
    physicalCols: 3,
    includeInAnswerKey: false,
  },
  CA_THI: {
    label: "Ca thi",
    semanticType: "CA_THI",
    defaultBlockName: "CaThi",
    fieldType: "QTYPE_INT",
    labelPrefix: "cathi",
    defaultCount: 2,
    bubbleDimensions: [19, 19],
    bubblesGap: 18,
    labelsGap: 21,
    physicalRows: 10,
    physicalCols: 2,
    includeInAnswerKey: false,
  },
  MCQ4: {
    label: "MCQ4 / A-D",
    semanticType: "MCQ4",
    defaultBlockName: "OMR_Block",
    fieldType: "QTYPE_MCQ4",
    labelPrefix: "q",
    defaultCount: 10,
    bubbleDimensions: [32, 26],
    bubblesGap: 40,
    labelsGap: 29,
    physicalRows: 10,
    physicalCols: 4,
    includeInAnswerKey: true,
  },
  TRUE_FALSE: {
    label: "Đúng/Sai",
    semanticType: "TRUE_FALSE",
    defaultBlockName: "DungSai",
    fieldType: "QTYPE_TRUE_FALSE",
    labelPrefix: "ds",
    defaultCount: 10,
    bubbleDimensions: [32, 26],
    bubblesGap: 40,
    labelsGap: 29,
    physicalRows: 10,
    physicalCols: 2,
    includeInAnswerKey: true,
  },
  YES_NO: {
    label: "Yes/No",
    semanticType: "YES_NO",
    defaultBlockName: "YesNo",
    fieldType: "QTYPE_YES_NO",
    labelPrefix: "yn",
    defaultCount: 10,
    bubbleDimensions: [32, 26],
    bubblesGap: 40,
    labelsGap: 29,
    physicalRows: 10,
    physicalCols: 2,
    includeInAnswerKey: true,
  },
};

const makeFieldLabels = (prefix, start, count) => {
  const safePrefix = String(prefix || "q").trim() || "q";
  const safeStart = Math.max(1, Number(start) || 1);
  const safeCount = Math.max(1, Number(count) || 1);
  return `${safePrefix}${safeStart}..${safeStart + safeCount - 1}`;
};

const isIntFieldType = fieldType => ["QTYPE_INT", "QTYPE_INT_FROM_1"].includes(String(fieldType || ""));
const isIntArea = area => isIntFieldType(area?.fieldType);
const fixedPhysicalColsForArea = area => {
  const semanticType = String(area?.semanticType || "");
  if (semanticType === "MCQ4") return 4;
  if (semanticType === "TRUE_FALSE" || semanticType === "YES_NO") return 2;
  return null;
};
const geometryRowsForArea = area => {
  const rows = Math.max(1, Number(area?.physicalRows) || 1);
  return isIntArea(area) ? 10 : rows;
};
const displayRowsForArea = area => {
  const rows = Math.max(1, Number(area?.physicalRows) || 1);
  return isIntArea(area) ? Math.min(rows, 10) : rows;
};
const geometryColsForArea = area => Math.max(1, fixedPhysicalColsForArea(area) || Number(area?.physicalCols) || 1);

const physicalCountForArea = area => {
  const direction = directionForArea(area);
  return direction === "vertical"
    ? geometryColsForArea(area)
    : displayRowsForArea(area);
};

const labelsFromPhysicalGrid = area => makeFieldLabels(
  area?.labelPrefix,
  area?.labelStart,
  physicalCountForArea(area),
);

const labelMetaFromFieldLabels = (fieldLabels, fallbackPrefix = "q") => {
  const first = splitCsv(fieldLabels)[0] || "";
  const match = first.match(/^(.*?)(\d+)\.\.(\d+)$/);
  if (!match) {
    return { labelPrefix: fallbackPrefix, labelStart: 1, labelCount: 10 };
  }
  const start = Number(match[2]) || 1;
  const end = Number(match[3]) || start;
  return {
    labelPrefix: match[1] || fallbackPrefix,
    labelStart: start,
    labelCount: Math.max(1, Math.abs(end - start) + 1),
  };
};

const withSemanticPreset = (area, semanticType) => {
  const preset = OMR_PRESETS[semanticType] || OMR_PRESETS.CUSTOM;
  const box = area?.box || [0, 0, 0, 0];
  const labelStart = 1;
  const blockSuffix = area?.key ? `_${String(area.key).replace(/\D+/g, "") || ""}` : "";
  const next = {
    ...area,
    semanticType: preset.semanticType,
    blockName: preset.semanticType === "MCQ4"
      ? (area?.key || `${preset.defaultBlockName}${blockSuffix}`)
      : preset.defaultBlockName,
    fieldType: preset.fieldType,
    labelPrefix: preset.labelPrefix,
    labelStart,
    physicalRows: preset.physicalRows,
    physicalCols: preset.physicalCols,
    fieldLabelsManual: false,
    origin: [box[0] || 0, box[1] || 0],
    bubbleDimensions: preset.bubbleDimensions,
    bubblesGap: preset.bubblesGap,
    labelsGap: preset.labelsGap,
    autoFit: true,
    direction: FIELD_TYPE_OPTIONS[preset.fieldType]?.direction || area?.direction || "horizontal",
    bubbleValues: preset.fieldType === "CUSTOM" ? (area?.bubbleValues || "") : "",
    excludeFromAnswerKey: !preset.includeInAnswerKey,
    includeInAnswerKey: preset.includeInAnswerKey,
  };
  next.labelCount = physicalCountForArea(next);
  next.fieldLabels = labelsFromPhysicalGrid(next);
  return fitGridToBox(next);
};

const splitCsv = value => String(value || "").split(/[,;]/).map(s => s.trim()).filter(Boolean);

const fieldLabelsForArea = area => {
  const labels = [];
  splitCsv(area?.fieldLabels).forEach(label => labels.push(...expandFieldLabel(label)));
  return labels;
};

const bubbleValuesForArea = area => {
  const fieldType = area?.fieldType || "";
  if (fieldType && FIELD_TYPE_OPTIONS[fieldType]) return FIELD_TYPE_OPTIONS[fieldType].values;
  return splitCsv(area?.bubbleValues);
};

const directionForArea = area => {
  const fieldType = area?.fieldType || "";
  if (fieldType && FIELD_TYPE_OPTIONS[fieldType]) return FIELD_TYPE_OPTIONS[fieldType].direction;
  return area?.direction === "vertical" ? "vertical" : "horizontal";
};

const bubbleValueTextForArea = area => bubbleValuesForArea(area).join(",");

const withFieldTypePreset = (area, fieldType) => {
  if (!fieldType || fieldType === "CUSTOM" || !FIELD_TYPE_OPTIONS[fieldType]) {
    return { ...area, semanticType: "CUSTOM", fieldType: "CUSTOM" };
  }
  const preset = FIELD_TYPE_OPTIONS[fieldType];
  return {
    ...area,
    semanticType: area?.semanticType || "CUSTOM",
    fieldType,
    direction: preset.direction,
    bubbleValues: "",
    ...(fieldType === "QTYPE_TRUE_FALSE" || fieldType === "QTYPE_YES_NO"
      ? { bubbleDimensions: [32, 26], bubblesGap: 40, labelsGap: 29 }
      : {}),
  };
};

const fitGridToBox = area => {
  const box = area?.box || [];
  if (box.length !== 4) return area;
  const [x1, y1, x2, y2] = box.map(Number);
  const boxW = Math.max(1, x2 - x1);
  const boxH = Math.max(1, y2 - y1);
  const direction = directionForArea(area);
  const physicalRows = Math.max(1, Number(area?.physicalRows) || 1);
  const geometryRows = geometryRowsForArea({ ...area, physicalRows });
  const physicalCols = geometryColsForArea(area);
  const bw = Math.max(1, Math.floor((boxW / physicalCols) * 0.75));
  const bh = Math.max(1, Math.floor((boxH / geometryRows) * 0.75));
  const next = {
    ...area,
    physicalRows,
    physicalCols,
    origin: [Math.round(x1), Math.round(y1)],
    originEdited: true,
    bubbleDimensions: [Math.round(bw), Math.round(bh)],
    labelCount: physicalCountForArea({ ...area, physicalRows, physicalCols }),
    fieldLabels: area.fieldLabelsManual ? area.fieldLabels : labelsFromPhysicalGrid({ ...area, physicalRows, physicalCols }),
  };
  if (direction === "vertical") {
    next.labelsGap = physicalCols > 1 ? Math.max(0, Math.floor((boxW - bw) / (physicalCols - 1))) : 0;
    next.bubblesGap = geometryRows > 1 ? Math.max(0, Math.floor((boxH - bh) / (geometryRows - 1))) : 0;
  } else {
    next.bubblesGap = physicalCols > 1 ? Math.max(0, Math.floor((boxW - bw) / (physicalCols - 1))) : 0;
    next.labelsGap = geometryRows > 1 ? Math.max(0, Math.floor((boxH - bh) / (geometryRows - 1))) : 0;
  }
  return next;
};

const syncPhysicalGrid = (area, patch = {}) => {
  const next = { ...area, ...patch };
  const fixedCols = fixedPhysicalColsForArea(next);
  if (fixedCols) next.physicalCols = fixedCols;
  next.labelCount = physicalCountForArea(next);
  if (!next.fieldLabelsManual) next.fieldLabels = labelsFromPhysicalGrid(next);
  return next.autoFit === false ? next : fitGridToBox(next);
};

const bubbleOutsideBox = (bubble, box) => {
  if (!bubble || !Array.isArray(box) || box.length !== 4) return false;
  const [x1, y1, x2, y2] = box.map(Number);
  return bubble.x < x1 || bubble.y < y1 || bubble.x + bubble.w > x2 || bubble.y + bubble.h > y2;
};

const previewBubbleVisibleForArea = (area, bubble) => {
  if (!isIntArea(area)) return true;
  const valueIndex = FIELD_TYPE_OPTIONS[area.fieldType]?.values.indexOf(String(bubble?.value)) ?? -1;
  return valueIndex < 0 || valueIndex < displayRowsForArea(area);
};

const answerSectionsFromTemplate = (template, areas = []) => {
  const areaByKey = {};
  (areas || []).forEach(a => {
    if (a.key) areaByKey[a.key] = a;
    if (a.label) areaByKey[a.label] = a;
    if (a.blockName) areaByKey[a.blockName] = a;
    if (a.key) areaByKey[a.key.toLowerCase()] = a;
    if (a.label) areaByKey[a.label.toLowerCase()] = a;
    if (a.blockName) areaByKey[a.blockName.toLowerCase()] = a;
  });
  const sections = {};
  const questionOptions = {};
  
  Object.entries(template?.fieldBlocks || {}).forEach(([blockKey, block]) => {
    console.log("fieldBlocks raw:", JSON.stringify(template?.fieldBlocks, null, 2));
    const labels = [];
    (block.fieldLabels || []).forEach(label => labels.push(...expandFieldLabel(label)));
    if (!labels.length) return;
    const area = areaByKey[blockKey] || areaByKey[blockKey.toLowerCase()];
    if (area?.excludeFromAnswerKey) return;

    // Xác định tên nhóm
    let title = area?.label;
    
    // Nếu tất cả là q01..q10 và KHÔNG CÓ nhãn custom, thì tự gộp tên nhóm thành 1-10
    if (!title && labels.every(label => /^q\d+$/i.test(label))) {
      const labelNums = labels.map(label => parseInt(label.match(/\d+/)[0], 10));
      title = `${Math.min(...labelNums)}-${Math.max(...labelNums)}`;
    }
    if (!title) title = blockKey;
    
    const normalizedLabels = labels.map(q => normKey(q));
    sections[title] = normalizedLabels;
    
    // Lưu các lựa chọn (options) cho từng câu hỏi trong nhóm này
    let opts = ["A", "B", "C", "D"];
    
    const bubbleValues = block.bubbleValues || area?.bubbleValues;
    const fieldType = block.fieldType || area?.fieldType;

    if (fieldType && FIELD_TYPE_OPTIONS[fieldType]) {
      opts = FIELD_TYPE_OPTIONS[fieldType].values;
    } else if (bubbleValues) {
      let bv = bubbleValues;
      if (typeof bv === "string") {
        bv = bv.split(/[,.;]/).map(s => s.trim()).filter(Boolean);
      }
      if (Array.isArray(bv) && bv.length > 0) {
        opts = bv;
      }
    }
    normalizedLabels.forEach(q => {
      questionOptions[q] = opts;
    });
  });
  
  return { sections, questionOptions };
};

const answerSectionsFromAnswerFields = (answerFields = []) => {
  const sections = {};
  const questionOptions = {};
  (answerFields || []).forEach(field => {
    const rawKey = String(field?.key || "").trim();
    if (!rawKey) return;
    const key = normKey(rawKey);
    const sectionTitle = String(field?.blockName || "Custom").trim() || "Custom";
    if (!sections[sectionTitle]) sections[sectionTitle] = [];
    if (!sections[sectionTitle].includes(key)) sections[sectionTitle].push(key);
    const options = Array.isArray(field?.options) && field.options.length
      ? field.options.map(opt => String(opt))
      : ["A", "B", "C", "D"];
    questionOptions[key] = options;
  });
  return { sections, questionOptions };
};

function classify(student, correct) {
  if (!student) return "empty";
  if (student.length > 1) return "invalid";
  if (student === correct) return "correct";
  return "wrong";
}

function analyzeErrors(rows, sections = SECTIONS) {
  return rows.map(row => {
    let invalidCount = 0, emptyCount = 0;
    const invalidQuestions = [], emptyQuestions = [];
    Object.entries(sections).forEach(([sec, qs]) => {
      qs.forEach((q, i) => {
        const nk = normKey(q);
        const val = (row[nk] || "").trim().toUpperCase();
        if (val.length > 1) { invalidCount++; invalidQuestions.push({ sec, num: i + 1, val }); }
        else if (!val) { emptyCount++; emptyQuestions.push({ sec, num: i + 1 }); }
      });
    });
    const severity =
      invalidCount >= 3 ? "high" :
        invalidCount > 0 ? "medium" :
          emptyCount > 3 ? "medium" :
            emptyCount >= 2 ? "low" : "ok";
    return { ...row, invalidCount, emptyCount, invalidQuestions, emptyQuestions, severity };
  });
}

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function AuthPage({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async e => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/auth/${mode === "login" ? "login" : "register"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không thể xác thực tài khoản");
      onAuth(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: "100vh", background: "#f5f7fb", display: "grid", placeItems: "center", padding: 20, boxSizing: "border-box" }}>
      <form onSubmit={submit} style={{ width: "100%", maxWidth: 420, background: "#fff", border: "1px solid #d8e1ec", borderRadius: 12, padding: 24, boxShadow: "0 10px 30px #0001" }}>
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: "#1f2937" }}>VJU OMR</div>
          <div style={{ fontSize: 13, color: "#667085", marginTop: 4 }}>{mode === "login" ? "Đăng nhập để quản lý kỳ thi và chấm bài" : "Tạo tài khoản giáo viên"}</div>
        </div>
        {mode === "register" && (
          <label style={S.authLabel}>
            Họ tên
            <input style={S.authInput} value={name} onChange={e => setName(e.target.value)} placeholder="Nguyễn Văn A" />
          </label>
        )}
        <label style={S.authLabel}>
          Email
          <input style={S.authInput} type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="teacher@vju.ac.vn" required />
        </label>
        <label style={S.authLabel}>
          Mật khẩu
          <input style={S.authInput} type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Tối thiểu 6 ký tự" required />
        </label>
        {error && <div style={{ ...S.error, marginBottom: 12 }}>{error}</div>}
        <button style={{ ...S.btnPrimary, width: "100%" }} disabled={loading}>
          {loading ? "Đang xử lý..." : mode === "login" ? "Đăng nhập" : "Đăng ký"}
        </button>
        <button type="button" style={{ ...S.btnSecondary, width: "100%", marginTop: 10 }} onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
          {mode === "login" ? "Tạo tài khoản mới" : "Đã có tài khoản"}
        </button>
      </form>
    </div>
  );
}

function ExamManagementTab({ token }) {
  const emptyForm = { name: "", subject: "", grade_level: "", question_count: 40, max_score: 10, description: "" };
  const [exams, setExams] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");

  const loadExams = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/exams`, { headers: authHeaders(token) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không tải được danh sách kỳ thi");
      setExams(data.exams || []);
    } catch (err) {
      setStatus(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadExams();
  }, [loadExams]);

  const setField = (key, value) => setForm(prev => ({ ...prev, [key]: value }));
  const resetForm = () => {
    setForm(emptyForm);
    setEditingId("");
  };

  const saveExam = async e => {
    e.preventDefault();
    setStatus("Đang lưu kỳ thi...");
    try {
      const res = await fetch(`${API}/exams${editingId ? `/${editingId}` : ""}`, {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(token) },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không lưu được kỳ thi");
      setStatus(editingId ? "Đã cập nhật kỳ thi." : "Đã tạo kỳ thi mới.");
      resetForm();
      loadExams();
    } catch (err) {
      setStatus(err.message);
    }
  };

  const editExam = exam => {
    setEditingId(exam.id);
    setForm({
      name: exam.name || "",
      subject: exam.subject || "",
      grade_level: exam.grade_level || "",
      question_count: exam.question_count || 40,
      max_score: exam.max_score || 10,
      description: exam.description || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const deleteExam = async exam => {
    if (!window.confirm(`Xóa kỳ thi "${exam.name}"?`)) return;
    setStatus("Đang xóa kỳ thi...");
    try {
      const res = await fetch(`${API}/exams/${exam.id}`, { method: "DELETE", headers: authHeaders(token) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không xóa được kỳ thi");
      setStatus("Đã xóa kỳ thi.");
      loadExams();
    } catch (err) {
      setStatus(err.message);
    }
  };

  const downloadSheet = async exam => {
    setStatus("Đang tạo PDF mẫu phiếu...");
    try {
      const res = await fetch(`${API}/exams/${exam.id}/sheet.pdf`, { headers: authHeaders(token) });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || "Không tải được PDF");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exam.name || "phieu_thi"}_phieu_thi.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus("Đã tạo PDF mẫu phiếu.");
    } catch (err) {
      setStatus(err.message);
    }
  };

  return (
    <div>
      <form onSubmit={saveExam} style={{ ...S.section, background: "#f8faff", borderColor: "#d0e4f7" }}>
        <h3 style={{ ...S.secTitle, color: "#1f4e79" }}>{editingId ? "Cập nhật kỳ thi" : "Tạo kỳ thi mới"}</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
          <label style={S.formLabel}>Tên kỳ thi<input style={S.textIn} value={form.name} onChange={e => setField("name", e.target.value)} required /></label>
          <label style={S.formLabel}>Môn học<input style={S.textIn} value={form.subject} onChange={e => setField("subject", e.target.value)} required /></label>
          <label style={S.formLabel}>Khối lớp<input style={S.textIn} value={form.grade_level} onChange={e => setField("grade_level", e.target.value)} required /></label>
          <label style={S.formLabel}>Số câu hỏi<input style={S.textIn} type="number" min="1" value={form.question_count} onChange={e => setField("question_count", e.target.value)} required /></label>
          <label style={S.formLabel}>Thang điểm<input style={S.textIn} type="number" min="0.25" step="0.25" value={form.max_score} onChange={e => setField("max_score", e.target.value)} required /></label>
        </div>
        <label style={{ ...S.formLabel, marginTop: 12 }}>Ghi chú<textarea style={{ ...S.textIn, minHeight: 70, resize: "vertical" }} value={form.description} onChange={e => setField("description", e.target.value)} /></label>
        <div style={S.actions}>
          <button style={S.btnPrimary}>{editingId ? "Lưu thay đổi" : "Tạo kỳ thi"}</button>
          {editingId && <button type="button" style={S.btnSecondary} onClick={resetForm}>Hủy sửa</button>}
        </div>
      </form>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "18px 0 10px", gap: 10 }}>
        <h3 style={{ margin: 0, color: "#1f2937" }}>Lịch sử kỳ thi đã chấm</h3>
        <button style={S.btnSmall} onClick={loadExams}>Tải lại</button>
      </div>
      {status && <div style={{ marginBottom: 12, color: status.startsWith("Đã") ? "#276221" : "#9c0006", fontSize: 13 }}>{status}</div>}
      {loading ? (
        <div style={{ padding: 30, textAlign: "center", color: "#667085" }}>Đang tải...</div>
      ) : exams.length ? (
        <div style={{ overflowX: "auto" }}>
          <table style={S.table}>
            <thead><tr>{["Tên", "Môn", "Khối", "Số câu", "Thang điểm", "Cập nhật", "Thao tác"].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
            <tbody>
              {exams.map((exam, i) => (
                <tr key={exam.id} style={i % 2 ? S.trOdd : S.trEven}>
                  <td style={{ ...S.td, textAlign: "left", fontWeight: 700 }}>{exam.name}</td>
                  <td style={S.td}>{exam.subject}</td>
                  <td style={S.td}>{exam.grade_level}</td>
                  <td style={S.td}>{exam.question_count}</td>
                  <td style={S.td}>{exam.max_score}</td>
                  <td style={S.td}>{exam.updated_at || exam.created_at}</td>
                  <td style={{ ...S.td, minWidth: 220 }}>
                    <button style={S.btnView} onClick={() => downloadSheet(exam)}>
                      Tải PDF
                    </button>
                    <button style={{ ...S.btnView, marginLeft: 6 }} onClick={() => editExam(exam)}>Sửa</button>
                    <button style={{ ...S.btnDelete, marginLeft: 6 }} onClick={() => deleteExam(exam)}>Xóa</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ padding: 30, textAlign: "center", color: "#667085", border: "1px dashed #c8d4e3", borderRadius: 10 }}>Chưa có kỳ thi nào.</div>
      )}
    </div>
  );
}

function Header({ tab, setTab, images, filledCount, errorCount, ALL_Q, user, onLogout }) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const TABS = [
    ["exams", "🗓️ Kỳ Thi"],
    ["upload", "📁 Upload Ảnh"],
    ["key", "✏️ Đáp Án"],
    ["result", "📊 Kết Quả"],
    ["errors", "⚠️ Kiểm tra & Sửa"],
    ["ocr", "OCR/QR"],
    ["forms", "🗂️ Mẫu Phiếu"],
    ["ai", "🤖 Chấm bằng AI"],
    ["detect", "⚙️ Detection"],
  ];

  return (
    <header style={{
      position: "sticky",
      top: 0,
      zIndex: 200,
      transition: "background 0.35s ease, box-shadow 0.35s ease",
      background: scrolled
        ? "linear-gradient(135deg, #7f0000 0%, #b71c1c 60%, #c62828 100%)"
        : "linear-gradient(135deg, #b71c1c 0%, #c62828 60%, #e53935 100%)",
      boxShadow: scrolled ? "0 4px 24px #0005" : "0 2px 8px #0002",
    }}>
      <div style={{
        borderBottom: "1px solid rgba(255,255,255,0.15)",
        padding: "10px 32px",
        display: "flex",
        alignItems: "center",
        gap: 16,
        transition: "padding 0.3s ease",
        ...(scrolled ? { padding: "6px 32px" } : {}),
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{
            width: scrolled ? 36 : 48,
            height: scrolled ? 36 : 48,
            borderRadius: "50%",
            background: "rgba(255,255,255,0.15)",
            border: "2px solid rgba(255,255,255,0.4)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: scrolled ? 18 : 24,
            transition: "all 0.3s ease",
            flexShrink: 0,
            overflow: "hidden",
          }}>
            <img
              src="/logo192.png"
              alt="VJU"
              style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "50%" }}
              onError={e => { e.target.style.display = "none"; e.target.parentNode.innerText = "🎓"; }}
            />
          </div>
          <div>
            <div style={{
              color: "#fff",
              fontWeight: 800,
              fontSize: scrolled ? 14 : 17,
              letterSpacing: "0.02em",
              lineHeight: 1.2,
              transition: "font-size 0.3s ease",
              fontFamily: "'Georgia', serif",
            }}>
              TRƯỜNG ĐẠI HỌC VIỆT NHẬT
            </div>
            <div style={{
              color: "rgba(255,255,255,0.8)",
              fontSize: scrolled ? 10 : 11,
              letterSpacing: "0.08em",
              transition: "font-size 0.3s ease",
            }}>
              VNU VIETNAM JAPAN UNIVERSITY
            </div>
          </div>
        </div>

        <div style={{ flex: 1 }} />

        <div style={{
          color: "rgba(255,255,255,0.9)",
          fontSize: scrolled ? 12 : 13,
          fontWeight: 600,
          letterSpacing: "0.04em",
          textAlign: "right",
          transition: "all 0.3s",
        }}>
          HỆ THỐNG CHẤM PHIẾU TRẮC NGHIỆM
        </div>
      </div>

      <nav style={{
        display: "flex",
        padding: "0 32px",
        gap: 2,
        alignItems: "center",
        overflowX: "auto",
      }}>
        {TABS.map(([id, lb]) => {
          const isActive = tab === id;
          const badge =
            id === "upload" && images.length > 0 ? images.length :
              id === "key" && filledCount > 0 ? `${filledCount}/${ALL_Q.length}` :
                id === "errors" && errorCount > 0 ? errorCount :
                  null;

          return (
            <button
              key={id}
              onClick={() => setTab(id)}
              style={{
                padding: "11px 18px",
                background: isActive ? "rgba(255,255,255,0.2)" : "transparent",
                color: isActive ? "#fff" : "rgba(255,255,255,0.75)",
                border: "none",
                borderBottom: isActive ? "3px solid #fff" : "3px solid transparent",
                cursor: "pointer",
                fontWeight: isActive ? 700 : 500,
                fontSize: 13,
                letterSpacing: "0.01em",
                transition: "all 0.2s",
                position: "relative",
                whiteSpace: "nowrap",
              }}
              onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = "rgba(255,255,255,0.1)"; }}
              onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = "transparent"; }}
            >
              {lb}
              {badge !== null && (
                <span style={{
                  marginLeft: 6,
                  background: id === "errors" ? "#ff6f00" : "rgba(255,255,255,0.3)",
                  color: "#fff",
                  borderRadius: 10,
                  padding: "1px 7px",
                  fontSize: 11,
                  fontWeight: 700,
                }}>
                  {badge}
                </span>
              )}
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 8, paddingLeft: 12, color: "#fff", whiteSpace: "nowrap" }}>
          <span style={{ fontSize: 12, opacity: 0.9 }}>{user?.name || user?.email}</span>
          <button
            onClick={onLogout}
            style={{ background: "rgba(255,255,255,0.14)", color: "#fff", border: "1px solid rgba(255,255,255,0.35)", borderRadius: 6, padding: "6px 10px", cursor: "pointer", fontWeight: 700, fontSize: 12 }}
          >
            Đăng xuất
          </button>
        </div>
      </nav>
    </header>
  );
}

function PageHero({ tab }) {
  const titles = {
    exams: { icon: "🗓️", title: "Quản Lý Kỳ Thi", sub: "Tạo kỳ thi, tải mẫu phiếu PDF và xem lại lịch sử" },
    upload: { icon: "📁", title: "Upload Ảnh Phiếu Thi", sub: "Kéo thả hoặc chọn ảnh phiếu trắc nghiệm để bắt đầu" },
    key: { icon: "✏️", title: "Nhập Đáp Án", sub: "Điền đáp án đúng và thiết lập thang điểm" },
    result: { icon: "📊", title: "Kết Quả Chấm Điểm", sub: "Xem điểm số và thống kê chi tiết" },
    errors: { icon: "⚠️", title: "Kiểm Tra & Sửa Lỗi", sub: "Rà soát và chỉnh sửa phiếu có vấn đề" },
    ocr: { icon: "OCR", title: "OCR / QR", sub: "Đọc vùng chữ và mã QR từ phiếu đã upload" },
    forms: { icon: "🗂️", title: "Quản Lý Mẫu Phiếu", sub: "Load, đổi tên, nhân bản hoặc xóa custom form" },
    ai: { icon: "🤖", title: "Chấm Bằng AI", sub: "Dùng Gemini Vision để đọc bubble trong luồng riêng" },
    detect: { icon: "⚙️", title: "Cài Đặt Detection", sub: "Tinh chỉnh tham số nhận dạng bubble" },
  };
  const t = titles[tab] || titles.upload;
  return (
    <div style={{
      background: "linear-gradient(180deg, #fff5f5 0%, #fff 100%)",
      borderBottom: "1px solid #f2b8b8",
      padding: "24px 32px 20px",
      marginBottom: 0,
    }}>
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 28 }}>{t.icon}</span>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "#7f0000", fontFamily: "'Georgia', serif" }}>
              {t.title}
            </h1>
            <p style={{ margin: "3px 0 0", fontSize: 13, color: "#888" }}>{t.sub}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Modal chi tiết ───────────────────────────────────────────────────────────
// allowEdit=true → sửa được wrong + invalid + empty
// câu "correct" (đúng) KHÔNG thể sửa — tránh click nhầm
function DetailModal({ row, answers, corrections, onCorrect, onClose, allowEdit, sections = SECTIONS, scoring }) {
  const merged = { ...answers, ...corrections };

  const allQs = Object.entries(sections).flatMap(([sec, qs]) =>
    qs.map((q, i) => {
      const nk = normKey(q);
      const student = (row[nk] || "").trim().toUpperCase();
      const correct = (merged[nk] || "").toUpperCase();
      const questionNo = q.match(/\d+$/)?.[0];
      return { sec, q, nk, i: questionNo ? parseInt(questionNo, 10) : i + 1, student, correct, status: classify(student, correct) };
    })
  );
  const counts = allQs.reduce((a, q) => ({ ...a, [q.status]: (a[q.status] || 0) + 1 }), {});
  const detailTotal = scoring
    ? allQs.reduce((sum, q) => sum + (q.status === "correct" ? scoring.correct : q.status === "wrong" ? scoring.wrong : scoring.unanswered), 0)
    : parseFloat(row.TOTAL || 0);
  const sbd = [1, 2, 3, 4].map(j => row[`sbd${j}`] || "").join("");
  const made = [1, 2, 3].map(j => row[`made${j}`] || "").join("");
  const cathi = [1, 2].map(j => row[`cathi${j}`] || "").join("");
  const cccd = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(j => row[`cccd${j}`] || "").join("");
  const mactdt = [1, 2].map(j => row[`mactdt${j}`] || "").join("");
  const tuchon = [1, 2].map(j => row[`tc${j}`] || "").join("");
  const ocrItems = [
    ["Ngày thi", row.ocr_ngay_thi],
    ["Họ tên", row.ocr_ho_ten],
    ["QR", row.qr_data],
  ].filter(([, value]) => value);

  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>
        <div style={S.mHead}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>📋 {row.file_id}</div>
            <div style={{ fontSize: 12, opacity: .85, marginTop: 2, lineHeight: 1.5 }}>
              SBD: <b>{sbd}</b> &nbsp;|&nbsp; Mã đề: <b>{made}</b> &nbsp;|&nbsp; Ca thi: <b>{cathi || "—"}</b>
              <br />
              CCCD: <b>{cccd || "—"}</b> &nbsp;|&nbsp; Mã CTĐT: <b>{mactdt || "—"}</b> &nbsp;|&nbsp; Tự chọn: <b>{tuchon || "—"}</b>
              {ocrItems.length > 0 && (
                <>
                  <br />
                  {ocrItems.map(([label, value], idx) => (
                    <span key={label}>
                      {idx > 0 && " | "}
                      {label}: <b>{value}</b>
                    </span>
                  ))}
                </>
              )}
              {allowEdit && (
                <span style={{ marginLeft: 10, background: "#fff3", padding: "1px 8px", borderRadius: 10, fontSize: 11 }}>
                  ✏️ Click câu <span style={{ color: "#ffd" }}>sai / trống / invalid</span> để sửa
                </span>
              )}
            </div>
          </div>
          <button style={S.closeBtn} onClick={onClose}>✕</button>
        </div>

        <div style={S.mBody}>
          <div style={S.summRow}>
            {[
              ["✅ Đúng", counts.correct || 0, "#c6efce", "#276221"],
              ["❌ Sai", counts.wrong || 0, "#ffc7ce", "#9c0006"],
              ["— Bỏ trống", counts.empty || 0, "#ffeb9c", "#7d6608"],
              ["⚠️ Không hợp lệ", counts.invalid || 0, "#f4ccff", "#6a0dad"],
              ["🏆 Tổng điểm", detailTotal, "#dbeafe", "#1e40af"],
            ].map(([label, val, bg, color]) => (
              <div key={label} style={{ ...S.sumCard, background: bg, color }}>
                <div style={{ fontSize: 22, fontWeight: 700 }}>{val}</div>
                <div style={{ fontSize: 11, marginTop: 2 }}>{label}</div>
              </div>
            ))}
          </div>

          <div style={S.mCols}>
            <div style={{ flex: "0 0 460px", minWidth: 0 }}>
              <h4 style={S.mSubTitle}>
                Chi tiết từng câu
                {allowEdit && (
                  <span style={{ fontWeight: 400, fontSize: 11, color: "#888", marginLeft: 6 }}>
                    (click câu ❌sai / ○trống / ⚠️invalid để sửa — ✅đúng không thể sửa)
                  </span>
                )}
              </h4>
              {Object.entries(sections).map(([sec, qs]) => {
                const secQs = allQs.filter(q => q.sec === sec);
                return (
                  <div key={sec} style={{ marginBottom: 14 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#555", marginBottom: 6 }}>{sec}</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                      {secQs.map(({ q, nk, i, student, correct, status }) => {
                        const c = {
                          correct: { bg: "#c6efce", bd: "#4caf50", tx: "#276221" },
                          wrong: { bg: "#ffc7ce", bd: "#f44336", tx: "#9c0006" },
                          empty: { bg: "#f5f5f5", bd: "#ccc", tx: "#999" },
                          invalid: { bg: "#f4ccff", bd: "#9c27b0", tx: "#6a0dad" },
                        }[status];

                        const isEditable = allowEdit && status !== "correct";
                        const hasCorrection = corrections && Object.prototype.hasOwnProperty.call(corrections, nk);
                        const corrected = hasCorrection ? corrections[nk] : undefined;
                        const displayValue = hasCorrection ? corrected : student;
                        const originalInvalid = student.length > 1 ? student : "";

                        return (
                          <div key={q} style={{
                            width: 46, padding: "5px 3px", borderRadius: 7,
                            background: hasCorrection ? "#e8f4ff" : c.bg,
                            border: `${isEditable ? "2px" : "1px"} solid ${hasCorrection ? "#2e75b6" : c.bd}`,
                            textAlign: "center",
                            cursor: isEditable ? "pointer" : "default",
                            position: "relative",
                            transition: "opacity .15s",
                          }}
                            title={
                              isEditable
                                ? `C${i}: click để thay đổi (hiện: ${displayValue || "—"})`
                                : status === "correct" ? `C${i}: đúng — không thể sửa` : undefined
                            }
                            onMouseEnter={e => { if (isEditable) e.currentTarget.style.opacity = ".7"; }}
                            onMouseLeave={e => { if (isEditable) e.currentTarget.style.opacity = "1"; }}
                            onClick={() => {
                              if (!isEditable) return;
                              const opts = ["A", "B", "C", "D", ""];
                              if (originalInvalid) opts.push(originalInvalid);
                              const cur = hasCorrection ? corrected : (originalInvalid || student || "");
                              const curIndex = opts.indexOf(cur);
                              const next = opts[(curIndex + 1) % opts.length];
                              onCorrect(nk, next);
                            }}
                          >
                            <div style={{ fontSize: 10, color: "#666" }}>C{i}</div>
                            <div style={{ fontSize: 14, fontWeight: 700, color: hasCorrection ? "#1f4e79" : c.tx }}>
                              {displayValue || "—"}
                            </div>
                            {status !== "correct" && correct && (
                              <div style={{ fontSize: 9, color: "#555", lineHeight: 1 }}>({correct})</div>
                            )}
                            {hasCorrection && (
                              <div style={{
                                position: "absolute", top: -4, right: -4,
                                background: "#2e75b6", color: "#fff",
                                borderRadius: "50%", width: 12, height: 12,
                                fontSize: 8, display: "flex", alignItems: "center", justifyContent: "center"
                              }}>✓</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ flex: 1, minWidth: 260 }}>
              <h4 style={S.mSubTitle}>Phiếu đã nhận dạng</h4>
              {row.checked_image
                ? <img src={`data:image/jpeg;base64,${row.checked_image}`}
                  alt="Phiếu đã chấm"
                  style={{ width: "100%", borderRadius: 8, border: "1px solid #ddd", boxShadow: "0 2px 8px #0002" }} />
                : <div style={{ textAlign: "center", padding: 40, color: "#aaa", background: "#f9f9f9", borderRadius: 8 }}>
                  <div style={{ fontSize: 32 }}>🖼️</div>
                  <p style={{ margin: "8px 0 0" }}>Không tìm thấy ảnh đã xử lý</p>
                </div>
              }
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SeverityBadge({ severity }) {
  const map = {
    high: { label: "🔴 Nghiêm trọng", bg: "#ffc7ce", color: "#9c0006" },
    medium: { label: "🟡 Cần xem", bg: "#ffeb9c", color: "#7d6608" },
    low: { label: "🟢 Ít bỏ trống", bg: "#c6efce", color: "#276221" },
    ok: { label: "✅ Ổn", bg: "#e8f4ff", color: "#1f4e79" },
  };
  const m = map[severity] || map.ok;
  return (
    <span style={{ background: m.bg, color: m.color, borderRadius: 12, padding: "2px 10px", fontSize: 12, fontWeight: 600 }}>
      {m.label}
    </span>
  );
}

// ── Tab: Kiểm tra & Sửa — hiện TẤT CẢ phiếu, lọc được ─────────────────────
function ErrorCheckTab({ result, answers, onSaveCorrections, sections = SECTIONS, scoring }) {
  const [filter, setFilter] = useState("all");
  const [detailRow, setDetailRow] = useState(null);
  const [corrections, setCorrections] = useState({});
  const [saved, setSaved] = useState({});

  if (!result) return (
    <div style={{ textAlign: "center", padding: 60, color: "#aaa" }}>
      📭 Chưa có kết quả. Hãy chấm điểm trước ở tab <b>Đáp Án</b>.
    </div>
  );

  const analyzed = analyzeErrors(result.rows, sections).map((row, rowIndex) => ({ ...row, __rowIndex: rowIndex }));
  const problems = analyzed.filter(r => r.severity !== "ok");
  const totalInvalid = problems.reduce((s, r) => s + r.invalidCount, 0);
  const totalEmpty = problems.reduce((s, r) => s + r.emptyCount, 0);

  const shown =
    filter === "all" ? analyzed :
      filter === "ok" ? analyzed.filter(r => r.severity === "ok") :
        analyzed.filter(r => r.severity === filter);

  const handleCorrect = (fileId, nk, val) => {
    setCorrections(prev => ({
      ...prev,
      [fileId]: { ...(prev[fileId] || {}), [nk]: val }
    }));
  };

  const handleSave = async (row) => {
    const fileId = row.file_id;
    const corr = corrections[fileId] || {};
    if (!Object.keys(corr).length) return;

    try {
      const updatedRow = await onSaveCorrections(row.__rowIndex, corr);
      setCorrections(prev => {
        const next = { ...prev };
        delete next[fileId];
        return next;
      });
      if (detailRow?.file_id === fileId) setDetailRow(updatedRow);
      setSaved(prev => ({ ...prev, [fileId]: true }));
      setTimeout(() => setSaved(prev => ({ ...prev, [fileId]: false })), 2000);
    } catch {
      setSaved(prev => ({ ...prev, [fileId]: false }));
    }
  };

  return (
    <div>
      <div style={{ display: "flex", gap: 12, marginBottom: 18, flexWrap: "wrap" }}>
        {[
          ["⚠️ Phiếu cần xem", problems.length, "#fff3cd", "#856404"],
          ["🚫 Câu tô nhiều ô", totalInvalid, "#f8d7da", "#721c24"],
          ["○ Câu bỏ trống", totalEmpty, "#fff3cd", "#856404"],
          ["📋 Tổng phiếu", result.rows.length, "#d1ecf1", "#0c5460"],
        ].map(([label, val, bg, color]) => (
          <div key={label} style={{ background: bg, color, borderRadius: 10, padding: "12px 18px", flex: 1, minWidth: 120, textAlign: "center" }}>
            <div style={{ fontSize: 24, fontWeight: 700 }}>{val}</div>
            <div style={{ fontSize: 12, marginTop: 2 }}>{label}</div>
          </div>
        ))}
      </div>

      {/* Filter bar — "Tất cả" hiện 100% phiếu */}
      <div style={{ display: "flex", gap: 8, marginBottom: 14, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "#555" }}>Lọc:</span>
        {[
          ["all", `📋 Tất cả (${analyzed.length})`],
          ["high", `🔴 Nghiêm trọng (${analyzed.filter(r => r.severity === "high").length})`],
          ["medium", `🟡 Cần xem (${analyzed.filter(r => r.severity === "medium").length})`],
          ["low", `🟢 Ít bỏ trống (${analyzed.filter(r => r.severity === "low").length})`],
          ["ok", `✅ Ổn (${analyzed.filter(r => r.severity === "ok").length})`],
        ].map(([val, label]) => (
          <button key={val}
            style={{ ...S.btnSmall, ...(filter === val ? { background: "#1f4e79", color: "#fff", borderColor: "#1f4e79" } : {}) }}
            onClick={() => setFilter(val)}>
            {label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div style={{ textAlign: "center", padding: 48, background: "#f0fff4", borderRadius: 12, border: "1px solid #b7efc9" }}>
          <div style={{ fontSize: 48 }}>🎉</div>
          <div style={{ fontWeight: 700, fontSize: 16, marginTop: 8, color: "#276221" }}>Không có phiếu nào trong bộ lọc này!</div>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {shown.map((row, i) => {
              const sbd = [1, 2, 3, 4].map(j => row[`sbd${j}`] || "").join("");
              const fileId = row.file_id;
              const corr = corrections[fileId] || {};
              const numCorr = Object.keys(corr).length;
              return (
                <div key={i} style={{
                  background: "#fff", border: "1px solid #e0e0e0", borderRadius: 10,
                  padding: "14px 16px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap",
                  borderLeft: `4px solid ${row.severity === "high" ? "#f44336" :
                      row.severity === "medium" ? "#ff9800" :
                        row.severity === "low" ? "#4caf50" : "#2196f3"
                    }`
                }}>
                  <div style={{ flex: 1, minWidth: 160 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: "#1f4e79" }}>{fileId}</div>
                    <div style={{ fontSize: 12, color: "#666", marginTop: 2 }}>SBD: <b>{sbd || "—"}</b></div>
                  </div>
                  <SeverityBadge severity={row.severity} />
                  <div style={{ display: "flex", gap: 8, fontSize: 12, color: "#666", flexWrap: "wrap" }}>
                    {row.invalidCount > 0 && (
                      <span style={{ background: "#f4ccff", color: "#6a0dad", borderRadius: 8, padding: "2px 8px" }}>
                        🚫 {row.invalidCount} tô nhiều ô
                      </span>
                    )}
                    {row.emptyCount > 0 && (
                      <span style={{ background: "#ffeb9c", color: "#7d6608", borderRadius: 8, padding: "2px 8px" }}>
                        ○ {row.emptyCount} câu trống
                      </span>
                    )}
                    {numCorr > 0 && (
                      <span style={{ background: "#dbeafe", color: "#1e40af", borderRadius: 8, padding: "2px 8px" }}>
                        ✏️ {numCorr} đã sửa
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button style={S.btnSmall} onClick={() => setDetailRow(row)}>
                      🔍 Xem & Sửa
                    </button>
                    {numCorr > 0 && (
                      <button
                        style={{ ...S.btnSmall, background: saved[fileId] ? "#c6efce" : "#f0f7ff", color: saved[fileId] ? "#276221" : "#1f4e79" }}
                        onClick={() => handleSave(row)}>
                        {saved[fileId] ? "✅ Đã lưu" : "💾 Lưu sửa"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: 16, padding: 12, background: "#f0f7ff", borderRadius: 8, border: "1px solid #d0e4f7", fontSize: 12, color: "#555" }}>
            <b>💡 Hướng dẫn:</b> Click <b>Xem & Sửa</b> → Click vào câu
            {" "}<b style={{ color: "#9c0006" }}>❌ sai</b>,
            {" "}<b style={{ color: "#999" }}>○ bỏ trống</b>, hoặc
            {" "}<b style={{ color: "#6a0dad" }}>⚠️ không hợp lệ</b>
            {" "}để chọn đáp án (A→B→C→D→bỏ trống→giá trị gốc nếu có).
            Câu <b style={{ color: "#276221" }}>✅ đúng</b> không thể sửa để tránh nhầm.
          </div>
        </>
      )}

      {detailRow && (
        <DetailModal
          row={detailRow}
          answers={answers}
          corrections={corrections[detailRow.file_id] || {}}
          sections={sections}
          scoring={scoring}
          onCorrect={(nk, val) => handleCorrect(detailRow.file_id, nk, val)}
          onClose={() => setDetailRow(null)}
          allowEdit={true}
        />
      )}
    </div>
  );
}

function CalibrationWizard({ sampleUrl, areas, formId, pageW = 1000, pageH = 1414, onClose, onSave }) {
  const [step, setStep] = useState(1);
  const [points, setPoints] = useState([]);
  const [warpedImg, setWarpedImg] = useState(null);
  const [gridImg, setGridImg] = useState(null);
  const [testImg, setTestImg] = useState(null);
  const [overlayImg, setOverlayImg] = useState(null);
  const [detected, setDetected] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedPreviewAreaKey, setSelectedPreviewAreaKey] = useState("");
  const [homographyMatrix, setHomographyMatrix] = useState(null);
  const [previewTargetSize, setPreviewTargetSize] = useState({ w: pageW, h: pageH });

  const canvasRef = useRef(null);
  const anchorWrapRef = useRef(null);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });

  const logImageLayout = (label, img) => {
    const wrap = anchorWrapRef.current;
    const imgRect = img?.getBoundingClientRect?.();
    const wrapRect = wrap?.getBoundingClientRect?.();
    console.log("[calibration-layout]", {
      label,
      naturalWidth: img?.naturalWidth,
      naturalHeight: img?.naturalHeight,
      renderedWidth: imgRect?.width,
      renderedHeight: imgRect?.height,
      parentWidth: wrapRect?.width,
      parentHeight: wrapRect?.height,
      parentScrollWidth: wrap?.scrollWidth,
      parentClientWidth: wrap?.clientWidth,
      parentScrollHeight: wrap?.scrollHeight,
      parentClientHeight: wrap?.clientHeight,
    });
  };

  const onCanvasClick = (e) => {
    if (step !== 1 || points.length >= 4) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * pageW;
    const y = ((e.clientY - rect.top) / rect.height) * pageH;
    setPoints([...points, [Math.round(x), Math.round(y)]]);
  };

  const getBase64 = async () => {
    if (!sampleUrl) return "";
    if (sampleUrl.startsWith("data:")) return sampleUrl;
    try {
      const res = await fetch(sampleUrl);
      const blob = await res.blob();
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.readAsDataURL(blob);
      });
    } catch (e) {
      console.error("Base64 convert failed", e);
      return "";
    }
  };

  const nextStep = async () => {
    setError("");
    if (step === 1) {
      if (points.length !== 4) { setError("Vui lòng chọn đủ 4 góc phiếu!"); return; }
      setLoading(true);
      try {
        const base64 = await getBase64();
        if (!base64) throw new Error("Không thể đọc dữ liệu ảnh mẫu");
        const res = await fetch(`${API}/warp-preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: base64, anchor_points: points })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Lỗi server");
        setWarpedImg(data.warped_image);
        setHomographyMatrix(data.homography_matrix || null);
        setPreviewTargetSize({
          w: Number(data.target_width || pageW),
          h: Number(data.target_height || pageH),
        });
        setStep(2);
      } catch (e) { setError(e.message); }
      finally { setLoading(false); }
    } else if (step === 2) {
      setStep(3);
    } else if (step === 3) {
      setStep(4);
    }
  };

  const previewGrid = async (areaIdx) => {
    const area = areas[areaIdx];
    const areaKey = String(area?.id || area?.key || area?.label || areaIdx);
    const payload = {
      image: warpedImg || (await getBase64()),
      area,
      target_width: previewTargetSize.w,
      target_height: previewTargetSize.h,
      homography_matrix: homographyMatrix,
    };
    console.log("[calibration-preview-grid] selected area id", areaKey);
    console.log("[calibration-preview-grid] request payload keys", Object.keys(payload));
    console.log("[calibration-preview-grid] request area", area);
    setSelectedPreviewAreaKey(areaKey);
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API}/calibrate/preview-grid`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
        console.log("[calibration-preview-grid] response keys", Object.keys(data || {}));
      if (!res.ok) {
        const detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail || data);
        throw new Error(detail || "Preview grid backend lỗi");
      }
      if (!data.grid_image) throw new Error("Backend không trả grid_image");
      setGridImg(data.grid_image);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const testDetect = async (file) => {
    setLoading(true);
    setError("");
    try {
      const reader = new FileReader();
      reader.onload = async (e) => {
        const base64 = e.target.result;
        setTestImg(base64);
        const res = await fetch(`${API}/calibrate/test-detect`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ test_image: base64, anchor_points: points, areas, target_width: pageW, target_height: pageH })
        });
        const data = await res.json();
        setOverlayImg(data.overlay_image);
        setDetected(data.detected);
        setLoading(false);
      };
      reader.readAsDataURL(file);
    } catch (e) { setError(e.message); setLoading(false); }
  };

  const saveCalibration = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/calibrate/save`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ form_id: formId, anchor_points: points, areas, target_width: pageW, target_height: pageH })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Lỗi lưu calibration");
      onSave(data);
      onClose();
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  return (
    <div style={S.overlay}>
      <div style={{ ...S.modal, maxWidth: 900 }}>
        <div style={S.mHead}>
          <div style={S.title}>🛠️ OMR Calibration Wizard</div>
          <button style={S.closeBtn} onClick={() => { setGridImg(null); setSelectedPreviewAreaKey(""); setHomographyMatrix(null); onClose(); }}>✕</button>
        </div>
        <div style={S.mBody}>
          <div style={{ display: "flex", gap: 10, marginBottom: 20, justifyContent: "center" }}>
            {[1, 2, 3, 4].map(s => (
              <div key={s} style={{
                width: 32, height: 32, borderRadius: "50%",
                display: "flex", alignItems: "center", justifyContent: "center",
                background: step === s ? "#b71c1c" : (step > s ? "#2e7d32" : "#eee"),
                color: step >= s ? "#fff" : "#999", fontWeight: 700, fontSize: 14
              }}>{s}</div>
            ))}
          </div>

          {step === 1 && (
            <div>
              <h3 style={S.secTitle}>Bước 1: Chọn 4 điểm neo (Anchor Points)</h3>
              <p style={{ fontSize: 13, color: "#666" }}>Click chọn 4 ô đen ở 4 góc của phiếu mẫu theo thứ tự: <b>Góc trên trái → Trên phải → Dưới phải → Dưới trái</b>.</p>
              <div ref={anchorWrapRef} style={{ position: "relative", margin: "0 auto", width: "100%", maxWidth: 720, aspectRatio: `${pageW} / ${pageH}`, overflow: "auto", cursor: "crosshair", border: "1px solid #ddd", background: "#f7f7f7" }}>
                <img src={sampleUrl} alt="Anchor select" 
                     style={{ display: "block", width: "100%", maxWidth: "100%", height: "100%", objectFit: "contain" }}
                     ref={el => { if (el && !imgSize.w) setImgSize({ w: el.clientWidth, h: el.clientHeight }); }}
                     onLoad={e => logImageLayout("anchor", e.currentTarget)}
                     onClick={onCanvasClick}
                />
                <div ref={canvasRef} style={{ position: "absolute", inset: 0 }} onClick={onCanvasClick}>
                  {points.map(([px, py], i) => (
                    <div key={i} style={{
                      position: "absolute", left: `${(px / pageW) * 100}%`, top: `${(py / pageH) * 100}%`,
                      width: 16, height: 16, borderRadius: "50%", background: "#f44336", border: "2px solid #fff",
                      transform: "translate(-50%, -50%)", display: "flex", alignItems: "center", justifyContent: "center",
                      color: "#fff", fontSize: 10, fontWeight: 700, boxShadow: "0 2px 4px #0003"
                    }}>{i + 1}</div>
                  ))}
                </div>
              </div>
              <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between" }}>
                <button style={S.btnDanger} onClick={() => setPoints([])}>Đặt lại</button>
                <button style={S.btnPrimary} onClick={nextStep} disabled={points.length !== 4}>Tiếp theo →</button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <h3 style={S.secTitle}>Bước 2: Kiểm tra lưới bubble</h3>
              <p style={{ fontSize: 13, color: "#666" }}>Hệ thống đã warp ảnh về chuẩn {previewTargetSize.w}x{previewTargetSize.h}. Chọn một vùng OMR để xem lưới bubble dự kiến.</p>
              <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
                {areas.filter(a => a.type === "omr").map((a, i) => {
                  const areaKey = String(a?.id || a?.key || a?.label || i);
                  const selected = selectedPreviewAreaKey === areaKey;
                  return (
                    <button
                      key={areaKey}
                      style={{
                        ...S.btnSmall,
                        ...(selected ? { background: "#1f4e79", color: "#fff", borderColor: "#1f4e79" } : {}),
                      }}
                      onClick={() => previewGrid(areas.indexOf(a))}
                    >
                      👁️ Preview {a.label || a.key}
                    </button>
                  );
                })}
              </div>
              <div style={{ background: "#f9f9f9", padding: 10, borderRadius: 8, border: "1px solid #ddd", textAlign: "center", minHeight: 300 }}>
                {loading ? "⌛ Đang tính toán..." : (
                  gridImg ? <img src={`data:image/jpeg;base64,${gridImg}`} alt="Grid preview" style={{ width: "100%", maxWidth: "100%", height: "auto", objectFit: "contain" }} />
                          : <img src={`data:image/jpeg;base64,${warpedImg}`} alt="Warped" style={{ width: "100%", maxWidth: "100%", height: "auto", objectFit: "contain" }} />
                )}
              </div>
              <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between" }}>
                <button style={S.btnSecondary} onClick={() => setStep(1)}>← Quay lại</button>
                <button style={S.btnPrimary} onClick={nextStep}>Tiếp theo: Thử nghiệm →</button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <h3 style={S.secTitle}>Bước 3: Thử nghiệm trên ảnh thực tế</h3>
              <p style={{ fontSize: 13, color: "#666" }}>Tải lên 1 ảnh bài thi thật để kiểm tra độ chính xác của việc căn chỉnh (Warping + Bubble detection).</p>
              <input type="file" accept="image/*" onChange={e => testDetect(e.target.files[0])} style={{ marginBottom: 14 }} />
              <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 300, background: "#f9f9f9", borderRadius: 8, textAlign: "center", padding: 10 }}>
                  <div style={{ fontSize: 12, marginBottom: 6, fontWeight: 700 }}>Ảnh Overlay Detect (Xanh = Tô, Xám = Trống)</div>
                  {loading ? "⌛ Đang xử lý..." : overlayImg && <img src={`data:image/jpeg;base64,${overlayImg}`} alt="Overlay" style={{ width: "100%", maxWidth: "100%", height: "auto", objectFit: "contain" }} />}
                </div>
                <div style={{ width: 220, background: "#fff", border: "1px solid #eee", borderRadius: 8, padding: 12 }}>
                  <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 8 }}>Kết quả test:</div>
                  <div style={{ maxHeight: 400, overflowY: "auto", fontSize: 11 }}>
                    {Object.entries(detected).length > 0 
                      ? Object.entries(detected).map(([q, v]) => <div key={q} style={{ borderBottom: "1px solid #f0f0f0", padding: "2px 0" }}>{q}: <b>{v}</b></div>)
                      : <span style={{ color: "#aaa" }}>Chưa có dữ liệu</span>}
                  </div>
                </div>
              </div>
              <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between" }}>
                <button style={S.btnSecondary} onClick={() => setStep(2)}>← Quay lại</button>
                <button style={S.btnPrimary} onClick={nextStep}>Tiếp theo: Hoàn tất →</button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div style={{ textAlign: "center", padding: "40px 0" }}>
              <div style={{ fontSize: 48, marginBottom: 20 }}>✅</div>
              <h3 style={S.secTitle}>Sẵn sàng lưu Calibration</h3>
              <p style={{ fontSize: 14, color: "#444" }}>Mẫu phiếu <b>{formId}</b> đã được căn chỉnh thành công.<br/>Từ nay, hệ thống sẽ tự động warp ảnh bài thi về chuẩn trước khi chấm.</p>
              <div style={{ marginTop: 30, display: "flex", gap: 12, justifyContent: "center" }}>
                <button style={S.btnSecondary} onClick={() => setStep(3)}>← Xem lại</button>
                <button style={S.btnPrimary} onClick={saveCalibration} disabled={loading}>{loading ? "⌛ Đang lưu..." : "💾 Lưu & Hoàn tất"}</button>
              </div>
            </div>
          )}

          {error && <div style={{ ...S.error, marginTop: 14 }}>{error}</div>}
        </div>
      </div>
    </div>
  );
}

function OcrTab({ result, images, onFormSaved, initialSampleFile, activeCustomFormId = "" }) {
  const [areas, setAreas] = useState([]);
  const [status, setStatus] = useState("");
  const [ocrStatus, setOcrStatus] = useState(null);
  const [showWizard, setShowWizard] = useState(false);
  const [ocrResult, setOcrResult] = useState(null);
  const [tool, setTool] = useState("ocr");
  const [selectedAreaKey, setSelectedAreaKey] = useState("");
  const [sampleUrl, setSampleUrl] = useState("");
  const [calibratedSampleUrl, setCalibratedSampleUrl] = useState("");
  const [normalizationMode, setNormalizationMode] = useState("raw");
  const [useCropOnMarkers, setUseCropOnMarkers] = useState(false);
  const [areasStaleAfterCalibration, setAreasStaleAfterCalibration] = useState(false);
  const [showCalibrationAreasModal, setShowCalibrationAreasModal] = useState(false);
  const [sampleFile, setSampleFile] = useState(null);
  const [drawStart, setDrawStart] = useState(null);
  const [draftBox, setDraftBox] = useState(null);
  const [dragState, setDragState] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [formName, setFormName] = useState("Mẫu phiếu mới");
  const [activeBuilderFormId, setActiveBuilderFormId] = useState(activeCustomFormId || "");
  const [pageSize, setPageSize] = useState({ w: 1000, h: 1414 });
  const stageRef = useRef(null);
  const sampleInputRef = useRef(null);
  const pageW = pageSize.w;
  const pageH = pageSize.h;
  const formId = formName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "default";
  const builderPreviewUrl = calibratedSampleUrl || sampleUrl;
  const canUseAreas = !areasStaleAfterCalibration;
  const areaStableKey = area => String(area?.id || area?.key || "");
  const selectedIdx = areas.findIndex(area => areaStableKey(area) === selectedAreaKey);
  const selectedArea = selectedIdx >= 0 ? areas[selectedIdx] : null;
  const draggingAreaKey = dragState?.idx >= 0 ? areaStableKey(areas[dragState.idx]) : "";
  const buildLocalPreviewGrid = useCallback((area) => {
    if (!area || area.type !== "omr" || !Array.isArray(area.box) || area.box.length !== 4) {
      return { block: null, bubbles: [] };
    }
    const [x1, y1, x2, y2] = area.box.map(Number);
    const boxW = Math.max(1, x2 - x1);
    const boxH = Math.max(1, y2 - y1);
    const labels = fieldLabelsForArea(area);
    const values = bubbleValuesForArea(area);
    const direction = directionForArea(area);
    const labelCount = Math.max(1, labels.length || physicalCountForArea(area) || Number(area.physicalRows) || 1);
    const valueCount = Math.max(1, values.length || Number(area.physicalCols) || 1);
    const rows = direction === "vertical" ? valueCount : labelCount;
    const cols = direction === "vertical" ? labelCount : valueCount;
    const cellW = boxW / Math.max(1, cols);
    const cellH = boxH / Math.max(1, rows);
    const bw = Math.max(3, Math.min(cellW * 0.7, Number(area.bubbleDimensions?.[0]) || cellW * 0.7));
    const bh = Math.max(3, Math.min(cellH * 0.7, Number(area.bubbleDimensions?.[1]) || cellH * 0.7));
    const bubbles = [];
    for (let labelIdx = 0; labelIdx < labelCount; labelIdx += 1) {
      for (let valueIdx = 0; valueIdx < valueCount; valueIdx += 1) {
        const row = direction === "vertical" ? valueIdx : labelIdx;
        const col = direction === "vertical" ? labelIdx : valueIdx;
        bubbles.push({
          x: x1 + col * cellW + (cellW - bw) / 2,
          y: y1 + row * cellH + (cellH - bh) / 2,
          w: bw,
          h: bh,
          fieldLabel: labels[labelIdx] || `${area.labelPrefix || "q"}${labelIdx + 1}`,
          value: values[valueIdx] || String(valueIdx + 1),
          local: true,
        });
      }
    }
    return { block: { x: x1, y: y1, w: boxW, h: boxH }, bubbles };
  }, []);
  const selectedPreview = selectedArea?.type === "omr" ? buildLocalPreviewGrid(selectedArea) : null;
  useEffect(() => {
    if (activeCustomFormId) setActiveBuilderFormId(activeCustomFormId);
  }, [activeCustomFormId]);
  const normalizeAreaGeometry = useCallback((list) => (list || []).map(area => {
    if (area?.type !== "omr") return area;
    const box = area.box || [0, 0, 0, 0];
    const fieldType = area.fieldType || "QTYPE_MCQ4";
    const inferredSemanticType = area.semanticType || "";
    const preset = OMR_PRESETS[inferredSemanticType] || OMR_PRESETS.CUSTOM;
    const labelMeta = labelMetaFromFieldLabels(area.fieldLabels, preset.labelPrefix);
    const direction = FIELD_TYPE_OPTIONS[fieldType]?.direction || area.direction || "horizontal";
    const physicalRows = Number(area.physicalRows) || (inferredSemanticType ? (direction === "horizontal" ? labelMeta.labelCount : preset.physicalRows) : 0);
    const physicalCols = Number(area.physicalCols) || (inferredSemanticType ? (direction === "vertical" ? labelMeta.labelCount : preset.physicalCols) : 0);
    return {
      ...area,
      semanticType: inferredSemanticType,
      blockName: area.blockName || area.key,
      labelPrefix: area.labelPrefix || labelMeta.labelPrefix,
      labelStart: Number(area.labelStart) || labelMeta.labelStart,
      physicalRows,
      physicalCols,
      labelCount: Number(area.labelCount) || (direction === "vertical" ? physicalCols : physicalRows),
      origin: area.origin || [box[0] || 0, box[1] || 0],
      bubbleDimensions: area.bubbleDimensions || preset.bubbleDimensions,
      bubblesGap: area.bubblesGap || preset.bubblesGap,
      labelsGap: area.labelsGap || preset.labelsGap,
      autoFit: typeof area.autoFit === "boolean" ? area.autoFit : false,
      excludeFromAnswerKey: typeof area.excludeFromAnswerKey === "boolean" ? area.excludeFromAnswerKey : !preset.includeInAnswerKey,
      includeInAnswerKey: typeof area.includeInAnswerKey === "boolean"
        ? area.includeInAnswerKey
        : (typeof area.excludeFromAnswerKey === "boolean" ? !area.excludeFromAnswerKey : preset.includeInAnswerKey),
    };
  }), []);
  const updatePageSizeFromImage = (img) => {
    const w = img?.naturalWidth;
    const h = img?.naturalHeight;
    if (w && h && normalizationMode === "raw") setPageSize({ w, h });
  };

  useEffect(() => {
    fetch(`${API}/ocr-areas`)
      .then(res => res.json())
      .then(data => setAreas(normalizeAreaGeometry(data.areas || [])))
      .catch(() => setStatus("Không tải được cấu hình vùng."));
    fetch(`${API}/ocr-status`)
      .then(res => res.json())
      .then(data => setOcrStatus(data))
      .catch(() => setOcrStatus({ paddleocr: false, message: "Không kiểm tra được OCR backend" }));
  }, [normalizeAreaGeometry]);

  const applyMarkerNormalizationPreview = useCallback(async (imageData) => {
    if (!imageData) return false;
    setStatus("Đang detect marker và căn chỉnh ảnh mẫu...");
    try {
      const res = await fetch(`${API}/marker-normalize-preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: imageData }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Không detect được marker");
      if (!data.marker_detect_success || !data.normalized_image) {
        setNormalizationMode("raw");
        setStatus("Không detect đủ 4 marker. Hãy dùng Calibration Wizard nếu phiếu không có marker hoặc scan quá xấu.");
        return false;
      }
      const targetWidth = Number(data.target_width || 1000);
      const targetHeight = Number(data.target_height || 1414);
      setPageSize({ w: targetWidth, h: targetHeight });
      setCalibratedSampleUrl(`data:image/jpeg;base64,${data.normalized_image}`);
      setNormalizationMode("marker");
      setTestResult(null);
      if (areas.length) {
        setAreasStaleAfterCalibration(true);
        setShowCalibrationAreasModal(true);
      } else {
        setAreasStaleAfterCalibration(false);
      }
      setStatus(`Đã detect marker và căn chỉnh ảnh về ${targetWidth}x${targetHeight}. Hãy vẽ vùng trên ảnh đã căn chỉnh.`);
      return true;
    } catch (e) {
      setNormalizationMode("raw");
      setStatus(`Không detect được marker: ${e.message}. Có thể dùng Calibration Wizard fallback.`);
      return false;
    }
  }, [areas.length]);

  const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("Không đọc được file"));
    reader.readAsDataURL(file);
  });

  const setPreviewFromFile = useCallback(async (file) => {
    setSampleFile(file);
    setTestResult(null);
    setCalibratedSampleUrl("");
    setNormalizationMode("raw");
    setAreasStaleAfterCalibration(false);
    setShowCalibrationAreasModal(false);
    if (sampleUrl && sampleUrl.startsWith("blob:")) URL.revokeObjectURL(sampleUrl);
    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      setStatus("Đang tạo ảnh preview từ PDF...");
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch(`${API}/pdf-preview`, { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Không đọc được PDF");
        const previewDataUrl = `data:${data.mime || "image/png"};base64,${data.image}`;
        setSampleUrl(previewDataUrl);
        setStatus("Đã tạo preview trang đầu PDF.");
        await applyMarkerNormalizationPreview(previewDataUrl);
      } catch (e) {
        setSampleUrl("");
        setStatus(e.message);
      }
      return;
    }
    setSampleUrl(URL.createObjectURL(file));
    try {
      await applyMarkerNormalizationPreview(await readFileAsDataUrl(file));
    } catch (e) {
      setStatus(e.message);
    }
  }, [applyMarkerNormalizationPreview, sampleUrl]);

  useEffect(() => {
    if (sampleUrl || !images?.length) return;
    setPreviewFromFile(initialSampleFile || images[0]);
  }, [images, initialSampleFile, sampleUrl, setPreviewFromFile]);

  const areaColor = type => ({
    ocr: "#9c27b0",
    qr: "#1e88e5",
    open_question: "#f57c00",
    omr: "#2e7d32",
  }[type] || "#9c27b0");

  const areaLabel = type => ({
    ocr: "OCR",
    qr: "QR",
    open_question: "Open",
    omr: "OMR",
  }[type] || "OCR");

  const defaultAreaForTool = (type, idx, box = [100, 100, 300, 160]) => {
    const area = {
      key: `${type}_${idx}`,
      label: `${areaLabel(type)}-${idx}`,
      type,
      box,
      lang: "vi",
    };
    if (type === "omr") {
      const previousOmrBlocks = areas.filter(a => a.type === "omr").length;
      const start = previousOmrBlocks * 10 + 1;
      const preset = OMR_PRESETS.MCQ4;
      return fitGridToBox({
        ...area,
        key: `omr_${idx}`,
        semanticType: preset.semanticType,
        blockName: `OMR_Block_${idx}`,
        label: `OMR-${idx}`,
        labelPrefix: preset.labelPrefix,
        labelStart: start,
        physicalRows: preset.physicalRows,
        physicalCols: preset.physicalCols,
        labelCount: preset.physicalRows,
        origin: [box[0], box[1]],
        direction: FIELD_TYPE_OPTIONS[preset.fieldType].direction,
        fieldType: preset.fieldType,
        fieldLabels: makeFieldLabels(preset.labelPrefix, start, preset.physicalRows),
        fieldLabelsManual: false,
        bubbleValues: "",
        bubblesGap: preset.bubblesGap,
        labelsGap: preset.labelsGap,
        bubbleDimensions: preset.bubbleDimensions,
        autoFit: true,
        emptyValue: "",
        excludeFromAnswerKey: !preset.includeInAnswerKey,
        includeInAnswerKey: preset.includeInAnswerKey,
      });
    }
    return area;
  };

  const pointFromEvent = e => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = Math.round(Math.max(0, Math.min(pageW, ((e.clientX - rect.left) / rect.width) * pageW)));
    const y = Math.round(Math.max(0, Math.min(pageH, ((e.clientY - rect.top) / rect.height) * pageH)));
    return { x, y };
  };

  const normalizeBox = (a, b) => [
    Math.min(a.x, b.x),
    Math.min(a.y, b.y),
    Math.max(a.x, b.x),
    Math.max(a.y, b.y),
  ];

  const clampBox = box => {
    const [x1, y1, x2, y2] = box;
    const w = Math.max(8, x2 - x1);
    const h = Math.max(8, y2 - y1);
    const nx1 = Math.max(0, Math.min(pageW - w, x1));
    const ny1 = Math.max(0, Math.min(pageH - h, y1));
    return [Math.round(nx1), Math.round(ny1), Math.round(nx1 + w), Math.round(ny1 + h)];
  };

  const resizeBox = (box, handle, p) => {
    let [x1, y1, x2, y2] = box;
    if (handle.includes("w")) x1 = p.x;
    if (handle.includes("e")) x2 = p.x;
    if (handle.includes("n")) y1 = p.y;
    if (handle.includes("s")) y2 = p.y;
    const normalized = [
      Math.max(0, Math.min(x1, x2)),
      Math.max(0, Math.min(y1, y2)),
      Math.min(pageW, Math.max(x1, x2)),
      Math.min(pageH, Math.max(y1, y2)),
    ];
    if (normalized[2] - normalized[0] < 8) normalized[2] = normalized[0] + 8;
    if (normalized[3] - normalized[1] < 8) normalized[3] = normalized[1] + 8;
    return normalized;
  };

  const startAreaDrag = (e, idx, mode, handle = "") => {
    e.preventDefault();
    e.stopPropagation();
    const p = pointFromEvent(e);
    if (!p) return;
    setSelectedAreaKey(areaStableKey(areas[idx]));
    setDragState({ idx, mode, handle, start: p, box: [...(areas[idx].box || [0, 0, 0, 0])] });
  };

  const onStageMouseDown = e => {
    if (!sampleUrl || dragState || e.target.dataset.area === "true" || e.target.dataset.handle === "true") return;
    const p = pointFromEvent(e);
    if (!p) return;
    setDrawStart(p);
    setDraftBox([p.x, p.y, p.x, p.y]);
  };

  const onStageMouseMove = e => {
    if (dragState) {
      const p = pointFromEvent(e);
      if (!p) return;
      const dx = p.x - dragState.start.x;
      const dy = p.y - dragState.start.y;
      const nextBox = dragState.mode === "move"
        ? clampBox([
          dragState.box[0] + dx,
          dragState.box[1] + dy,
          dragState.box[2] + dx,
          dragState.box[3] + dy,
        ])
        : resizeBox(dragState.box, dragState.handle, p);
      setAreas(prev => prev.map((area, i) => {
        if (i !== dragState.idx) return area;
        const patch = { ...area, box: nextBox };
        if (area.type === "omr") {
          if (!area.originEdited) patch.origin = [nextBox[0], nextBox[1]];
        }
        return patch;
      }));
      return;
    }
    if (!drawStart) return;
    const p = pointFromEvent(e);
    if (!p) return;
    setDraftBox(normalizeBox(drawStart, p));
  };

  const autoSaveAndExtract = async nextAreas => {
    setStatus("Đang tự lưu vùng và đọc OCR/QR...");
    try {
      const savedAreas = await saveAreasToBackend(nextAreas);
      const data = await extractOcrForAreas(savedAreas);
      setStatus(data ? `Đã tự lưu vùng và đọc OCR/QR cho ${data.count || 0} ảnh.` : "Đã tự lưu vùng. Chưa có ảnh upload để đọc OCR/QR.");
    } catch (e) {
      setStatus(e.message);
    }
  };

  const onStageMouseUp = e => {
    if (dragState) {
      const p = pointFromEvent(e);
      const dx = p ? p.x - dragState.start.x : 0;
      const dy = p ? p.y - dragState.start.y : 0;
      const finalBox = dragState.mode === "move"
        ? clampBox([
          dragState.box[0] + dx,
          dragState.box[1] + dy,
          dragState.box[2] + dx,
          dragState.box[3] + dy,
        ])
        : (p ? resizeBox(dragState.box, dragState.handle, p) : dragState.box);
      setAreas(prev => prev.map((area, i) => {
        if (i !== dragState.idx) return area;
        const next = { ...area, box: finalBox };
        if (area.type === "omr") {
          if (!area.originEdited) next.origin = [finalBox[0], finalBox[1]];
          return area.autoFit !== false ? syncPhysicalGrid(next, { fieldLabelsManual: false }) : next;
        }
        return next;
      }));
      setDragState(null);
      return;
    }
    if (!drawStart || !draftBox) return;
    const p = pointFromEvent(e);
    const box = p ? normalizeBox(drawStart, p) : draftBox;
    setDrawStart(null);
    setDraftBox(null);
    if (Math.abs(box[2] - box[0]) < 8 || Math.abs(box[3] - box[1]) < 8) return;
    const idx = areas.length + 1;
    const newArea = defaultAreaForTool(tool, idx, box);
    const next = [...areas, newArea];
    setAreas(next);
    if (areasStaleAfterCalibration) {
      setAreasStaleAfterCalibration(false);
      setStatus("Đã thêm vùng mới trên ảnh đã căn chỉnh. Kiểm tra lại các vùng cũ trước khi áp dụng template.");
    }
    setSelectedAreaKey(areaStableKey(newArea));
    autoSaveAndExtract(next);
  };

  const updateArea = (idx, patch) => {
    setAreas(prev => prev.map((area, i) => i === idx ? { ...area, ...patch } : area));
    if (areasStaleAfterCalibration) setAreasStaleAfterCalibration(false);
  };

  const updateBox = (idx, boxIdx, value) => {
    setAreas(prev => prev.map((area, i) => {
      if (i !== idx) return area;
      const box = [...(area.box || [0, 0, 0, 0])];
      box[boxIdx] = Number(value);
      const next = { ...area, box };
      return area.type === "omr" && area.autoFit !== false ? syncPhysicalGrid(next) : next;
    }));
    if (areasStaleAfterCalibration) setAreasStaleAfterCalibration(false);
  };

  const saveAreasToBackend = async nextAreas => {
    const preparedAreas = (nextAreas || []).map(area => (
      area.type === "omr" && area.autoFit !== false ? syncPhysicalGrid(area, { fieldLabelsManual: false }) : area
    ));
    const res = await fetch(`${API}/ocr-areas`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ areas: preparedAreas }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Không lưu được vùng");
    const normalizedAreas = normalizeAreaGeometry(data.areas || []);
    setAreas(normalizedAreas);
    return normalizedAreas;
  };

  const extractOcrForAreas = async nextAreas => {
    if (!builderPreviewUrl && !images?.length) return null;
    const fd = new FormData();
    if (builderPreviewUrl) {
      const previewRes = await fetch(builderPreviewUrl);
      const previewBlob = await previewRes.blob();
      const previewName = builderPreviewUrl === calibratedSampleUrl
        ? "current-normalized-preview.png"
        : "current-preview.png";
      fd.append("images", previewBlob, previewName);
    } else {
      images.forEach(img => fd.append("images", img));
    }
    fd.append("areas", JSON.stringify(nextAreas));
    fd.append("page_width", String(pageW));
    fd.append("page_height", String(pageH));
    const res = await fetch(`${API}/ocr-extract`, { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Không đọc được OCR/QR");
    setOcrResult(data);
    return data;
  };

  const addArea = () => {
    const newArea = defaultAreaForTool(tool, areas.length + 1);
    setAreas(prev => ([
      ...prev,
      newArea,
    ]));
    if (areasStaleAfterCalibration) {
      setAreasStaleAfterCalibration(false);
      setStatus("Đã thêm vùng mới trên ảnh đã căn chỉnh. Kiểm tra lại các vùng cũ trước khi áp dụng template.");
    }
    setSelectedAreaKey(areaStableKey(newArea));
  };

  const updateOmrNumber = (idx, key, value) => {
    updateArea(idx, { [key]: Number(value), autoFit: false });
  };

  const updateBubbleDimension = (idx, dimIdx, value) => {
    setAreas(prev => prev.map((area, i) => {
      if (i !== idx) return area;
      const dims = [...(area.bubbleDimensions || [19, 19])];
      dims[dimIdx] = Number(value);
      return { ...area, bubbleDimensions: dims, autoFit: false };
    }));
    if (areasStaleAfterCalibration) setAreasStaleAfterCalibration(false);
  };

  const updateOrigin = (idx, originIdx, value) => {
    setAreas(prev => prev.map((area, i) => {
      if (i !== idx) return area;
      const origin = [...(area.origin || area.box || [0, 0])].slice(0, 2);
      origin[originIdx] = Number(value);
      return { ...area, origin, originEdited: true, autoFit: false };
    }));
    if (areasStaleAfterCalibration) setAreasStaleAfterCalibration(false);
  };

  const validateOmrAreas = (list) => {
    const errors = [];
    const usedLabels = new Set();
    const usedBlockNames = new Set();
    list.forEach((a) => {
      if (a.type !== "omr") return;
      const blockName = String(a.blockName || a.key || "").trim();
      const labels = fieldLabelsForArea(a);
      const values = bubbleValuesForArea(a);
      const [ox, oy] = a.origin || a.box || [];
      const [bw, bh] = a.bubbleDimensions || [];
      if (!blockName) errors.push(`${a.label || a.key}: thiếu blockName`);
      if (blockName && usedBlockNames.has(blockName)) errors.push(`${blockName}: blockName bị trùng`);
      if (blockName) usedBlockNames.add(blockName);
      if (!labels.length) errors.push(`${blockName || a.label || a.key}: thiếu fieldLabels`);
      if (!values.length) errors.push(`${blockName || a.label || a.key}: thiếu bubbleValues hoặc fieldType`);
      if (ox === undefined || oy === undefined || Number(ox) < 0 || Number(oy) < 0) errors.push(`${blockName || a.label || a.key}: origin không hợp lệ`);
      if (Number(bw) <= 0 || Number(bh) <= 0) errors.push(`${blockName || a.label || a.key}: bubbleDimensions phải > 0`);
      if (Number(a.bubblesGap || 0) <= 0 || Number(a.labelsGap || 0) <= 0) errors.push(`${blockName || a.label || a.key}: gaps phải > 0`);
      const preview = buildLocalPreviewGrid(a);
      const outside = (preview?.bubbles || []).filter(bubble => bubbleOutsideBox(bubble, a.box));
      if (a.autoFit !== false && outside.length) {
        const first = outside[0];
        errors.push(`${blockName || a.label || a.key}: autoFit=true nhưng bubble ${first.fieldLabel}:${first.value} vượt box`);
      }
      labels.forEach(label => {
        if (usedLabels.has(label)) errors.push(`${blockName || a.label || a.key}: fieldLabel trùng ${label}`);
        usedLabels.add(label);
      });
    });
    return errors;
  };

  const applyOmrTemplate = async () => {
    if (areasStaleAfterCalibration) {
      setStatus("Ảnh đã được căn chỉnh, các vùng cũ có thể không còn khớp. Hãy chỉnh lại hoặc vẽ thêm vùng trước khi áp dụng OMR template.");
      return;
    }
    const validationErrors = validateOmrAreas(areas);
    if (validationErrors.length) {
      alert("Lỗi cấu hình OMR:\n\n" + validationErrors.join("\n") + "\n\nVui lòng kiểm tra blockName, fieldLabels, fieldType/bubbleValues và geometry.");
      return;
    }
    setStatus("Đang lưu OMR template...");
    try {
      const savedAreas = await saveAreasToBackend(areas);
      const formId = formName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "default";
      const res = await fetch(`${API}/template-from-areas`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          areas: savedAreas,
          form_id: formId,
          form_name: formName,
          target_width: pageW,
          target_height: pageH,
          normalized: normalizationMode === "marker" || normalizationMode === "manual",
          calibrated: normalizationMode === "marker" || normalizationMode === "manual",
          useCropOnMarkers,
          use_crop_on_markers: useCropOnMarkers,
          use_markers: useCropOnMarkers,
          marker_type: useCropOnMarkers ? "square" : "",
          normalization_mode: normalizationMode === "manual" ? "manual" : "marker",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = data.detail;
        if (detail?.errors) throw new Error(`${detail.message || "Template OMR không hợp lệ"}:\n${detail.errors.join("\n")}`);
        throw new Error(typeof detail === "string" ? detail : "Không tạo được template OMR");
      }
      setActiveBuilderFormId(data.form_id || formId);
      setStatus(`Đã lưu form "${data.form_name}" với ${Object.keys(data.template?.fieldBlocks || {}).length} vùng. Quay lại Upload để chọn mẫu này.`);
      onFormSaved?.(data);
    } catch (e) {
      setStatus(e.message);
    }
  };

  const loadCustomFormIntoBuilder = async (id) => {
    if (!id) return null;
    setStatus("Đang tải mẫu phiếu...");
    try {
      const res = await fetch(`${API}/custom-forms/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `Không tải được mẫu ${id}`);
      const loadedAreas = normalizeAreaGeometry(data.areas || []);
      const meta = data.meta || {};
      setAreas(loadedAreas);
      setSelectedAreaKey(loadedAreas[0] ? areaStableKey(loadedAreas[0]) : "");
      setFormName(data.name || meta.name || id);
      setActiveBuilderFormId(data.id || id);
      setAreasStaleAfterCalibration(false);
      setUseCropOnMarkers(Boolean(meta.useCropOnMarkers || meta.use_crop_on_markers || meta.use_markers));
      if (meta.target_width && meta.target_height) {
        setPageSize({ w: Number(meta.target_width), h: Number(meta.target_height) });
      } else if (Array.isArray(data.template?.pageDimensions) && data.template.pageDimensions.length >= 2) {
        setPageSize({ w: Number(data.template.pageDimensions[0]), h: Number(data.template.pageDimensions[1]) });
      }
      if (data.calibration?.anchor_points) setNormalizationMode("manual");
      setStatus(`Đã load mẫu "${data.name || meta.name || id}" với ${loadedAreas.length} vùng.`);
      return data;
    } catch (e) {
      setStatus(e.message);
      return null;
    }
  };

  useEffect(() => {
    if (!activeCustomFormId || activeCustomFormId === activeBuilderFormId) return;
    loadCustomFormIntoBuilder(activeCustomFormId);
    // Load is intentionally keyed by the parent-selected form id only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCustomFormId]);

  const saveAreas = async () => {
    setStatus("Đang lưu vùng và đọc OCR/QR...");
    try {
      const savedAreas = await saveAreasToBackend(areas);
      const data = await extractOcrForAreas(savedAreas);
      setStatus(data ? `Đã lưu vùng và đọc OCR/QR cho ${data.count || 0} ảnh.` : "Đã lưu vùng. Chưa có ảnh upload để đọc OCR/QR.");
    } catch (e) {
      setStatus(e.message);
    }
  };

  const extractOcrNow = async () => {
    if (!builderPreviewUrl && !images?.length) {
      setStatus("Chưa có ảnh mẫu hoặc ảnh upload để đọc OCR/QR.");
      return;
    }
    setStatus(builderPreviewUrl ? "Đang đọc OCR/QR trên ảnh đang hiển thị trong Form Builder..." : "Đang đọc OCR/QR trên ảnh đã upload...");
    try {
      const data = await extractOcrForAreas(areas);
      setStatus(`Đã đọc OCR/QR cho ${data.count || 0} ảnh.`);
    } catch (e) {
      setStatus(e.message);
    }
  };

  const onSamplePick = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreviewFromFile(file);
    e.target.value = "";
  };

  const testSelectedArea = async () => {
    if (areasStaleAfterCalibration) {
      setTestResult({ error: "Ảnh đã được căn chỉnh, các vùng cũ có thể không còn khớp. Hãy chỉnh lại hoặc vẽ thêm vùng trước khi test." });
      return;
    }
    if (!selectedAreaKey) {
      setTestResult({ error: "Chưa chọn vùng để test." });
      return;
    }
    const area = areas.find(item => areaStableKey(item) === selectedAreaKey);
    if (!area) {
      setTestResult({ error: `Không tìm thấy vùng đã chọn: ${selectedAreaKey}` });
      return;
    }
    if (!builderPreviewUrl) {
      setTestResult({ error: "Chưa có ảnh mẫu để test." });
      return;
    }
    setTestResult({ loading: true });
    try {
      const previewRes = await fetch(builderPreviewUrl);
      const previewBlob = await previewRes.blob();
      console.log("[ocr-test]", {
        selectedAreaKey,
        selectedIndex: selectedIdx,
        areaFoundByKey: area,
        areaKey: area.key,
        areaType: area.type,
        areaBox: area.box,
        displayName: area.label || area.name || area.key,
        pageW,
        pageH,
        imageSource: builderPreviewUrl === calibratedSampleUrl ? "builderPreviewUrl:calibrated" : "builderPreviewUrl:sample",
      });
      const fd = new FormData();
      fd.append("image", previewBlob, "current-preview.png");
      fd.append("area", JSON.stringify(area));
      fd.append("page_width", String(pageW));
      fd.append("page_height", String(pageH));
      fd.append("fast", "true");
      const res = await fetch(`${API}/ocr-test`, { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Test OCR lỗi");
      setTestResult(data);
    } catch (e) {
      setTestResult({ error: e.message });
    }
  };

  const isStaticOcrArea = area => {
    const text = `${area.key || ""} ${area.label || ""}`.toLowerCase();
    return [
      "tieu_de",
      "tiêu đề",
      "chuong trinh dao tao",
      "chương trình đào tạo",
      "mã chương trình",
      "ma chuong trinh",
    ].some(term => text.includes(term));
  };

  const fieldsFromAreas = areas
    .filter(area => ["ocr", "qr", "open_question"].includes(area.type || "ocr"))
    .filter(area => !isStaticOcrArea(area))
    .map(area => [area.key, area.label || area.key]);
  const fields = [
    ["__cccd", "CCCD (OMR)"],
    ["__sbd", "SBD (OMR)"],
    ...fieldsFromAreas,
    ["qr_data", "QR toàn trang"],
    ["ocr_provider", "OCR engine"],
  ];
  const uniqueFields = fields.filter(([key], idx) => fields.findIndex(([k]) => k === key) === idx);
  const shownResult = ocrResult || result;
  const displayField = (row, key) => {
    if (key === "__cccd") return Array.from({ length: 12 }, (_, i) => row[`cccd${i + 1}`] || "").join("");
    if (key === "__sbd") return [1, 2, 3, 4].map(i => row[`sbd${i}`] || "").join("");
    return row[key] || "";
  };

	  return (
	    <div>
	      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
	      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <div style={S.statCard}>
          <div style={S.statLabel}>OCR engines</div>
          <div style={S.statVal}>{ocrStatus?.easyocr || ocrStatus?.paddleocr ? "OK" : "—"}</div>
          <div style={S.statSub}>{ocrStatus?.message || "đang kiểm tra..."}</div>
        </div>
        <div style={S.statCard}>
          <div style={S.statLabel}>Vùng</div>
          <div style={S.statVal}>{areas.length}</div>
          <div style={S.statSub}>OCR / QR / OMR / Open</div>
        </div>
        <div style={S.statCard}>
          <div style={S.statLabel}>Kết quả</div>
          <div style={S.statVal}>{shownResult?.rows?.length || 0}</div>
          <div style={S.statSub}>{ocrResult ? "ảnh đã đọc OCR/QR" : "phiếu đã chấm"}</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(260px,320px)", gap: 14, alignItems: "start", overflowX: "auto" }}>
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
            {["ocr", "qr", "open_question", "omr"].map(t => (
              <button key={t}
                style={{ ...S.btnSmall, ...(tool === t ? { background: areaColor(t), borderColor: areaColor(t), color: "#fff" } : {}) }}
                onClick={() => setTool(t)}>
                {areaLabel(t)}
              </button>
            ))}
            <button style={S.btnSmall} onClick={() => sampleInputRef.current?.click()}>Chọn ảnh/PDF mẫu</button>
            <input ref={sampleInputRef} type="file" accept="image/*,.pdf,application/pdf" style={{ display: "none" }} onChange={onSamplePick} />
          </div>

          <div
            ref={stageRef}
            style={{ ...S.templateStage, aspectRatio: `${pageW} / ${pageH}` }}
            onMouseDown={onStageMouseDown}
            onMouseMove={onStageMouseMove}
            onMouseUp={onStageMouseUp}
            onMouseLeave={() => { setDrawStart(null); setDraftBox(null); setDragState(null); }}
            onMouseUpCapture={() => { if (dragState) setDragState(null); }}
          >
            {builderPreviewUrl ? (
              <img src={builderPreviewUrl} alt="Ảnh mẫu template" draggable={false} style={S.templateImage} onLoad={e => updatePageSizeFromImage(e.currentTarget)} />
            ) : (
              <div style={{ padding: 50, textAlign: "center", color: "#999" }}>Chọn ảnh mẫu hoặc upload ảnh ở tab Upload.</div>
            )}
	            {areas.map((area, idx) => {
	              const [x1, y1, x2, y2] = area.box || [0, 0, 0, 0];
	              const color = areaColor(area.type || "ocr");
	              const isSelected = areaStableKey(area) === selectedAreaKey;
	              const isDraggingArea = dragState?.idx === idx;
	              return (
	                <button key={`${area.key}-${idx}`} data-area="true"
	                  style={{
	                    ...S.areaBox,
                    left: `${(x1 / pageW) * 100}%`,
                    top: `${(y1 / pageH) * 100}%`,
	                    width: `${((x2 - x1) / pageW) * 100}%`,
	                    height: `${((y2 - y1) / pageH) * 100}%`,
	                    borderColor: color,
	                    borderStyle: isDraggingArea || area.type === "omr" || areasStaleAfterCalibration ? "dashed" : "solid",
	                    background: isDraggingArea ? "transparent" : (isSelected ? `${color}33` : `${color}1f`),
	                    opacity: areasStaleAfterCalibration ? 0.45 : 1,
	                    pointerEvents: "auto",
	                  }}
                  onMouseDown={e => startAreaDrag(e, idx, "move")}
                  onClick={e => {
                    e.stopPropagation();
                    console.log("[area-select]", {
                      selectedIndex: idx,
                      key: area.key,
                      type: area.type,
                      box: area.box,
                      displayName: area.label || area.name || area.key,
                      name: area.name,
                    });
                    setSelectedAreaKey(areaStableKey(area));
                  }}>
                  <span style={{ ...S.areaTag, background: color }}>
                    {area.type === "omr" && area.fieldLabels ? area.fieldLabels : (area.label || area.key)}
                  </span>
                  {area.key === "OCR-22" || area.key === "ocr_22" || area.label === "OCR-22" || isSelected ? (
                    <span style={{ ...S.areaTag, top: "100%", marginTop: 4, background: "#111", fontSize: 10 }}>
                      {x1},{y1},{x2},{y2}
                    </span>
                  ) : null}
                  {isSelected && ["nw", "ne", "sw", "se"].map(handle => (
                    <span key={handle}
                      data-handle="true"
                      style={{ ...S.resizeHandle, ...S[`resize${handle.toUpperCase()}`] }}
                      onMouseDown={e => startAreaDrag(e, idx, "resize", handle)}
                    />
                  ))}
                </button>
              );
            })}
		            {!showWizard && areas.filter(area => area.type === "omr").flatMap((area, areaIdx) => {
	              const areaKey = areaStableKey(area);
	              if (draggingAreaKey && areaKey === draggingAreaKey) return [];
	              const activePreview = buildLocalPreviewGrid(area);
	              if (!activePreview?.bubbles?.length) return [];
	              const isSelectedPreview = areaKey === selectedAreaKey;
	              const [boxX1, boxY1, boxX2, boxY2] = area.box || [0, 0, 0, 0];
	              const boxW = Math.max(1, boxX2 - boxX1);
	              const boxH = Math.max(1, boxY2 - boxY1);
	              const block = activePreview.block;
	              const children = [];
	              if (block) {
	                children.push(
                  <span
                    key={`preview-block-${areaKey}-${areaIdx}`}
                    style={{
                      position: "absolute",
                      left: `${((block.x - boxX1) / boxW) * 100}%`,
                      top: `${((block.y - boxY1) / boxH) * 100}%`,
                      width: `${(block.w / boxW) * 100}%`,
                      height: `${(block.h / boxH) * 100}%`,
                      border: `2px solid ${isSelectedPreview ? "#1b5e20" : "#558b2f"}`,
                      boxSizing: "border-box",
                      pointerEvents: "none",
                      zIndex: 3,
                    }}
	                  />
	                );
	              }
	              activePreview.bubbles.filter(bubble => previewBubbleVisibleForArea(area, bubble)).forEach((bubble, bubbleIdx) => {
	                const showText = bubble.w >= 16 && bubble.h >= 14;
	                const isOutsideBox = bubbleOutsideBox(bubble, area.box);
	                const warnColor = area.autoFit === false ? "#f9a825" : "#d32f2f";
	                if (isOutsideBox && area.autoFit !== false) {
	                  console.warn("[omr-preview] bubble outside box while autoFit=true", {
	                    areaKey,
	                    fieldLabel: bubble.fieldLabel,
                    value: bubble.value,
                    bubble,
                    box: area.box,
                  });
                }
                children.push(
                  <span
                    key={`preview-bubble-${areaKey}-${bubbleIdx}`}
                    title={`${bubble.fieldLabel}:${bubble.value}`}
                    style={{
                      position: "absolute",
                      left: `${((bubble.x - boxX1) / boxW) * 100}%`,
                      top: `${((bubble.y - boxY1) / boxH) * 100}%`,
                      width: `${(bubble.w / boxW) * 100}%`,
	                      height: `${(bubble.h / boxH) * 100}%`,
	                      border: `1.5px solid ${isOutsideBox ? warnColor : (isSelectedPreview ? "#00a152" : "#2e7d32")}`,
	                      background: isOutsideBox
	                        ? (area.autoFit === false ? "rgba(249, 168, 37, 0.22)" : "rgba(211, 47, 47, 0.18)")
	                        : (isSelectedPreview ? "rgba(0, 200, 83, 0.18)" : "rgba(46, 125, 50, 0.10)"),
	                      color: isOutsideBox ? warnColor : "#0b4f22",
                      fontSize: 9,
                      lineHeight: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      boxSizing: "border-box",
                      pointerEvents: "none",
                      zIndex: 4,
                      overflow: "hidden",
                    }}>
	                    {showText ? bubble.value : ""}
	                    <span style={{
                      position: "absolute",
                      left: "50%",
                      top: "50%",
                      width: 3,
                      height: 3,
                      marginLeft: -1.5,
                      marginTop: -1.5,
                      borderRadius: "50%",
	                      background: "#00a152",
	                    }} />
	                  </span>
	                );
	              });
	              return [
	                <span
                  key={`preview-clip-${areaKey}-${areaIdx}`}
                  style={{
                    position: "absolute",
                    left: `${(boxX1 / pageW) * 100}%`,
                    top: `${(boxY1 / pageH) * 100}%`,
                    width: `${(boxW / pageW) * 100}%`,
                    height: `${(boxH / pageH) * 100}%`,
                    overflow: "hidden",
                    pointerEvents: "none",
                    zIndex: 4,
                  }}
                >
                  {children}
                </span>
              ];
            })}
            {draftBox && (
              <div style={{
                ...S.areaBox,
                left: `${(draftBox[0] / pageW) * 100}%`,
                top: `${(draftBox[1] / pageH) * 100}%`,
                width: `${((draftBox[2] - draftBox[0]) / pageW) * 100}%`,
                height: `${((draftBox[3] - draftBox[1]) / pageH) * 100}%`,
                borderColor: areaColor(tool),
                background: `${areaColor(tool)}22`,
              }} />
            )}
          </div>
        </div>

        <div style={S.sidePanel}>
          <h3 style={{ ...S.secTitle, marginTop: 0 }}>Define Areas</h3>
          <div style={{ fontSize: 12, color: "#666", lineHeight: 1.5 }}>
            Kéo trên ảnh để tạo vùng. Tọa độ lưu theo template <b>{pageW}x{pageH}</b>.
          </div>
          {calibratedSampleUrl && (
            <div style={{ marginTop: 8, padding: 10, background: "#fff8e1", border: "1px solid #f0c36d", borderRadius: 8, color: "#6d4c00", fontSize: 12, lineHeight: 1.45 }}>
              {areasStaleAfterCalibration
                ? "Ảnh đã được căn chỉnh, các vùng cũ có thể không còn khớp. Test vùng và Áp dụng OMR template đang bị khóa cho tới khi bạn chỉnh lại hoặc vẽ thêm vùng."
                : normalizationMode === "marker"
                  ? "Đã căn chỉnh ảnh bằng marker. Hãy vẽ vùng trên ảnh đã căn chỉnh."
                  : "Sau khi calibration, hãy vẽ/lưu lại các vùng OMR trên ảnh đã căn chỉnh."}
            </div>
          )}
          <label style={S.smallLabel}>Tên form/mẫu phiếu khác</label>
          <input style={S.textIn} value={formName} onChange={e => setFormName(e.target.value)} placeholder="VD: Phiếu thi tuyển sinh 2026" />
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 10, fontSize: 12, color: "#1f4e79", lineHeight: 1.35 }}>
            <input
              type="checkbox"
              checked={useCropOnMarkers}
              onChange={e => setUseCropOnMarkers(e.target.checked)}
              style={{ marginTop: 2 }}
            />
            <span>
              <b>Dùng marker CropOnMarkers khi chấm</b>
              <br />
              Tắt mặc định cho form đã vẽ trên ảnh normalized/warped. Chỉ bật nếu phiếu raw cần core detect marker lại khi chấm.
            </span>
          </label>
          <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={S.btnSmall} onClick={addArea}>+ Thêm vùng</button>
            <button style={{ ...S.btnSecondary, ...(canUseAreas ? {} : S.btnDisabled) }} onClick={testSelectedArea} disabled={!canUseAreas}>Test vùng</button>
            <button style={S.btnSecondary} onClick={extractOcrNow}>Đọc OCR/QR ngay</button>
            <button style={S.btnPrimary} onClick={saveAreas}>Lưu JSON</button>
            <button style={{ ...S.btnPrimary, background: "#2e7d32", ...(canUseAreas ? {} : S.btnDisabled) }} onClick={applyOmrTemplate} disabled={!canUseAreas}>Áp dụng OMR template</button>
            <button style={{ ...S.btnSmall, background: "#f0f7ff", color: "#1f4e79", borderColor: "#2e75b6" }} 
                    onClick={() => setShowWizard(true)} disabled={!sampleFile}>
              🛠️ Calibrate Wizard
            </button>
          </div>
          {selectedArea?.type === "omr" && (
            <div style={{ marginTop: 12, padding: 10, background: "#f0fff4", border: "1px solid #b7efc9", borderRadius: 8, fontSize: 12 }}>
              <div style={{ fontWeight: 700, color: "#276221", marginBottom: 8 }}>Cấu hình vùng OMR/Bubble</div>
              <label style={S.smallLabel}>Loại vùng nghiệp vụ</label>
              <select
                style={S.textIn}
                value={selectedArea.semanticType || "CUSTOM"}
                onChange={e => updateArea(selectedIdx, withSemanticPreset(selectedArea, e.target.value))}
              >
                {Object.values(OMR_PRESETS).map(preset => (
                  <option key={preset.semanticType} value={preset.semanticType}>{preset.label}</option>
                ))}
              </select>
              <label style={S.smallLabel}>Block name</label>
              <input style={S.textIn} value={selectedArea.blockName || selectedArea.key || ""} onChange={e => updateArea(selectedIdx, { blockName: e.target.value })} placeholder="VD: BatBuoc_Toan hoặc SBD" />
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr 0.8fr", gap: 8, marginTop: 8 }}>
                <div>
                  <label style={S.smallLabel}>Prefix label</label>
                  <input
                    style={S.textIn}
                    value={selectedArea.labelPrefix || ""}
                    onChange={e => {
                      const labelPrefix = e.target.value;
                      updateArea(selectedIdx, syncPhysicalGrid(selectedArea, {
                        labelPrefix,
                      }));
                    }}
                    placeholder="sbd/toan/q"
                  />
                </div>
                <div>
                  <label style={S.smallLabel}>Bắt đầu từ</label>
                  <input
                    type="number"
                    style={S.textIn}
                    value={selectedArea.labelStart || 1}
                    onChange={e => {
                      const labelStart = Number(e.target.value);
                      updateArea(selectedIdx, syncPhysicalGrid(selectedArea, {
                        labelStart,
                      }));
                    }}
                  />
                </div>
                <div>
                  <label style={S.smallLabel}>Số lượng</label>
                  <input
                    type="number"
                    style={S.textIn}
                    value={physicalCountForArea(selectedArea)}
                    disabled
                  />
                </div>
              </div>
              <button
                style={{ ...S.btnSmall, marginTop: 8 }}
                onClick={() => updateArea(selectedIdx, {
                  labelCount: physicalCountForArea(selectedArea),
                  fieldLabels: labelsFromPhysicalGrid(selectedArea),
                  fieldLabelsManual: false,
                })}
              >
                Generate labels
              </button>
              <label style={{ ...S.smallLabel, display: "flex", alignItems: "center", marginTop: 10, cursor: "pointer", fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={selectedArea.autoFit !== false}
                  onChange={e => updateArea(selectedIdx, e.target.checked ? syncPhysicalGrid(selectedArea, { autoFit: true }) : { autoFit: false })}
                  style={{ marginRight: 6, transform: "scale(1.2)" }}
                />
                Auto-fit grid inside box
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                <div>
                  <label style={S.smallLabel}>Số hàng vật lý</label>
                  <input
                    type="number"
                    style={S.textIn}
                    value={selectedArea.physicalRows || 1}
                    onChange={e => updateArea(selectedIdx, syncPhysicalGrid(selectedArea, { physicalRows: Number(e.target.value), fieldLabelsManual: false }))}
                  />
                  {isIntArea(selectedArea) && Number(selectedArea.physicalRows || 10) > 10 && (
                    <div style={{ color: "#8a5a00", fontSize: 10, marginTop: 3 }}>QTYPE_INT chỉ có 10 values (0-9).</div>
                  )}
                  {isIntArea(selectedArea) && Number(selectedArea.physicalRows || 10) < 10 && (
                    <div style={{ color: "#8a5a00", fontSize: 10, marginTop: 3 }}>Preview đang hiển thị rút gọn cho QTYPE_INT.</div>
                  )}
                </div>
                <div>
                  <label style={S.smallLabel}>Số cột vật lý</label>
                  <input
                    type="number"
                    style={S.textIn}
                    value={fixedPhysicalColsForArea(selectedArea) || selectedArea.physicalCols || 1}
                    disabled={Boolean(fixedPhysicalColsForArea(selectedArea))}
                    onChange={e => updateArea(selectedIdx, syncPhysicalGrid(selectedArea, { physicalCols: Number(e.target.value), fieldLabelsManual: false }))}
                  />
                  {fixedPhysicalColsForArea(selectedArea) && (
                    <div style={{ color: "#1f4e79", fontSize: 10, marginTop: 3 }}>
                      Preset này khóa số cột = {fixedPhysicalColsForArea(selectedArea)}.
                    </div>
                  )}
                </div>
              </div>
              <label style={S.smallLabel}>Field labels</label>
              <input style={S.textIn} value={selectedArea.fieldLabels || ""} onChange={e => updateArea(selectedIdx, { fieldLabels: e.target.value, fieldLabelsManual: true })} placeholder="q1..10 hoặc sbd1..4" />
              <label style={S.smallLabel}>Field type</label>
              <select style={S.textIn} value={selectedArea.fieldType || "CUSTOM"} disabled={(selectedArea.semanticType || "CUSTOM") !== "CUSTOM"} onChange={e => updateArea(selectedIdx, syncPhysicalGrid(withFieldTypePreset(selectedArea, e.target.value)))}>
                <option value="CUSTOM">CUSTOM</option>
                <option value="QTYPE_MCQ4">QTYPE_MCQ4</option>
                <option value="QTYPE_INT">QTYPE_INT</option>
                <option value="QTYPE_TRUE_FALSE">QTYPE_TRUE_FALSE</option>
                <option value="QTYPE_YES_NO">QTYPE_YES_NO</option>
              </select>
              <label style={{ ...S.smallLabel, display: "flex", alignItems: "center", marginTop: 10, cursor: "pointer", fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={!selectedArea.excludeFromAnswerKey}
                  onChange={e => updateArea(selectedIdx, { excludeFromAnswerKey: !e.target.checked, includeInAnswerKey: e.target.checked })}
                  style={{ marginRight: 6, transform: "scale(1.2)" }}
                />
                Đưa vùng này vào tab Nhập Đáp Án
              </label>
              <details style={{ marginTop: 10 }}>
                <summary style={{ cursor: "pointer", fontWeight: 700, color: "#1f4e79" }}>Advanced geometry</summary>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                <div>
                  <label style={S.smallLabel}>Origin X</label>
                  <input type="number" style={S.textIn} value={(selectedArea.origin || selectedArea.box || [0, 0])[0]} onChange={e => updateOrigin(selectedIdx, 0, e.target.value)} />
                </div>
                <div>
                  <label style={S.smallLabel}>Origin Y</label>
                  <input type="number" style={S.textIn} value={(selectedArea.origin || selectedArea.box || [0, 0])[1]} onChange={e => updateOrigin(selectedIdx, 1, e.target.value)} />
                </div>
              </div>
              {(selectedArea.fieldType || "CUSTOM") === "CUSTOM" && (
                <>
                  <label style={S.smallLabel}>Direction</label>
                  <select style={S.textIn} value={directionForArea(selectedArea)} onChange={e => updateArea(selectedIdx, syncPhysicalGrid(selectedArea, { direction: e.target.value, fieldLabelsManual: false }))}>
                    <option value="horizontal">horizontal</option>
                    <option value="vertical">vertical</option>
                  </select>
                  <label style={S.smallLabel}>Bubble values</label>
                  <input style={S.textIn} value={bubbleValueTextForArea(selectedArea)} onChange={e => updateArea(selectedIdx, syncPhysicalGrid(selectedArea, { fieldType: "CUSTOM", bubbleValues: e.target.value }))} placeholder="A,B,C,D hoặc 0,1,2,..." />
                </>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                <div>
                  <label style={S.smallLabel}>Bubble gap</label>
                  <input type="number" style={S.textIn} value={selectedArea.bubblesGap || 18} onChange={e => updateOmrNumber(selectedIdx, "bubblesGap", e.target.value)} />
                </div>
                <div>
                  <label style={S.smallLabel}>Label gap</label>
                  <input type="number" style={S.textIn} value={selectedArea.labelsGap || 21} onChange={e => updateOmrNumber(selectedIdx, "labelsGap", e.target.value)} />
                </div>
                <div>
                  <label style={S.smallLabel}>Bubble width</label>
                  <input type="number" style={S.textIn} value={(selectedArea.bubbleDimensions || [19, 19])[0]} onChange={e => updateBubbleDimension(selectedIdx, 0, e.target.value)} />
                </div>
                <div>
                  <label style={S.smallLabel}>Bubble height</label>
                  <input type="number" style={S.textIn} value={(selectedArea.bubbleDimensions || [19, 19])[1]} onChange={e => updateBubbleDimension(selectedIdx, 1, e.target.value)} />
                </div>
              </div>
              </details>
              <button
                style={{ ...S.btnSmall, marginTop: 10 }}
                onClick={() => updateArea(selectedIdx, { ...fitGridToBox(selectedArea), autoFit: false })}
                disabled={selectedArea.autoFit !== false || !selectedArea.box || selectedArea.box.length !== 4}>
                Fit grid to box
              </button>
              <div style={{ marginTop: 6, color: "#555", fontSize: 11, lineHeight: 1.4 }}>
                Origin là góc trên-trái của bubble đầu tiên. Core chấm theo các ô detect rectangle, không theo khung lớn.
              </div>
              {selectedPreview?.bubbles?.some(bubble => bubbleOutsideBox(bubble, selectedArea.box)) && (
                <div style={{
                  marginTop: 8,
                  padding: 8,
                  background: selectedArea.autoFit === false ? "#fff8e1" : "#ffebee",
                  border: `1px solid ${selectedArea.autoFit === false ? "#f9a825" : "#d32f2f"}`,
                  borderRadius: 6,
                  color: selectedArea.autoFit === false ? "#7a4f00" : "#b71c1c",
                  fontSize: 11,
                  lineHeight: 1.4,
                }}>
                  {selectedArea.autoFit === false
                    ? "Grid vượt quá box. Bật Auto-fit để tự điều chỉnh."
                    : "Auto-fit đang bật nhưng grid vẫn vượt box. Không thể lưu template cho tới khi chỉnh lại box hoặc physical grid."}
                </div>
              )}
              {selectedArea?.bubbleDimensions && (Number(selectedArea.bubbleDimensions[0]) < 4 || Number(selectedArea.bubbleDimensions[1]) < 4) && (
                <div style={{
                  marginTop: 8,
                  padding: 8,
                  background: "#fff8e1",
                  border: "1px solid #f9a825",
                  borderRadius: 6,
                  color: "#7a4f00",
                  fontSize: 11,
                  lineHeight: 1.4,
                }}>
                  Grid density quá cao cho box hiện tại.
                </div>
              )}
              <div style={{ marginTop: 8, padding: 8, background: "#f0f7ff", border: "1px solid #bbdefb", borderRadius: 6, fontSize: 11 }}>
                {selectedPreview?.block ? (
                  <>
                    <div><b>Local block:</b> {Math.round(selectedPreview.block.x)},{Math.round(selectedPreview.block.y)},{Math.round(selectedPreview.block.w)}×{Math.round(selectedPreview.block.h)}</div>
                    <div><b>Bubble rectangles:</b> {selectedPreview.bubbles?.length || 0}</div>
                    <div style={{ color: "#1f4e79", fontWeight: 700, marginTop: 4 }}>Preview rectangle được tính local bằng JS, không gọi backend.</div>
                  </>
                ) : (
                  <div>Chưa có preview grid.</div>
                )}
              </div>
            </div>
          )}
          {status && <div style={{ marginTop: 10, fontSize: 12, color: status.includes("Đã") ? "#276221" : "#9c0006", whiteSpace: "pre-wrap" }}>{status}</div>}
          {testResult && (
            <div style={{ marginTop: 12, padding: 10, background: "#fff", border: "1px solid #ddd", borderRadius: 8, fontSize: 12, color: "#333", lineHeight: 1.45 }}>
              <b>Test OCR:</b>{" "}
              {testResult.loading ? "Đang đọc..." :
                testResult.error ? <span style={{ color: "#9c0006" }}>{testResult.error}</span> :
                  <>
                    <span style={{ color: "#276221" }}>{testResult.text || "Không đọc được text"}</span>
                    <div style={{ color: "#777", marginTop: 4 }}>Engine: {testResult.provider || "—"}</div>
                    {testResult.raw_crop_image && (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ color: "#777", marginBottom: 4 }}>Crop đang test:</div>
                        <img src={`data:image/jpeg;base64,${testResult.raw_crop_image}`} alt="OCR crop" style={{ maxWidth: "100%", border: "1px solid #ddd", borderRadius: 6 }} />
                      </div>
                    )}
                  </>
              }
            </div>
          )}
          {testResult?.provider === "image_read_error" && (
            <div style={{ marginTop: 12, padding: 10, background: "#ffebee", border: "1px solid #ffcdd2", borderRadius: 8, fontSize: 12, color: "#b71c1c" }}>
              Backend chưa đọc được ảnh/PDF mẫu. Hãy chọn lại file hoặc reload backend rồi thử lại.
            </div>
          )}
          {testResult?.provider !== "image_read_error" && ocrStatus && !ocrStatus.easyocr && !ocrStatus.paddleocr && (
            <div style={{ marginTop: 12, padding: 10, background: "#fff3cd", border: "1px solid #ffc107", borderRadius: 8, fontSize: 12, color: "#856404" }}>
              Backend chưa có OCR engine, vùng vẫn lưu được nhưng OCR sẽ để trống cho đến khi cài EasyOCR/PaddleOCR.
            </div>
          )}
          <div style={{ marginTop: 12, padding: 10, background: "#f0f7ff", border: "1px solid #d0e4f7", borderRadius: 8, fontSize: 12, color: "#555", lineHeight: 1.45 }}>
            CCCD, SBD, Mã đề, Ca thi là vùng tô số nên dùng OMR có sẵn. OCR chỉ dùng cho vùng chữ như họ tên, ngày thi, câu tự luận hoặc QR.
          </div>
        </div>
      </div>

      <div style={{ marginTop: 18, overflowX: "auto" }}>
        <table style={S.table}>
          <thead>
            <tr>
              {["Type", "Key", "Tên hiển thị", "x1", "y1", "x2", "y2", "Lang", ""].map(h => <th key={h} style={S.th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {areas.map((area, idx) => (
              <tr key={`${area.key}-${idx}`} style={{ ...(idx % 2 ? S.trOdd : S.trEven), outline: areaStableKey(area) === selectedAreaKey ? "2px solid #2e75b6" : "none" }}>
                <td style={S.td}>
                  <select style={S.textIn} value={area.type || "ocr"} onChange={e => updateArea(idx, { type: e.target.value })}>
                    <option value="ocr">OCR</option>
                    <option value="qr">QR</option>
                    <option value="open_question">Open question</option>
                    <option value="omr">OMR</option>
                  </select>
                </td>
                <td style={S.td}><input style={S.textIn} value={area.key || ""} onFocus={() => setSelectedAreaKey(areaStableKey(area))} onChange={e => { setSelectedAreaKey(e.target.value); updateArea(idx, { key: e.target.value }); }} /></td>
                <td style={S.td}><input style={S.textIn} value={area.label || ""} onFocus={() => setSelectedAreaKey(areaStableKey(area))} onChange={e => updateArea(idx, { label: e.target.value })} /></td>
                {(area.box || [0, 0, 0, 0]).map((value, boxIdx) => (
                  <td key={boxIdx} style={S.td}>
                    <input type="number" style={S.coordIn} value={value} onFocus={() => setSelectedAreaKey(areaStableKey(area))} onChange={e => updateBox(idx, boxIdx, e.target.value)} />
                  </td>
                ))}
                <td style={S.td}><input style={S.textIn} value={area.lang || "vi"} onFocus={() => setSelectedAreaKey(areaStableKey(area))} onChange={e => updateArea(idx, { lang: e.target.value })} /></td>
                <td style={S.td}>
                  <button style={S.btnDanger} onClick={() => setAreas(prev => {
                    const next = prev.filter((_, i) => i !== idx);
                    if (areasStaleAfterCalibration && next.length === 0) setAreasStaleAfterCalibration(false);
                    return next;
                  })}>Xóa</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {shownResult ? (
        <div style={{ marginTop: 18, overflowX: "auto" }}>
          <h3 style={S.secTitle}>Kết quả OCR/QR</h3>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>STT</th>
                <th style={S.th}>File</th>
                {uniqueFields.map(([, label]) => <th key={label} style={S.th}>{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {shownResult.rows.map((row, i) => (
                <tr key={row.file_id || i} style={i % 2 ? S.trOdd : S.trEven}>
                  <td style={S.td}>{i + 1}</td>
                  <td style={{ ...S.td, fontSize: 11 }}>{row.file_id}</td>
                  {uniqueFields.map(([key]) => (
                    <td key={key} style={{ ...S.td, textAlign: "left", minWidth: 150 }}>
                      {displayField(row, key) || "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ marginTop: 18, padding: 18, textAlign: "center", color: "#aaa", background: "#fafafa", borderRadius: 8 }}>
          Chưa có kết quả OCR. Sau khi lưu vùng, bấm Chấm lại để chạy OCR/QR và xuất Excel.
        </div>
      )}
      {showWizard && (
        <CalibrationWizard 
          sampleUrl={sampleUrl} 
          areas={areas} 
          formId={formId} 
          pageW={pageW}
          pageH={pageH}
          onClose={() => setShowWizard(false)}
          onSave={(data) => {
            setStatus(`✅ Đã lưu calibration anchors cho form "${data.form_id || formId}".\nSau khi calibration, hãy vẽ/lưu lại các vùng OMR trên ảnh đã căn chỉnh.`);
          }}
        />
      )}
      {showCalibrationAreasModal && (
        <div style={S.overlay}>
          <div style={{ ...S.modal, maxWidth: 560 }}>
            <div style={S.mHead}>
              <div style={S.title}>Vùng OMR/OCR cần vẽ lại</div>
              <button style={S.closeBtn} onClick={() => setShowCalibrationAreasModal(false)}>✕</button>
            </div>
            <div style={S.mBody}>
              <div style={{ ...S.error, background: "#fff8e1", borderColor: "#f0c36d", color: "#6d4c00", marginBottom: 16 }}>
                Ảnh đã được căn chỉnh, các vùng cũ không còn khớp. Bạn cần vẽ lại vùng hoặc chọn chuyển đổi tọa độ.
              </div>
              <div style={{ fontSize: 13, color: "#444", lineHeight: 1.5, marginBottom: 18 }}>
                Phase này chưa tự chuyển đổi tọa độ theo perspective matrix. Để tránh crop sai, hệ thống sẽ không cho Test vùng hoặc Áp dụng OMR template khi vùng đang được đánh dấu cũ.
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
                <button
                  style={S.btnSecondary}
                  onClick={() => {
                    setAreasStaleAfterCalibration(true);
                    setShowCalibrationAreasModal(false);
                  }}
                >
                  Giữ vùng cũ để tham khảo
                </button>
                <button
                  style={S.btnPrimary}
                  onClick={() => {
                    setAreas([]);
                    setSelectedAreaKey("");
                    setAreasStaleAfterCalibration(false);
                    setShowCalibrationAreasModal(false);
                    setStatus("Đã xoá vùng cũ. Hãy vẽ lại vùng trên ảnh đã căn chỉnh.");
                  }}
                >
                  Xoá vùng cũ và vẽ lại
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FormTemplatePreview({ form, template, areas, loading, error }) {
  const pageDims = Array.isArray(template?.pageDimensions) && template.pageDimensions.length >= 2
    ? template.pageDimensions
    : [Number(form?.target_width) || 1000, Number(form?.target_height) || 1414];
  const pageW = Math.max(1, Number(pageDims[0]) || 1000);
  const pageH = Math.max(1, Number(pageDims[1]) || 1414);
  const previewAreas = Array.isArray(areas) ? areas : [];
  const previewAreaColor = type => ({
    ocr: "#9c27b0",
    qr: "#1976d2",
    open_question: "#ff9800",
    omr: "#2e7d32",
  }[type] || "#1976d2");
  const bubblesForArea = (area) => {
    if (area?.type !== "omr" || !Array.isArray(area.box) || area.box.length !== 4) return [];
    const [x1, y1, x2, y2] = area.box.map(Number);
    const boxW = Math.max(1, x2 - x1);
    const boxH = Math.max(1, y2 - y1);
    const labels = fieldLabelsForArea(area);
    const values = bubbleValuesForArea(area);
    const direction = directionForArea(area);
    const labelCount = Math.max(1, labels.length || physicalCountForArea(area));
    const valueCount = Math.max(1, values.length || Number(area.physicalRows) || Number(area.physicalCols) || 1);
    const rows = direction === "vertical" ? valueCount : labelCount;
    const cols = direction === "vertical" ? labelCount : valueCount;
    const cellW = boxW / Math.max(1, cols);
    const cellH = boxH / Math.max(1, rows);
    const bw = Math.max(2, Math.min(cellW * 0.65, Number(area.bubbleDimensions?.[0]) || cellW * 0.65));
    const bh = Math.max(2, Math.min(cellH * 0.65, Number(area.bubbleDimensions?.[1]) || cellH * 0.65));
    const out = [];
    for (let labelIdx = 0; labelIdx < labelCount; labelIdx += 1) {
      for (let valueIdx = 0; valueIdx < valueCount; valueIdx += 1) {
        const row = direction === "vertical" ? valueIdx : labelIdx;
        const col = direction === "vertical" ? labelIdx : valueIdx;
        out.push({
          x: x1 + col * cellW + (cellW - bw) / 2,
          y: y1 + row * cellH + (cellH - bh) / 2,
          w: bw,
          h: bh,
          value: values[valueIdx] || "",
        });
      }
    }
    return out.filter(bubble => previewBubbleVisibleForArea(area, bubble));
  };

  return (
    <div style={{ ...S.panel, marginTop: 16 }}>
      <h3 style={S.secTitle}>Preview mẫu đang load</h3>
      {!form ? (
        <div style={{ color: "#667085", fontSize: 13 }}>Bấm Load một mẫu phiếu để xem preview template ở đây.</div>
      ) : loading ? (
        <div style={{ color: "#667085", fontSize: 13 }}>Đang tải preview mẫu...</div>
      ) : error ? (
        <div style={{ color: "#9c0006", fontSize: 13 }}>{error}</div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 420px) minmax(240px, 1fr)", gap: 16, alignItems: "start" }}>
          <div style={{
            position: "relative",
            width: "100%",
            aspectRatio: `${pageW} / ${pageH}`,
            background: "#fff",
            border: "1px solid #d8e1ec",
            boxShadow: "0 2px 12px rgba(16, 24, 40, 0.08)",
            overflow: "hidden",
          }}>
            {previewAreas.map((area, idx) => {
              const [x1, y1, x2, y2] = (area.box || [0, 0, 0, 0]).map(Number);
              const color = previewAreaColor(area.type || "ocr");
              const boxStyle = {
                position: "absolute",
                left: `${(x1 / pageW) * 100}%`,
                top: `${(y1 / pageH) * 100}%`,
                width: `${((x2 - x1) / pageW) * 100}%`,
                height: `${((y2 - y1) / pageH) * 100}%`,
                border: `1.5px solid ${color}`,
                background: `${color}14`,
                boxSizing: "border-box",
              };
              return (
                <div key={`${area.key || idx}-preview`} style={boxStyle} title={area.label || area.key}>
                  <div style={{ position: "absolute", left: 3, top: 2, fontSize: 9, color, fontWeight: 800, background: "rgba(255,255,255,0.8)" }}>
                    {area.label || area.key}
                  </div>
                  {bubblesForArea(area).map((bubble, bubbleIdx) => (
                    <span key={bubbleIdx} style={{
                      position: "absolute",
                      left: `${((bubble.x - x1) / Math.max(1, x2 - x1)) * 100}%`,
                      top: `${((bubble.y - y1) / Math.max(1, y2 - y1)) * 100}%`,
                      width: `${(bubble.w / Math.max(1, x2 - x1)) * 100}%`,
                      height: `${(bubble.h / Math.max(1, y2 - y1)) * 100}%`,
                      border: `1px solid ${color}`,
                      borderRadius: "50%",
                      background: "rgba(255,255,255,0.4)",
                      boxSizing: "border-box",
                    }} />
                  ))}
                </div>
              );
            })}
          </div>
          <div style={{ fontSize: 13, color: "#344054", lineHeight: 1.7 }}>
            <div><b>{form.name || form.id}</b></div>
            <div>ID: {form.id}</div>
            <div>Kích thước template: {pageW} x {pageH}</div>
            <div>Số vùng: {previewAreas.length}</div>
            <div>Calibration: {form.has_calibration ? "Đã calibration" : "No calibration"}</div>
            {form.updated_at && <div>Cập nhật: {form.updated_at}</div>}
            <div style={{ marginTop: 8, color: "#667085" }}>
              Preview này vẽ từ template/areas đã lưu. Custom form hiện chưa lưu ảnh mẫu gốc.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FormsManagementTab({ customForms, activeCustomFormId, activeFormTemplate, activeFormAreas, activeFormLoading, activeFormError, onRefresh, onLoadForm, onEditForm, onClearActiveForm }) {
  const [status, setStatus] = useState("");
  const [editingFormId, setEditingFormId] = useState("");
  const [editingFormName, setEditingFormName] = useState("");
  const activeForm = customForms.find(form => form.id === activeCustomFormId);

  const saveRename = async (id, name) => {
    const nextName = String(name || "").trim();
    if (!id || !nextName) {
      setEditingFormId("");
      setEditingFormName("");
      return;
    }
    setStatus("Đang đổi tên mẫu phiếu...");
    try {
      const res = await fetch(`${API}/custom-forms/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nextName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Không đổi tên được mẫu phiếu");
      setEditingFormId("");
      setEditingFormName("");
      onRefresh?.();
      setStatus(`Đã đổi tên mẫu thành "${nextName}".`);
    } catch (e) {
      setStatus(e.message);
    }
  };

  const duplicateForm = async (id) => {
    if (!id) return;
    setStatus("Đang nhân bản mẫu phiếu...");
    try {
      const res = await fetch(`${API}/custom-forms/${id}/duplicate`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Không nhân bản được mẫu phiếu");
      onRefresh?.();
      onLoadForm?.(data.form_id || data.id);
      setStatus("Đã nhân bản mẫu phiếu.");
    } catch (e) {
      setStatus(e.message);
    }
  };

  const deleteForm = async (id) => {
    if (!id) return;
    const form = customForms.find(item => item.id === id);
    if (!window.confirm(`Xóa mẫu "${form?.name || id}"? Hành động này không thể hoàn tác.`)) return;
    setStatus("Đang xóa mẫu phiếu...");
    try {
      const res = await fetch(`${API}/custom-forms/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Không xóa được mẫu phiếu");
      if (activeCustomFormId === id) onClearActiveForm?.();
      onRefresh?.();
      setStatus(`Đã xóa mẫu "${form?.name || id}".`);
    } catch (e) {
      setStatus(e.message);
    }
  };

  return (
    <div style={S.panel}>
      <h3 style={S.secTitle}>Quản lý mẫu phiếu</h3>
      {!customForms.length ? (
        <div style={{ padding: 14, background: "#fff8e1", border: "1px solid #f0c36d", borderRadius: 8, color: "#6d4c00", fontSize: 13 }}>
          Chưa có mẫu phiếu đã lưu. Vào OCR/QR, kéo vùng OMR và bấm Áp dụng OMR template để tạo mẫu.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
          {customForms.map(form => {
            const isActive = form.id === activeCustomFormId;
            const isEditing = editingFormId === form.id;
            return (
              <div key={form.id} style={{
                padding: 12,
                border: `2px solid ${isActive ? "#2e7d32" : "#d8e1ec"}`,
                borderRadius: 8,
                background: isActive ? "#f0fff4" : "#fff",
              }}>
                {isEditing ? (
                  <input
                    style={{ ...S.textIn, marginTop: 0 }}
                    value={editingFormName}
                    autoFocus
                    onChange={e => setEditingFormName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter") saveRename(form.id, editingFormName);
                      if (e.key === "Escape") {
                        setEditingFormId("");
                        setEditingFormName("");
                      }
                    }}
                    onBlur={() => saveRename(form.id, editingFormName)}
                  />
                ) : (
                  <div style={{ fontWeight: 800, color: "#1f2937", fontSize: 18 }}>{form.name || form.id}</div>
                )}
                <div style={{ fontSize: 12, color: "#667085", marginTop: 6, lineHeight: 1.5 }}>
                  <div>{form.area_count || 0} vùng · {form.has_calibration ? "Đã calibration" : "No calibration"}</div>
                  {form.updated_at && <div>Cập nhật: {form.updated_at}</div>}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                  <button style={S.btnSmall} onClick={() => onLoadForm?.(form.id)}>Load</button>
                  <button style={S.btnSmall} onClick={() => onEditForm?.(form.id)}>Sửa</button>
                  <button style={S.btnSmall} onClick={() => {
                    setEditingFormId(form.id);
                    setEditingFormName(form.name || form.id);
                  }}>Đổi tên</button>
                  <button style={S.btnSmall} onClick={() => duplicateForm(form.id)}>Nhân bản</button>
                  <button style={S.btnDanger} onClick={() => deleteForm(form.id)}>Xóa</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <FormTemplatePreview
        form={activeForm}
        template={activeFormTemplate}
        areas={activeFormAreas}
        loading={activeFormLoading}
        error={activeFormError}
      />
      {status && <div style={{ marginTop: 12, fontSize: 12, color: status.includes("Đã") ? "#276221" : "#9c0006" }}>{status}</div>}
    </div>
  );
}

function DetectionSettingsTab() {
  const defaults = useMemo(() => ({
    MIN_JUMP: 20,
    JUMP_DELTA: 30,
    MIN_GAP: 20,
    CONFIDENT_SURPLUS: 10,
    auto_align: false,
    save_detections: true,
  }), []);
  const descriptions = {
    MIN_JUMP: { label: "Độ nhảy tối thiểu (Min Jump)", unit: "10–100", help: "Độ chênh lệch tối thiểu giữa ô tô và ô trống. Tăng nếu nhận sai ô chưa tô." },
    JUMP_DELTA: { label: "Biên độ nhảy (Jump Delta)", unit: "0–100", help: "Biên độ cho phép khi phát hiện 'nhảy'. Giảm nếu bỏ sót ô đã tô nhẹ." },
    MIN_GAP: { label: "Khoảng cách tối thiểu (Min Gap)", unit: "pixel", help: "Khoảng cách tối thiểu giữa các bong bóng. Điều chỉnh nếu phiếu có mật độ bubble cao/thấp." },
    CONFIDENT_SURPLUS: { label: "Độ chắc chắn (Confident Surplus)", unit: "0–20", help: "Tăng nếu muốn chỉ nhận các ô tô thật rõ, giảm nếu hay bỏ sót nét tô nhạt." },
  };
  const [cfg, setCfg] = useState({ ...defaults });
  const [status, setStatus] = useState("");
  const setVal = (key, val) => setCfg(p => ({ ...p, [key]: val }));
  useEffect(() => {
    fetch(`${API}/config`)
      .then(res => res.json())
      .then(data => setCfg({ ...defaults, ...data }))
      .catch(() => setStatus("error"));
  }, [defaults]);
  const save = async () => {
    setStatus("saving");
    try {
      const res = await fetch(`${API}/config`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg) });
      if (!res.ok) throw new Error();
      setStatus("saved"); setTimeout(() => setStatus(""), 3000);
    } catch { setStatus("error"); setTimeout(() => setStatus(""), 3000); }
  };
  const reset = () => { setCfg({ ...defaults }); setStatus(""); };

  return (
    <div>
      <div style={{ marginBottom: 16, padding: 14, background: "#fff3cd", borderRadius: 8, border: "1px solid #ffc107", fontSize: 13 }}>
        <b>⚙️ Lưu ý:</b> Thay đổi áp dụng cho lần chấm <b>tiếp theo</b>. Điều chỉnh rồi <b>chấm lại</b> nếu kết quả chưa đúng.
      </div>
      <div style={{ marginBottom: 16, padding: 12, background: "#e8f4ff", borderRadius: 8, border: "1px solid #b3d4f7", fontSize: 13 }}>
        <b>ℹ️ Xử lý invalid tự động:</b> Bubble tô không rõ / tô nhiều ô / dấu tích → tự động coi là <b>bỏ trống</b> (không tính điểm).
        Giám khảo có thể sửa thủ công trong tab <b>Kiểm tra & Sửa</b>.
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
        {Object.entries(descriptions).map(([key, desc]) => (
          <div key={key} style={{ background: "#f8faff", borderRadius: 10, padding: 16, border: "1px solid #d0e4f7" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <label style={{ fontSize: 13, fontWeight: 700, color: "#1f4e79" }}>{desc.label}</label>
              <input type="number" value={cfg[key]} style={{ width: 60, textAlign: "center", border: "1px solid #2e75b6", borderRadius: 6, padding: "3px 6px", fontWeight: 700, color: "#1f4e79" }}
                onChange={e => setVal(key, parseFloat(e.target.value))} />
            </div>
            <input type="range" min={key === "CONFIDENT_SURPLUS" ? 0 : 10} max={key === "CONFIDENT_SURPLUS" ? 20 : 100} step={1} value={cfg[key]} style={{ width: "100%", accentColor: "#2e75b6" }}
              onChange={e => setVal(key, parseFloat(e.target.value))} />
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#aaa", marginTop: 2 }}>
              <span>{key === "CONFIDENT_SURPLUS" ? 0 : 10}</span><span style={{ color: "#777", fontSize: 11 }}>{desc.unit}</span><span>{key === "CONFIDENT_SURPLUS" ? 20 : 100}</span>
            </div>
            <div style={{ fontSize: 11, color: "#666", marginTop: 8, lineHeight: 1.5 }}>💡 {desc.help}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        {[
          ["auto_align", "🔄 Tự động căn chỉnh (AutoAlign)", "Tự động chỉnh khi ảnh bị lệch/nghiêng"],
          ["save_detections", "💾 Lưu ảnh đã xử lý", "Giữ lại ảnh CheckedOMR để xem lại"],
        ].map(([key, label, help]) => (
          <div key={key} style={{ flex: 1, minWidth: 220, background: "#f8faff", borderRadius: 10, padding: 14, border: `2px solid ${cfg[key] ? "#2e75b6" : "#d0e4f7"}`, cursor: "pointer" }}
            onClick={() => setVal(key, !cfg[key])}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#1f4e79" }}>{label}</span>
              <div style={{ width: 40, height: 22, borderRadius: 11, background: cfg[key] ? "#2e75b6" : "#ccc", position: "relative" }}>
                <div style={{ position: "absolute", top: 3, left: cfg[key] ? 20 : 3, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left .2s", boxShadow: "0 1px 3px #0003" }} />
              </div>
            </div>
            <div style={{ fontSize: 11, color: "#666", marginTop: 6 }}>{help}</div>
          </div>
        ))}
      </div>
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#555", marginBottom: 10 }}>⚡ Cài đặt nhanh:</div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {[
            { label: "📱 Chụp điện thoại", values: { MIN_JUMP: 18, JUMP_DELTA: 25, MIN_GAP: 20, CONFIDENT_SURPLUS: 8 } },
            { label: "🖨️ Scanner tốt", values: { MIN_JUMP: 25, JUMP_DELTA: 30, MIN_GAP: 30, CONFIDENT_SURPLUS: 5 } },
            { label: "📄 Photocopy cũ", values: { MIN_JUMP: 15, JUMP_DELTA: 20, MIN_GAP: 20, CONFIDENT_SURPLUS: 6 } },
            { label: "🔄 Mặc định", values: defaults },
          ].map(p => (
            <button key={p.label} style={S.btnSmall} onClick={() => setCfg(c => ({ ...c, ...p.values }))}>{p.label}</button>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button style={S.btnPrimary} onClick={save} disabled={status === "saving"}>
          {status === "saving" ? "⏳ Đang lưu..." : status === "saved" ? "✅ Đã lưu!" : status === "error" ? "❌ Lỗi" : "💾 Lưu cài đặt"}
        </button>
        <button style={S.btnSecondary} onClick={reset}>🔄 Khôi phục mặc định</button>
        {status === "saved" && <span style={{ color: "#276221", fontSize: 13, fontWeight: 600 }}>✅ Đã lưu — áp dụng cho lần chấm tiếp theo</span>}
        {status === "error" && <span style={{ color: "#9c0006", fontSize: 13 }}>⚠️ Không kết nối được server.</span>}
      </div>
      <div style={{ marginTop: 24, padding: 16, background: "#f9f9f9", borderRadius: 10, border: "1px solid #e0e0e0" }}>
        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, color: "#333" }}>📖 Debug kết quả sai:</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 12, color: "#555" }}>
          {[
            ["Nhận sai ô chưa tô", "Tăng MIN_JUMP (+10–20)"],
            ["Bỏ sót ô đã tô", "Giảm MIN_JUMP (−10–20)"],
            ["Phiếu tối → nhiều invalid", "Giảm MIN_JUMP hoặc CONFIDENT_SURPLUS"],
            ["Phiếu sáng → bỏ trống nhiều", "Giảm MIN_JUMP nếu bỏ sót ô tô nhạt"],
            ["Ảnh lệch/xoay", "Bật AutoAlign"],
            ["Chạy chậm", "Tắt Lưu ảnh đã xử lý"],
          ].map(([p, s]) => (
            <div key={p} style={{ display: "flex", gap: 8, padding: "6px 10px", background: "#fff", borderRadius: 6, border: "1px solid #eee" }}>
              <span style={{ color: "#f44336" }}>→</span><div><b>{p}:</b> {s}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("vju_auth") || "null");
    } catch {
      return null;
    }
  });
  const [images, setImages] = useState([]);
  const [answers, setAnswers] = useState({});
  const [scoring, setScoring] = useState({ correct: 1.0, wrong: -0.25, unanswered: 0.0 });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("upload");
  const [detailRow, setDetailRow] = useState(null);
  const [visualImages, setVisualImages] = useState(null);
  const [templateMode, setTemplateMode] = useState("vju");
  const [customForms, setCustomForms] = useState([]);
  const [customFormId, setCustomFormId] = useState("default");
  const [customTemplate, setCustomTemplate] = useState(null);
  const [customTemplateAreas, setCustomTemplateAreas] = useState([]);
  const [customAnswerFields, setCustomAnswerFields] = useState([]);
  const [customTemplateLoading, setCustomTemplateLoading] = useState(false);
  const [customTemplateError, setCustomTemplateError] = useState("");
  const [builderSampleFile, setBuilderSampleFile] = useState(null);
  const importRef = useRef();

  const handleAuth = data => {
    const nextAuth = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      user: data.user,
    };
    localStorage.setItem("vju_auth", JSON.stringify(nextAuth));
    setAuth(nextAuth);
    setTab("exams");
  };

  const logout = async () => {
    const refreshToken = auth?.refreshToken;
    localStorage.removeItem("vju_auth");
    setAuth(null);
    if (refreshToken) {
      fetch(`${API}/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      }).catch(() => {});
    }
  };

  const loadCustomForms = useCallback(() => {
    fetch(`${API}/custom-forms`)
      .then(res => res.json())
      .then(data => {
        const forms = data.forms || [];
        setCustomForms(forms);
        if (forms[0]?.id && !forms.some(form => form.id === customFormId)) setCustomFormId(forms[0].id);
      })
      .catch(() => setCustomForms([]));
  }, [customFormId]);

  useEffect(() => {
    loadCustomForms();
  }, [loadCustomForms]);

  const fetchCustomTemplate = useCallback((formId) => {
    if (!formId || formId === "default") {
      setCustomTemplate(null);
      setCustomTemplateAreas([]);
      setCustomAnswerFields([]);
      return;
    }
    setCustomTemplateLoading(true);
    setCustomTemplateError("");
    fetch(`${API}/custom-forms/${formId}`)
      .then(res => {
        if (!res.ok) throw new Error(`Server trả về lỗi ${res.status}`);
        return res.json();
      })
      .then(data => {
        setCustomTemplate(data.template || null);
        setCustomTemplateAreas(data.areas || []);
        setCustomAnswerFields(data.answerFields || data.answer_fields || []);
        setCustomTemplateError("");
      })
      .catch((err) => {
        console.error("[fetchCustomTemplate]", err);
        setCustomTemplate(null);
        setCustomTemplateAreas([]);
        setCustomAnswerFields([]);
        setCustomTemplateError(err.message || "Không tải được template");
      })
      .finally(() => setCustomTemplateLoading(false));
  }, []);

  const selectedCustomForm = customForms.find(form => form.id === customFormId);
  const selectedTemplateLabel = templateMode === "custom"
    ? `Mẫu phiếu khác: ${selectedCustomForm?.name || customFormId}`
    : "Mẫu phiếu VJU";

  const { customAnswerSections, customQuestionOptions } = useMemo(() => {
    if (templateMode !== "custom") return { customAnswerSections: {}, customQuestionOptions: {} };
    if (customAnswerFields.length) {
      const { sections, questionOptions } = answerSectionsFromAnswerFields(customAnswerFields);
      return { customAnswerSections: sections, customQuestionOptions: questionOptions };
    }
    const { sections, questionOptions } = answerSectionsFromTemplate(customTemplate, customTemplateAreas);
    return { customAnswerSections: sections, customQuestionOptions: questionOptions };
  }, [templateMode, customTemplate, customTemplateAreas, customAnswerFields]);

  const customQuestions = useMemo(() => Object.values(customAnswerSections).flat(), [customAnswerSections]);

  const answerSections = useMemo(() => {
    if (templateMode === "custom") return customQuestions.length ? customAnswerSections : {};
    return SECTIONS;
  }, [templateMode, customQuestions, customAnswerSections]);

  const questionOptions = useMemo(() => {
    if (templateMode === "custom") return customQuestionOptions;
    return {};
  }, [templateMode, customQuestionOptions]);

  const activeQuestions = useMemo(() => Object.values(answerSections).flat(), [answerSections]);
  const activeFilledCount = useMemo(() => activeQuestions.filter(q => answers[q] || answers[normKey(q)]).length, [activeQuestions, answers]);

  // Fetch custom template whenever customFormId changes (eager, regardless of templateMode)
  useEffect(() => {
    fetchCustomTemplate(customFormId);
  }, [customFormId, fetchCustomTemplate]);

  // Sync answers when template mode or questions change
  useEffect(() => {
    setAnswers(prev => {
      if (templateMode === "vju") {
        if (Object.keys(prev).length === 0 || !Object.keys(prev).some(k => k.startsWith("toan"))) {
          return makeEmpty(ALL_Q);
        }
      } else if (templateMode === "custom" && customQuestions.length > 0) {
        // Check if we need to initialize custom answers for THIS specific form
        const firstQ = customQuestions[0];
        if (!prev[firstQ] && !prev[normKey(firstQ)]) {
          const emptyAnswers = {};
          customQuestions.forEach(q => {
            emptyAnswers[q] = "";
            emptyAnswers[normKey(q)] = "";
          });
          return { ...prev, ...emptyAnswers };
        }
      }
      return prev;
    });
  }, [templateMode, customQuestions, ALL_Q]);

  useEffect(() => {
    if (tab === "upload" || tab === "key") loadCustomForms();
  }, [tab, loadCustomForms]);

  const onDrop = useCallback(e => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files || e.target.files || []);
    setImages(p => [...p, ...files.filter(f => f.type.startsWith("image/") || f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"))]);
  }, []);

  const setAns = (q, v) => {
    const val = String(v || "");
    setAnswers(p => ({ ...p, [q]: val, [normKey(q)]: val }));
  };

  const exportJSON = () => {
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob([JSON.stringify({ scoring, answers }, null, 2)], { type: "application/json" })),
      download: "answer_key.json"
    });
    a.click();
  };

  const importJSON = e => {
    const file = e.target.files[0]; if (!file) return;
    const r = new FileReader();
    r.onload = ev => {
      try {
        const d = JSON.parse(ev.target.result);
        if (d.answers) setAnswers(p => ({ ...p, ...d.answers }));
        if (d.scoring) setScoring(d.scoring);
      } catch { setError("File JSON không hợp lệ!"); }
    };
    r.readAsText(file); e.target.value = "";
  };

  const filledCount = Object.values(answers).filter(v => v !== "").length;

  const submit = async () => {
    if (!images.length) { setError("Chưa chọn ảnh!"); return; }
    
    // Check if at least one answer is filled
    const hasAnswer = activeQuestions.some(q => {
      const val = answers[q] || answers[normKey(q)];
      return val && val !== "";
    });
    if (!hasAnswer) { setError("Chưa nhập đáp án!"); return; }

    if (templateMode === "custom" && !customForms.length) { setError("Chưa có mẫu phiếu khác đã lưu. Hãy mở Form Builder để tạo form trước."); return; }
    setError(""); setLoading(true); setResult(null);
    try {
      const fd = new FormData();
      images.forEach(img => fd.append("images", img));
      
      const answersToSend = {};
      activeQuestions.forEach(q => {
        const nk = normKey(q);
        const val = answers[q] || answers[nk] || "";
        if (val) {
          answersToSend[nk] = val.toUpperCase();
        }
      });

      fd.append("answer_key", JSON.stringify({ scoring, answers: answersToSend, answerSections }));
      fd.append("template_mode", templateMode);
      fd.append("custom_form_id", customFormId);
      console.log("[submit] templateMode:", templateMode, "customFormId:", customFormId);
      const res = await fetch(`${API}/grade`, { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Lỗi server");
      setResult({
        ...data,
        templateMode,
        customFormId,
        templateLabel: selectedTemplateLabel,
        answerSections,
        scoring,
      });
      setTab("result");
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const stats = () => {
    if (!result) return {};
    if (result.templateMode === "custom") {
      const qs = Object.values(result.answerSections || answerSections).flat();
      const scoreCfg = result.scoring || scoring;
      const totalScores = result.rows.map(row => qs.reduce((sum, q) => {
        const student = String(row[normKey(q)] || row[q] || "").trim().toUpperCase();
        const correct = String(answers[q] || "").trim().toUpperCase();
        if (!correct) return sum;
        return sum + (classify(student, correct) === "correct" ? scoreCfg.correct : classify(student, correct) === "wrong" ? scoreCfg.wrong : scoreCfg.unanswered);
      }, 0));
      return {
        "Tổng": totalScores.length ? (totalScores.reduce((a, b) => a + b, 0) / totalScores.length).toFixed(2) : "—",
        "Số câu": qs.length,
      };
    }
    const map = {
      "Tổng": r => parseFloat(r.TOTAL || 0),
      "Toán": r => parseFloat(r["Toan (Bat buoc)_score"] || 0),
      "PTBV": r => parseFloat(r["PTBV (Bat buoc)_score"] || 0),
      "Vật lý": r => parseFloat(r["Vat ly_score"] || 0),
      "Hóa": r => parseFloat(r["Hoa hoc_score"] || 0),
      "Sinh": r => parseFloat(r["Sinh hoc_score"] || 0),
      "CNNN": r => parseFloat(r["CNNN_score"] || 0),
    };
    return Object.fromEntries(Object.entries(map).map(([l, fn]) => {
      const v = result.rows.map(fn).filter(x => !isNaN(x));
      return [l, v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) : "—"];
    }));
  };

  const resultAnswerSections = result?.templateMode === "custom" && templateMode === "custom" && customQuestions.length
    ? answerSections
    : result?.answerSections || answerSections;
  const resultQuestions = Object.values(resultAnswerSections).flat();
  const resultIsCustom = result?.templateMode === "custom";
  const resultScoring = result?.scoring || scoring;
  const resultTemplateChanged = resultIsCustom && result?.answerSections && JSON.stringify(result.answerSections) !== JSON.stringify(resultAnswerSections);
  const errorCount = result ? analyzeErrors(result.rows, resultAnswerSections).filter(r => r.severity !== "ok").length : 0;
  const customRowScore = row => resultQuestions.reduce((sum, q) => {
    const student = String(row[normKey(q)] || row[q] || "").trim().toUpperCase();
    const correct = String(answers[q] || "").trim().toUpperCase();
    const state = classify(student, correct);
    return sum + (state === "correct" ? resultScoring.correct : state === "wrong" ? resultScoring.wrong : resultScoring.unanswered);
  }, 0);

  const deleteResultRow = async (rowIndex) => {
    if (!result) return;
    const row = result.rows[rowIndex];
    if (!row) return;

    const ok = window.confirm(`Xóa phiếu ${row.file_id || rowIndex + 1}? Dòng này cũng sẽ bị xóa khỏi file Excel tải về.`);
    if (!ok) return;

    try {
      const res = await fetch(`${API}/jobs/${result.job_id}/rows/${rowIndex}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không xoá được phiếu");

      setResult(prev => {
        if (!prev) return prev;
        const rows = prev.rows.filter((_, i) => i !== rowIndex);
        return { ...prev, rows, count: rows.length };
      });
      setDetailRow(prev => (prev?.file_id === row.file_id ? null : prev));
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };

  const saveResultCorrections = async (rowIndex, corrections) => {
    if (!result) return null;

    const res = await fetch(`${API}/jobs/${result.job_id}/rows/${rowIndex}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ corrections }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = data.detail || "Không lưu được sửa đổi";
      setError(message);
      throw new Error(message);
    }

    setResult(prev => {
      if (!prev) return prev;
      const rows = prev.rows.map((row, i) => i === rowIndex ? data.row : row);
      return { ...prev, rows, count: data.count ?? rows.length };
    });
    setDetailRow(prev => {
      const currentIndex = result.rows.findIndex(row => row.file_id === prev?.file_id);
      return currentIndex === rowIndex ? data.row : prev;
    });
    setError("");
    return data.row;
  };

  const loadVisualImages = async () => {
    if (!result?.job_id) return;
    try {
      const res = await fetch(`${API}/jobs/${result.job_id}/images`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Không tải được ảnh visual check");
      setVisualImages(data.images || []);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };

  if (!auth?.accessToken) {
    return <AuthPage onAuth={handleAuth} />;
  }

  return (
    <div style={S.app}>
      <Header
        tab={tab}
        setTab={setTab}
        images={images}
        filledCount={filledCount}
        errorCount={errorCount}
        ALL_Q={ALL_Q}
        user={auth.user}
        onLogout={logout}
      />
      <PageHero tab={tab} />
      <div style={S.body}>
        {tab === "exams" && <ExamManagementTab token={auth.accessToken} />}

        {tab === "upload" && (
          <div>
            <div style={{ marginBottom: 14, padding: 14, background: "#f8faff", border: "1px solid #d0e4f7", borderRadius: 10 }}>
              <div style={{ fontWeight: 700, color: "#1f4e79", marginBottom: 10 }}>Chọn mẫu phiếu trước khi chấm</div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, fontWeight: 600 }}>
                  <input type="radio" checked={templateMode === "vju"} onChange={() => setTemplateMode("vju")} />
                  Mẫu phiếu VJU
                </label>
                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, fontWeight: 600 }}>
                  <input type="radio" checked={templateMode === "custom"} onChange={() => setTemplateMode("custom")} />
                  Mẫu phiếu khác
                </label>
                {templateMode === "custom" && (
                  <>
                    <select style={{ ...S.textIn, width: 240 }} value={customFormId} onChange={e => setCustomFormId(e.target.value)}>
                      {customForms.length ? customForms.map(form => (
                        <option key={form.id} value={form.id}>{form.name}</option>
                      )) : <option value="default">Chưa có form đã lưu</option>}
                    </select>
                    <button style={S.btnSmall} onClick={() => { setBuilderSampleFile(images[0] || null); setTab("ocr"); }}>Mở Form Builder/OMR Area Builder</button>
                  </>
                )}
              </div>
              {templateMode === "custom" && !customForms.length && (
                <div style={{ fontSize: 12, color: "#856404", marginTop: 8 }}>PDF/ảnh đã upload chỉ là phiếu cần chấm. Với “Mẫu phiếu khác”, bạn cần mở Form Builder, dùng PDF/ảnh đó làm mẫu, kéo vùng OMR và bấm “Áp dụng OMR template” để lưu form trước.</div>
              )}
            </div>
            <div style={S.dropzone} onDrop={onDrop} onDragOver={e => e.preventDefault()}
              onClick={() => document.getElementById("fi").click()}>
              <div style={{ fontSize: 48 }}>📄</div>
              <p style={{ margin: "8px 0 4px", fontWeight: 600 }}>Kéo thả ảnh/PDF phiếu thi vào đây</p>
              <p style={{ margin: 0, color: "#888", fontSize: 13 }}>hoặc click để chọn file (.jpg, .png, .pdf)</p>
              <input id="fi" type="file" multiple accept="image/*,.pdf,application/pdf" style={{ display: "none" }} onChange={onDrop} />
            </div>
            {images.length > 0 && (
              <div style={S.fileList}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <b>Đã chọn {images.length} ảnh</b>
                  <button style={S.btnDanger} onClick={() => setImages([])}>Xóa tất cả</button>
                </div>
                {images.map((f, i) => (
                  <div key={i} style={S.fileItem}>
                    <span>📷 {f.name}</span>
                    <button style={S.removeBtn} onClick={() => setImages(p => p.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
              </div>
            )}
            <div style={S.actions}>
              <button style={S.btnSecondary} onClick={() => {
                if (templateMode === "custom" && !customForms.length) {
                  setError("Bạn đang chọn Mẫu phiếu khác nhưng chưa có form đã lưu. Hãy mở Form Builder để tạo form trước.");
                  return;
                }
                setError("");
                setTab("key");
              }}>Tiếp theo: Nhập đáp án →</button>
            </div>
          </div>
        )}

        {tab === "key" && (
          <div>
            <div style={{ marginBottom: 14, padding: "10px 14px", border: "1px solid #d0e4f7", background: "#f0f7ff", borderRadius: 8, fontSize: 13 }}>
              <b>Mẫu đang dùng để chấm:</b> <span style={{ color: templateMode === "custom" ? "#2e7d32" : "#1f4e79", fontWeight: 700 }}>{selectedTemplateLabel}</span>
              {templateMode === "custom" && (
                <button style={{ ...S.btnSmall, marginLeft: 10 }} onClick={() => setTab("upload")}>Đổi mẫu</button>
              )}
            </div>
            {templateMode === "custom" && customTemplateLoading && (
              <div style={{ marginBottom: 14, padding: "10px 14px", border: "1px solid #d0e4f7", background: "#e8f4ff", borderRadius: 8, fontSize: 13, color: "#1f4e79", display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ display: "inline-block", width: 16, height: 16, border: "2px solid #2e75b6", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.8s linear infinite" }}></span>
                Đang tải danh sách câu từ mẫu phiếu...
                <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
              </div>
            )}
            {templateMode === "custom" && !customTemplateLoading && !customQuestions.length && (
              <div style={{ marginBottom: 14, padding: "10px 14px", border: "1px solid #ffc107", background: "#fff3cd", borderRadius: 8, fontSize: 13, color: "#856404" }}>
                {customTemplateError
                  ? <>⚠️ Lỗi tải template: {customTemplateError}. <button style={{ ...S.btnSmall, marginLeft: 8 }} onClick={() => fetchCustomTemplate(customFormId)}>🔄 Thử lại</button></>
                  : <>Chưa tải được danh sách câu từ custom form. <button style={{ ...S.btnSmall, marginLeft: 8 }} onClick={() => fetchCustomTemplate(customFormId)}>🔄 Tải lại</button> hoặc quay lại Upload chọn lại mẫu / bấm Áp dụng OMR template lại.</>
                }
              </div>
            )}
            <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>Đã nhập: <span style={{ color: "#1f4e79" }}>{activeFilledCount}/{activeQuestions.length}</span> câu</span>
              <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button style={S.btnSmall} onClick={exportJSON}>⬇️ Xuất JSON</button>
                <button style={S.btnSmall} onClick={() => importRef.current.click()}>⬆️ Import JSON</button>
                <input ref={importRef} type="file" accept=".json" style={{ display: "none" }} onChange={importJSON} />
                <button style={{ ...S.btnSmall, background: "#fff0f0", color: "#c00", borderColor: "#faa" }}
                  onClick={() => setAnswers(makeEmpty())}>🗑 Xóa hết</button>
              </div>
            </div>
            {Object.entries(answerSections).map(([sec, qs]) => (
              <div key={sec} style={S.section}>
                <h3 style={S.secTitle}>{sec}</h3>
                <div style={S.ansGrid}>
                  {qs.map((q, i) => (
                    <div key={q} style={S.ansItem}>
                      <label style={S.qLabel}>{q.match(/\d+/) ? `Câu ${parseInt(q.match(/\d+/)[0], 10)}` : `Câu ${i + 1}`}</label>
                      <select style={{
                        ...S.sel,
                        background: answers[q] ? "#e8f4ff" : "#fff",
                        borderColor: answers[q] ? "#2e75b6" : "#ccc",
                        fontWeight: answers[q] ? "700" : "400",
                        color: answers[q] ? "#1f4e79" : "#999",
                      }} value={answers[q] || ""} onChange={e => setAns(q, e.target.value)}>
                        <option value="">—</option>
                        {(() => {
                          console.log("questionOptions for q:", q, questionOptions[q]);
                          return (questionOptions[q] || ["A", "B", "C", "D"]).map(o => <option key={o} value={o}>{o}</option>);
                        })()}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div style={S.scoringBox}>
              <h3 style={{ margin: "0 0 10px" }}>⚖️ Thang điểm</h3>
              <div style={S.ansGrid}>
                {[["correct", "✅ Đúng"], ["wrong", "❌ Sai"], ["unanswered", "— Bỏ trống / Invalid"]].map(([k, lb]) => (
                  <div key={k} style={S.ansItem}>
                    <label style={S.qLabel}>{lb}</label>
                    <input type="number" step="0.25" style={S.numIn} value={scoring[k]}
                      onChange={e => setScoring(p => ({ ...p, [k]: parseFloat(e.target.value) }))} />
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 11, color: "#888", marginTop: 8 }}>
                ℹ️ Mẫu điền không hợp lệ tự động tính như bỏ trống.
              </div>
            </div>
            {error && <div style={S.error}>⚠️ {error}</div>}
            <div style={S.actions}>
              <button style={S.btnPrimary} onClick={submit} disabled={loading}>
                {loading ? "⏳ Đang chấm..." : "🚀 Bắt đầu chấm điểm"}
              </button>
            </div>
          </div>
        )}

        {tab === "result" && result && (
          <div>
            <div style={{ marginBottom: 12, padding: "10px 14px", border: "1px solid #d0e4f7", background: "#f0f7ff", borderRadius: 8, fontSize: 13 }}>
              <b>Đã chấm bằng:</b> <span style={{ color: resultIsCustom ? "#2e7d32" : "#1f4e79", fontWeight: 700 }}>{result.templateLabel || selectedTemplateLabel}</span>
            </div>
            {resultTemplateChanged && (
              <div style={{ marginBottom: 12, padding: "10px 14px", background: "#fff3cd", borderRadius: 8, border: "1px solid #ffc107", fontSize: 13, color: "#856404" }}>
                ⚠️ Template custom đã thay đổi sau lần chấm này. Hãy bấm “Bắt đầu chấm điểm” lại để bubble detect và điểm khớp template mới.
              </div>
            )}
            <div style={S.statsRow}>
              {Object.entries(stats()).map(([lb, v]) => (
                <div key={lb} style={S.statCard}>
                  <div style={S.statLabel}>{lb}</div>
                  <div style={S.statVal}>{v}</div>
                  <div style={S.statSub}>TB / {result.count} TS</div>
                </div>
              ))}
            </div>
            {errorCount > 0 && (
              <div style={{ marginBottom: 12, padding: "10px 14px", background: "#fff3cd", borderRadius: 8, border: "1px solid #ffc107", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 13 }}>⚠️ <b>{errorCount} phiếu</b> có lỗi — kiểm tra trước khi tải Excel!</span>
                <button style={{ ...S.btnSmall, borderColor: "#ffc107", color: "#856404" }} onClick={() => setTab("errors")}>Kiểm tra ngay →</button>
              </div>
            )}
            <p style={{ fontSize: 12, color: "#888", margin: "0 0 8px" }}>👆 Click hàng để xem chi tiết (chỉ đọc — sửa ở tab Kiểm tra & Sửa)</p>
            <div style={{ overflowX: "auto" }}>
              <table style={S.table}>
                <thead><tr>
                  {(resultIsCustom ? ["STT", "File", ...Object.keys(resultAnswerSections), "TỔNG", "Thao tác"] : ["STT", "File", "SBD", "Mã đề", "Ca thi", "Mã CTĐT", "Tự chọn", "Toán", "PTBV", "Vật lý", "Hóa", "Sinh", "CNNN", "TỔNG", "Thao tác"]).map(h => (
                    <th key={h} style={S.th}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {result.rows.map((row, i) => {
                    const sbd = [1, 2, 3, 4].map(j => row[`sbd${j}`] || "").join("");
                    const made = [1, 2, 3].map(j => row[`made${j}`] || "").join("");
                    const cathi = [1, 2].map(j => row[`cathi${j}`] || "").join("");
                    const mactdt = [1, 2].map(j => row[`mactdt${j}`] || "").join("");
                    const tuchon = [1, 2].map(j => row[`tc${j}`] || "").join("");
                    const total = resultIsCustom ? customRowScore(row) : parseFloat(row.TOTAL || 0);
                    const tbg = total >= 15 ? "#c6efce" : total >= 8 ? "#ffeb9c" : "#ffc7ce";
                    const analyzed = analyzeErrors([row], resultAnswerSections)[0];
                    const hasError = analyzed.severity !== "ok";
                    return (
                      <tr key={i} style={{ ...(i % 2 ? S.trOdd : S.trEven), cursor: "pointer", outline: hasError ? "2px solid #ff980044" : "none" }}
                        onClick={() => setDetailRow(row)}>
                        <td style={S.td}>{i + 1}</td>
                        <td style={{ ...S.td, fontSize: 11 }}>{row.file_id}{hasError && <span style={{ marginLeft: 4, fontSize: 10, color: "#ff6f00" }}>⚠️</span>}</td>
                        {resultIsCustom ? Object.entries(resultAnswerSections).map(([section, qs]) => {
                          const correct = qs.filter(q => classify(String(row[normKey(q)] || row[q] || "").trim().toUpperCase(), String(answers[q] || "").trim().toUpperCase()) === "correct").length;
                          const answered = qs.filter(q => String(row[normKey(q)] || row[q] || "").trim()).length;
                          return <td key={section} style={S.td}>{correct}/{qs.length} đúng<br /><span style={{ fontSize: 10, color: "#777" }}>{answered}/{qs.length} đã tô</span></td>;
                        }) : (
                          <>
                            <td style={S.td}>{sbd}</td>
                            <td style={S.td}>{made}</td>
                            <td style={S.td}>{cathi}</td>
                            <td style={S.td}>{mactdt || "—"}</td>
                            <td style={S.td}>{tuchon || "—"}</td>
                            {["Toan (Bat buoc)", "PTBV (Bat buoc)", "Vat ly", "Hoa hoc", "Sinh hoc", "CNNN"]
                              .map(s => <td key={s} style={S.td}>{row[`${s}_score`] ?? 0}</td>)}
                          </>
                        )}
                        <td style={{ ...S.td, fontWeight: "bold", background: tbg }}>{total}</td>
                        <td style={{ ...S.td, minWidth: 136 }}>
                          <button style={S.btnView} onClick={e => { e.stopPropagation(); setDetailRow(row); }}>🔍 Xem</button>
                          <a
                            href={`${API}/jobs/${result.job_id}/images/${encodeURIComponent(row.file_id || "")}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ ...S.btnSecondary, marginLeft: 6, textDecoration: "none", display: "inline-block" }}
                            onClick={e => e.stopPropagation()}>
                            🖼️ Detect
                          </a>
                          <button style={{ ...S.btnDelete, marginLeft: 6 }} onClick={e => { e.stopPropagation(); deleteResultRow(i); }}>🗑 Xóa</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={S.actions}>
              <a href={`${API}/download/${result.job_id}`} style={S.btnPrimary}>⬇️ Tải Excel</a>
              <a href={`${API}/download/${result.job_id}/csv`} style={S.btnSecondary}>⬇️ Tải CSV</a>
              <button style={S.btnSecondary} onClick={loadVisualImages}>🖼️ Xem ảnh detect</button>
              <button style={S.btnSecondary} onClick={() => { setResult(null); setImages([]); setTab("upload"); }}>🔄 Chấm lại</button>
            </div>
            {visualImages && (
              <div style={{ marginTop: 14, padding: 12, background: "#fff", border: "1px solid #ddd", borderRadius: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>Ảnh visual check ({visualImages.length})</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {visualImages.map(image => (
                    <a
                      key={image.name}
                      href={`${API}${image.url}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ ...S.btnSmall, textDecoration: "none" }}>
                      {image.name}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "result" && !result && (
          <div style={{ textAlign: "center", padding: 60, color: "#aaa" }}>
            📭 Chưa có kết quả. Hãy upload ảnh và nhập đáp án trước.
          </div>
        )}

        {tab === "errors" && <ErrorCheckTab result={result} answers={answers} sections={resultAnswerSections} scoring={resultScoring} onSaveCorrections={saveResultCorrections} />}
        {tab === "ocr" && <OcrTab
          result={result}
          images={images}
          initialSampleFile={builderSampleFile}
          activeCustomFormId={customFormId}
          onFormSaved={(form) => { loadCustomForms(); setTemplateMode("custom"); setCustomFormId(form.form_id); if (form.template) { setCustomTemplate(form.template); setCustomTemplateAreas(form.areas || []); setCustomAnswerFields(form.answerFields || form.answer_fields || []); setCustomTemplateError(""); } fetchCustomTemplate(form.form_id); setResult(null); setDetailRow(null); setTab("upload"); }}
        />}
        {tab === "forms" && <FormsManagementTab
          customForms={customForms}
          activeCustomFormId={customFormId}
          activeFormTemplate={customTemplate}
          activeFormAreas={customTemplateAreas}
          activeFormLoading={customTemplateLoading}
          activeFormError={customTemplateError}
          onRefresh={loadCustomForms}
          onLoadForm={(formId) => {
            setTemplateMode("custom");
            setCustomFormId(formId);
            fetchCustomTemplate(formId);
            setResult(null);
            setDetailRow(null);
          }}
          onEditForm={(formId) => {
            setTemplateMode("custom");
            setCustomFormId(formId);
            fetchCustomTemplate(formId);
            setResult(null);
            setDetailRow(null);
            setTab("ocr");
          }}
          onClearActiveForm={() => {
            setCustomFormId("default");
            setCustomTemplate(null);
            setCustomTemplateAreas([]);
            setCustomAnswerFields([]);
          }}
        />}
        {tab === "ai" && <AIGradingPage />}
        {tab === "detect" && <DetectionSettingsTab />}
      </div>

      {detailRow && (
        <DetailModal
          row={detailRow}
          answers={answers}
          corrections={{}}
          sections={resultAnswerSections}
          scoring={resultScoring}
          onCorrect={() => { }}
          onClose={() => setDetailRow(null)}
          allowEdit={false}
        />
      )}
    </div>
  );
}

const S = {
  app: { fontFamily: "'Segoe UI',sans-serif", maxWidth: 1200, margin: "0 auto", padding: "0 16px 40px" },
  header: { background: "linear-gradient(135deg,#c62828,#b71c1c)", color: "#fff", padding: "22px 30px", borderRadius: "0 0 16px 16px", marginBottom: 22 },
  title: { margin: 0, fontSize: 21, fontWeight: 700 },
  subtitle: { margin: "4px 0 0", opacity: .85, fontSize: 13 },
  tabs: { display: "flex", gap: 6, marginBottom: 18, flexWrap: "wrap" },
  tab: { padding: "9px 16px", border: "2px solid #b71c1c", borderRadius: 8, background: "#fff", color: "#b71c1c", cursor: "pointer", fontWeight: 600, fontSize: 13, position: "relative" },
  tabActive: { background: "#b71c1c", color: "#fff" },
  badge: { background: "#b71c1c", color: "#fff", borderRadius: 10, padding: "1px 6px", fontSize: 11, marginLeft: 6 },
  body: { background: "#fff", borderRadius: 12, padding: 22, boxShadow: "0 2px 12px #0001" },
  dropzone: { border: "2px dashed #b71c1c", borderRadius: 12, padding: "44px 24px", textAlign: "center", cursor: "pointer", background: "#fff0f0", marginBottom: 14 },
  fileList: { background: "#fff7f7", borderRadius: 8, padding: 14, marginBottom: 14 },
  fileItem: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "5px 0", borderBottom: "1px solid #eee" },
  removeBtn: { background: "none", border: "none", color: "#c62828", cursor: "pointer", fontSize: 16 },
  section: { marginBottom: 16, padding: 14, background: "#fff5f5", borderRadius: 8, border: "1px solid #f3c2c2" },
  secTitle: { margin: "0 0 10px", color: "#b71c1c", fontSize: 14 },
  ansGrid: { display: "flex", flexWrap: "wrap", gap: 8 },
  ansItem: { display: "flex", flexDirection: "column", alignItems: "center", gap: 3 },
  authLabel: { display: "block", fontSize: 13, color: "#344054", fontWeight: 700, marginBottom: 12 },
  authInput: { width: "100%", marginTop: 5, padding: "10px 12px", borderRadius: 8, border: "1px solid #c8d4e3", fontSize: 14, boxSizing: "border-box" },
  formLabel: { display: "block", fontSize: 12, color: "#344054", fontWeight: 700 },
  qLabel: { fontSize: 11, color: "#666", fontWeight: 600 },
  smallLabel: { display: "block", fontSize: 11, color: "#555", fontWeight: 700, margin: "8px 0 3px" },
  sel: { width: 52, padding: "5px 2px", borderRadius: 6, border: "1px solid #ccc", fontSize: 14, textAlign: "center", cursor: "pointer" },
  numIn: { width: 70, padding: "5px 8px", borderRadius: 6, border: "1px solid #aaa", fontSize: 14 },
  textIn: { width: "100%", minWidth: 110, padding: "5px 8px", borderRadius: 6, border: "1px solid #aaa", fontSize: 12, boxSizing: "border-box" },
  coordIn: { width: 64, padding: "5px 6px", borderRadius: 6, border: "1px solid #aaa", fontSize: 12, boxSizing: "border-box" },
  scoringBox: { background: "#fff0f0", border: "1px solid #f2b8b8", borderRadius: 8, padding: 14, marginBottom: 16 },
  actions: { display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap", alignItems: "center" },
  btnPrimary: { background: "#c62828", color: "#fff", border: "none", padding: "11px 26px", borderRadius: 8, cursor: "pointer", fontSize: 14, fontWeight: 600, textDecoration: "none", display: "inline-block" },
  btnSecondary: { background: "#fff", color: "#c62828", border: "2px solid #c62828", padding: "9px 22px", borderRadius: 8, cursor: "pointer", fontSize: 14, fontWeight: 600 },
  btnSmall: { background: "#fff5f5", color: "#b71c1c", border: "1px solid #b71c1c", padding: "6px 12px", borderRadius: 6, cursor: "pointer", fontSize: 12, fontWeight: 600 },
  btnDisabled: { opacity: 0.55, cursor: "not-allowed" },
  btnDanger: { background: "#fff0f0", color: "#c00", border: "1px solid #faa", padding: "5px 12px", borderRadius: 6, cursor: "pointer", fontSize: 12 },
  btnView: { background: "#fff5f5", color: "#b71c1c", border: "1px solid #b71c1c", padding: "3px 10px", borderRadius: 5, cursor: "pointer", fontSize: 12 },
  btnDelete: { background: "#c62828", color: "#fff", border: "1px solid #c62828", padding: "3px 10px", borderRadius: 5, cursor: "pointer", fontSize: 12 },
  error: { background: "#ffc7ce", border: "1px solid #e00", borderRadius: 8, padding: "10px 14px", marginBottom: 12, color: "#900", fontSize: 13 },
  statsRow: { display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 },
  statCard: { background: "#fff5f5", border: "1px solid #b71c1c", borderRadius: 8, padding: "10px 14px", textAlign: "center", minWidth: 80, flex: 1 },
  statLabel: { fontSize: 11, color: "#555", fontWeight: 600 },
  statVal: { fontSize: 20, fontWeight: 700, color: "#b71c1c" },
  statSub: { fontSize: 10, color: "#888" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  th: { background: "#b71c1c", color: "#fff", padding: "9px 8px", textAlign: "center", whiteSpace: "nowrap" },
  td: { padding: "7px 8px", textAlign: "center", border: "1px solid #e8e8e8" },
  trEven: { background: "#fff" },
  trOdd: { background: "#fff7f7" },
  templateStage: { position: "relative", width: "100%", maxWidth: 760, background: "#f3f4f6", border: "1px solid #ddd", borderRadius: 8, overflow: "visible", userSelect: "none", cursor: "crosshair" },
  templateImage: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none" },
  areaBox: { position: "absolute", border: "2px solid", borderRadius: 3, padding: 0, cursor: "pointer", display: "block", boxSizing: "border-box", overflow: "visible" },
  areaTag: { position: "absolute", left: 0, top: -22, color: "#fff", fontSize: 11, fontWeight: 700, padding: "2px 6px", borderRadius: 4, whiteSpace: "nowrap" },
  resizeHandle: { position: "absolute", width: 10, height: 10, background: "#fff", border: "2px solid currentColor", borderRadius: 3, boxSizing: "border-box", zIndex: 2 },
  resizeNW: { left: -6, top: -6, cursor: "nwse-resize" },
  resizeNE: { right: -6, top: -6, cursor: "nesw-resize" },
  resizeSW: { left: -6, bottom: -6, cursor: "nesw-resize" },
  resizeSE: { right: -6, bottom: -6, cursor: "nwse-resize" },
  sidePanel: { background: "#fff7f7", border: "1px solid #f3c2c2", borderRadius: 8, padding: 14 },
  overlay: { position: "fixed", inset: 0, background: "#0008", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 },
  modal: { background: "#fff", borderRadius: 14, width: "100%", maxWidth: 1080, maxHeight: "94vh", overflow: "hidden", display: "flex", flexDirection: "column", boxSizing: "border-box", minWidth: 0, boxShadow: "0 8px 40px #0005" },
  mHead: { background: "linear-gradient(135deg,#c62828,#b71c1c)", color: "#fff", padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" },
  closeBtn: { background: "none", border: "none", color: "#fff", fontSize: 20, cursor: "pointer" },
  mBody: { padding: 18, overflow: "auto", flex: 1, minWidth: 0, minHeight: 0 },
  summRow: { display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" },
  sumCard: { flex: 1, minWidth: 80, padding: "10px 10px", borderRadius: 8, textAlign: "center" },
  mCols: { display: "flex", gap: 18, flexWrap: "wrap" },
  mSubTitle: { margin: "0 0 10px", fontSize: 13, color: "#b71c1c", borderBottom: "2px solid #f2b8b8", paddingBottom: 5 },
};
