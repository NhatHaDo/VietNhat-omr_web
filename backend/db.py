import json
import sqlite3
import uuid
from datetime import datetime
from pathlib import Path


BASE_DIR = Path(__file__).parent
STORAGE_DIR = BASE_DIR / "storage"
DB_PATH = STORAGE_DIR / "omr.db"


def now_iso() -> str:
    return datetime.utcnow().replace(microsecond=0).isoformat() + "Z"


def connect():
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS exams (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                subject_name TEXT,
                subject_code TEXT,
                semester TEXT,
                academic_year TEXT,
                lecturer_name TEXT,
                class_name TEXT,
                faculty TEXT,
                student_count INTEGER,
                exam_date TEXT,
                exam_time TEXT,
                room TEXT,
                shift TEXT,
                student_list_path TEXT,
                notes TEXT,
                created_at TEXT,
                updated_at TEXT
            );

            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY,
                exam_id TEXT,
                created_at TEXT,
                updated_at TEXT,
                status TEXT,
                template_type TEXT,
                total_files INTEGER,
                workdir TEXT
            );

            CREATE TABLE IF NOT EXISTS sheets (
                id TEXT PRIMARY KEY,
                exam_id TEXT,
                job_id TEXT,
                row_index INTEGER,
                file_id TEXT,
                original_image_path TEXT,
                checked_image_path TEXT,
                auto_result_json TEXT,
                corrected_result_json TEXT,
                summary_json TEXT,
                status TEXT,
                created_at TEXT,
                updated_at TEXT
            );

            CREATE TABLE IF NOT EXISTS manual_corrections (
                id TEXT PRIMARY KEY,
                sheet_id TEXT,
                corrections_json TEXT,
                created_at TEXT,
                updated_at TEXT
            );

            CREATE TABLE IF NOT EXISTS uploaded_files (
                id TEXT PRIMARY KEY,
                exam_id TEXT,
                job_id TEXT,
                file_name TEXT,
                file_size INTEGER,
                sha256 TEXT,
                created_at TEXT
            );

            CREATE TABLE IF NOT EXISTS exam_notes (
                id TEXT PRIMARY KEY,
                exam_id TEXT,
                note TEXT,
                created_at TEXT,
                updated_at TEXT
            );
            """
        )
        existing_columns = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(exams)").fetchall()
        }
        migrations = {
            "user_id": "ALTER TABLE exams ADD COLUMN user_id TEXT",
            "lecturer_title": "ALTER TABLE exams ADD COLUMN lecturer_title TEXT",
            "training_program": "ALTER TABLE exams ADD COLUMN training_program TEXT",
        }
        for column, statement in migrations.items():
            if column not in existing_columns:
                conn.execute(statement)
        for table in ("jobs", "sheets", "manual_corrections", "uploaded_files"):
            existing = {
                row["name"]
                for row in conn.execute(f"PRAGMA table_info({table})").fetchall()
            }
            if "user_id" not in existing:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN user_id TEXT")


def row_to_dict(row):
    return dict(row) if row else None


def json_dumps(data) -> str:
    return json.dumps(data or {}, ensure_ascii=False)


def json_loads(text, default=None):
    if not text:
        return {} if default is None else default
    try:
        return json.loads(text)
    except Exception:
        return {} if default is None else default


def list_exams(user_id: str | None = None):
    if not user_id:
        return []
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT e.*,
                   COALESCE(COUNT(s.id), 0) AS graded_count
            FROM exams e
            LEFT JOIN sheets s ON s.exam_id = e.id AND s.user_id = e.user_id
            WHERE e.user_id = ?
            GROUP BY e.id
            ORDER BY e.created_at DESC
            """,
            (user_id,),
        ).fetchall()
    return [row_to_dict(row) for row in rows]


def get_exam(exam_id: str, user_id: str | None = None):
    with connect() as conn:
        if user_id:
            row = conn.execute("SELECT * FROM exams WHERE id = ? AND user_id = ?", (exam_id, user_id)).fetchone()
        else:
            row = conn.execute("SELECT * FROM exams WHERE id = ?", (exam_id,)).fetchone()
    return row_to_dict(row)


def save_exam(payload: dict, exam_id: str | None = None, user_id: str | None = None):
    exam_id = exam_id or uuid.uuid4().hex
    existing = get_exam(exam_id, user_id)
    ts = now_iso()
    student_count_raw = payload.get("student_count")
    student_count = None
    if student_count_raw not in (None, ""):
        try:
            student_count = int(student_count_raw)
        except (TypeError, ValueError):
            raise ValueError("Sĩ số lớp phải là số nguyên lớn hơn 0")
        if student_count < 1:
            raise ValueError("Sĩ số lớp phải là số nguyên lớn hơn 0")
    fields = {
        "name": str(payload.get("name") or payload.get("ten_ky_thi") or "").strip(),
        "subject_name": str(payload.get("subject_name") or "").strip(),
        "subject_code": str(payload.get("subject_code") or "").strip(),
        "semester": str(payload.get("semester") or "").strip(),
        "academic_year": str(payload.get("academic_year") or "").strip(),
        "lecturer_title": str(payload.get("lecturer_title") or "").strip(),
        "lecturer_name": str(payload.get("lecturer_name") or "").strip(),
        "class_name": str(payload.get("class_name") or "").strip(),
        "faculty": str(payload.get("faculty") or "").strip(),
        "training_program": str(payload.get("training_program") or "").strip(),
        "student_count": student_count,
        "exam_date": str(payload.get("exam_date") or "").strip(),
        "exam_time": str(payload.get("exam_time") or "").strip(),
        "room": str(payload.get("room") or "").strip(),
        "shift": str(payload.get("shift") or "").strip(),
        "student_list_path": str(payload.get("student_list_path") or "").strip(),
        "notes": str(payload.get("notes") or "").strip(),
        "updated_at": ts,
    }
    if user_id:
        fields["user_id"] = user_id
    if not fields["name"]:
        raise ValueError("Vui lòng nhập tên kỳ thi")
    with connect() as conn:
        if existing:
            assignments = ", ".join(f"{key}=?" for key in fields)
            conn.execute(
                f"UPDATE exams SET {assignments} WHERE id=?",
                [*fields.values(), exam_id],
            )
        else:
            fields["id"] = exam_id
            fields["created_at"] = ts
            columns = ", ".join(fields.keys())
            placeholders = ", ".join("?" for _ in fields)
            conn.execute(
                f"INSERT INTO exams ({columns}) VALUES ({placeholders})",
                list(fields.values()),
            )
    return get_exam(exam_id, user_id)


def delete_exam(exam_id: str, user_id: str | None = None):
    with connect() as conn:
        if user_id:
            conn.execute("DELETE FROM manual_corrections WHERE user_id=? AND sheet_id IN (SELECT id FROM sheets WHERE exam_id=? AND user_id=?)", (user_id, exam_id, user_id))
            conn.execute("DELETE FROM sheets WHERE exam_id=? AND user_id=?", (exam_id, user_id))
            conn.execute("DELETE FROM jobs WHERE exam_id=? AND user_id=?", (exam_id, user_id))
            conn.execute("DELETE FROM uploaded_files WHERE exam_id=? AND user_id=?", (exam_id, user_id))
            conn.execute("DELETE FROM exam_notes WHERE exam_id=?", (exam_id,))
            conn.execute("DELETE FROM exams WHERE id=? AND user_id=?", (exam_id, user_id))
        else:
            conn.execute("DELETE FROM manual_corrections WHERE sheet_id IN (SELECT id FROM sheets WHERE exam_id=?)", (exam_id,))
            conn.execute("DELETE FROM sheets WHERE exam_id=?", (exam_id,))
            conn.execute("DELETE FROM jobs WHERE exam_id=?", (exam_id,))
            conn.execute("DELETE FROM uploaded_files WHERE exam_id=?", (exam_id,))
            conn.execute("DELETE FROM exam_notes WHERE exam_id=?", (exam_id,))
            conn.execute("DELETE FROM exams WHERE id=?", (exam_id,))


def create_job(job_id: str, exam_id: str, *, status: str, template_type: str, total_files: int, workdir: str, user_id: str | None = None):
    ts = now_iso()
    with connect() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO jobs (id, exam_id, user_id, created_at, updated_at, status, template_type, total_files, workdir)
            VALUES (?, ?, ?, COALESCE((SELECT created_at FROM jobs WHERE id=?), ?), ?, ?, ?, ?, ?)
            """,
            (job_id, exam_id, user_id, job_id, ts, ts, status, template_type, total_files, workdir),
        )


def store_uploaded_file(exam_id: str, job_id: str, file_name: str, file_size: int, sha256: str, user_id: str | None = None):
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO uploaded_files (id, exam_id, user_id, job_id, file_name, file_size, sha256, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (uuid.uuid4().hex, exam_id, user_id, job_id, file_name, int(file_size or 0), sha256, now_iso()),
        )


def find_uploaded_by_hash(exam_id: str, sha256: str, user_id: str | None = None):
    with connect() as conn:
        if user_id:
            rows = conn.execute(
                "SELECT * FROM uploaded_files WHERE exam_id=? AND user_id=? AND sha256=? ORDER BY created_at DESC",
                (exam_id, user_id, sha256),
            ).fetchall()
        else:
            rows = []
    return [row_to_dict(row) for row in rows]


def remove_uploaded_hash_for_exam(exam_id: str, sha256: str, user_id: str | None = None):
    with connect() as conn:
        if user_id:
            rows = conn.execute(
                "SELECT * FROM uploaded_files WHERE exam_id=? AND user_id=? AND sha256=?",
                (exam_id, user_id, sha256),
            ).fetchall()
        else:
            rows = []
        file_names = [row["file_name"] for row in rows]
        job_ids = [row["job_id"] for row in rows]
        for file_name in file_names:
            conn.execute(
                "DELETE FROM manual_corrections WHERE user_id=? AND sheet_id IN (SELECT id FROM sheets WHERE exam_id=? AND user_id=? AND file_id=?)",
                (user_id, exam_id, user_id, file_name),
            )
            if user_id:
                conn.execute("DELETE FROM sheets WHERE exam_id=? AND user_id=? AND file_id=?", (exam_id, user_id, file_name))
        if user_id:
            conn.execute("DELETE FROM uploaded_files WHERE exam_id=? AND user_id=? AND sha256=?", (exam_id, user_id, sha256))
    return {"file_names": file_names, "job_ids": job_ids}


def store_sheet(*, exam_id: str, job_id: str, row_index: int, row: dict, user_id: str | None = None):
    ts = now_iso()
    file_id = str(row.get("file_id") or "")
    sheet_id = f"{job_id}:{row_index}:{file_id}"
    checked_path = str(row.get("output_path") or "")
    original_path = str(row.get("input_path") or "")
    summary = {
        "score": row.get("TOTAL") or row.get("score") or "",
        "status": "graded",
    }
    with connect() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO sheets (
                id, exam_id, job_id, row_index, file_id, original_image_path, checked_image_path,
                auto_result_json, corrected_result_json, summary_json, status, user_id, created_at, updated_at
            )
            VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT corrected_result_json FROM sheets WHERE id=?), ''),
                ?, ?, ?, COALESCE((SELECT created_at FROM sheets WHERE id=?), ?), ?
            )
            """,
            (
                sheet_id,
                exam_id,
                job_id,
                row_index,
                file_id,
                original_path,
                checked_path,
                json_dumps(row),
                sheet_id,
                json_dumps(summary),
                "graded",
                user_id,
                sheet_id,
                ts,
                ts,
            ),
        )
    return sheet_id


def update_sheet_correction(job_id: str, row_index: int, corrected_row: dict, corrections: dict, user_id: str | None = None):
    with connect() as conn:
        if user_id:
            sheet = conn.execute(
                "SELECT * FROM sheets WHERE job_id=? AND row_index=? AND user_id=?",
                (job_id, row_index, user_id),
            ).fetchone()
        else:
            sheet = conn.execute(
                "SELECT * FROM sheets WHERE job_id=? AND row_index=?",
                (job_id, row_index),
            ).fetchone()
        if not sheet:
            return None
        sheet_id = sheet["id"]
        ts = now_iso()
        conn.execute(
            "UPDATE sheets SET corrected_result_json=?, summary_json=?, updated_at=? WHERE id=?",
            (
                json_dumps(corrected_row),
                json_dumps({"score": corrected_row.get("TOTAL") or corrected_row.get("score") or "", "status": "corrected"}),
                ts,
                sheet_id,
            ),
        )
        existing = conn.execute("SELECT id FROM manual_corrections WHERE sheet_id=? AND (? IS NULL OR user_id=?)", (sheet_id, user_id, user_id)).fetchone()
        if existing:
            conn.execute(
                "UPDATE manual_corrections SET corrections_json=?, updated_at=? WHERE sheet_id=? AND (? IS NULL OR user_id=?)",
                (json_dumps(corrections), ts, sheet_id, user_id, user_id),
            )
        else:
            conn.execute(
                "INSERT INTO manual_corrections (id, sheet_id, user_id, corrections_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (uuid.uuid4().hex, sheet_id, user_id, json_dumps(corrections), ts, ts),
            )
        return sheet_id


def reset_sheet_correction(job_id: str, row_index: int, user_id: str | None = None):
    with connect() as conn:
        if user_id:
            sheet = conn.execute(
                "SELECT * FROM sheets WHERE job_id=? AND row_index=? AND user_id=?",
                (job_id, row_index, user_id),
            ).fetchone()
        else:
            sheet = conn.execute(
                "SELECT * FROM sheets WHERE job_id=? AND row_index=?",
                (job_id, row_index),
            ).fetchone()
        if not sheet:
            return None
        ts = now_iso()
        conn.execute(
            "UPDATE sheets SET corrected_result_json='', updated_at=? WHERE id=?",
            (ts, sheet["id"]),
        )
        conn.execute("DELETE FROM manual_corrections WHERE sheet_id=? AND (? IS NULL OR user_id=?)", (sheet["id"], user_id, user_id))
        return sheet["id"]


def delete_sheet(sheet_id: str, user_id: str | None = None):
    with connect() as conn:
        if user_id:
            sheet = conn.execute("SELECT * FROM sheets WHERE id=? AND user_id=?", (sheet_id, user_id)).fetchone()
        else:
            sheet = conn.execute("SELECT * FROM sheets WHERE id=?", (sheet_id,)).fetchone()
        if not sheet:
            return None
        item = row_to_dict(sheet)
        conn.execute("DELETE FROM manual_corrections WHERE sheet_id=? AND (? IS NULL OR user_id=?)", (sheet_id, user_id, user_id))
        conn.execute(
            "DELETE FROM uploaded_files WHERE exam_id=? AND job_id=? AND file_name=? AND (? IS NULL OR user_id=?)",
            (item.get("exam_id"), item.get("job_id"), item.get("file_id"), user_id, user_id),
        )
        conn.execute("DELETE FROM sheets WHERE id=?", (sheet_id,))
        return item


def list_jobs(exam_id: str | None = None, user_id: str | None = None):
    if not user_id:
        return []
    params = []
    where_parts = ["j.user_id=?"]
    params.append(user_id)
    if exam_id:
        where_parts.append("j.exam_id=?")
        params.append(exam_id)
    where = "WHERE " + " AND ".join(where_parts)
    with connect() as conn:
        rows = conn.execute(
            f"""
            SELECT j.*, e.name AS exam_name
            FROM jobs j
            LEFT JOIN exams e ON e.id=j.exam_id
            {where}
            ORDER BY j.created_at DESC
            """,
            params,
        ).fetchall()
    return [row_to_dict(row) for row in rows]


def list_sheets(exam_id: str | None = None, user_id: str | None = None):
    if not user_id:
        return []
    params = []
    where_parts = ["s.user_id=?"]
    params.append(user_id)
    if exam_id:
        where_parts.append("s.exam_id=?")
        params.append(exam_id)
    where = "WHERE " + " AND ".join(where_parts)
    with connect() as conn:
        rows = conn.execute(
            f"""
            SELECT s.*, e.name AS exam_name, j.template_type AS template_type
            FROM sheets s
            LEFT JOIN exams e ON e.id=s.exam_id
            LEFT JOIN jobs j ON j.id=s.job_id
            {where}
            ORDER BY s.created_at DESC, s.row_index ASC
            """,
            params,
        ).fetchall()
    out = []
    for row in rows:
        item = row_to_dict(row)
        item["auto_result"] = json_loads(item.pop("auto_result_json", ""))
        item["corrected_result"] = json_loads(item.pop("corrected_result_json", ""))
        item["summary"] = json_loads(item.pop("summary_json", ""))
        out.append(item)
    return out


def get_sheet(sheet_id: str, user_id: str | None = None):
    with connect() as conn:
        if user_id:
            row = conn.execute("SELECT * FROM sheets WHERE id=? AND user_id=?", (sheet_id, user_id)).fetchone()
        else:
            row = conn.execute("SELECT * FROM sheets WHERE id=?", (sheet_id,)).fetchone()
    item = row_to_dict(row)
    if not item:
        return None
    item["auto_result"] = json_loads(item.pop("auto_result_json", ""))
    item["corrected_result"] = json_loads(item.pop("corrected_result_json", ""))
    item["summary"] = json_loads(item.pop("summary_json", ""))
    return item


def exam_summary(exam_id: str, user_id: str | None = None):
    sheets = list_sheets(exam_id, user_id)
    scores = []
    review_count = 0
    for sheet in sheets:
        row = sheet.get("corrected_result") or sheet.get("auto_result") or {}
        try:
            scores.append(float(row.get("TOTAL") or 0))
        except Exception:
            pass
        values = [str(v or "").strip().upper() for k, v in row.items() if k and any(ch.isdigit() for ch in str(k))]
        if any(len(v) > 1 for v in values):
            review_count += 1
    return {
        "exam_id": exam_id,
        "sheet_count": len(sheets),
        "needs_review_count": review_count,
        "average_score": round(sum(scores) / len(scores), 2) if scores else 0,
    }
