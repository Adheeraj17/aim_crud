"""Flask + MySQL backend for AIM COMPUTERS Student CRUD & Messaging Portal."""

from __future__ import annotations

import os
import tempfile
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Iterator
from urllib.parse import parse_qs, unquote, urlparse

import MySQLdb
import MySQLdb.cursors
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

app = Flask(__name__, static_folder=str(BASE_DIR), static_url_path="")
CORS(app)


def get_db_settings() -> dict[str, Any]:
    """Read MySQL connection configuration from .env or environment variables."""
    if not os.getenv("PORT"):
        load_dotenv(BASE_DIR / ".env", override=True)

    ssl_ca = os.getenv("MYSQL_SSL_CA", "").strip()
    ssl_ca_pem = os.getenv("MYSQL_SSL_CA_PEM", "").strip()
    if not ssl_ca and ssl_ca_pem:
        pem_path = Path(tempfile.gettempdir()) / "aim_crud_mysql_ca.pem"
        normalized_pem = ssl_ca_pem.replace("\\n", "\n")
        if not pem_path.exists() or pem_path.read_text(encoding="utf-8") != normalized_pem:
            pem_path.write_text(normalized_pem, encoding="utf-8")
        ssl_ca = str(pem_path)
    mysql_url = os.getenv("MYSQL_URL") or os.getenv("MYSQL_PUBLIC_URL") or ""
    if mysql_url:
        parsed = urlparse(mysql_url)
        query = {k.lower(): [v.lower() for v in vals] for k, vals in parse_qs(parsed.query).items()}
        ssl_mode = (query.get("ssl-mode") or query.get("sslmode") or [""])[0]
        host = parsed.hostname or "127.0.0.1"
        ssl_required = (
            ssl_mode in ("required", "verify_ca", "verify_identity")
            or os.getenv("MYSQL_SSL_REQUIRED", "").lower() == "true"
            or "aivencloud.com" in host
        )
        url_db = (parsed.path or "/aim_computers_db").lstrip("/") or "aim_computers_db"
        database = (
            os.getenv("MYSQL_DATABASE")
            or os.getenv("MYSQLDATABASE")
            or url_db
        )
        return {
            "host": host,
            "port": parsed.port or 3306,
            "user": unquote(parsed.username or "root"),
            "password": unquote(parsed.password or ""),
            "database": database,
            "ssl": ssl_required,
            "ssl_ca": ssl_ca,
        }

    host = os.getenv("MYSQL_HOST") or os.getenv("MYSQLHOST") or "127.0.0.1"
    ssl_required = (
        os.getenv("MYSQL_SSL_REQUIRED", "").lower() == "true"
        or "aivencloud.com" in host
    )
    return {
        "host": host,
        "port": int(os.getenv("MYSQL_PORT") or os.getenv("MYSQLPORT") or "3306"),
        "user": os.getenv("MYSQL_USER") or os.getenv("MYSQLUSER") or "root",
        "password": os.getenv("MYSQL_PASSWORD") or os.getenv("MYSQLPASSWORD") or "",
        "database": (
            os.getenv("MYSQL_DATABASE")
            or os.getenv("MYSQLDATABASE")
            or "aim_computers_db"
        ),
        "ssl": ssl_required,
        "ssl_ca": ssl_ca,
    }


def _connect(include_database: bool = True) -> Any:
    cfg = get_db_settings()
    params: dict[str, Any] = {
        "host": cfg["host"],
        "port": cfg["port"],
        "user": cfg["user"],
        "passwd": cfg["password"],
        "connect_timeout": 10,
        "charset": "utf8mb4",
    }
    if include_database:
        params["db"] = cfg["database"]
    if cfg.get("ssl"):
        if cfg.get("ssl_ca"):
            params["ssl"] = {"ca": cfg["ssl_ca"]}
        else:
            params["ssl_mode"] = "REQUIRED"
    return MySQLdb.connect(**params)


@contextmanager
def get_cursor(dictionary: bool = True) -> Iterator[Any]:
    """Yield a MySQL cursor and commit/close cleanly."""
    conn = _connect(include_database=True)
    cursor_cls = MySQLdb.cursors.DictCursor if dictionary else MySQLdb.cursors.Cursor
    cursor = conn.cursor(cursor_cls)
    try:
        yield conn, cursor
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cursor.close()
        conn.close()


def ensure_table_initialized() -> tuple[bool, str]:
    """Create aim_computers_db and student_crud_records if needed."""
    cfg = get_db_settings()
    db_name = cfg["database"]
    try:
        try:
            conn = _connect(include_database=True)
            cursor = conn.cursor()
        except MySQLdb.Error as exc:
            err_code = exc.args[0] if exc.args else None
            if err_code != 1049:
                raise
            conn = _connect(include_database=False)
            cursor = conn.cursor()
            cursor.execute(
                f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
                "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )
            cursor.execute(f"USE `{db_name}`")

        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS student_crud_records (
              id VARCHAR(40) NOT NULL PRIMARY KEY,
              name VARCHAR(120) NOT NULL,
              address TEXT NOT NULL,
              phone_number VARCHAR(30) NOT NULL,
              gmail VARCHAR(150) NOT NULL DEFAULT '',
              date_of_birth DATE NOT NULL,
              course VARCHAR(100) NOT NULL,
              fees DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
              paid DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
              due DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
            """
        )
        cursor.execute(
            """
            SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = %s AND TABLE_NAME = 'student_crud_records' AND COLUMN_NAME = 'gmail'
            """,
            (db_name,),
        )
        if cursor.fetchone()[0] == 0:
            cursor.execute(
                "ALTER TABLE student_crud_records "
                "ADD COLUMN gmail VARCHAR(150) NOT NULL DEFAULT '' AFTER phone_number"
            )
        conn.commit()
        cursor.close()
        conn.close()
        return True, f"Connected to MySQL ({db_name}.student_crud_records)"
    except MySQLdb.Error as exc:
        err_code = exc.args[0] if exc.args else ""
        err_msg = exc.args[1] if len(exc.args) > 1 else str(exc)
        return False, f"MySQL error ({err_code}): {err_msg}"


def _serialize_row(row: dict[str, Any]) -> dict[str, Any]:
    dob = row.get("date_of_birth")
    if isinstance(dob, (date, datetime)):
        dob_str = dob.strftime("%Y-%m-%d")
    else:
        dob_str = str(dob or "")

    def _num(val: Any) -> float:
        if isinstance(val, Decimal):
            return float(val)
        return float(val or 0)

    created = row.get("created_at")
    updated = row.get("updated_at")
    return {
        "id": row["id"],
        "name": row["name"],
        "address": row["address"],
        "phone": row["phone_number"],
        "gmail": row.get("gmail") or "",
        "dob": dob_str,
        "course": row["course"],
        "fees": _num(row["fees"]),
        "paid": _num(row["paid"]),
        "due": _num(row["due"]),
        "created_at": created.strftime("%Y-%m-%d %H:%M:%S") if isinstance(created, datetime) else str(created or ""),
        "updated_at": updated.strftime("%Y-%m-%d %H:%M:%S") if isinstance(updated, datetime) else str(updated or ""),
    }


def _validate_payload(payload: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
    student_id = str(payload.get("id") or "").strip()
    name = str(payload.get("name") or "").strip()
    address = str(payload.get("address") or "").strip()
    phone = str(payload.get("phone") or "").strip()
    gmail = str(payload.get("gmail") or "").strip()
    dob = str(payload.get("dob") or "").strip()
    course = str(payload.get("course") or "").strip()

    try:
        fees = float(payload.get("fees"))
        paid = float(payload.get("paid"))
        raw_due = payload.get("due")
        due = max(0.0, fees - paid) if raw_due in (None, "") else float(raw_due)
    except (TypeError, ValueError):
        return None, "Fees, Paid, and Due must be valid numbers."

    if not all([student_id, name, address, phone, gmail, dob, course]):
        return None, "All fields (ID, Name, Address, Phone Number, Gmail, Date of Birth, Course) are required."

    if "@" not in gmail or "." not in gmail.split("@")[-1]:
        return None, "Please enter a valid Gmail address."

    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 10:
        return None, "Please enter a valid 10-digit mobile number."

    if fees < 0 or paid < 0 or due < 0:
        return None, "Fees, Paid, and Due cannot be negative."

    return {
        "id": student_id,
        "name": name,
        "address": address,
        "phone": phone,
        "gmail": gmail,
        "dob": dob,
        "course": course,
        "fees": round(fees, 2),
        "paid": round(paid, 2),
        "due": round(due, 2),
    }, None


@app.route("/")
def index():
    if (BASE_DIR / "index.html").exists():
        return send_from_directory(BASE_DIR, "index.html")
    return send_from_directory(BASE_DIR / "templates", "index.html")


@app.route("/api/health", methods=["GET"])
def health():
    ok, message = ensure_table_initialized()
    cfg = get_db_settings()
    return jsonify(
        {
            "ok": ok,
            "message": message,
            "database": cfg["database"],
            "table": "student_crud_records",
            "host": cfg["host"],
            "port": cfg["port"],
        }
    )


@app.route("/api/students", methods=["GET"])
def list_students():
    ok, msg = ensure_table_initialized()
    if not ok:
        return jsonify({"error": msg}), 503
    query = str(request.args.get("q") or "").strip().lower()
    try:
        with get_cursor() as (_, cursor):
            if query:
                pattern = f"%{query}%"
                cursor.execute(
                    "SELECT id, name, address, phone_number, gmail, date_of_birth, course, fees, paid, due, created_at, updated_at "
                    "FROM student_crud_records "
                    "WHERE LOWER(id) LIKE %s OR LOWER(name) LIKE %s "
                    "ORDER BY created_at DESC",
                    (pattern, pattern),
                )
            else:
                cursor.execute(
                    "SELECT id, name, address, phone_number, gmail, date_of_birth, course, fees, paid, due, created_at, updated_at "
                    "FROM student_crud_records ORDER BY created_at DESC"
                )
            rows = cursor.fetchall()
        return jsonify({"students": [_serialize_row(r) for r in rows]})
    except MySQLdb.Error as exc:
        return jsonify({"error": f"MySQL error: {exc}"}), 500


@app.route("/api/students", methods=["POST"])
def create_student():
    ok, msg = ensure_table_initialized()
    if not ok:
        return jsonify({"error": msg}), 503
    payload = request.get_json(silent=True) or {}
    data, err = _validate_payload(payload)
    if err or not data:
        return jsonify({"error": err}), 400

    try:
        with get_cursor() as (_, cursor):
            cursor.execute("SELECT id FROM student_crud_records WHERE id = %s", (data["id"],))
            if cursor.fetchone():
                return jsonify({"error": f'Student ID "{data["id"]}" already exists.'}), 409

            cursor.execute(
                """
                INSERT INTO student_crud_records
                  (id, name, address, phone_number, gmail, date_of_birth, course, fees, paid, due)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    data["id"],
                    data["name"],
                    data["address"],
                    data["phone"],
                    data["gmail"],
                    data["dob"],
                    data["course"],
                    data["fees"],
                    data["paid"],
                    data["due"],
                ),
            )
            cursor.execute(
                "SELECT id, name, address, phone_number, gmail, date_of_birth, course, fees, paid, due, created_at, updated_at "
                "FROM student_crud_records WHERE id = %s",
                (data["id"],),
            )
            created = cursor.fetchone()
        return jsonify({"student": _serialize_row(created)}), 201
    except MySQLdb.Error as exc:
        return jsonify({"error": f"MySQL error: {exc}"}), 500


@app.route("/api/students/<path:original_id>", methods=["PUT"])
def update_student(original_id: str):
    ok, msg = ensure_table_initialized()
    if not ok:
        return jsonify({"error": msg}), 503
    payload = request.get_json(silent=True) or {}
    data, err = _validate_payload(payload)
    if err or not data:
        return jsonify({"error": err}), 400

    try:
        with get_cursor() as (_, cursor):
            cursor.execute("SELECT id FROM student_crud_records WHERE id = %s", (original_id,))
            if not cursor.fetchone():
                return jsonify({"error": f'Record "{original_id}" not found.'}), 404

            if data["id"].lower() != original_id.lower():
                cursor.execute("SELECT id FROM student_crud_records WHERE id = %s", (data["id"],))
                if cursor.fetchone():
                    return jsonify({"error": f'Student ID "{data["id"]}" already exists.'}), 409

            cursor.execute(
                """
                UPDATE student_crud_records
                SET id = %s,
                    name = %s,
                    address = %s,
                    phone_number = %s,
                    gmail = %s,
                    date_of_birth = %s,
                    course = %s,
                    fees = %s,
                    paid = %s,
                    due = %s
                WHERE id = %s
                """,
                (
                    data["id"],
                    data["name"],
                    data["address"],
                    data["phone"],
                    data["gmail"],
                    data["dob"],
                    data["course"],
                    data["fees"],
                    data["paid"],
                    data["due"],
                    original_id,
                ),
            )
            cursor.execute(
                "SELECT id, name, address, phone_number, gmail, date_of_birth, course, fees, paid, due, created_at, updated_at "
                "FROM student_crud_records WHERE id = %s",
                (data["id"],),
            )
            updated = cursor.fetchone()
        return jsonify({"student": _serialize_row(updated)})
    except MySQLdb.Error as exc:
        return jsonify({"error": f"MySQL error: {exc}"}), 500


@app.route("/api/students/<path:student_id>", methods=["DELETE"])
def delete_student(student_id: str):
    ok, msg = ensure_table_initialized()
    if not ok:
        return jsonify({"error": msg}), 503
    clean_id = student_id.strip()
    try:
        with get_cursor() as (_, cursor):
            cursor.execute(
                "SELECT id FROM student_crud_records WHERE LOWER(id) = LOWER(%s)",
                (clean_id,),
            )
            row = cursor.fetchone()
            if not row:
                return jsonify({"error": f'Student ID "{clean_id}" not found.'}), 404
            matched_id = row["id"]
            cursor.execute("DELETE FROM student_crud_records WHERE id = %s", (matched_id,))
        return jsonify({"deleted": matched_id})
    except MySQLdb.Error as exc:
        return jsonify({"error": f"MySQL error: {exc}"}), 500


@app.route("/api/students", methods=["DELETE"])
def clear_students():
    ok, msg = ensure_table_initialized()
    if not ok:
        return jsonify({"error": msg}), 503
    try:
        with get_cursor() as (_, cursor):
            cursor.execute("DELETE FROM student_crud_records")
        return jsonify({"cleared": True})
    except MySQLdb.Error as exc:
        return jsonify({"error": f"MySQL error: {exc}"}), 500

if __name__ == "__main__":
    ensure_table_initialized()

    host = "0.0.0.0"
    port = int(os.environ.get("PORT", 8092))

    app.run(host=host, port=port, debug=False)
