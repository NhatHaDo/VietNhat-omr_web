#!/usr/bin/env python3
"""
grade.py  —  VJU OMR Auto-Grader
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


def clean_answer(raw: str, field_type: str = "mcq") -> str:
    val = str(raw).strip().upper()
    if not val or val in ("NAN", "NONE", ""):
        return ""
    if field_type == "mcq":
        if len(val) == 1 and val in VALID_MCQ:
            return val
        return ""
    elif field_type == "digit":
        if len(val) == 1 and val in VALID_DIGITS:
            return val
        return ""
    return val


def normalize_key(k: str) -> str:
    """
    Chuẩn hóa tên field để khớp với CSV output của OMRChecker.
    Ví dụ: toan01 -> toan1, cnnn10 -> cnnn10, vl01 -> vl1
    """
    return re.sub(r'(\d+)$', lambda m: str(int(m.group(1))), k.lower())


def load_key(key_path: str) -> dict:
    with open(key_path) as f:
        data = json.load(f)
    assert "answers" in data, "'answers' key missing"
    # Normalize keys: bỏ số 0 đứng đầu để khớp với CSV (toan01 -> toan1)
    normalized = {}
    for k, v in data["answers"].items():
        normalized[normalize_key(k)] = str(v).strip().upper()
    data["answers"] = normalized
    return data


def grade_row(row: dict, answers: dict, scoring: dict) -> dict:
    result = {}
    for section, q_list in SECTION_MAP.items():
        sec_score = 0.0
        correct = 0
        for q in q_list:
            if q not in row:
                continue
            student_ans = clean_answer(str(row.get(q, "")), "mcq")
            correct_ans = answers.get(q, "")
            if not student_ans:
                sec_score += scoring.get("unanswered", 0)
            elif student_ans == correct_ans:
                sec_score += scoring.get("correct", 1)
                correct += 1
            else:
                sec_score += scoring.get("wrong", -0.25)
        result[f"{section}_score"]   = round(sec_score, 2)
        result[f"{section}_correct"] = correct
    result["TOTAL"] = round(sum(
        result[k] for k in result if k.endswith("_score")
    ), 2)
    return result


def export_excel(all_rows: list, out_path: str, answers: dict):
    try:
        import openpyxl
        from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
        from openpyxl.utils import get_column_letter
    except ImportError:
        print("[WARN] Chua cai openpyxl. Chay: pip install openpyxl")
        return

    wb = openpyxl.Workbook()

    hdr_fill     = PatternFill("solid", fgColor="1F4E79")
    ans_fill     = PatternFill("solid", fgColor="2E75B6")
    correct_fill = PatternFill("solid", fgColor="C6EFCE")
    wrong_fill   = PatternFill("solid", fgColor="FFC7CE")
    empty_fill   = PatternFill("solid", fgColor="FFEB9C")
    alt_fill     = PatternFill("solid", fgColor="F2F2F2")
    white_fill   = PatternFill("solid", fgColor="FFFFFF")
    total_fill   = PatternFill("solid", fgColor="FFF2CC")

    bold_white = Font(bold=True, color="FFFFFF")
    bold_black = Font(bold=True)
    center     = Alignment(horizontal="center", vertical="center")
    thin       = Side(style="thin", color="BFBFBF")
    border     = Border(left=thin, right=thin, top=thin, bottom=thin)

    sections = list(SECTION_MAP.keys())

    # ── Sheet 1: Bang diem ───────────────────────────────
    ws1 = wb.active
    ws1.title = "Bang diem"

    headers = ["STT", "Ma file", "SBD", "Ma de", "Ca thi"] + \
              [f"{s} (diem)" for s in sections] + ["TONG"]
    for col, h in enumerate(headers, 1):
        c = ws1.cell(row=1, column=col, value=h)
        c.fill = hdr_fill; c.font = bold_white
        c.alignment = center; c.border = border
    ws1.row_dimensions[1].height = 26

    for i, row in enumerate(all_rows, 2):
        sbd   = "".join(str(row.get(f"sbd{j}", "")) for j in range(1, 5))
        made  = "".join(str(row.get(f"made{j}", "")) for j in range(1, 4))
        cathi = str(row.get("cathi1", ""))
        fill  = white_fill if i % 2 == 0 else alt_fill

        for col, val in enumerate([i-1, row.get("file_id",""), sbd, made, cathi], 1):
            c = ws1.cell(row=i, column=col, value=val)
            c.alignment = center; c.border = border; c.fill = fill

        col = 6
        for s in sections:
            c = ws1.cell(row=i, column=col, value=row.get(f"{s}_score", ""))
            c.alignment = center; c.border = border; c.fill = fill
            col += 1

        c = ws1.cell(row=i, column=col, value=row.get("TOTAL", ""))
        c.font = bold_black; c.alignment = center
        c.border = border; c.fill = total_fill

    for col, w in enumerate([6, 28, 10, 8, 8] + [16]*len(sections) + [12], 1):
        ws1.column_dimensions[get_column_letter(col)].width = w
    ws1.freeze_panes = "A2"

    # ── Sheet 2: Chi tiet cau tra loi ───────────────────
    ws2 = wb.create_sheet("Chi tiet cau tra loi")
    all_q = [q for ql in SECTION_MAP.values() for q in ql]

    headers2 = ["STT", "Ma file", "SBD"] + all_q + ["TONG"]
    for col, h in enumerate(headers2, 1):
        c = ws2.cell(row=1, column=col, value=h)
        c.fill = hdr_fill; c.font = bold_white
        c.alignment = center; c.border = border

    # Hang dap an
    ws2.cell(row=2, column=1, value="DAP AN").fill = ans_fill
    ws2.cell(row=2, column=1).font = bold_white
    ws2.cell(row=2, column=1).alignment = center
    for col, q in enumerate(all_q, 4):
        c = ws2.cell(row=2, column=col, value=answers.get(q, ""))
        c.fill = ans_fill; c.font = bold_white
        c.alignment = center; c.border = border

    for i, row in enumerate(all_rows, 3):
        sbd  = "".join(str(row.get(f"sbd{j}", "")) for j in range(1, 5))
        fill = white_fill if i % 2 == 0 else alt_fill
        ws2.cell(row=i, column=1, value=i-2).alignment = center
        ws2.cell(row=i, column=2, value=row.get("file_id","")).alignment = center
        ws2.cell(row=i, column=3, value=sbd).alignment = center

        for col, q in enumerate(all_q, 4):
            student = clean_answer(str(row.get(q, "")), "mcq")
            correct = answers.get(q, "")
            c = ws2.cell(row=i, column=col, value=student or "-")
            c.alignment = center; c.border = border
            if not student:
                c.fill = empty_fill
            elif student == correct:
                c.fill = correct_fill
            else:
                c.fill = wrong_fill

        c = ws2.cell(row=i, column=len(all_q)+4, value=row.get("TOTAL",""))
        c.font = bold_black; c.alignment = center; c.fill = total_fill

    for col in range(1, len(headers2)+1):
        ws2.column_dimensions[get_column_letter(col)].width = 10 if col <= 3 else 5
    ws2.freeze_panes = "D3"

    # ── Sheet 3: Thong ke ────────────────────────────────
    ws3 = wb.create_sheet("Thong ke")
    totals = [r.get("TOTAL", 0) for r in all_rows
              if isinstance(r.get("TOTAL"), (int, float))]
    ws3.cell(row=1, column=1, value="Thong ke tong hop").font = Font(bold=True, size=14)
    for r, (label, val) in enumerate([
        ("So thi sinh",     len(all_rows)),
        ("Diem cao nhat",   round(max(totals), 2) if totals else "-"),
        ("Diem thap nhat",  round(min(totals), 2) if totals else "-"),
        ("Diem trung binh", round(sum(totals)/len(totals), 2) if totals else "-"),
    ], 3):
        ws3.cell(row=r, column=1, value=label).font = Font(bold=True)
        ws3.cell(row=r, column=2, value=val).alignment = center
    ws3.column_dimensions["A"].width = 22
    ws3.column_dimensions["B"].width = 16

    xlsx_path = out_path.replace(".csv", ".xlsx")
    wb.save(xlsx_path)
    print(f"📊 Excel report  → {xlsx_path}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--results", required=True, nargs="+")
    parser.add_argument("--key",  required=True)
    parser.add_argument("--out",  default="scored_report.csv")
    args = parser.parse_args()

    key_data = load_key(args.key)
    answers  = key_data["answers"]   # đã normalize trong load_key
    scoring  = key_data.get("scoring", {
        "correct": 1.0, "wrong": -0.25, "unanswered": 0.0
    })

    all_rows = []
    for csv_path in args.results:
        p = Path(csv_path)
        if not p.exists():
            print(f"[WARN] Not found: {csv_path}"); continue
        with open(p, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                if "omr_marker" in str(row.get("file_id","")).lower():
                    continue
                all_rows.append({**row, **grade_row(row, answers, scoring)})

    if not all_rows:
        print("[ERROR] No data rows found."); sys.exit(1)

    with open(args.out, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(all_rows[0].keys()),
                                extrasaction="ignore")
        writer.writeheader(); writer.writerows(all_rows)
    print(f"📄 CSV report    → {args.out}  ({len(all_rows)} thi sinh)")

    export_excel(all_rows, args.out, answers)

    totals = [r["TOTAL"] for r in all_rows
              if isinstance(r.get("TOTAL"), (int, float))]
    if totals:
        print(f"\n   Max:  {max(totals):.2f}")
        print(f"   Min:  {min(totals):.2f}")
        print(f"   Avg:  {sum(totals)/len(totals):.2f}")


if __name__ == "__main__":
    main()