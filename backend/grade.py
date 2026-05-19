#!/usr/bin/env python3
"""
grade.py — VJU OMR Auto-Grader
Usage:
    python3 grade.py \
        --results outputs/vju_omr/Results/Results_*.csv \
        --key     answer_key.json \
        --out     scored_report.csv
"""

import argparse
import csv
import json
import re
import sys
from pathlib import Path

SECTION_MAP = {
    "Toan (Bat buoc)": [f"toan{i}" for i in range(1, 16)],
    "PTBV (Bat buoc)": [f"ptbv{i}" for i in range(1, 6)],
    "Vat ly":          [f"vl{i}"   for i in range(1, 11)],
    "Hoa hoc":         [f"hh{i}"   for i in range(1, 11)],
    "Sinh hoc":        [f"sh{i}"   for i in range(1, 11)],
    "CNNN":            [f"cnnn{i}" for i in range(1, 11)],
}

VALID_MCQ    = {"A", "B", "C", "D"}
VALID_DIGITS = set("0123456789")


def keep_raw_answer(raw: str) -> str:
    val = str(raw).strip().upper()
    if not val or val in ("NAN", "NONE", ""):
        return ""
    return val


def clean_answer(raw: str, field_type: str = "mcq") -> str:
    val = str(raw).strip().upper()
    if not val or val in ("NAN", "NONE", ""):
        return ""
    if field_type == "mcq":
        # Với custom template, bubble values có thể là bất kỳ chuỗi nào (Đúng, Sai, A, B, C...)
        # Chúng ta để việc so sánh student == correct quyết định đúng sai.
        return val
    if field_type == "digit":
        return val if all(c in VALID_DIGITS for c in val) else ""
    return val


def norm_key(k: str) -> str:
    """toan01 → toan1, ptbv02 → ptbv2, …"""
    return re.sub(r'(\d+)$', lambda m: str(int(m.group(1))), k.lower())


def load_answer_key(path: str) -> tuple[dict, dict, dict]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    scoring = data.get("scoring", {"correct": 1.0, "wrong": -0.25, "unanswered": 0.0})
    raw_ans  = data.get("answers", {})
    answers  = {norm_key(k): str(v).strip().upper() for k, v in raw_ans.items()}
    # Dùng sections từ frontend nếu có, nếu không fallback về mặc định
    sections = data.get("answerSections", SECTION_MAP)
    return answers, scoring, sections


def grade_row(row: dict, answers: dict, scoring: dict, sections: dict) -> dict:
    result = dict(row)
    total  = 0.0

    for section, fields in sections.items():
        sec_score = 0.0
        for field in fields:
            nk         = norm_key(field)
            raw_val    = row.get(nk, row.get(field, ""))
            raw_student= str(raw_val).strip().upper()
            student    = clean_answer(raw_student, "mcq")
            correct    = answers.get(nk, "")

            if not correct:
                # câu không có trong đáp án → bỏ qua
                continue

            if not student:
                # bỏ trống HOẶC invalid (đã được clean_answer → "" ở trên)
                sec_score += scoring.get("unanswered", 0.0)
            elif len(student) > 1:
                # Multiple marked MCQ options are invalid and always score 0.
                sec_score += 0.0
            elif student == correct:
                sec_score += scoring.get("correct", 1.0)
            else:
                sec_score += scoring.get("wrong", -0.25)

            result[nk] = student if student else raw_student

        result[f"{section}_score"] = round(sec_score, 2)
        total += sec_score

    result["TOTAL"] = round(total, 2)
    return result


def detect_field_type(col: str) -> str:
    col = col.lower()
    if any(col.startswith(p) for p in ("toan", "ptbv", "vl", "hh", "sh", "cnnn")):
        return "mcq"
    if any(col.startswith(p) for p in ("sbd", "made", "cathi", "cccd")):
        return "digit"
    return "other"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--results", required=True)
    ap.add_argument("--key",     required=True)
    ap.add_argument("--out",     required=True)
    args = ap.parse_args()

    results_files = sorted(Path(".").glob(args.results)) if "*" in args.results else [Path(args.results)]
    if not results_files:
        print(f"[grade.py] Không tìm thấy file: {args.results}", file=sys.stderr)
        sys.exit(1)

    answers, scoring, sections = load_answer_key(args.key)

    all_rows = []
    for rf in results_files:
        with open(rf, newline="", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                # Chuẩn hóa tên cột
                normalized = {}
                for k, v in row.items():
                    nk = norm_key(k)
                    ftype = detect_field_type(nk)
                    if ftype == "mcq":
                        normalized[nk] = keep_raw_answer(v)
                    elif ftype == "digit":
                        normalized[nk] = clean_answer(v, ftype)
                    else:
                        normalized[nk] = v
                normalized["file_id"]      = row.get("file_id", rf.stem)
                normalized["output_path"]  = row.get("output_path", "")
                all_rows.append(normalized)

    scored = [grade_row(r, answers, scoring, sections) for r in all_rows]

    if not scored:
        print("[grade.py] Không có dữ liệu để chấm.", file=sys.stderr)
        sys.exit(1)

    out_path = Path(args.out)
    fieldnames = list(scored[0].keys())
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(scored)

    # Cũng xuất Excel nếu openpyxl có sẵn
    try:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Kết quả chấm"

        header_fill = PatternFill("solid", fgColor="1F4E79")
        header_font = Font(bold=True, color="FFFFFF", size=11)

        ws.append(fieldnames)
        for cell in ws[1]:
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center")

        for row in scored:
            ws.append([row.get(f, "") for f in fieldnames])

        xlsx_path = out_path.with_suffix(".xlsx")
        wb.save(xlsx_path)
        print(f"[grade.py] Đã lưu: {out_path} + {xlsx_path}")
    except ImportError:
        print(f"[grade.py] Đã lưu: {out_path} (openpyxl không có, bỏ qua xlsx)")


if __name__ == "__main__":
    main()
