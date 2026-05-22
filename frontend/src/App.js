import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import BubbleFirstLab from "./BubbleFirstLab";

const API_BASE = process.env.REACT_APP_API_BASE || "http://localhost:8000";
const API = API_BASE;
const FONT_STACK = "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, sans-serif";
const VJU = {
  text: "#333333",
  charcoal: "#33373D",
  crimson: "#CC3366",
  deepCrimson: "#AB2523",
  rose: "#F78DA7",
  green: "#007F3E",
  success: "#39B54A",
  alert: "#CF2E2E",
  warning: "#FCB900",
  light: "#F2F2F2",
  medium: "#7C7C7C",
  border: "#D5D8DC",
  divider: "#ABB8C3",
  blue: "#066AAB",
};

const SEMESTER_OPTIONS = [
  { value: "I", label: "Kỳ I" },
  { value: "II", label: "Kỳ II" },
  { value: "III", label: "Kỳ III" },
  { value: "HE", label: "Kỳ hè" },
];
const LECTURER_TITLE_OPTIONS = ["TS.", "ThS.", "TS./ThS."];
const FACULTY_OPTIONS = [
  { value: "FATE", label: "Khoa Khoa học và Công nghệ tiên tiến (FATE)" },
  { value: "SHSS", label: "Khoa Khoa học Xã hội liên ngành (SHSS)" },
];
const TRAINING_PROGRAMS = {
  FATE: [
    "Khoa học và Kỹ thuật máy tính",
    "Cơ điện tử thông minh và sản xuất theo phương thức Nhật Bản",
    "Công nghệ thực phẩm và Sức khỏe",
    "Nông nghiệp thông minh và Bền vững",
    "Kỹ thuật Xây dựng",
    "Đổi mới và Phát triển toàn cầu",
    "Công nghệ kỹ thuật Chip bán dẫn",
    "Điều khiển thông minh và Tự động hóa",
  ],
  SHSS: [
    "Nhật Bản học",
    "Khu vực học",
    "Quản trị kinh doanh",
    "Chính sách công",
    "Lãnh đạo toàn cầu",
    "Biến đổi khí hậu và phát triển",
  ],
};
const labelFromOptions = (options, value) => options.find(item => item.value === value)?.label || value || "—";
const semesterLabel = value => labelFromOptions(SEMESTER_OPTIONS, value);
const facultyLabel = value => labelFromOptions(FACULTY_OPTIONS, value);
const lecturerDisplay = exam => [exam?.lecturer_title, exam?.lecturer_name].filter(Boolean).join(" ") || "—";
const currentAcademicYear = () => {
  const now = new Date();
  const year = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return `${year}/${year + 1}`;
};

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
const uploadFileKey = file => `${file.name}:${file.size}:${file.lastModified}`;
const toApiImageUrl = url => {
  if (!url) return "";
  if (/^https?:\/\//i.test(url) || String(url).startsWith("data:")) return url;
  return `${API}${String(url).startsWith("/") ? "" : "/"}${url}`;
};
const rowImageUrl = (row, kind) => {
  const url = kind === "checked"
    ? (row?.checked_image_url || row?.checked_url || row?.preview_url)
    : (row?.original_image_url || row?.original_url || row?.original_image);
  if (url) return toApiImageUrl(url);
  const jobId = row?.job_id;
  const fileId = row?.file_id;
  if (!jobId || !fileId) return "";
  const route = kind === "checked" ? "images" : "original-images";
  return `${API}/jobs/${jobId}/${route}/${encodeURIComponent(fileId)}`;
};

const valueFromKeys = (row, keys = []) => (keys || [])
  .map(key => String(row?.[normKey(key)] ?? row?.[key] ?? "").trim())
  .join("");

const infoItemsForRow = row => {
  const dynamicItems = Array.isArray(row?.infoFields)
    ? row.infoFields.map(field => ({
      label: field.label || field.blockName || "Thông tin",
      value: valueFromKeys(row, field.keys || []),
    })).filter(item => item.label)
    : [];
  if (dynamicItems.length) return dynamicItems;
  return [
    { label: "SBD", value: valueFromKeys(row, ["sbd1", "sbd2", "sbd3", "sbd4", "sbd5", "sbd6"]) },
    { label: "Mã đề", value: valueFromKeys(row, ["made1", "made2", "made3"]) },
    { label: "Ca thi", value: valueFromKeys(row, ["cathi1", "cathi2"]) },
    { label: "CCCD", value: valueFromKeys(row, Array.from({ length: 12 }, (_, i) => `cccd${i + 1}`)) },
    { label: "Mã CTĐT", value: valueFromKeys(row, ["mactdt1", "mactdt2"]) },
    { label: "Tự chọn", value: valueFromKeys(row, ["tc1", "tc2"]) },
  ];
};

const RESULT_METADATA_KEYS = new Set([
  "file_id",
  "row_index",
  "exam_id",
  "exam_name",
  "job_id",
  "__sheet_id",
  "template_type",
  "templateMode",
  "customFormId",
  "answerSections",
  "answers",
  "scoring",
  "infoFields",
  "original_image_url",
  "checked_image_url",
  "original_image_path",
  "checked_image_path",
  "original_url",
  "checked_url",
  "preview_url",
]);

const hasUsableResultData = result => {
  if (!result || typeof result !== "object") return false;
  return Object.entries(result).some(([key, value]) => {
    if (RESULT_METADATA_KEYS.has(key) || String(key).startsWith("__")) return false;
    if (value === undefined || value === null) return false;
    return String(value).trim() !== "";
  });
};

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
  QTYPE_INT: { values: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"], direction: "vertical" },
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
const isNonAnswerSemanticArea = area => ["SBD", "CCCD", "MA_DE", "CA_THI", "MADE", "SOBAODANH"].includes(String(area?.semanticType || area?.blockName || "").toUpperCase());
const isCompositeIntAnswerArea = area => (
  area?.type === "omr"
  && isIntArea(area)
  && !isNonAnswerSemanticArea(area)
  && area.excludeFromAnswerKey !== true
);
const compositeDigitLabelsForArea = area => {
  const blockName = normKey(area?.blockName || area?.key || "digit").replace(/[^a-z0-9_]+/g, "_") || "digit";
  const count = Math.max(1, physicalCountForArea(area));
  return expandFieldLabel(`${blockName}_d1..${count}`);
};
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
    questionOptions[key] = field?.inputType === "text" ? ["__TEXT__"] : options;
  });
  return { sections, questionOptions };
};

function classify(student, correct) {
  if (!student) return "empty";
  if (student === correct) return "correct";
  if (student.length > 1 && correct.length <= 1 && /^[A-E]+$/.test(student)) return "invalid";
  return "wrong";
}

function scoreForState(state, scoringCfg) {
  if (state === "correct") return scoringCfg.correct;
  if (state === "wrong") return scoringCfg.wrong;
  if (state === "invalid") return 0;
  return scoringCfg.unanswered;
}

function analyzeErrors(rows, sections = SECTIONS) {
  return rows.map(row => {
    let invalidCount = 0, emptyCount = 0;
    const invalidQuestions = [], emptyQuestions = [];
    Object.entries(sections).forEach(([sec, qs]) => {
      qs.forEach((q, i) => {
        const nk = normKey(q);
        const val = (row[nk] || "").trim().toUpperCase();
        if (val.length > 1 && /^[A-E]+$/.test(val)) { invalidCount++; invalidQuestions.push({ sec, num: i + 1, val }); }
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
          <div style={{ fontSize: 13, color: "#667085", marginTop: 4 }}>{mode === "login" ? "Đăng nhập để chấm bài" : "Tạo tài khoản giáo viên"}</div>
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

function DashboardShell({
  tab,
  setTab,
  images,
  filledCount,
  errorCount,
  ALL_Q,
  user,
  onLogout,
  result,
  exams = [],
  selectedTemplateLabel,
  templateMode,
  children,
}) {
  const [isScrolled, setIsScrolled] = useState(false);
  useEffect(() => {
    const before = window.scrollY || 0;
    window.scrollTo({ top: 0, behavior: "auto" });
    console.log("[tab-change-scroll-reset]", { tab, before, after: window.scrollY || 0 });
  }, [tab]);

  useEffect(() => {
    let frame = 0;
    const updateScrolled = () => {
      frame = 0;
      const y = window.scrollY || 0;
      setIsScrolled(prev => {
        if (!prev && y > 32) return true;
        if (prev && y < 8) return false;
        return prev;
      });
    };
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateScrolled);
    };
    updateScrolled();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  const topNavItems = [
    ["dashboard", "Dashboard"],
    ["exams", "Kỳ thi"],
    ["upload", "Upload & Chấm phiếu"],
    ["result", "Kết quả"],
    ["errors", "Kiểm tra lỗi"],
    ["key", "Answer Key"],
    ["forms", "Template phiếu"],
    ["ocr", "OCR/QR"],
    ["bubbleFirst", "Bubble Lab"],
    ["detect", "Detection"],
  ];
  const workflowItems = [
    ["dashboard", "Dashboard"],
    ["exams", "Kỳ thi"],
    ["upload", "Upload & Chấm phiếu"],
    ["result", "Kết quả"],
    ["errors", "Kiểm tra lỗi"],
    ["key", "Answer Key"],
    ["forms", "Template phiếu"],
    ["ocr", "OCR/QR"],
    ["bubbleFirst", "Bubble Lab"],
    ["detect", "Detection"],
  ];
  const t = {
    dashboard: { title: "Dashboard", sub: "Tổng quan kỳ thi, phiếu đã chấm và các mục cần kiểm tra" },
    exams: { title: "Kỳ thi", sub: "Quản lý kỳ thi, môn học, lớp và thông tin giảng viên" },
    upload: { title: "Upload & Chấm phiếu", sub: "Chọn kỳ thi, upload PDF/PNG/JPG và chấm bằng pipeline OMR hiện có" },
    key: { title: "Answer Key", sub: "Nhập đáp án đúng, import/export JSON và thiết lập thang điểm" },
    result: { title: "Kết quả & Export", sub: "Xem điểm, ảnh detect, tải Excel/CSV và chấm lại khi cần" },
    errors: { title: "Kiểm tra & Sửa lỗi", sub: "Rà soát Empty, Multiple/Invalid và lưu correction để rescore" },
    ocr: { title: "OCR/QR & Define Areas", sub: "Form builder, define areas và calibration wizard cho custom template" },
    forms: { title: "Template phiếu", sub: "Load, preview, đổi tên, nhân bản hoặc xóa custom form" },
    bubbleFirst: { title: "Bubble First Lab", sub: "Debug bubble-first detector độc lập với flow chấm chính" },
    detect: { title: "Detection Settings", sub: "Tinh chỉnh threshold/alignment hiện có" },
  }[tab] || { title: "VJU OMR", sub: "Hệ thống chấm phiếu trắc nghiệm tự động" };
  const badgeFor = id => (
    id === "exams" && exams?.length > 0 ? exams.length :
    id === "upload" && images.length > 0 ? images.length :
      id === "key" && filledCount > 0 ? `${filledCount}/${ALL_Q.length}` :
        id === "errors" && errorCount > 0 ? errorCount :
          id === "result" && result?.count ? result.count :
            null
  );
  return (
    <div style={S.dashboardShell}>
      <div style={{ ...S.stickyChrome, ...(isScrolled ? S.stickyChromeScrolled : {}) }}>
      <header style={S.institutionHeader}>
        <div style={S.brandBlock}>
          <div style={S.brandLogo}>
            <img
              src="/logo192.png"
              alt="VJU"
              style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "50%" }}
              onError={e => { e.target.style.display = "none"; e.target.parentNode.innerText = "V"; }}
            />
          </div>
          <div>
            <div style={S.brandTitle}>TRƯỜNG ĐẠI HỌC VIỆT NHẬT</div>
            <div style={S.brandSub}>VNU Vietnam Japan University</div>
          </div>
        </div>
        <div style={S.headerDivider} />
        <div style={S.headerTitle}>Hệ thống chấm phiếu thi trắc nghiệm tự động</div>
        <div style={{ flex: 1 }} />
        <div style={S.headerUser}>
          <div style={S.userAvatar}>{String(user?.name || user?.email || "GV").slice(0, 2).toUpperCase()}</div>
          <span style={S.headerUserName}>{user?.name || user?.email}</span>
          <button type="button" onClick={onLogout} style={S.headerLogout}>Đăng xuất</button>
        </div>
      </header>
      <nav style={S.primaryNav}>
        {topNavItems.map(([id, label]) => {
          const active = tab === id;
          const badge = badgeFor(id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              style={{ ...S.primaryNavItem, ...(active ? S.primaryNavItemActive : {}) }}
            >
              {label}
              {badge !== null && <span style={S.topBadge}>{badge}</span>}
            </button>
          );
        })}
      </nav>
      </div>
      <div style={S.dashboardWorkspace}>
        <aside style={S.contextRail}>
          <div style={S.contextBlock}>
            <div style={S.contextTitle}>Điều hướng</div>
            {workflowItems.map(([id, label]) => {
              const active = tab === id;
              const badge = badgeFor(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  style={{ ...S.workflowItem, ...(active ? S.workflowItemActive : {}) }}
                >
                  <span>{label}</span>
                  {badge !== null && <span style={S.workflowBadge}>{badge}</span>}
                </button>
              );
            })}
          </div>
        </aside>
        <div style={S.dashboardMain}>
        <header style={S.topbar}>
          <div>
            <div style={S.topbarKicker}>Hệ thống chấm phiếu thi trắc nghiệm tự động</div>
            <h1 style={S.pageTitle}>{t.title}</h1>
            <div style={S.pageSub}>{t.sub}</div>
          </div>
        </header>
        <main style={S.contentArea}>{children}</main>
        </div>
      </div>
      <footer style={S.statusFooter}>
        <span style={{ color: VJU.success }}>● Frontend ready</span>
        <span style={{ color: VJU.warning }}>● Backend status depends on API</span>
        <span>VJU OMR System v0.1</span>
      </footer>
    </div>
  );
}

// ── Modal chi tiết ───────────────────────────────────────────────────────────
// allowEdit=true → sửa được wrong + invalid + empty
// câu "correct" (đúng) KHÔNG thể sửa — tránh click nhầm
function DetailModal({
  row,
  answers,
  corrections,
  onCorrect,
  onClose,
  allowEdit,
  sections = SECTIONS,
  scoring,
  originalImageUrl = "",
  onSave,
  onReset,
  onUndo,
  canUndo = false,
  hasUnsavedChanges = false,
  saving = false,
}) {
  const [activeImageTab, setActiveImageTab] = useState("checked");
  const [originalImageMissing, setOriginalImageMissing] = useState(false);
  const [checkedImageMissing, setCheckedImageMissing] = useState(false);
  const checkedImageUrl = row.checked_image ? `data:image/jpeg;base64,${row.checked_image}` : rowImageUrl(row, "checked");
  const resolvedOriginalImageUrl = toApiImageUrl(originalImageUrl) || rowImageUrl(row, "original");
  const requestClose = () => {
    if (hasUnsavedChanges && !window.confirm("Bạn có thay đổi chưa lưu. Đóng mà không lưu?")) return;
    onClose();
  };

  useEffect(() => {
    setActiveImageTab("checked");
    setOriginalImageMissing(false);
    setCheckedImageMissing(false);
    console.log("[DetailModal image]", {
      job_id: row?.job_id,
      file_id: row?.file_id,
      original_image_url: resolvedOriginalImageUrl,
      checked_image_url: checkedImageUrl,
    });
  }, [row?.file_id, row?.job_id, originalImageUrl, resolvedOriginalImageUrl, checkedImageUrl]);

  const allQs = Object.entries(sections).flatMap(([sec, qs]) =>
    qs.map((q, i) => {
      const nk = normKey(q);
      const baseStudent = (row[nk] || "").trim().toUpperCase();
      const hasCorrection = corrections && Object.prototype.hasOwnProperty.call(corrections, nk);
      const hasSavedCorrection = row.manual_corrections && Object.prototype.hasOwnProperty.call(row.manual_corrections, nk);
      const student = (hasCorrection ? corrections[nk] : baseStudent || "").trim().toUpperCase();
      const correct = (answers[nk] || answers[q] || "").toUpperCase();
      const questionNo = q.match(/\d+$/)?.[0];
      return {
        sec,
        q,
        nk,
        i: questionNo ? parseInt(questionNo, 10) : i + 1,
        baseStudent,
        student,
        correct,
        status: classify(student, correct),
        baseStatus: classify(baseStudent, correct),
        hasSavedCorrection,
      };
    })
  );
  const counts = allQs.reduce((a, q) => ({ ...a, [q.status]: (a[q.status] || 0) + 1 }), {});
  const detailTotal = scoring
    ? allQs.reduce((sum, q) => sum + scoreForState(q.status, scoring), 0)
    : parseFloat(row.TOTAL || 0);
  const infoItems = infoItemsForRow(row);
  const ocrItems = [
    ["Ngày thi", row.ocr_ngay_thi],
    ["Họ tên", row.ocr_ho_ten],
    ["QR", row.qr_data],
  ].filter(([, value]) => value);

  return (
    <div style={S.overlay} onClick={requestClose}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>
        <div style={S.mHead}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>📋 {row.file_id}</div>
            <div style={{ fontSize: 12, opacity: .85, marginTop: 2, lineHeight: 1.5 }}>
              {infoItems.map((item, idx) => (
                <span key={`${item.label}-${idx}`}>
                  {idx > 0 && " | "}
                  {item.label}: <b>{item.value || "—"}</b>
                </span>
              ))}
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
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            {allowEdit && (
              <>
                <button
                  type="button"
                  style={{ ...S.btnSmall, background: hasUnsavedChanges ? "#1f7a3a" : "#e9ecef", color: hasUnsavedChanges ? "#fff" : "#777" }}
                  disabled={!hasUnsavedChanges || saving}
                  onClick={onSave}
                >
                  {saving ? "Đang lưu..." : "💾 Lưu"}
                </button>
                <button
                  type="button"
                  style={S.btnSmall}
                  disabled={!canUndo || saving}
                  onClick={onUndo}
                >
                  ↶ Undo
                </button>
                <button
                  type="button"
                  style={{ ...S.btnSmall, borderColor: "#b22222", color: "#b22222" }}
                  disabled={saving}
                  onClick={onReset}
                >
                  ↩ Reset
                </button>
              </>
            )}
            <button style={S.closeBtn} onClick={requestClose}>✕</button>
          </div>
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
            <div style={S.modalAnswerPane}>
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
                      {secQs.map(({ q, nk, i, baseStudent, student, correct, status, baseStatus, hasSavedCorrection }) => {
                        const c = {
                          correct: { bg: "#c6efce", bd: "#4caf50", tx: "#276221" },
                          wrong: { bg: "#ffc7ce", bd: "#f44336", tx: "#9c0006" },
                          empty: { bg: "#f5f5f5", bd: "#ccc", tx: "#999" },
                          invalid: { bg: "#f4ccff", bd: "#9c27b0", tx: "#6a0dad" },
                        }[status];

                        const hasCorrection = corrections && Object.prototype.hasOwnProperty.call(corrections, nk);
                        const isEditable = allowEdit && (baseStatus !== "correct" || hasCorrection || hasSavedCorrection);
                        const corrected = hasCorrection ? corrections[nk] : undefined;
                        const displayValue = hasCorrection ? corrected : student;
                        const originalInvalid = baseStudent.length > 1 ? baseStudent : "";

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

            <div style={S.modalImagePane}>
              <h4 style={S.mSubTitle}>Phiếu đã chấm</h4>
              <div style={S.imageTabs}>
                <button
                  type="button"
                  onClick={() => setActiveImageTab("checked")}
                  style={{ ...S.imageTab, ...(activeImageTab === "checked" ? S.imageTabActive : {}) }}
                >
                  Phiếu đã chấm
                </button>
                <button
                  type="button"
                  onClick={() => setActiveImageTab("original")}
                  style={{ ...S.imageTab, ...(activeImageTab === "original" ? S.imageTabActive : {}) }}
                >
                  Phiếu gốc
                </button>
              </div>
              {activeImageTab === "checked" && checkedImageUrl && !checkedImageMissing
                ? <img src={checkedImageUrl}
                  alt="Phiếu đã chấm"
                  style={S.detectImage}
                  onError={() => setCheckedImageMissing(true)} />
                : activeImageTab === "checked" ? <div style={{ textAlign: "center", padding: 40, color: "#aaa", background: "#f9f9f9", borderRadius: 8 }}>
                  <div style={{ fontSize: 32 }}>🖼️</div>
                  <p style={{ margin: "8px 0 0" }}>Không tìm thấy ảnh đã xử lý</p>
                </div>
                  : resolvedOriginalImageUrl && !originalImageMissing
                    ? <img
                      src={resolvedOriginalImageUrl}
                      alt="Phiếu gốc"
                      style={S.detectImage}
                      onError={() => setOriginalImageMissing(true)}
                    />
                    : <div style={{ textAlign: "center", padding: 40, color: "#aaa", background: "#f9f9f9", borderRadius: 8 }}>
                      <div style={{ fontSize: 32 }}>🖼️</div>
                      <p style={{ margin: "8px 0 0" }}>Không tìm thấy ảnh gốc</p>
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
function ErrorCheckTab({ result, answers, onSaveCorrections, onResetCorrections, sections = SECTIONS, scoring }) {
  const [filter, setFilter] = useState("all");
  const [detailRow, setDetailRow] = useState(null);
  const [corrections, setCorrections] = useState({});
  const [editHistory, setEditHistory] = useState({});
  const [savingFileId, setSavingFileId] = useState("");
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
    setEditHistory(prev => ({
      ...prev,
      [fileId]: [...(prev[fileId] || []), { ...(corrections[fileId] || {}) }]
    }));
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
      setSavingFileId(fileId);
      const updatedRow = await onSaveCorrections(row.__rowIndex, corr);
      setCorrections(prev => {
        const next = { ...prev };
        delete next[fileId];
        return next;
      });
      setEditHistory(prev => ({ ...prev, [fileId]: [] }));
      if (detailRow?.file_id === fileId) setDetailRow({ ...updatedRow, __rowIndex: row.__rowIndex });
      setSaved(prev => ({ ...prev, [fileId]: true }));
      setTimeout(() => setSaved(prev => ({ ...prev, [fileId]: false })), 2000);
    } catch {
      setSaved(prev => ({ ...prev, [fileId]: false }));
    } finally {
      setSavingFileId("");
    }
  };

  const handleUndo = (fileId) => {
    const history = editHistory[fileId] || [];
    if (!history.length) return;
    const previous = history[history.length - 1] || {};
    setCorrections(prev => {
      const next = { ...prev };
      if (Object.keys(previous).length) next[fileId] = previous;
      else delete next[fileId];
      return next;
    });
    setEditHistory(prev => ({ ...prev, [fileId]: history.slice(0, -1) }));
  };

  const handleReset = async (row) => {
    const fileId = row.file_id;
    const hasDraft = Object.keys(corrections[fileId] || {}).length > 0;
    if (hasDraft && !window.confirm("Có thay đổi chưa lưu. Reset về kết quả chấm tự động gốc?")) return;
    if (!window.confirm(`Reset phiếu ${fileId || row.__rowIndex + 1} về kết quả tự động ban đầu?`)) return;
    try {
      setSavingFileId(fileId);
      const updatedRow = await onResetCorrections(row.__rowIndex);
      setCorrections(prev => {
        const next = { ...prev };
        delete next[fileId];
        return next;
      });
      setEditHistory(prev => ({ ...prev, [fileId]: [] }));
      if (detailRow?.file_id === fileId) setDetailRow({ ...updatedRow, __rowIndex: row.__rowIndex });
      setSaved(prev => ({ ...prev, [fileId]: true }));
      setTimeout(() => setSaved(prev => ({ ...prev, [fileId]: false })), 2000);
    } catch {
      setSaved(prev => ({ ...prev, [fileId]: false }));
    } finally {
      setSavingFileId("");
    }
  };

  const closeDetail = () => setDetailRow(null);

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
          originalImageUrl={rowImageUrl(detailRow, "original")}
          onCorrect={(nk, val) => handleCorrect(detailRow.file_id, nk, val)}
          onSave={() => handleSave(detailRow)}
          onReset={() => handleReset(detailRow)}
          onUndo={() => handleUndo(detailRow.file_id)}
          canUndo={(editHistory[detailRow.file_id] || []).length > 0}
          hasUnsavedChanges={Object.keys(corrections[detailRow.file_id] || {}).length > 0}
          saving={savingFileId === detailRow.file_id}
          onClose={closeDetail}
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

function OcrTab({ result, images, onFormSaved, initialSampleFile, activeCustomFormId = "", customForms = [], onRefreshTemplates }) {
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
  const [selectedTemplateId, setSelectedTemplateId] = useState(activeCustomFormId || "");
  const [selectedTemplateName, setSelectedTemplateName] = useState("");
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [areaSource, setAreaSource] = useState(null);
  const [pageSize, setPageSize] = useState({ w: 1000, h: 1414 });
  const stageRef = useRef(null);
  const sampleInputRef = useRef(null);
  const pendingDefineNewRef = useRef(false);
  const pageW = pageSize.w;
  const pageH = pageSize.h;
  const formId = formName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "default";
  const builderPreviewUrl = calibratedSampleUrl || sampleUrl;
  const canUseAreas = !areasStaleAfterCalibration;
  const isSupportedTemplateFile = (file) => {
    const name = String(file?.name || "").toLowerCase();
    const type = String(file?.type || "").toLowerCase();
    return type === "application/pdf"
      || name.endsWith(".pdf")
      || type === "image/jpeg"
      || type === "image/png"
      || name.endsWith(".jpg")
      || name.endsWith(".jpeg")
      || name.endsWith(".png");
  };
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
    if (activeCustomFormId) {
      setActiveBuilderFormId(activeCustomFormId);
      setSelectedTemplateId(activeCustomFormId);
    }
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
    fetch(`${API}/ocr-status`)
      .then(res => res.json())
      .then(data => setOcrStatus(data))
      .catch(() => setOcrStatus({ paddleocr: false, message: "Không kiểm tra được OCR backend" }));
  }, []);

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
    if (!workspaceReady || sampleUrl || !images?.length) return;
    if (!["image", "current_sheet"].includes(areaSource)) return;
    setPreviewFromFile(initialSampleFile || images[0]);
  }, [areaSource, images, initialSampleFile, sampleUrl, setPreviewFromFile, workspaceReady]);

  useEffect(() => {
    console.log("[ocr-tab-state]", {
      workspaceReady,
      hasSelectedImage: Boolean(sampleUrl || initialSampleFile || sampleFile),
      hasSelectedTemplate: Boolean(activeCustomFormId),
      areasCount: areas.length,
      areaSource,
    });
  }, [workspaceReady, sampleUrl, initialSampleFile, sampleFile, activeCustomFormId, areas.length, areaSource]);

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
    setStatus("Đã cập nhật vùng. Đang đọc thử OCR/QR nếu có ảnh...");
    try {
      const data = await extractOcrForAreas(nextAreas);
      setStatus(data ? `Đã cập nhật vùng và đọc OCR/QR cho ${data.count || 0} ảnh.` : "Đã cập nhật vùng. Chưa có ảnh upload để đọc OCR/QR.");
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

  const preparedTemplateAreas = (nextAreas = areas) => normalizeAreaGeometry((nextAreas || []).map(area => (
    area.type === "omr" && area.autoFit !== false ? syncPhysicalGrid(area, { fieldLabelsManual: false }) : area
  )));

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
    if (!workspaceReady) {
      setWorkspaceReady(true);
      setAreaSource("image");
    }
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
	      const validationLabels = isCompositeIntAnswerArea(a) ? compositeDigitLabelsForArea(a) : labels;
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
	      validationLabels.forEach(label => {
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
      const savedAreas = preparedTemplateAreas(areas);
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
      setSelectedTemplateId(data.form_id || formId);
      setSelectedTemplateName(data.form_name || formName);
      setAreas(normalizeAreaGeometry(data.areas || savedAreas));
      setStatus(`Đã lưu form "${data.form_name}" với ${Object.keys(data.template?.fieldBlocks || {}).length} vùng. Quay lại Upload để chọn mẫu này.`);
      onRefreshTemplates?.();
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
      setSelectedTemplateId(data.id || id);
      setSelectedTemplateName(data.name || meta.name || id);
      setAreaSource("template");
      setAreasStaleAfterCalibration(false);
      setUseCropOnMarkers(Boolean(meta.useCropOnMarkers || meta.use_crop_on_markers || meta.use_markers));
      if (meta.target_width && meta.target_height) {
        setPageSize({ w: Number(meta.target_width), h: Number(meta.target_height) });
      } else if (Array.isArray(data.template?.pageDimensions) && data.template.pageDimensions.length >= 2) {
        setPageSize({ w: Number(data.template.pageDimensions[0]), h: Number(data.template.pageDimensions[1]) });
      }
      if (data.calibration?.anchor_points) setNormalizationMode("manual");
      if (builderPreviewUrl) {
        setWorkspaceReady(true);
        setStatus(`Đã load mẫu "${data.name || meta.name || id}" với ${loadedAreas.length} vùng.`);
      } else {
        setWorkspaceReady(false);
        setStatus(`Đã chọn mẫu "${data.name || meta.name || id}". Hãy chọn ảnh/PDF để xem template trên phiếu.`);
      }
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

  const activateNewTemplateDraft = (message = "Đang define phiếu mới. Kéo trên ảnh để thêm vùng.") => {
    setAreas([]);
    setSelectedAreaKey("");
    setSelectedTemplateId("");
    setSelectedTemplateName("");
    setActiveBuilderFormId("");
    setFormName("Mẫu phiếu mới");
    setAreaSource("new_template");
    setWorkspaceReady(true);
    setStatus(message);
  };

  const onSamplePick = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isSupportedTemplateFile(file)) {
      pendingDefineNewRef.current = false;
      setStatus("File này chưa hỗ trợ preview. Hãy chọn ảnh JPG/PNG hoặc PDF; HEIC cần đổi sang JPG/PNG trước.");
      e.target.value = "";
      return;
    }
    const shouldDefineNew = pendingDefineNewRef.current;
    pendingDefineNewRef.current = false;
    if (shouldDefineNew) {
      setWorkspaceReady(true);
      setAreaSource("new_template");
      await setPreviewFromFile(file);
      activateNewTemplateDraft("Đang define phiếu mới từ ảnh/PDF đã chọn. Kéo trên ảnh để thêm vùng.");
    } else {
      setWorkspaceReady(true);
      setAreaSource(selectedTemplateId ? "template" : "image");
      await setPreviewFromFile(file);
    }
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
  const openWorkspaceWithCurrentSheet = () => {
    const file = initialSampleFile || images?.[0];
    setWorkspaceReady(true);
    setAreaSource("current_sheet");
    if (file) {
      setPreviewFromFile(file);
    } else {
      setStatus("Chưa có ảnh hiện tại. Hãy chọn ảnh/PDF mẫu.");
    }
  };
  const startNewTemplate = () => {
    if (!builderPreviewUrl) {
      setStatus("Hãy chọn ảnh/PDF trước khi tạo template mới.");
      return;
    }
    activateNewTemplateDraft("Đang tạo template mới từ ảnh/PDF đã chọn. Kéo trên ảnh để thêm vùng.");
  };
  const defineNewSheet = () => {
    if (builderPreviewUrl) {
      activateNewTemplateDraft("Đang define phiếu mới từ ảnh/PDF hiện tại. Kéo trên ảnh để thêm vùng.");
      return;
    }
    pendingDefineNewRef.current = true;
    setStatus("Chọn ảnh/PDF để define phiếu mới.");
    sampleInputRef.current?.click();
  };
  const resetTemplateDraft = async () => {
    if (selectedTemplateId) {
      await loadCustomFormIntoBuilder(selectedTemplateId);
      if (builderPreviewUrl) setWorkspaceReady(true);
      return;
    }
    setAreas([]);
    setSelectedAreaKey("");
    setStatus("Đã reset các vùng của template mới.");
  };
  const deleteSelectedArea = () => {
    if (!selectedAreaKey) return;
    setAreas(prev => prev.filter(area => areaStableKey(area) !== selectedAreaKey));
    setSelectedAreaKey("");
  };
  const deleteTemplate = async (id, name) => {
    if (!id) return;
    if (!window.confirm(`Xoá template "${name || id}"?`)) return;
    setStatus("Đang xoá template...");
    try {
      const res = await fetch(`${API}/custom-forms/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không xoá được template");
      if (selectedTemplateId === id) {
        setSelectedTemplateId("");
        setSelectedTemplateName("");
        setActiveBuilderFormId("");
        setAreas([]);
        setSelectedAreaKey("");
        setAreaSource(builderPreviewUrl ? "image" : null);
        setWorkspaceReady(Boolean(builderPreviewUrl));
      }
      onRefreshTemplates?.();
      setStatus(`Đã xoá template "${name || id}".`);
    } catch (e) {
      setStatus(e.message);
    }
  };
  const definedTemplates = Array.isArray(customForms) ? customForms : [];
  const currentTemplateLabel = selectedTemplateName
    || definedTemplates.find(form => String(form.id) === String(selectedTemplateId))?.name
    || selectedTemplateId;
  const areaSourceLabel = areaSource === "template"
    ? `template phiếu${currentTemplateLabel ? `: ${currentTemplateLabel}` : ""}`
    : areaSource === "current_sheet" ? "phiếu hiện tại"
      : areaSource === "new_template" ? "template mới"
        : areaSource === "image" ? "ảnh/PDF đã chọn"
          : "chưa chọn";
  const builderButton = (base = S.btnSecondary) => ({ ...base, ...S.builderBtn });
  const builderInput = { ...S.textIn, ...S.builderInput };
  const builderLabel = { ...S.smallLabel, ...S.builderLabel };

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

      {!workspaceReady ? (
        <div style={{ background: "#fff", border: `1px solid ${VJU.border}`, borderRadius: 10, padding: 24, boxShadow: "0px 2px 8px rgba(0,0,0,0.08)" }}>
          <h2 style={{ margin: "0 0 8px", color: VJU.deepCrimson, fontSize: 24 }}>OCR/QR & Define Areas</h2>
          <p style={{ margin: "0 0 18px", color: "#8a94a6", fontSize: 15 }}>
            Chọn ảnh/PDF và template phiếu để kiểm tra OCR/QR hoặc kéo thả tạo vùng nhận dạng.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 1fr) minmax(320px, 1.2fr)", gap: 16, alignItems: "start" }}>
            <div style={{ padding: 16, border: "1px solid #e5e7eb", borderRadius: 8, background: "#fbfcfe" }}>
              <h3 style={{ margin: "0 0 10px", color: "#333", fontSize: 18 }}>Chọn ảnh / PDF</h3>
              <p style={{ margin: "0 0 12px", color: "#667085", fontSize: 13, lineHeight: 1.45 }}>
                Ảnh/PDF này là nền để bạn kéo vùng hoặc xem template đã define.
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button style={S.btnPrimary} onClick={() => sampleInputRef.current?.click()}>Chọn ảnh/PDF</button>
                <button style={S.btnSecondary} onClick={openWorkspaceWithCurrentSheet} disabled={!initialSampleFile && !images?.length}>
                  Dùng phiếu hiện tại
                </button>
                <button style={S.btnSecondary} onClick={defineNewSheet}>Define phiếu mới</button>
              </div>
              <input ref={sampleInputRef} type="file" accept=".jpg,.jpeg,.png,.pdf,application/pdf,image/jpeg,image/png" style={{ display: "none" }} onChange={onSamplePick} />
              {sampleFile?.name && (
                <div style={{ marginTop: 10, color: "#344054", fontSize: 13 }}>Đã chọn: <b>{sampleFile.name}</b></div>
              )}
              {builderPreviewUrl && !workspaceReady && (
                <button style={{ ...S.btnSecondary, marginTop: 12 }} onClick={startNewTemplate}>Tạo template từ ảnh này</button>
              )}
            </div>
            <div style={{ padding: 16, border: "1px solid #e5e7eb", borderRadius: 8, background: "#fff" }}>
              <h3 style={{ margin: "0 0 10px", color: "#333", fontSize: 18 }}>Load Template phiếu đã define</h3>
              <select
                style={S.textIn}
                value={selectedTemplateId}
                onChange={e => {
                  const id = e.target.value;
                  setSelectedTemplateId(id);
                  if (id) loadCustomFormIntoBuilder(id);
                }}
              >
                <option value="">Chọn template phiếu</option>
                {definedTemplates.map(form => (
                  <option key={form.id} value={form.id}>{form.name || form.id}</option>
                ))}
              </select>
              {selectedTemplateId && !builderPreviewUrl && (
                <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: "#fff8e1", border: "1px solid #f0c36d", color: "#6d4c00", fontSize: 13 }}>
                  Hãy chọn ảnh/PDF để xem template trên phiếu.
                </div>
              )}
              {!definedTemplates.length && (
                <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: "#f8fafc", border: "1px solid #e5e7eb", color: "#667085", fontSize: 13 }}>
                  Chưa có template nào. Hãy tạo template mới từ ảnh/PDF.
                </div>
              )}
            </div>
          </div>
          <div style={{ marginTop: 18 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
              <h3 style={{ margin: 0, color: "#333", fontSize: 18 }}>Danh sách template phiếu đã define</h3>
              <button style={S.btnSmall} onClick={defineNewSheet}>Define phiếu mới</button>
            </div>
            {definedTemplates.length ? (
              <div style={S.tableWrap}>
                <table style={S.table}>
                  <thead>
                    <tr>
                      {["Tên template", "Loại phiếu", "Số vùng", "Cập nhật", "Thao tác"].map(h => <th key={h} style={S.th}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {definedTemplates.map(form => (
                      <tr key={form.id}>
                        <td style={S.td}><b>{form.name || form.id}</b><div style={{ color: "#98a2b3", fontSize: 12 }}>{form.id}</div></td>
                        <td style={S.td}>{form.type || form.template_type || "Custom"}</td>
                        <td style={S.td}>{form.area_count ?? "—"}</td>
                        <td style={S.td}>{form.updated_at || form.created_at || "—"}</td>
                        <td style={S.td}>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button style={S.btnSmall} onClick={() => loadCustomFormIntoBuilder(form.id)}>Dùng template</button>
                            <button style={S.btnSecondary} onClick={() => loadCustomFormIntoBuilder(form.id)}>Xem / Sửa</button>
                            <button style={{ ...S.btnSecondary, borderColor: "#cf2e2e", color: "#cf2e2e" }} onClick={() => deleteTemplate(form.id, form.name)}>Xoá</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: 16, background: "#f8fafc", border: "1px dashed #d5d8dc", borderRadius: 8, color: "#667085" }}>
                Chưa có template nào. Hãy chọn ảnh/PDF rồi bấm “Tạo template từ ảnh này”.
              </div>
            )}
          </div>
          {status && (
            <div style={{ marginTop: 12, padding: 10, background: "#fff8e1", border: "1px solid #f0c36d", borderRadius: 8, color: "#6d4c00", fontSize: 13 }}>
              {status}
            </div>
          )}
        </div>
      ) : (
      <>
      <div style={{ marginBottom: 12, padding: "10px 14px", background: "#f0f7ff", border: "1px solid #d0e4f7", borderRadius: 8, color: "#1f4e79", fontSize: 13 }}>
        Đang xem vùng từ: <b>{areaSourceLabel}</b>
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
            <input ref={sampleInputRef} type="file" accept=".jpg,.jpeg,.png,.pdf,application/pdf,image/jpeg,image/png" style={{ display: "none" }} onChange={onSamplePick} />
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
              <img
                src={builderPreviewUrl}
                alt="Ảnh mẫu template"
                draggable={false}
                style={S.templateImage}
                onLoad={e => updatePageSizeFromImage(e.currentTarget)}
                onError={() => setStatus("Không hiển thị được ảnh mẫu. Hãy dùng JPG/PNG hoặc PDF; HEIC không được trình duyệt hỗ trợ trực tiếp.")}
              />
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

        <div style={S.builderSidePanel}>
          <h3 style={{ ...S.secTitle, marginTop: 0 }}>Define Areas</h3>
          <div style={{ fontSize: 12, color: "#666", lineHeight: 1.5 }}>
            Kéo trên ảnh để tạo vùng. Tọa độ lưu theo template <b>{pageW}x{pageH}</b>.
          </div>
          <label style={builderLabel}>Chọn template phiếu</label>
          <select
            style={builderInput}
            value={selectedTemplateId}
            onChange={e => {
              const id = e.target.value;
              setSelectedTemplateId(id);
              if (id) loadCustomFormIntoBuilder(id);
              else {
                setSelectedTemplateName("");
                setActiveBuilderFormId("");
                setAreas([]);
                setAreaSource(builderPreviewUrl ? "image" : null);
              }
            }}
          >
            <option value="">Template mới / chưa chọn</option>
            {definedTemplates.map(form => (
              <option key={form.id} value={form.id}>{form.name || form.id}</option>
            ))}
          </select>
          {calibratedSampleUrl && (
            <div style={{ marginTop: 8, padding: 10, background: "#fff8e1", border: "1px solid #f0c36d", borderRadius: 8, color: "#6d4c00", fontSize: 12, lineHeight: 1.45 }}>
              {areasStaleAfterCalibration
                ? "Ảnh đã được căn chỉnh, các vùng cũ có thể không còn khớp. Test vùng và Lưu template đang bị khóa cho tới khi bạn chỉnh lại hoặc vẽ thêm vùng."
                : normalizationMode === "marker"
                  ? "Đã căn chỉnh ảnh bằng marker. Hãy vẽ vùng trên ảnh đã căn chỉnh."
                  : "Sau khi calibration, hãy vẽ/lưu lại các vùng OMR trên ảnh đã căn chỉnh."}
            </div>
          )}
          <label style={builderLabel}>Tên form/mẫu phiếu khác</label>
          <input style={builderInput} value={formName} onChange={e => setFormName(e.target.value)} placeholder="VD: Phiếu thi tuyển sinh 2026" />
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
            <button style={builderButton(S.btnSmall)} onClick={defineNewSheet}>Define phiếu mới</button>
            <button style={builderButton(S.btnSecondary)} onClick={startNewTemplate}>Tạo template mới</button>
            <button style={builderButton(S.btnSmall)} onClick={addArea}>+ Thêm vùng</button>
            <button style={builderButton(S.btnSecondary)} onClick={deleteSelectedArea} disabled={!selectedAreaKey}>Xoá vùng đang chọn</button>
            <button style={builderButton(S.btnSecondary)} onClick={resetTemplateDraft}>Reset thay đổi</button>
            <button style={{ ...builderButton(S.btnSecondary), ...(canUseAreas ? {} : S.btnDisabled) }} onClick={testSelectedArea} disabled={!canUseAreas}>Test OCR vùng này</button>
            <button style={builderButton(S.btnSecondary)} onClick={extractOcrNow}>Đọc OCR/QR ngay</button>
            <button style={{ ...builderButton(S.btnPrimary), background: "#2e7d32", ...(canUseAreas ? {} : S.btnDisabled) }} onClick={applyOmrTemplate} disabled={!canUseAreas}>Lưu template</button>
            <button style={{ ...builderButton(S.btnSmall), background: "#f0f7ff", color: "#1f4e79", borderColor: "#2e75b6" }} 
                    onClick={() => setShowWizard(true)} disabled={!sampleFile}>
              🛠️ Calibrate Wizard
            </button>
          </div>
          {selectedArea?.type === "omr" && (
            <div style={{ marginTop: 12, padding: 10, background: "#f0fff4", border: "1px solid #b7efc9", borderRadius: 8, fontSize: 12 }}>
              <div style={{ fontWeight: 700, color: "#276221", marginBottom: 8 }}>Cấu hình vùng OMR/Bubble</div>
              <label style={builderLabel}>Loại vùng nghiệp vụ</label>
              <select
                style={builderInput}
                value={selectedArea.semanticType || "CUSTOM"}
                onChange={e => updateArea(selectedIdx, withSemanticPreset(selectedArea, e.target.value))}
              >
                {Object.values(OMR_PRESETS).map(preset => (
                  <option key={preset.semanticType} value={preset.semanticType}>{preset.label}</option>
                ))}
              </select>
              <label style={builderLabel}>Block name</label>
              <input style={builderInput} value={selectedArea.blockName || selectedArea.key || ""} onChange={e => updateArea(selectedIdx, { blockName: e.target.value })} placeholder="VD: BatBuoc_Toan hoặc SBD" />
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr 0.8fr", gap: 8, marginTop: 8 }}>
                <div>
                  <label style={builderLabel}>Prefix label</label>
                  <input
                    style={builderInput}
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
                  <label style={builderLabel}>Bắt đầu từ</label>
                  <input
                    type="number"
                    style={builderInput}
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
                  <label style={builderLabel}>Số lượng</label>
                  <input
                    type="number"
                    style={builderInput}
                    value={physicalCountForArea(selectedArea)}
                    disabled
                  />
                </div>
              </div>
              <button
                style={{ ...builderButton(S.btnSmall), marginTop: 8 }}
                onClick={() => updateArea(selectedIdx, {
                  labelCount: physicalCountForArea(selectedArea),
                  fieldLabels: labelsFromPhysicalGrid(selectedArea),
                  fieldLabelsManual: false,
                })}
              >
                Generate labels
              </button>
              <label style={{ ...builderLabel, display: "flex", alignItems: "center", marginTop: 10, cursor: "pointer", fontSize: 13 }}>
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
                  <label style={builderLabel}>Số hàng vật lý</label>
                  <input
                    type="number"
                    style={builderInput}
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
                  <label style={builderLabel}>Số cột vật lý</label>
                  <input
                    type="number"
                    style={builderInput}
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
              <label style={builderLabel}>Field labels</label>
              <input style={builderInput} value={selectedArea.fieldLabels || ""} onChange={e => updateArea(selectedIdx, { fieldLabels: e.target.value, fieldLabelsManual: true })} placeholder="q1..10 hoặc sbd1..4" />
              <label style={builderLabel}>Field type</label>
              <select style={builderInput} value={selectedArea.fieldType || "CUSTOM"} disabled={(selectedArea.semanticType || "CUSTOM") !== "CUSTOM"} onChange={e => updateArea(selectedIdx, syncPhysicalGrid(withFieldTypePreset(selectedArea, e.target.value)))}>
                <option value="CUSTOM">CUSTOM</option>
                <option value="QTYPE_MCQ4">QTYPE_MCQ4</option>
                <option value="QTYPE_INT">QTYPE_INT</option>
                <option value="QTYPE_TRUE_FALSE">QTYPE_TRUE_FALSE</option>
                <option value="QTYPE_YES_NO">QTYPE_YES_NO</option>
              </select>
              <label style={{ ...builderLabel, display: "flex", alignItems: "center", marginTop: 10, cursor: "pointer", fontSize: 13 }}>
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
                  <label style={builderLabel}>Origin X</label>
                  <input type="number" style={builderInput} value={(selectedArea.origin || selectedArea.box || [0, 0])[0]} onChange={e => updateOrigin(selectedIdx, 0, e.target.value)} />
                </div>
                <div>
                  <label style={builderLabel}>Origin Y</label>
                  <input type="number" style={builderInput} value={(selectedArea.origin || selectedArea.box || [0, 0])[1]} onChange={e => updateOrigin(selectedIdx, 1, e.target.value)} />
                </div>
              </div>
              {(selectedArea.fieldType || "CUSTOM") === "CUSTOM" && (
                <>
                  <label style={builderLabel}>Direction</label>
                  <select style={builderInput} value={directionForArea(selectedArea)} onChange={e => updateArea(selectedIdx, syncPhysicalGrid(selectedArea, { direction: e.target.value, fieldLabelsManual: false }))}>
                    <option value="horizontal">horizontal</option>
                    <option value="vertical">vertical</option>
                  </select>
                  <label style={builderLabel}>Bubble values</label>
                  <input style={builderInput} value={bubbleValueTextForArea(selectedArea)} onChange={e => updateArea(selectedIdx, syncPhysicalGrid(selectedArea, { fieldType: "CUSTOM", bubbleValues: e.target.value }))} placeholder="A,B,C,D hoặc 0,1,2,..." />
                </>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                <div>
                  <label style={builderLabel}>Bubble gap</label>
                  <input type="number" style={builderInput} value={selectedArea.bubblesGap || 18} onChange={e => updateOmrNumber(selectedIdx, "bubblesGap", e.target.value)} />
                </div>
                <div>
                  <label style={builderLabel}>Label gap</label>
                  <input type="number" style={builderInput} value={selectedArea.labelsGap || 21} onChange={e => updateOmrNumber(selectedIdx, "labelsGap", e.target.value)} />
                </div>
                <div>
                  <label style={builderLabel}>Bubble width</label>
                  <input type="number" style={builderInput} value={(selectedArea.bubbleDimensions || [19, 19])[0]} onChange={e => updateBubbleDimension(selectedIdx, 0, e.target.value)} />
                </div>
                <div>
                  <label style={builderLabel}>Bubble height</label>
                  <input type="number" style={builderInput} value={(selectedArea.bubbleDimensions || [19, 19])[1]} onChange={e => updateBubbleDimension(selectedIdx, 1, e.target.value)} />
                </div>
              </div>
              </details>
              <button
                style={{ ...builderButton(S.btnSmall), marginTop: 10 }}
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
                    <span style={{ color: testResult.ok ? "#276221" : "#9c0006" }}>
                      {testResult.text || testResult.message || "Không đọc được text"}
                    </span>
                    <div style={{ color: "#777", marginTop: 4 }}>
                      Engine: {testResult.engine || testResult.provider || "—"}
                      {typeof testResult.confidence === "number" ? ` · Confidence: ${(testResult.confidence * 100).toFixed(1)}%` : ""}
                    </div>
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
              Chưa cài OCR engine. Cài easyocr trong backend để sử dụng. Vùng vẫn lưu được và không ảnh hưởng Define Areas.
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
                Phase này chưa tự chuyển đổi tọa độ theo perspective matrix. Để tránh crop sai, hệ thống sẽ không cho Test vùng hoặc Lưu template khi vùng đang được đánh dấu cũ.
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
      </>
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
          Chưa có mẫu phiếu đã lưu. Vào OCR/QR, kéo vùng OMR và bấm Lưu template để tạo mẫu.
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

function DashboardPage({ exams, result, onCreateExam, onGrade }) {
  const rows = result?.rows || [];
  const scores = rows.map(row => parseFloat(row.TOTAL || 0)).filter(v => !isNaN(v));
  const average = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) : "—";
  const needsReview = analyzeErrors(rows, result?.answerSections || SECTIONS).filter(row => row.severity !== "ok").length;
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14, marginBottom: 18 }}>
        {[
          ["Tổng số kỳ thi", exams.length],
          ["Tổng số phiếu đã chấm", rows.length],
          ["Phiếu cần kiểm tra lỗi", needsReview],
          ["Điểm trung bình", average],
        ].map(([label, value]) => (
          <div key={label} style={{ background: "#fff", border: "1px solid #e1e5ea", borderRadius: 10, padding: 16 }}>
            <div style={{ fontSize: 26, fontWeight: 800, color: "#AB2523" }}>{value}</div>
            <div style={{ fontSize: 13, color: "#666", marginTop: 4 }}>{label}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
        <button style={S.btnPrimary} onClick={onCreateExam}>Tạo kỳ thi mới</button>
        <button style={S.btnSecondary} onClick={onGrade}>Chấm phiếu</button>
      </div>
      <div style={{ background: "#fff", border: "1px solid #e1e5ea", borderRadius: 10, padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Kỳ thi gần đây</h3>
        {exams.length ? exams.slice(0, 5).map(exam => (
          <div key={exam.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderTop: "1px solid #f0f0f0" }}>
            <b>{exam.name}</b>
            <span style={{ color: "#666" }}>{exam.subject_name || "—"} · {exam.graded_count || 0} phiếu</span>
          </div>
        )) : <div style={{ color: "#888" }}>Chưa có kỳ thi. Hãy tạo kỳ thi trước khi chấm phiếu.</div>}
      </div>
    </div>
  );
}

function ExamsPage({ exams, selectedExamId, onSelectExam, onCreate, onUpdate, onDelete, onOpen }) {
  const emptyForm = {
    name: "", subject_name: "", subject_code: "", semester: "", academic_year: "",
    lecturer_title: "", lecturer_name: "", student_count: "", class_name: "", faculty: "",
    training_program: "", exam_date: "", exam_time: "", room: "", shift: "", notes: "",
  };
  const [form, setForm] = useState({ ...emptyForm, academic_year: currentAcademicYear() });
  const [editingId, setEditingId] = useState("");
  const [formError, setFormError] = useState("");
  const edit = exam => {
    setEditingId(exam.id);
    setForm({ ...emptyForm, ...exam, student_count: exam.student_count || "" });
    setFormError("");
  };
  const reset = () => { setEditingId(""); setForm({ ...emptyForm, academic_year: currentAcademicYear() }); setFormError(""); };
  const updateField = (key, value) => {
    setForm(prev => {
      const next = { ...prev, [key]: value };
      if (key === "faculty" && !(TRAINING_PROGRAMS[value] || []).includes(next.training_program)) {
        next.training_program = "";
      }
      return next;
    });
  };
  const validate = () => {
    if (!String(form.name || "").trim()) return "Vui lòng nhập tên kỳ thi";
    if (!String(form.subject_name || "").trim()) return "Vui lòng nhập tên môn học";
    if (!String(form.subject_code || "").trim()) return "Vui lòng nhập mã môn học";
    if (!form.semester) return "Vui lòng chọn học kỳ";
    if (!/^20\d{2}\/20\d{2}$/.test(String(form.academic_year || "").trim())) return "Năm học phải có dạng 2025/2026";
    if (!form.faculty) return "Vui lòng chọn khoa/viện";
    if (!form.training_program) return "Vui lòng chọn chương trình đào tạo";
    if (form.student_count !== "" && (!Number.isInteger(Number(form.student_count)) || Number(form.student_count) < 1 || String(form.student_count).includes("."))) {
      return "Sĩ số lớp phải là số nguyên lớn hơn 0";
    }
    return "";
  };
  const save = async () => {
    const message = validate();
    if (message) {
      setFormError(message);
      return;
    }
    const payload = {
      ...form,
      academic_year: String(form.academic_year || "").trim(),
      student_count: form.student_count === "" ? "" : Number(form.student_count),
    };
    try {
      if (editingId) await onUpdate(editingId, payload);
      else await onCreate(payload);
      reset();
    } catch (e) {
      setFormError(e.message || "Không lưu được kỳ thi");
    }
  };
  const field = (key, label, required = false, props = {}) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 700, color: "#555" }}>
      {label}{required ? " *" : ""}
      <input
        style={S.textIn}
        value={form[key] || ""}
        onChange={e => updateField(key, e.target.value)}
        {...props}
      />
    </label>
  );
  const selectField = (key, label, options, required = false, props = {}) => {
    const { placeholder, ...selectProps } = props;
    return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 700, color: "#555" }}>
      {label}{required ? " *" : ""}
      <select
        style={S.textIn}
        value={form[key] || ""}
        onChange={e => updateField(key, e.target.value)}
        {...selectProps}
      >
        <option value="">{placeholder || "-- Chọn --"}</option>
        {options.map(option => (
          typeof option === "string"
            ? <option key={option} value={option}>{option}</option>
            : <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
    );
  };
  const formSection = (title, children) => (
    <div style={{ border: `1px solid ${VJU.border}`, borderRadius: 10, padding: 14, background: "#fff" }}>
      <h4 style={{ margin: "0 0 12px", color: VJU.deepCrimson, fontSize: 16 }}>{title}</h4>
      {children}
    </div>
  );
  const availablePrograms = TRAINING_PROGRAMS[form.faculty] || [];
  return (
    <div>
      <div style={{ background: "#fff", border: "1px solid #e1e5ea", borderRadius: 10, padding: 16, marginBottom: 18 }}>
        <h3 style={{ marginTop: 0 }}>{editingId ? "Sửa kỳ thi" : "Tạo kỳ thi mới"}</h3>
        {formError && <div style={S.error}>{formError}</div>}
        <div style={{ display: "grid", gap: 12 }}>
          {formSection("Thông tin kỳ thi", (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
              {field("name", "Tên kỳ thi", true)}
              {field("subject_name", "Tên môn học", true)}
              {field("subject_code", "Mã môn học", true)}
              {selectField("semester", "Học kỳ", SEMESTER_OPTIONS, true)}
              {field("academic_year", "Năm học", true, { placeholder: "20__/20__" })}
            </div>
          ))}
          {formSection("Lớp học", (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10 }}>
              {selectField("faculty", "Khoa / viện", FACULTY_OPTIONS, true)}
              {selectField(
                "training_program",
                "Chương trình đào tạo",
                availablePrograms,
                true,
                { disabled: !form.faculty, placeholder: form.faculty ? "-- Chọn chương trình --" : "Chọn khoa/viện trước" }
              )}
              {field("class_name", "Lớp / mã lớp")}
              {field("student_count", "Sĩ số lớp", false, { type: "number", min: 1, step: 1, placeholder: "Ví dụ: 60" })}
            </div>
          ))}
          {formSection("Giảng viên & lịch thi", (
            <div style={{ display: "grid", gap: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "150px minmax(220px, 1fr)", gap: 10 }}>
                {selectField("lecturer_title", "Chức danh", LECTURER_TITLE_OPTIONS)}
                {field("lecturer_name", "Tên giảng viên", false, { placeholder: "Nhập tên giảng viên" })}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
                {field("exam_date", "Ngày thi", false, { type: "date" })}
                {field("exam_time", "Thời gian thi", false, { type: "time" })}
                {field("room", "Phòng thi", false, { placeholder: "Ví dụ: P.301" })}
                {field("shift", "Ca thi", false, { placeholder: "Ví dụ: Ca 1" })}
              </div>
            </div>
          ))}
          {formSection("Ghi chú", (
            <textarea
              style={{ ...S.textIn, minHeight: 78, width: "100%" }}
              placeholder="Ghi chú thêm về kỳ thi..."
              value={form.notes || ""}
              onChange={e => updateField("notes", e.target.value)}
            />
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button style={S.btnPrimary} onClick={save}>{editingId ? "Lưu thay đổi" : "Tạo kỳ thi"}</button>
          {editingId && <button style={S.btnSecondary} onClick={reset}>Huỷ sửa</button>}
        </div>
      </div>
      <div style={{ background: "#fff", border: "1px solid #e1e5ea", borderRadius: 10, padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Danh sách kỳ thi</h3>
        {exams.length ? exams.map(exam => (
          <div key={exam.id} style={{ display: "grid", gridTemplateColumns: "1.5fr 1.6fr 1.2fr 1.4fr auto", gap: 10, alignItems: "center", padding: "12px 0", borderTop: "1px solid #f0f0f0" }}>
            <div><b>{exam.name}</b><div style={{ fontSize: 12, color: "#777" }}>{exam.created_at || ""}</div></div>
            <div>
              <div>{exam.subject_name || "—"} · {exam.subject_code || "—"}</div>
              <div style={{ fontSize: 12, color: "#777" }}>{semesterLabel(exam.semester)} · {exam.academic_year || "—"}</div>
            </div>
            <div>
              <div>{facultyLabel(exam.faculty)}</div>
              <div style={{ fontSize: 12, color: "#777" }}>{exam.training_program || "—"}</div>
            </div>
            <div>
              <div>{lecturerDisplay(exam)}</div>
              <div style={{ fontSize: 12, color: "#777" }}>{exam.student_count || "—"} SV · {exam.graded_count || 0} phiếu</div>
              <div style={{ fontSize: 12, color: "#777" }}>{exam.exam_date || "—"} {exam.exam_time || ""} · {exam.room || "—"} · {exam.shift || "—"}</div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button style={S.btnSmall} onClick={() => { onSelectExam(exam.id); onOpen?.(exam); }}>Xem</button>
              <button style={S.btnSmall} onClick={() => edit(exam)}>Sửa</button>
              <button style={S.btnDanger} onClick={() => window.confirm(`Xoá kỳ thi ${exam.name}?`) && onDelete(exam.id)}>Xoá</button>
            </div>
          </div>
        )) : <div style={{ color: "#888" }}>Chưa có kỳ thi.</div>}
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
  const [tab, setTab] = useState("dashboard");
  const [detailRow, setDetailRow] = useState(null);
  const [visualImages, setVisualImages] = useState(null);
  const [exams, setExams] = useState([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [selectedResultExamId, setSelectedResultExamId] = useState("");
  const [templateMode, setTemplateMode] = useState("vju");
  const [customForms, setCustomForms] = useState([]);
  const [customFormId, setCustomFormId] = useState("default");
  const [customTemplate, setCustomTemplate] = useState(null);
  const [customTemplateAreas, setCustomTemplateAreas] = useState([]);
  const [customAnswerFields, setCustomAnswerFields] = useState([]);
  const [customTemplateLoading, setCustomTemplateLoading] = useState(false);
  const [customTemplateError, setCustomTemplateError] = useState("");
  const [builderSampleFile, setBuilderSampleFile] = useState(null);
  const [duplicateWarnings, setDuplicateWarnings] = useState([]);
  const [alreadyGradedPrompt, setAlreadyGradedPrompt] = useState(null);
  const [restoringJobs, setRestoringJobs] = useState(false);
  const importRef = useRef();
  const userId = auth?.user?.id || "";
  const userStorageKey = useCallback((key) => userId ? `${key}_${userId}` : key, [userId]);
  const authHeaders = useMemo(() => (
    auth?.accessToken ? { Authorization: `Bearer ${auth.accessToken}` } : {}
  ), [auth?.accessToken]);

  const handleAuth = data => {
    const nextAuth = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      user: data.user,
    };
    localStorage.setItem("vju_auth", JSON.stringify(nextAuth));
    setImages([]);
    setResult(null);
    setDetailRow(null);
    setVisualImages(null);
    setExams([]);
    setSelectedExamId("");
    setSelectedResultExamId("");
    setDuplicateWarnings([]);
    setAlreadyGradedPrompt(null);
    setAuth(nextAuth);
    setTab("upload");
  };

  const logout = async () => {
    const refreshToken = auth?.refreshToken;
    localStorage.removeItem("vju_auth");
    setImages([]);
    setResult(null);
    setDetailRow(null);
    setVisualImages(null);
    setExams([]);
    setSelectedExamId("");
    setSelectedResultExamId("");
    setDuplicateWarnings([]);
    setAlreadyGradedPrompt(null);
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

  const loadExams = useCallback(async () => {
    if (!auth?.accessToken || !userId) {
      setExams([]);
      setSelectedExamId("");
      return;
    }
    try {
      const res = await fetch(`${API}/api/exams`, { headers: authHeaders });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không tải được kỳ thi");
      const nextExams = data.exams || [];
      setExams(nextExams);
      setSelectedExamId(prev => {
        if (prev && nextExams.some(exam => exam.id === prev)) return prev;
        const saved = localStorage.getItem(userStorageKey("vju_selected_exam_id"));
        if (saved && nextExams.some(exam => exam.id === saved)) return saved;
        return nextExams[0]?.id || "";
      });
    } catch {
      setExams([]);
    }
  }, [auth?.accessToken, authHeaders, userId, userStorageKey]);

  useEffect(() => {
    loadCustomForms();
    if (auth?.accessToken) loadExams();
  }, [auth?.accessToken, loadCustomForms, loadExams]);

  useEffect(() => {
    if (!auth || result || images.length || restoringJobs) return;
    let cancelled = false;
    const restoreLatestJob = async () => {
      setRestoringJobs(true);
      try {
        const listRes = await fetch(`${API}/jobs`, { headers: authHeaders });
        const listData = await listRes.json().catch(() => ({}));
        if (!listRes.ok) return;
        const persistedJobs = listData.jobs || [];
        const lastJobId = localStorage.getItem(userStorageKey("vju_last_job_id")) || "";
        const latest = persistedJobs.find(job => (job.job_id || job.id) === lastJobId) || persistedJobs[0];
        if (!latest?.job_id && !latest?.id) return;

        const jobId = latest.job_id || latest.id;
        const jobRes = await fetch(`${API}/jobs/${jobId}`, { headers: authHeaders });
        const data = await jobRes.json().catch(() => ({}));
        if (!jobRes.ok || cancelled || !data.rows?.length) return;

        const restoredTemplateMode = data.templateMode || data.template_mode || "vju";
        setResult({
          ...data,
          templateMode: restoredTemplateMode,
          customFormId: data.customFormId || data.custom_form_id || "default",
          templateLabel: data.templateLabel || (restoredTemplateMode === "vju" ? "Mẫu phiếu VJU" : "Mẫu phiếu khác"),
          answerSections: data.answerSections || SECTIONS,
          scoring: data.scoring || scoring,
        });
        if (data.answers) setAnswers(prev => ({ ...prev, ...data.answers }));
        if (data.scoring) setScoring(data.scoring);
        setTemplateMode(restoredTemplateMode);
        if (data.exam_id) selectExam(data.exam_id);
        localStorage.setItem(userStorageKey("vju_last_job_id"), data.job_id);
      } catch {
        // Không chặn người dùng nếu không có job cũ hoặc backend chưa sẵn sàng.
      } finally {
        if (!cancelled) setRestoringJobs(false);
      }
    };
    restoreLatestJob();
    return () => { cancelled = true; };
  }, [auth, authHeaders, result, images.length, restoringJobs, scoring, userStorageKey]);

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
  const selectedExam = exams.find(exam => exam.id === selectedExamId) || null;
  const selectedResultExam = exams.find(exam => exam.id === selectedResultExamId) || null;
  const selectExam = (examId) => {
    setSelectedExamId(examId);
    const key = userStorageKey("vju_selected_exam_id");
    if (examId) localStorage.setItem(key, examId);
    else localStorage.removeItem(key);
  };

  const createExam = async (payload) => {
    const res = await fetch(`${API}/api/exams`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.detail || "Không tạo được kỳ thi"); return null; }
    await loadExams();
    selectExam(data.exam.id);
    return data.exam;
  };

  const updateExam = async (examId, payload) => {
    const res = await fetch(`${API}/api/exams/${examId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.detail || "Không sửa được kỳ thi"); return null; }
    await loadExams();
    return data.exam;
  };

  const deleteExam = async (examId) => {
    const res = await fetch(`${API}/api/exams/${examId}`, { method: "DELETE", headers: authHeaders });
    if (!res.ok) { setError("Không xoá được kỳ thi"); return; }
    if (selectedExamId === examId) selectExam("");
    if (selectedResultExamId === examId) {
      setSelectedResultExamId("");
      setResult(null);
    }
    await loadExams();
  };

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

  const loadExamResult = useCallback(async (examId) => {
    if (!examId) return;
    try {
      const res = await fetch(`${API}/api/exams/${examId}/sheets`, { headers: authHeaders });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không tải được kết quả kỳ thi");
      const exam = exams.find(item => item.id === examId);
      const sheets = data.sheets || [];
      const rows = sheets.map(sheet => {
        const base = hasUsableResultData(sheet.corrected_result)
          ? sheet.corrected_result
          : sheet.auto_result || {};
        return {
          ...base,
          file_id: sheet.file_id || base.file_id || "",
          __sheet_id: sheet.id,
          job_id: sheet.job_id,
          row_index: sheet.row_index,
          exam_id: sheet.exam_id,
          exam_name: sheet.exam_name,
          template_type: sheet.template_type || base.template_type || "",
          templateMode: sheet.templateMode || base.templateMode || sheet.template_type || "",
          customFormId: sheet.customFormId || base.customFormId || "",
          answerSections: sheet.answerSections || base.answerSections || {},
          answers: sheet.answers || base.answers || {},
          scoring: sheet.scoring || base.scoring || {},
          infoFields: sheet.infoFields || base.infoFields || [],
          original_image_url: sheet.original_image_url,
          checked_image_url: sheet.checked_image_url,
          original_image_path: sheet.original_image_path,
          checked_image_path: sheet.checked_image_path,
        };
      });
      const templateTypes = Array.from(new Set(sheets.map(sheet => sheet.template_type).filter(Boolean)));
      const nextTemplateMode = templateTypes.length === 1 ? templateTypes[0] : "vju";
      setResult(prev => ({
        job_id: rows[0]?.job_id || "",
        count: rows.length,
        rows,
        templateMode: nextTemplateMode,
        templateLabel: templateTypes.length > 1
          ? "Nhiều loại template"
          : nextTemplateMode === "custom" ? "Custom template" : "Mẫu phiếu VJU",
        answerSections: nextTemplateMode === "custom" && prev?.answerSections ? prev.answerSections : answerSections,
        scoring: scoring,
        mixedTemplateTypes: templateTypes,
        examId,
        examName: exam?.name || rows[0]?.exam_name || "",
      }));
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [answerSections, authHeaders, exams, scoring]);

  const rowFromSheet = useCallback((sheet) => {
    const base = hasUsableResultData(sheet.corrected_result)
      ? sheet.corrected_result
      : sheet.auto_result || {};
    return {
      ...base,
      file_id: sheet.file_id || base.file_id || "",
      __sheet_id: sheet.id,
      job_id: sheet.job_id,
      row_index: sheet.row_index,
      exam_id: sheet.exam_id,
      exam_name: sheet.exam_name,
      template_type: sheet.template_type || base.template_type || "",
      templateMode: sheet.templateMode || base.templateMode || sheet.template_type || "",
      customFormId: sheet.customFormId || base.customFormId || "",
      answerSections: sheet.answerSections || base.answerSections || {},
      answers: sheet.answers || base.answers || {},
      scoring: sheet.scoring || base.scoring || {},
      infoFields: sheet.infoFields || base.infoFields || [],
      original_image_url: sheet.original_image_url,
      checked_image_url: sheet.checked_image_url,
      original_image_path: sheet.original_image_path,
      checked_image_path: sheet.checked_image_path,
    };
  }, []);

  const openResultRow = useCallback(async (row) => {
    if (!row?.__sheet_id) {
      setDetailRow(row);
      return;
    }
    try {
      const res = await fetch(`${API}/api/sheets/${encodeURIComponent(row.__sheet_id)}`, { headers: authHeaders });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không tải được chi tiết phiếu");
      setDetailRow(rowFromSheet(data.sheet));
    } catch (e) {
      setError(e.message);
      setDetailRow(row);
    }
  }, [authHeaders, rowFromSheet]);

  useEffect(() => {
    if (tab === "result" && selectedResultExamId) loadExamResult(selectedResultExamId);
  }, [tab, selectedResultExamId, loadExamResult]);

  const onDrop = useCallback(e => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files || e.target.files || []);
    const validFiles = files.filter(f => f.type.startsWith("image/") || f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    const skipped = [];
    const seen = new Set(images.map(uploadFileKey));
    const accepted = [];
    validFiles.forEach(file => {
      const key = uploadFileKey(file);
      if (seen.has(key)) {
        skipped.push(file.name);
        return;
      }
      seen.add(key);
      accepted.push(file);
    });
    if (accepted.length) setImages(prev => [...prev, ...accepted]);
    setDuplicateWarnings(skipped);
    if (e.target) e.target.value = "";
  }, [images]);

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

  const submitFiles = async (filesToSubmit, { forceRegrade = false } = {}) => {
    if (!filesToSubmit.length) { setError("Không có file mới để chấm."); return; }
    if (!selectedExamId) { setError("Vui lòng chọn kỳ thi"); return; }
    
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
      filesToSubmit.forEach(img => fd.append("images", img));
      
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
      fd.append("exam_id", selectedExamId);
      fd.append("force_regrade", forceRegrade ? "true" : "false");
      console.log("[submit] templateMode:", templateMode, "customFormId:", customFormId);
      const res = await fetch(`${API}/grade`, { method: "POST", headers: authHeaders, body: fd });
      const data = await res.json();
      if (res.status === 409 && data.status === "already_graded") {
        setAlreadyGradedPrompt({
          files: data.already_graded || [],
          duplicateInBatch: data.duplicate_in_batch || [],
          pendingFiles: filesToSubmit,
        });
        if (data.duplicate_in_batch?.length) {
          setDuplicateWarnings(data.duplicate_in_batch.map(item => item.name || "File bị trùng"));
        }
        setError("");
        return;
      }
      if (!res.ok) throw new Error(data.detail || "Lỗi server");
      if (data.duplicate_in_batch?.length) {
        setDuplicateWarnings(data.duplicate_in_batch.map(item => item.name || "File bị trùng"));
      }
      setAlreadyGradedPrompt(null);
      setResult({
        ...data,
        templateMode: data.templateMode || templateMode,
        customFormId: data.customFormId || customFormId,
        templateLabel: selectedTemplateLabel,
        answerSections: data.answerSections || answerSections,
        scoring: data.scoring || scoring,
        examId: data.exam_id || selectedExamId,
        examName: selectedExam?.name || "",
      });
      setSelectedResultExamId(data.exam_id || selectedExamId);
      localStorage.setItem(userStorageKey("vju_last_job_id"), data.job_id);
      setTab("result");
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const submit = async () => {
    if (!images.length) { setError("Chưa chọn ảnh!"); return; }
    submitFiles(images);
  };

  const regradeAlreadyGradedFiles = () => {
    const pendingFiles = alreadyGradedPrompt?.pendingFiles || images;
    setAlreadyGradedPrompt(null);
    submitFiles(pendingFiles, { forceRegrade: true });
  };

  const keepOldAlreadyGradedResults = () => {
    const alreadyNames = new Set((alreadyGradedPrompt?.files || []).map(item => item.name));
    const pendingFiles = alreadyGradedPrompt?.pendingFiles || images;
    const newFiles = pendingFiles.filter(file => !alreadyNames.has(file.name));
    setImages(newFiles);
    setAlreadyGradedPrompt(null);
    if (newFiles.length) {
      submitFiles(newFiles);
    } else {
      setError("Đã giữ kết quả cũ. Không có file mới để chấm.");
    }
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
        return sum + scoreForState(classify(student, correct), scoreCfg);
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
  const sectionsForRow = row => (
    row?.answerSections && Object.keys(row.answerSections).length
      ? row.answerSections
      : resultAnswerSections
  );
  const answersForRow = row => (
    row?.answers && Object.keys(row.answers).length
      ? row.answers
      : answers
  );
  const scoringForRow = row => (
    row?.scoring && Object.keys(row.scoring).length
      ? row.scoring
      : resultScoring
  );
  const resultTemplateChanged = resultIsCustom && result?.answerSections && JSON.stringify(result.answerSections) !== JSON.stringify(resultAnswerSections);
  const errorCount = result ? analyzeErrors(result.rows, resultAnswerSections).filter(r => r.severity !== "ok").length : 0;
  const customRowScore = row => resultQuestions.reduce((sum, q) => {
    const student = String(row[normKey(q)] || row[q] || "").trim().toUpperCase();
    const correct = String(answers[q] || "").trim().toUpperCase();
    const state = classify(student, correct);
    return sum + scoreForState(state, resultScoring);
  }, 0);

  const deleteUrlForResultRow = (row, rowIndex) => (
    row.__sheet_id
      ? `${API}/api/sheets/${encodeURIComponent(row.__sheet_id)}`
      : `${API}/jobs/${row.job_id || result.job_id}/rows/${row.row_index ?? rowIndex}`
  );

  const deleteResultRow = async (rowIndex) => {
    if (!result) return;
    const row = result.rows[rowIndex];
    if (!row) return;

    const ok = window.confirm(`Xóa phiếu ${row.file_id || rowIndex + 1}? Dòng này cũng sẽ bị xóa khỏi file Excel tải về.`);
    if (!ok) return;

    try {
      const deleteUrl = deleteUrlForResultRow(row, rowIndex);
      const res = await fetch(deleteUrl, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Không xoá được phiếu");

      if (selectedResultExamId) await loadExamResult(selectedResultExamId);
      else {
        setResult(prev => {
          if (!prev) return prev;
          const rows = prev.rows.filter((_, i) => i !== rowIndex);
          return { ...prev, rows, count: rows.length };
        });
      }
      setDetailRow(prev => (prev?.file_id === row.file_id ? null : prev));
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };

  const deleteAllResultRows = async () => {
    if (!result?.rows?.length) return;
    const ok = window.confirm(`Xóa tất cả ${result.rows.length} phiếu trong bảng hiện tại? Kết quả và sửa tay của các phiếu này sẽ bị xóa.`);
    if (!ok) return;

    try {
      const failures = [];
      for (let i = 0; i < result.rows.length; i += 1) {
        const row = result.rows[i];
        const res = await fetch(deleteUrlForResultRow(row, i), { method: "DELETE", headers: authHeaders });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) failures.push(data.detail || row.file_id || `Dòng ${i + 1}`);
      }
      if (failures.length) {
        throw new Error(`Không xoá được ${failures.length} phiếu: ${failures.slice(0, 3).join(", ")}${failures.length > 3 ? "..." : ""}`);
      }

      if (selectedResultExamId) await loadExamResult(selectedResultExamId);
      else setResult(prev => prev ? { ...prev, rows: [], count: 0 } : prev);
      setDetailRow(null);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };

  const saveResultCorrections = async (rowIndex, corrections) => {
    if (!result) return null;

    const res = await fetch(`${API}/jobs/${result.job_id}/rows/${rowIndex}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders },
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

  const resetResultCorrections = async (rowIndex) => {
    if (!result) return null;
    const res = await fetch(`${API}/jobs/${result.job_id}/rows/${rowIndex}/reset`, { method: "POST", headers: authHeaders });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = data.detail || "Không reset được sửa đổi";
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
      const res = await fetch(`${API}/jobs/${result.job_id}/images`, { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Không tải được ảnh visual check");
      setVisualImages(data.images || []);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };

  const resultMatchesSelectedExam = Boolean(selectedResultExamId && result?.examId === selectedResultExamId);
  const selectedResultRows = resultMatchesSelectedExam ? (result?.rows || []) : [];

  if (!auth?.accessToken) {
    return <AuthPage onAuth={handleAuth} />;
  }

  return (
    <DashboardShell
        tab={tab}
        setTab={setTab}
        images={images}
        filledCount={filledCount}
        errorCount={errorCount}
        ALL_Q={ALL_Q}
        user={auth.user}
        onLogout={logout}
        result={result}
        exams={exams}
        selectedTemplateLabel={selectedTemplateLabel}
        templateMode={templateMode}
      >
      <div style={S.body}>
        {tab === "dashboard" && (
          <DashboardPage
            exams={exams}
            result={result}
            onCreateExam={() => setTab("exams")}
            onGrade={() => setTab("upload")}
          />
        )}

        {tab === "exams" && (
          <ExamsPage
            exams={exams}
            selectedExamId={selectedExamId}
            onSelectExam={selectExam}
            onCreate={createExam}
            onUpdate={updateExam}
            onDelete={deleteExam}
            onOpen={(exam) => {
              const examId = exam?.id || "";
              if (examId) {
                setSelectedResultExamId(examId);
                loadExamResult(examId);
              }
              setTab("result");
            }}
          />
        )}

        {tab === "upload" && (
          <div>
            <div style={{ marginBottom: 14, padding: 14, background: "#fff", border: "1px solid #d0e4f7", borderRadius: 10 }}>
              <div style={{ fontWeight: 700, color: "#1f4e79", marginBottom: 10 }}>Kỳ thi cần chấm</div>
              {exams.length ? (
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <select style={{ ...S.textIn, minWidth: 320 }} value={selectedExamId} onChange={e => selectExam(e.target.value)}>
                    <option value="">-- Chọn kỳ thi --</option>
                    {exams.map(exam => <option key={exam.id} value={exam.id}>{exam.name} · {exam.subject_name || "Không rõ môn"}</option>)}
                  </select>
                  <button style={S.btnSmall} onClick={() => setTab("exams")}>Tạo / sửa kỳ thi</button>
                  {selectedExam && <span style={{ fontSize: 13, color: "#555" }}>Đang chọn: <b>{selectedExam.name}</b></span>}
                </div>
              ) : (
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", color: "#856404" }}>
                  <span>Bạn cần tạo kỳ thi trước khi chấm phiếu.</span>
                  <button style={S.btnPrimary} onClick={() => setTab("exams")}>Tạo kỳ thi</button>
                </div>
              )}
              {!selectedExamId && exams.length > 0 && (
                <div style={{ color: "#9c0006", marginTop: 8, fontSize: 13 }}>Vui lòng chọn kỳ thi.</div>
              )}
            </div>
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
                <div style={{ fontSize: 12, color: "#856404", marginTop: 8 }}>PDF/ảnh đã upload chỉ là phiếu cần chấm. Với “Mẫu phiếu khác”, bạn cần mở Form Builder, dùng PDF/ảnh đó làm mẫu, kéo vùng OMR và bấm “Lưu template” để lưu form trước.</div>
              )}
            </div>
            <div style={S.dropzone} onDrop={onDrop} onDragOver={e => e.preventDefault()}
              onClick={() => document.getElementById("fi").click()}>
              <div style={{ fontSize: 48 }}>📄</div>
              <p style={{ margin: "8px 0 4px", fontWeight: 600 }}>Kéo thả ảnh/PDF phiếu thi vào đây</p>
              <p style={{ margin: 0, color: "#888", fontSize: 13 }}>hoặc click để chọn file (.jpg, .png, .pdf)</p>
              <input id="fi" type="file" multiple accept="image/*,.pdf,application/pdf" style={{ display: "none" }} onChange={onDrop} />
            </div>
            {duplicateWarnings.length > 0 && (
              <div style={{ marginTop: 10, padding: "10px 12px", border: "1px solid #f5c2c7", background: "#f8d7da", color: "#842029", borderRadius: 8, fontSize: 13 }}>
                <b>File bị trùng, đã bỏ qua:</b> {duplicateWarnings.join(", ")}
              </div>
            )}
            {alreadyGradedPrompt?.files?.length > 0 && (
              <div style={{ marginTop: 10, padding: "12px 14px", border: "1px solid #f0c36d", background: "#fff3cd", color: "#664d03", borderRadius: 8, fontSize: 13 }}>
                <div><b>Các file này đã chấm trong kỳ thi này:</b> {alreadyGradedPrompt.files.map(item => item.name).join(", ")}</div>
                <div style={{ marginTop: 6 }}>Bạn có muốn chấm lại và xoá kết quả cũ không?</div>
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <button type="button" style={S.btnPrimary} onClick={regradeAlreadyGradedFiles}>Chấm lại</button>
                  <button type="button" style={S.btnSecondary} onClick={keepOldAlreadyGradedResults}>Giữ kết quả cũ</button>
                  <button type="button" style={S.btnSmall} onClick={() => setAlreadyGradedPrompt(null)}>Huỷ</button>
                </div>
              </div>
            )}
            {images.length > 0 && (
              <div style={S.fileList}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <b>Đã chọn {images.length} ảnh</b>
                  <button style={S.btnDanger} onClick={() => { setImages([]); setDuplicateWarnings([]); setAlreadyGradedPrompt(null); }}>Xóa tất cả</button>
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
                  : <>Chưa tải được danh sách câu từ custom form. <button style={{ ...S.btnSmall, marginLeft: 8 }} onClick={() => fetchCustomTemplate(customFormId)}>🔄 Tải lại</button> hoặc quay lại Upload chọn lại mẫu / bấm Lưu template lại.</>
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
                      {(questionOptions[q] || [])[0] === "__TEXT__" ? (
                        <input
                          style={{
                            ...S.sel,
                            background: answers[q] ? "#e8f4ff" : "#fff",
                            borderColor: answers[q] ? "#2e75b6" : "#ccc",
                            fontWeight: answers[q] ? "700" : "400",
                            color: answers[q] ? "#1f4e79" : "#333",
                          }}
                          value={answers[q] || ""}
                          onChange={e => setAns(q, e.target.value.replace(/\s+/g, "").toUpperCase())}
                          placeholder="Nhập đáp án"
                        />
                      ) : (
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
                      )}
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
            {alreadyGradedPrompt?.files?.length > 0 && (
              <div style={{ marginTop: 10, padding: "12px 14px", border: "1px solid #f0c36d", background: "#fff3cd", color: "#664d03", borderRadius: 8, fontSize: 13 }}>
                <div><b>Các file này đã chấm trong kỳ thi này:</b> {alreadyGradedPrompt.files.map(item => item.name).join(", ")}</div>
                <div style={{ marginTop: 6 }}>Bạn có muốn chấm lại và xoá kết quả cũ không?</div>
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <button type="button" style={S.btnPrimary} onClick={regradeAlreadyGradedFiles}>Chấm lại</button>
                  <button type="button" style={S.btnSecondary} onClick={keepOldAlreadyGradedResults}>Giữ kết quả cũ</button>
                  <button type="button" style={S.btnSmall} onClick={() => setAlreadyGradedPrompt(null)}>Huỷ</button>
                </div>
              </div>
            )}
            {error && <div style={S.error}>⚠️ {error}</div>}
            <div style={S.actions}>
              <button style={S.btnPrimary} onClick={submit} disabled={loading || !selectedExamId}>
                {loading ? "⏳ Đang chấm..." : "🚀 Bắt đầu chấm điểm"}
              </button>
            </div>
          </div>
        )}

        {tab === "result" && !selectedResultExamId && (
          <div style={{ maxWidth: 720, margin: "56px auto", background: "#fff", border: `1px solid ${VJU.border}`, borderRadius: 10, padding: 28, boxShadow: "0px 2px 8px rgba(0,0,0,0.08)" }}>
            <h2 style={{ margin: "0 0 8px", color: VJU.deepCrimson, fontSize: 24 }}>Chọn kỳ thi</h2>
            <p style={{ margin: "0 0 20px", color: "#8a94a6", fontSize: 15 }}>
              Chọn kỳ thi để xem kết quả, tải Excel/CSV và kiểm tra phiếu cần sửa.
            </p>
            {exams.length ? (
              <>
                <select
                  style={{ ...S.textIn, width: "100%", fontSize: 16 }}
                  value=""
                  onChange={e => {
                    const examId = e.target.value;
                    if (!examId) return;
                    setSelectedResultExamId(examId);
                    setResult(null);
                    setVisualImages(null);
                    setDetailRow(null);
                    loadExamResult(examId);
                  }}
                >
                  <option value="">-- Chọn kỳ thi --</option>
                  {exams.map(exam => (
                    <option key={exam.id} value={exam.id}>
                      {exam.name} · {exam.subject_name || "Không rõ môn"} · {exam.graded_count || 0} phiếu
                    </option>
                  ))}
                </select>
                <div style={{ ...S.actions, marginTop: 18 }}>
                  <button type="button" style={S.btnSecondary} onClick={() => setTab("exams")}>Tạo kỳ thi mới</button>
                  <button type="button" style={S.btnPrimary} onClick={() => setTab("upload")}>Upload & Chấm phiếu</button>
                </div>
              </>
            ) : (
              <div style={{ padding: 18, border: "1px dashed #d0d7de", borderRadius: 10, background: "#f8fafc" }}>
                <div style={{ color: "#667085", marginBottom: 14 }}>Chưa có kỳ thi nào</div>
                <button type="button" style={S.btnPrimary} onClick={() => setTab("exams")}>Tạo kỳ thi mới</button>
              </div>
            )}
          </div>
        )}

        {tab === "result" && selectedResultExamId && resultMatchesSelectedExam && selectedResultRows.length === 0 && (
          <div style={{ maxWidth: 760, margin: "40px auto", background: "#fff", border: `1px solid ${VJU.border}`, borderRadius: 10, padding: 24, boxShadow: "0px 2px 8px rgba(0,0,0,0.08)" }}>
            <div style={{ marginBottom: 16 }}>
              <label style={{ display: "block", fontWeight: 700, color: "#555", marginBottom: 8 }}>Chọn kỳ thi</label>
              <select
                style={{ ...S.textIn, width: "100%" }}
                value={selectedResultExamId}
                onChange={e => {
                  const examId = e.target.value;
                  setSelectedResultExamId(examId);
                  setResult(null);
                  setVisualImages(null);
                  setDetailRow(null);
                  if (examId) loadExamResult(examId);
                }}
              >
                {exams.map(exam => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
              </select>
            </div>
            <h2 style={{ margin: "0 0 8px", color: VJU.deepCrimson, fontSize: 22 }}>Kỳ thi này chưa có phiếu đã chấm</h2>
            <p style={{ margin: "0 0 18px", color: "#8a94a6" }}>
              {selectedResultExam?.name ? `Kỳ thi "${selectedResultExam.name}" chưa có kết quả.` : "Kỳ thi đã chọn chưa có kết quả."}
            </p>
            <button
              type="button"
              style={S.btnPrimary}
              onClick={() => {
                selectExam(selectedResultExamId);
                setTab("upload");
              }}
            >
              Upload & Chấm phiếu
            </button>
          </div>
        )}

        {tab === "result" && selectedResultExamId && !resultMatchesSelectedExam && (
          <div style={{ textAlign: "center", padding: 60, color: "#8a94a6" }}>
            Đang tải kết quả kỳ thi...
          </div>
        )}

        {tab === "result" && selectedResultExamId && resultMatchesSelectedExam && selectedResultRows.length > 0 && (
          <div>
            <div style={{ marginBottom: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontWeight: 700, color: "#555" }}>Chọn kỳ thi:</span>
              <select style={{ ...S.textIn, minWidth: 280 }} value={selectedResultExamId} onChange={e => {
                const nextExamId = e.target.value;
                setSelectedResultExamId(nextExamId);
                setResult(null);
                setVisualImages(null);
                setDetailRow(null);
                if (nextExamId) loadExamResult(nextExamId);
              }}>
                <option value="">-- Chọn kỳ thi --</option>
                {exams.map(exam => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: 12, padding: "10px 14px", border: "1px solid #d0e4f7", background: "#f0f7ff", borderRadius: 8, fontSize: 13 }}>
              <b>Đã chấm bằng:</b> <span style={{ color: resultIsCustom ? "#2e7d32" : "#1f4e79", fontWeight: 700 }}>{result.templateLabel || selectedTemplateLabel}</span>
              {result.examName && <> · <b>Kỳ thi:</b> {result.examName}</>}
            </div>
            {resultTemplateChanged && (
              <div style={{ marginBottom: 12, padding: "10px 14px", background: "#fff3cd", borderRadius: 8, border: "1px solid #ffc107", fontSize: 13, color: "#856404" }}>
                ⚠️ Template custom đã thay đổi sau lần chấm này. Hãy bấm “Bắt đầu chấm điểm” lại để bubble detect và điểm khớp template mới.
              </div>
            )}
            {(result.alignment_warning || (Array.isArray(result.warnings) && result.warnings.length > 0)) && (
              <div style={S.alignmentWarning}>
                <div style={{ fontWeight: 800, color: "#92400e", marginBottom: 4 }}>Cảnh báo alignment custom</div>
                <div style={{ fontSize: 13, color: "#7c2d12" }}>
                  {result.alignment_warning || result.warnings[0]}
                </div>
              </div>
            )}
            <div style={S.resultSummaryGrid}>
              {[
                ["Tổng phiếu", result.count || result.rows.length, "Đã xử lý trong batch này"],
                ["Số câu", resultQuestions.length || "—", resultIsCustom ? "Theo custom template" : "Theo template VJU"],
                ["Phiếu cần xem", errorCount, errorCount ? "Nên kiểm tra trước khi export" : "Chưa phát hiện lỗi"],
                ["Alignment", result.alignment_status || (resultIsCustom ? "unknown" : "vju"), result.alignment_warning ? "Có cảnh báo" : "Không có cảnh báo mới"],
              ].map(([label, value, sub]) => (
                <div key={label} style={S.summaryCard}>
                  <div style={S.statLabel}>{label}</div>
                  <div style={S.statVal}>{value}</div>
                  <div style={S.statSub}>{sub}</div>
                </div>
              ))}
            </div>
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
            <div style={S.tableWrap}>
              <table style={S.table}>
                <thead><tr>
                  {(resultIsCustom ? ["STT", "File", ...Object.keys(resultAnswerSections), "TỔNG", "Thao tác"] : ["STT", "File", "SBD", "Mã đề", "Ca thi", "Mã CTĐT", "Tự chọn", "Toán", "PTBV", "Vật lý", "Hóa", "Sinh", "CNNN", "TỔNG", "Thao tác"]).map(h => (
                    <th key={h} style={{ ...S.th, ...(h === "Thao tác" ? S.stickyActionHead : {}) }}>{h}</th>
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
                        onClick={() => openResultRow(row)}>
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
                        <td style={{ ...S.td, ...S.stickyActionCell }}>
                          <div style={S.rowActions}>
                          <button style={{ ...S.btnView, ...S.rowActionBtn }} onClick={e => { e.stopPropagation(); openResultRow(row); }}>Xem</button>
                          <a
                            href={rowImageUrl(row, "checked")}
                            target="_blank"
                            rel="noreferrer"
                            style={{ ...S.btnView, ...S.rowActionBtn, textDecoration: "none" }}
                            onClick={e => e.stopPropagation()}>
                            Detect
                          </a>
                          <button style={{ ...S.btnDelete, ...S.rowActionBtn }} onClick={e => { e.stopPropagation(); deleteResultRow(i); }}>Xóa</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={S.actions}>
              <a href={`${API}/download/${result.job_id}`} style={{ ...S.btnPrimary, ...S.resultActionBtn }}>Tải Excel</a>
              <a href={`${API}/download/${result.job_id}/csv`} style={{ ...S.btnSecondary, ...S.resultActionBtn }}>Tải CSV</a>
              <button style={{ ...S.btnSecondary, ...S.resultActionBtn }} onClick={loadVisualImages}>Xem ảnh detect</button>
              <button style={{ ...S.btnSecondary, ...S.resultActionBtn }} onClick={() => { setResult(null); setImages([]); setTab("upload"); }}>Chấm lại</button>
              <button style={{ ...S.btnDelete, ...S.resultActionBtn }} onClick={deleteAllResultRows}>Xóa tất cả</button>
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

        {tab === "errors" && <ErrorCheckTab result={result} answers={answers} sections={resultAnswerSections} scoring={resultScoring} onSaveCorrections={saveResultCorrections} onResetCorrections={resetResultCorrections} />}
        {tab === "ocr" && <OcrTab
          result={result}
          images={images}
          initialSampleFile={builderSampleFile}
          activeCustomFormId={templateMode === "custom" ? customFormId : ""}
          customForms={customForms}
          onRefreshTemplates={loadCustomForms}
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
        {tab === "bubbleFirst" && <BubbleFirstLab />}
        {tab === "detect" && <DetectionSettingsTab />}
      </div>

      {detailRow && (
        <DetailModal
          row={detailRow}
          answers={answersForRow(detailRow)}
          corrections={{}}
          sections={sectionsForRow(detailRow)}
          scoring={scoringForRow(detailRow)}
          originalImageUrl={rowImageUrl(detailRow, "original")}
          onCorrect={() => { }}
          onClose={() => setDetailRow(null)}
          allowEdit={false}
        />
      )}
    </DashboardShell>
  );
}

const S = {
  dashboardShell: { minHeight: "100vh", display: "flex", flexDirection: "column", background: VJU.light, color: VJU.text, fontFamily: FONT_STACK },
  stickyChrome: { position: "sticky", top: 0, zIndex: 500, flexShrink: 0, boxShadow: "0 2px 8px rgba(0,0,0,0.08)", transition: "box-shadow 220ms ease, border-color 220ms ease", borderBottom: "1px solid rgba(171,37,35,0.18)" },
  stickyChromeScrolled: { boxShadow: "0 8px 18px rgba(0,0,0,0.16)", borderBottom: "1px solid rgba(255,255,255,0.18)" },
  institutionHeader: { height: 72, background: "#B12A29", color: "#fff", display: "flex", alignItems: "center", gap: 18, padding: "0 28px", boxSizing: "border-box", flexShrink: 0, overflow: "hidden", transition: "background-color 220ms ease, color 220ms ease, border-color 220ms ease, box-shadow 220ms ease" },
  brandBlock: { display: "flex", alignItems: "center", gap: 10, minWidth: 280 },
  brandLogo: { width: 46, height: 46, borderRadius: "50%", background: "#fff", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, flexShrink: 0, overflow: "hidden", boxShadow: "0px 2px 8px rgba(0,0,0,0.18)", transition: "width .24s ease, height .24s ease" },
  brandTitle: { fontSize: 16, fontWeight: 800, color: "#fff", lineHeight: 1.12 },
  brandSub: { fontSize: 10, color: "rgba(255,255,255,0.75)", textTransform: "uppercase", letterSpacing: "0.02em", marginTop: 2 },
  headerDivider: { width: 1, height: 34, background: "rgba(255,255,255,0.28)" },
  headerTitle: { fontSize: 16, fontWeight: 700, color: "#fff" },
  headerUser: { display: "flex", alignItems: "center", gap: 10, whiteSpace: "nowrap" },
  headerUserName: { fontSize: 14, fontWeight: 600, color: "rgba(255,255,255,0.82)" },
  headerLogout: { border: "1px solid rgba(255,255,255,0.35)", background: "rgba(255,255,255,0.08)", color: "#fff", borderRadius: 999, padding: "7px 14px", cursor: "pointer", fontSize: 12 },
  primaryNav: { height: 42, background: "#9F2423", display: "flex", alignItems: "stretch", padding: "0 18px", gap: 0, overflowX: "auto", flexShrink: 0, transition: "background-color 220ms ease, border-color 220ms ease, box-shadow 220ms ease" },
  primaryNavItem: { border: "none", outline: "none", borderRadius: 0, background: "transparent", color: "rgba(255,255,255,0.82)", padding: "0 14px", minHeight: 42, cursor: "pointer", fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", transform: "none", boxSizing: "border-box" },
  primaryNavItemActive: { background: "rgba(255,255,255,0.12)", color: "#fff", boxShadow: "inset 0 -3px 0 #fff" },
  topBadge: { background: VJU.warning, color: "#7c2d12", borderRadius: 999, padding: "1px 8px", fontSize: 12, fontWeight: 900 },
  dashboardWorkspace: { flex: 1, display: "grid", gridTemplateColumns: "300px minmax(0, 1fr)", background: VJU.light },
  contextRail: { background: "#fff", borderRight: `1px solid ${VJU.border}`, padding: "24px 22px", boxSizing: "border-box", position: "sticky", top: 114, alignSelf: "start", maxHeight: "calc(100vh - 114px)", overflowY: "auto" },
  contextBlock: { marginBottom: 34 },
  contextTitle: { color: VJU.medium, fontSize: 13, fontWeight: 900, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 14 },
  contextLine: { color: "#8a94a6", fontSize: 15, fontWeight: 600, marginBottom: 16, lineHeight: 1.25 },
  contextActionLine: { width: "100%", display: "block", color: "#8a94a6", fontSize: 15, fontWeight: 600, margin: "0 0 10px", lineHeight: 1.25, padding: "6px 8px", border: "1px solid transparent", borderRadius: 8, background: "transparent", textAlign: "left", cursor: "pointer" },
  workflowItem: { width: "100%", minHeight: 40, border: "none", borderRadius: 999, background: "transparent", color: "#8a94a6", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 14px", cursor: "pointer", fontSize: 15, fontWeight: 600, textAlign: "left" },
  workflowItemActive: { background: "#f7eaea", color: VJU.deepCrimson },
  workflowBadge: { background: VJU.deepCrimson, color: "#fff", borderRadius: 999, padding: "1px 8px", fontSize: 12, fontWeight: 900 },
  sidebarMeta: { background: "#fff", border: `1px solid ${VJU.border}`, borderRadius: 10, padding: 14, boxShadow: "0px 2px 8px rgba(0,0,0,0.05)" },
  sidebarMetaLabel: { fontSize: 11, color: VJU.medium, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em" },
  sidebarMetaValue: { marginTop: 5, color: VJU.charcoal, fontWeight: 700, fontSize: 14, lineHeight: 1.35 },
  sidebarMetaHint: { marginTop: 4, color: VJU.medium, fontSize: 12 },
  navGroup: { display: "grid", gap: 6 },
  navGroupLabel: { margin: "4px 6px 3px", color: "#9ca3af", fontWeight: 900, fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em" },
  sideNavItem: { width: "100%", border: "1px solid transparent", background: "transparent", color: VJU.text, borderRadius: 8, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10, textAlign: "left", cursor: "pointer", transition: "background .18s ease, border-color .18s ease, transform .18s ease, color .18s ease" },
  sideNavItemActive: { background: VJU.deepCrimson, color: "#fff", borderColor: VJU.deepCrimson, boxShadow: "0px 4px 12px rgba(0,0,0,0.12)", transform: "translateX(2px)" },
  sideNavText: { flex: 1, minWidth: 0, display: "grid", gap: 1 },
  sideNavLabel: { fontSize: 13, fontWeight: 800 },
  sideNavHint: { fontSize: 10, opacity: 0.72, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  sideBadge: { background: "#fbbf24", color: "#7c2d12", borderRadius: 999, padding: "2px 8px", fontSize: 11, fontWeight: 900, flexShrink: 0 },
  dashboardMain: { minWidth: 0, display: "flex", flexDirection: "column" },
  topbar: { minHeight: 80, background: "#fff", borderBottom: `1px solid ${VJU.border}`, padding: "18px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20, boxSizing: "border-box", flexShrink: 0 },
  topbarKicker: { display: "none" },
  pageTitle: { margin: 0, color: VJU.charcoal, fontSize: 22, lineHeight: "28px", fontWeight: 800 },
  pageSub: { marginTop: 4, color: "#8a94a6", fontSize: 15, lineHeight: "22px", fontWeight: 500 },
  userBox: { display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", border: `1px solid ${VJU.border}`, borderRadius: 999, background: "#fff", minWidth: 190 },
  userAvatar: { width: 34, height: 34, borderRadius: "50%", background: "#fff", color: VJU.deepCrimson, border: "1px solid rgba(255,255,255,0.75)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 12, flexShrink: 0, boxShadow: "0 2px 8px rgba(0,0,0,0.18)" },
  userName: { color: VJU.text, fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 120 },
  logoutBtn: { marginTop: 2, padding: 0, border: "none", background: "transparent", color: VJU.crimson, fontSize: 12, fontWeight: 600, cursor: "pointer" },
  contentArea: { padding: 24, minWidth: 0 },
  statusFooter: { height: 34, background: "#fff7f7", borderTop: `1px solid ${VJU.border}`, color: "#8a94a6", display: "flex", alignItems: "center", gap: 18, padding: "0 24px", fontSize: 13, fontWeight: 600, flexShrink: 0 },
  app: { fontFamily: FONT_STACK, maxWidth: 1200, margin: "0 auto", padding: "0 16px 40px" },
  header: { background: "linear-gradient(135deg,#c62828,#b71c1c)", color: "#fff", padding: "22px 30px", borderRadius: "0 0 16px 16px", marginBottom: 22 },
  title: { margin: 0, fontSize: 21, fontWeight: 700 },
  subtitle: { margin: "4px 0 0", opacity: .85, fontSize: 13 },
  tabs: { display: "flex", gap: 6, marginBottom: 18, flexWrap: "wrap" },
  tab: { padding: "9px 16px", border: "2px solid #b71c1c", borderRadius: 8, background: "#fff", color: "#b71c1c", cursor: "pointer", fontWeight: 600, fontSize: 13, position: "relative" },
  tabActive: { background: "#b71c1c", color: "#fff" },
  badge: { background: "#b71c1c", color: "#fff", borderRadius: 10, padding: "1px 6px", fontSize: 11, marginLeft: 6 },
  body: { background: "transparent", borderRadius: 0, padding: 0, boxShadow: "none", border: "none", minWidth: 0, maxWidth: "none", margin: 0 },
  dropzone: { border: "2px dashed #b71c1c", borderRadius: 12, padding: "44px 24px", textAlign: "center", cursor: "pointer", background: "#fff0f0", marginBottom: 14 },
  fileList: { background: "#fff7f7", borderRadius: 8, padding: 14, marginBottom: 14 },
  fileItem: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "5px 0", borderBottom: "1px solid #eee" },
  removeBtn: { background: "none", border: "none", color: "#c62828", cursor: "pointer", fontSize: 16 },
  section: { marginBottom: 20, padding: 20, background: "#fff", borderRadius: 10, border: `1px solid ${VJU.border}`, boxShadow: "0px 2px 8px rgba(0,0,0,0.05)" },
  secTitle: { margin: "0 0 12px", color: VJU.deepCrimson, fontSize: 21, lineHeight: "21px", fontWeight: 600 },
  ansGrid: { display: "flex", flexWrap: "wrap", gap: 8 },
  ansItem: { display: "flex", flexDirection: "column", alignItems: "center", gap: 3 },
  authLabel: { display: "block", fontSize: 13, color: "#344054", fontWeight: 700, marginBottom: 12 },
  authInput: { width: "100%", marginTop: 5, padding: "10px 12px", borderRadius: 8, border: "1px solid #c8d4e3", fontSize: 14, boxSizing: "border-box" },
  formLabel: { display: "block", fontSize: 14, color: VJU.text, fontWeight: 400 },
  qLabel: { fontSize: 11, color: "#666", fontWeight: 600 },
  smallLabel: { display: "block", fontSize: 11, color: "#555", fontWeight: 700, margin: "8px 0 3px" },
  sel: { width: 52, minHeight: 44, padding: "8px 6px", borderRadius: 8, border: "1px solid rgba(127,124,124,0.73)", fontSize: 14, textAlign: "center", cursor: "pointer", background: "#fff", color: VJU.text },
  numIn: { width: 78, minHeight: 44, padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(127,124,124,0.73)", fontSize: 14, color: VJU.text },
  textIn: { width: "100%", minWidth: 110, minHeight: 44, padding: "10px 10px", borderRadius: 8, border: "1px solid rgba(127,124,124,0.73)", fontSize: 14, boxSizing: "border-box", color: VJU.text, background: "#fff" },
  coordIn: { width: 72, minHeight: 40, padding: "8px 8px", borderRadius: 8, border: "1px solid rgba(127,124,124,0.73)", fontSize: 14, boxSizing: "border-box" },
  scoringBox: { background: "#fff", border: `1px solid ${VJU.border}`, borderRadius: 10, padding: 20, marginBottom: 20, boxShadow: "0px 2px 8px rgba(0,0,0,0.05)" },
  actions: { display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap", alignItems: "center" },
  btnPrimary: { background: VJU.green, color: "#fff", border: `1px solid ${VJU.green}`, padding: "0 22px", borderRadius: 999, cursor: "pointer", fontSize: 14, fontWeight: 700, lineHeight: "20px", minHeight: 44, boxSizing: "border-box", textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 8px rgba(0,0,0,0.10)", whiteSpace: "nowrap" },
  btnSecondary: { background: "transparent", color: VJU.crimson, border: `1px solid ${VJU.crimson}`, padding: "0 22px", borderRadius: 999, cursor: "pointer", fontSize: 14, fontWeight: 700, lineHeight: "20px", minHeight: 44, boxSizing: "border-box", textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", whiteSpace: "nowrap" },
  btnSmall: { background: "#fff", color: VJU.crimson, border: `1px solid ${VJU.crimson}`, padding: "8px 14px", borderRadius: 999, cursor: "pointer", fontSize: 14, fontWeight: 700, minHeight: 36 },
  btnDisabled: { opacity: 0.55, cursor: "not-allowed" },
  btnDanger: { background: "rgba(207,46,46,0.05)", color: VJU.alert, border: `1px solid ${VJU.alert}`, padding: "8px 14px", borderRadius: 999, cursor: "pointer", fontSize: 14, minHeight: 36 },
  btnView: { background: "#fff", color: VJU.crimson, border: `1px solid ${VJU.crimson}`, padding: "6px 12px", borderRadius: 999, cursor: "pointer", fontSize: 13, minHeight: 34 },
  btnDelete: { background: VJU.alert, color: "#fff", border: `1px solid ${VJU.alert}`, padding: "6px 12px", borderRadius: 999, cursor: "pointer", fontSize: 13, minHeight: 34 },
  rowActionBtn: { width: 74, height: 38, minWidth: 74, minHeight: 38, padding: "0 10px", display: "inline-flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box", lineHeight: "18px", fontWeight: 700, whiteSpace: "nowrap" },
  resultActionBtn: { height: 48, minHeight: 48, minWidth: 126, padding: "0 24px", borderRadius: 999, fontSize: 16, lineHeight: "20px", fontWeight: 700, width: "auto" },
  error: { background: "rgba(207,46,46,0.06)", border: `1px solid ${VJU.alert}`, borderRadius: 8, padding: "12px 16px", marginBottom: 12, color: "#8F1F1E", fontSize: 14 },
  alignmentWarning: { marginBottom: 12, padding: "12px 16px", background: "rgba(252,185,0,0.12)", borderRadius: 8, border: `1px solid ${VJU.warning}`, boxShadow: "0px 2px 8px rgba(0,0,0,0.08)" },
  resultSummaryGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8, marginBottom: 10 },
  summaryCard: { background: "#fff", border: `1px solid ${VJU.border}`, borderRadius: 8, padding: "10px 12px", boxShadow: "0px 1px 4px rgba(0,0,0,0.08)" },
  statsRow: { display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 },
  statCard: { background: "#fff", border: `1px solid ${VJU.border}`, borderRadius: 8, padding: "9px 12px", textAlign: "center", minWidth: 72, flex: 1, boxShadow: "0px 1px 4px rgba(0,0,0,0.06)" },
  statLabel: { fontSize: 12, color: VJU.medium, fontWeight: 600 },
  statVal: { fontSize: 20, fontWeight: 700, color: VJU.deepCrimson, lineHeight: 1.1 },
  statSub: { fontSize: 11, color: VJU.medium },
  tableWrap: { overflowX: "auto", overflowY: "auto", maxHeight: "66vh", border: `1px solid ${VJU.border}`, borderRadius: 10, background: "#fff", boxShadow: "0px 2px 8px rgba(0,0,0,0.08)" },
  table: { width: "100%", minWidth: 980, borderCollapse: "separate", borderSpacing: 0, fontSize: 14 },
  th: { position: "sticky", top: 0, zIndex: 2, background: VJU.deepCrimson, color: "#fff", padding: "10px 10px", textAlign: "center", whiteSpace: "nowrap", borderBottom: `1px solid ${VJU.deepCrimson}`, fontWeight: 600 },
  td: { padding: "10px 10px", textAlign: "center", borderBottom: `1px solid ${VJU.border}`, borderRight: "1px solid #F2F2F2", backgroundClip: "padding-box", color: VJU.text },
  stickyActionHead: { right: 0, zIndex: 4, boxShadow: "-8px 0 14px rgba(0,0,0,0.08)" },
  stickyActionCell: { position: "sticky", right: 0, minWidth: 154, background: "#fff", zIndex: 1, boxShadow: "-8px 0 14px rgba(15,23,42,0.06)" },
  rowActions: { display: "flex", gap: 6, justifyContent: "center", alignItems: "center", flexWrap: "wrap" },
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
  builderSidePanel: { background: "#fff7f7", border: "1px solid #f3c2c2", borderRadius: 8, padding: 12, fontSize: 12 },
  builderBtn: { minHeight: 32, height: 32, padding: "0 11px", fontSize: 12, lineHeight: "16px", borderRadius: 999, boxShadow: "none", width: "auto", minWidth: 0 },
  builderInput: { minHeight: 34, padding: "6px 9px", borderRadius: 7, fontSize: 13, lineHeight: "18px", minWidth: 0, width: "100%", maxWidth: "100%", boxSizing: "border-box" },
  builderLabel: { fontSize: 11, margin: "7px 0 3px", lineHeight: "14px" },
  overlay: { position: "fixed", inset: 0, background: "#0008", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 },
  modal: { background: "#fff", borderRadius: 10, width: "100%", maxWidth: 1120, maxHeight: "90vh", overflow: "hidden", display: "flex", flexDirection: "column", boxSizing: "border-box", minWidth: 0, boxShadow: "0px 12px 24px rgba(0,0,0,0.20)" },
  mHead: { background: VJU.deepCrimson, color: "#fff", padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" },
  closeBtn: { background: "none", border: "none", color: "#fff", fontSize: 20, cursor: "pointer" },
  mBody: { padding: 18, overflow: "auto", flex: "1 1 auto", minWidth: 0, minHeight: 0 },
  summRow: { display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" },
  sumCard: { flex: 1, minWidth: 80, padding: "10px 10px", borderRadius: 8, textAlign: "center" },
  mCols: { display: "grid", gridTemplateColumns: "minmax(360px, 0.9fr) minmax(360px, 1.1fr)", gap: 18, minHeight: 0, alignItems: "start" },
  modalAnswerPane: { minWidth: 0, maxHeight: "calc(90vh - 230px)", overflowY: "auto", overflowX: "hidden", paddingRight: 4 },
  modalImagePane: { minWidth: 0, maxHeight: "calc(90vh - 230px)", overflow: "auto", background: "#f8fafc", border: "1px solid #e5e7eb", borderRadius: 10, padding: 12 },
  imageTabs: { display: "flex", gap: 6, flexWrap: "wrap", margin: "0 0 10px" },
  imageTab: { border: `1px solid ${VJU.border}`, background: "#fff", color: VJU.text, borderRadius: 999, padding: "7px 12px", minHeight: 34, fontSize: 13, fontWeight: 700, cursor: "pointer" },
  imageTabActive: { background: VJU.deepCrimson, borderColor: VJU.deepCrimson, color: "#fff", boxShadow: "0 2px 8px rgba(171,37,35,0.18)" },
  detectImage: { width: "100%", minWidth: 520, borderRadius: 8, border: "1px solid #ddd", boxShadow: "0 2px 8px #0002", display: "block" },
  mSubTitle: { margin: "0 0 10px", fontSize: 16, lineHeight: "24px", color: VJU.deepCrimson, borderBottom: `2px solid ${VJU.border}`, paddingBottom: 5 },
};
