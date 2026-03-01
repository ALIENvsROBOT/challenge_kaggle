"""
MedGemma Persistence Layer
--------------------------
Handles all interactions with the PostgreSQL database and file system persistence.
Decouples data storage responsibilities from the API layer.
"""
import os
import logging
from contextlib import contextmanager
import psycopg2
from psycopg2.pool import ThreadedConnectionPool
from psycopg2.extras import Json
from typing import Dict, Any, Optional, List, Iterator

# Configuration
DB_HOST = os.getenv("POSTGRES_HOST", "db")
DB_NAME = os.getenv("POSTGRES_DB", "medgemma_local")
DB_USER = os.getenv("POSTGRES_USER", "medgemma_user")
DB_PASS = os.getenv("POSTGRES_PASSWORD", "dev_secret")
DB_POOL_MIN_CONN = int(os.getenv("POSTGRES_POOL_MIN_CONN", "1"))
DB_POOL_MAX_CONN = int(os.getenv("POSTGRES_POOL_MAX_CONN", "12"))

logger = logging.getLogger(__name__)
BACKEND_URL = os.getenv("BACKEND_URL", "http://localhost:8000")
_db_pool: Optional[ThreadedConnectionPool] = None


def build_image_url(file_path: Optional[str]) -> Optional[str]:
    if not file_path:
        return None
    filename = os.path.basename(file_path)
    return f"{BACKEND_URL}/static/{filename}"


def submission_row_to_dict(row: tuple) -> Dict[str, Any]:
    return {
        "id": str(row[0]),
        "patient_id": row[1],
        "filename": row[2],
        "created_at": row[3].isoformat() if row[3] else None,
        "updated_at": row[4].isoformat() if row[4] else None,
        "status": row[5],
        "processing_stage": row[6],
        "status_message": row[7],
        "progress_percent": row[8],
        "error_message": row[9],
        "session_file_count": row[10] or 1,
        "processing_completed_at": row[11].isoformat() if row[11] else None,
        "processing_duration_seconds": row[12],
        "status_history": row[13] or [],
        "fhir_bundle": row[14],
        "image_url": build_image_url(row[15]),
        "doctor_notes": row[16],
        "ai_summary": row[17],
        "raw_extraction": row[18],
    }

def get_db_pool() -> ThreadedConnectionPool:
    """Creates a shared thread-safe PostgreSQL connection pool on first use."""
    global _db_pool
    if _db_pool is not None:
        return _db_pool

    try:
        _db_pool = ThreadedConnectionPool(
            minconn=DB_POOL_MIN_CONN,
            maxconn=DB_POOL_MAX_CONN,
            host=DB_HOST,
            database=DB_NAME,
            user=DB_USER,
            password=DB_PASS,
        )
        return _db_pool
    except Exception as e:
        logger.error(f"Failed to initialize DB pool: {e}")
        raise e


@contextmanager
def get_db_connection() -> Iterator[psycopg2.extensions.connection]:
    """
    Borrows a connection from the shared pool and always returns it.
    Rolls back uncommitted work on errors so pooled connections stay clean.
    """
    pool = get_db_pool()
    conn = None
    try:
        conn = pool.getconn()
        yield conn
    except Exception:
        if conn is not None:
            conn.rollback()
        raise
    finally:
        if conn is not None:
            pool.putconn(conn)


def close_db_pool() -> None:
    """Closes all pooled database connections during app shutdown."""
    global _db_pool
    if _db_pool is not None:
        _db_pool.closeall()
        _db_pool = None

def init_db():
    """Ensures the submissions and api_keys tables exist on startup."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            
            # 1. Create Tables (Idempotent)
            cur.execute("""
                CREATE TABLE IF NOT EXISTS submissions (
                    id UUID PRIMARY KEY,
                    patient_id VARCHAR(50) NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    original_filename VARCHAR(255),
                    file_path VARCHAR(255),
                    fhir_bundle JSONB,
                    status VARCHAR(50),
                    processing_stage VARCHAR(100),
                    status_message TEXT,
                    progress_percent INTEGER DEFAULT 0,
                    error_message TEXT,
                    session_file_count INTEGER DEFAULT 1,
                    processing_completed_at TIMESTAMP,
                    processing_duration_seconds INTEGER,
                    status_history JSONB DEFAULT '[]'::jsonb,
                    raw_extraction TEXT,
                    doctor_notes TEXT,
                    ai_summary TEXT
                );
            """)

            cur.execute("""
                CREATE TABLE IF NOT EXISTS api_keys (
                    key VARCHAR(100) PRIMARY KEY,
                    name VARCHAR(100),
                    role VARCHAR(50) DEFAULT 'user',
                    is_active BOOLEAN DEFAULT TRUE,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    last_used_at TIMESTAMP
                );
            """)
            
            conn.commit()

            migration_statements = [
                ("doctor_notes", "ALTER TABLE submissions ADD COLUMN IF NOT EXISTS doctor_notes TEXT;"),
                ("ai_summary", "ALTER TABLE submissions ADD COLUMN IF NOT EXISTS ai_summary TEXT;"),
                ("raw_extraction", "ALTER TABLE submissions ADD COLUMN IF NOT EXISTS raw_extraction TEXT;"),
            ]
            for migration_name, statement in migration_statements:
                try:
                    cur.execute(statement)
                    conn.commit()
                except Exception as e:
                    conn.rollback()
                    logger.warning(f"Migration ({migration_name}) skipped or failed: {e}")

            migration_columns = [
                ("updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP"),
                ("processing_stage", "VARCHAR(100)"),
                ("status_message", "TEXT"),
                ("progress_percent", "INTEGER DEFAULT 0"),
                ("error_message", "TEXT"),
                ("session_file_count", "INTEGER DEFAULT 1"),
                ("processing_completed_at", "TIMESTAMP"),
                ("processing_duration_seconds", "INTEGER"),
                ("status_history", "JSONB DEFAULT '[]'::jsonb"),
            ]
            for column_name, column_type in migration_columns:
                try:
                    cur.execute(
                        f"ALTER TABLE submissions ADD COLUMN IF NOT EXISTS {column_name} {column_type};"
                    )
                    conn.commit()
                except Exception as e:
                    conn.rollback()
                    logger.warning(f"Migration ({column_name}) skipped or failed: {e}")

            try:
                cur.execute(
                    """
                    UPDATE submissions
                    SET
                        updated_at = COALESCE(updated_at, created_at, CURRENT_TIMESTAMP),
                        progress_percent = COALESCE(progress_percent, CASE
                            WHEN status = 'completed' THEN 100
                            WHEN status = 'failed' THEN 100
                            ELSE 0
                        END),
                        session_file_count = COALESCE(session_file_count, 1),
                        processing_duration_seconds = COALESCE(processing_duration_seconds, CASE
                            WHEN status = 'completed' THEN GREATEST(1, EXTRACT(EPOCH FROM (COALESCE(updated_at, CURRENT_TIMESTAMP) - COALESCE(created_at, CURRENT_TIMESTAMP)))::INTEGER)
                            ELSE processing_duration_seconds
                        END),
                        processing_completed_at = COALESCE(processing_completed_at, CASE
                            WHEN status = 'completed' THEN COALESCE(updated_at, CURRENT_TIMESTAMP)
                            ELSE processing_completed_at
                        END),
                        status_history = COALESCE(status_history, '[]'::jsonb),
                        processing_stage = COALESCE(processing_stage, CASE
                            WHEN status = 'completed' THEN 'completed'
                            WHEN status = 'failed' THEN 'failed'
                            ELSE 'completed'
                        END),
                        status_message = COALESCE(status_message, CASE
                            WHEN status = 'completed' THEN 'Session completed and ready for review.'
                            WHEN status = 'failed' THEN 'Session failed. Review the error and retry.'
                            ELSE 'Session completed and ready for review.'
                        END)
                    """
                )
                conn.commit()
            except Exception as e:
                conn.rollback()
                logger.warning(f"Migration (submission status backfill) skipped or failed: {e}")

            cur.close()
            logger.info(
                "Database initialized with pooled connections (%s-%s).",
                DB_POOL_MIN_CONN,
                DB_POOL_MAX_CONN,
            )
    except Exception as e:
        logger.error(f"Database Initialization Failed: {e}")

def create_api_key(key: str, name: str, role: str = "user") -> bool:
    """Stores a new API key in the database."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO api_keys (key, name, role) VALUES (%s, %s, %s) ON CONFLICT (key) DO NOTHING",
                (key, name, role)
            )
            conn.commit()
            cur.close()
        return True
    except Exception as e:
        logger.error(f"Failed to create API key: {e}")
        return False

def validate_api_key(token: str) -> bool:
    """
    Checks if an API key exists and is active.
    Updates last_used_at if valid.
    """
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT is_active FROM api_keys WHERE key = %s", (token,))
            row = cur.fetchone()
            
            if row and row[0]:
                cur.execute("UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE key = %s", (token,))
                conn.commit()
                valid = True
            else:
                valid = False
                
            cur.close()
        return valid
    except Exception as e:
        logger.error(f"API Key Validation Failed: {e}")
        return False

def save_submission(
    submission_id: str, 
    patient_id: str, 
    filename: str, 
    file_path: str, 
    fhir_bundle: Dict[str, Any],
    raw_extraction: str = None,
    session_file_count: int = 1,
    processing_completed_at: Optional[Any] = None,
    processing_duration_seconds: Optional[int] = None,
) -> bool:
    """
    Persists a processed submission to the database.
    Returns True if successful, False otherwise.
    """
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO submissions (
                    id, patient_id, original_filename, file_path, fhir_bundle, status,
                    processing_stage, status_message, progress_percent, raw_extraction,
                    error_message, session_file_count, processing_completed_at,
                    processing_duration_seconds, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP)
                ON CONFLICT (id) DO UPDATE SET
                    patient_id = EXCLUDED.patient_id,
                    original_filename = EXCLUDED.original_filename,
                    file_path = EXCLUDED.file_path,
                    fhir_bundle = EXCLUDED.fhir_bundle,
                    status = EXCLUDED.status,
                    processing_stage = EXCLUDED.processing_stage,
                    status_message = EXCLUDED.status_message,
                    progress_percent = EXCLUDED.progress_percent,
                    raw_extraction = EXCLUDED.raw_extraction,
                    error_message = EXCLUDED.error_message,
                    session_file_count = EXCLUDED.session_file_count,
                    processing_completed_at = EXCLUDED.processing_completed_at,
                    processing_duration_seconds = EXCLUDED.processing_duration_seconds,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (
                    submission_id,
                    patient_id,
                    filename,
                    file_path,
                    Json(fhir_bundle),
                    "completed",
                    "completed",
                    "Session completed and ready for review.",
                    100,
                    raw_extraction,
                    None,
                    session_file_count,
                    processing_completed_at,
                    processing_duration_seconds,
                )
            )
            conn.commit()
            cur.close()
        logger.info(f"Persisted submission {submission_id} to DB.")
        return True
    except Exception as e:
        logger.error(f"Database Write Failed: {e}")
        return False


def create_submission(
    submission_id: str,
    patient_id: str,
    filename: str,
    file_path: str,
    *,
    status: str,
    processing_stage: str,
    status_message: str,
    progress_percent: int,
    session_file_count: int,
    error_message: Optional[str] = None,
    status_history: Optional[List[Dict[str, Any]]] = None,
) -> bool:
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO submissions (
                    id, patient_id, original_filename, file_path, status,
                    processing_stage, status_message, progress_percent,
                    session_file_count, error_message, status_history, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP)
                ON CONFLICT (id) DO UPDATE SET
                    patient_id = EXCLUDED.patient_id,
                    original_filename = EXCLUDED.original_filename,
                    file_path = EXCLUDED.file_path,
                    status = EXCLUDED.status,
                    processing_stage = EXCLUDED.processing_stage,
                    status_message = EXCLUDED.status_message,
                    progress_percent = EXCLUDED.progress_percent,
                    session_file_count = EXCLUDED.session_file_count,
                    error_message = EXCLUDED.error_message,
                    status_history = EXCLUDED.status_history,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (
                    submission_id,
                    patient_id,
                    filename,
                    file_path,
                    status,
                    processing_stage,
                    status_message,
                    progress_percent,
                    session_file_count,
                    error_message,
                    Json(status_history or []),
                ),
            )
            conn.commit()
            cur.close()
        return True
    except Exception as e:
        logger.error(f"Failed to create submission {submission_id}: {e}")
        return False


def update_submission_status(
    submission_id: str,
    *,
    status: Optional[str] = None,
    processing_stage: Optional[str] = None,
    status_message: Optional[str] = None,
    progress_percent: Optional[int] = None,
    error_message: Optional[str] = None,
    raw_extraction: Optional[str] = None,
    filename: Optional[str] = None,
    file_path: Optional[str] = None,
    fhir_bundle: Optional[Dict[str, Any]] = None,
    status_event: Optional[Dict[str, Any]] = None,
    processing_completed_at: Optional[Any] = None,
    processing_duration_seconds: Optional[int] = None,
) -> bool:
    updates = []
    values = []

    field_map = [
        ("status", status),
        ("processing_stage", processing_stage),
        ("status_message", status_message),
        ("progress_percent", progress_percent),
        ("error_message", error_message),
        ("raw_extraction", raw_extraction),
        ("original_filename", filename),
        ("file_path", file_path),
        ("processing_completed_at", processing_completed_at),
        ("processing_duration_seconds", processing_duration_seconds),
    ]

    for column, value in field_map:
        if value is not None:
            updates.append(f"{column} = %s")
            values.append(value)

    if fhir_bundle is not None:
        updates.append("fhir_bundle = %s")
        values.append(Json(fhir_bundle))

    if status_event is not None:
        updates.append("status_history = COALESCE(status_history, '[]'::jsonb) || (%s)::jsonb")
        values.append(Json([status_event]))

    if not updates:
        return True

    updates.append("updated_at = CURRENT_TIMESTAMP")
    values.append(submission_id)

    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"UPDATE submissions SET {', '.join(updates)} WHERE id = %s",
                values,
            )
            conn.commit()
            cur.close()
        return True
    except Exception as e:
        logger.error(f"Failed to update submission status for {submission_id}: {e}")
        return False

def get_submissions(limit: int = 20) -> list:
    """Retrieves the most recent submissions."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT
                    id, patient_id, original_filename, created_at, updated_at, status,
                    processing_stage, status_message, progress_percent, error_message,
                    session_file_count, processing_completed_at, processing_duration_seconds,
                    status_history, fhir_bundle, file_path, doctor_notes, ai_summary, raw_extraction
                FROM submissions
                ORDER BY updated_at DESC, created_at DESC
                LIMIT %s
                """,
                (limit,)
            )
            rows = cur.fetchall()
            submissions = [submission_row_to_dict(row) for row in rows]
            cur.close()
        return submissions
    except Exception as e:
        logger.error(f"Failed to fetch submissions: {e}")
        return []

def get_submission(submission_id: str) -> Dict[str, Any]:
    """Retrieves a single submission by ID."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT
                    id, patient_id, original_filename, created_at, updated_at, status,
                    processing_stage, status_message, progress_percent, error_message,
                    session_file_count, processing_completed_at, processing_duration_seconds,
                    status_history, fhir_bundle, file_path, doctor_notes, ai_summary, raw_extraction
                FROM submissions
                WHERE id = %s
                """,
                (submission_id,)
            )
            row = cur.fetchone()
            cur.close()
        if row:
            submission = submission_row_to_dict(row)
            submission["file_path"] = row[15]
            return submission
        return None
    except Exception as e:
        logger.error(f"Failed to fetch submission {submission_id}: {e}")
        return None

def update_submission(submission_id: str, fhir_bundle: Dict[str, Any]) -> bool:
    """Updates the FHIR bundle for an existing submission."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                UPDATE submissions
                SET
                    fhir_bundle = %s,
                    status = %s,
                    processing_stage = %s,
                    status_message = %s,
                    progress_percent = %s,
                    error_message = NULL,
                    processing_completed_at = CURRENT_TIMESTAMP,
                    processing_duration_seconds = GREATEST(
                        1,
                        EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - COALESCE(created_at, CURRENT_TIMESTAMP)))::INTEGER
                    ),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s
                """,
                (
                    Json(fhir_bundle),
                    "completed",
                    "completed",
                    "Session completed and ready for review.",
                    100,
                    submission_id,
                )
            )
            conn.commit()
            cur.close()
        return True
    except Exception as e:
        logger.error(f"Failed to update submission {submission_id}: {e}")
        return False

def update_doctor_notes(submission_id: str, notes: str) -> bool:
    """Updates the doctor's notes for a submission."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "UPDATE submissions SET doctor_notes = %s WHERE id = %s",
                (notes, submission_id)
            )
            conn.commit()
            cur.close()
        return True
    except Exception as e:
        logger.error(f"Failed to update doctor notes for {submission_id}: {e}")
        return False

def update_ai_summary(submission_id: str, summary: str) -> bool:
    """Updates the AI summary for a submission."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "UPDATE submissions SET ai_summary = %s WHERE id = %s",
                (summary, submission_id)
            )
            conn.commit()
            cur.close()
        return True
    except Exception as e:
        logger.error(f"Failed to update AI summary for {submission_id}: {e}")
        return False

def get_patients_directory() -> list:
    """
    Aggregates metrics per patient for the directory view.
    Returns: List of {patient_id, file_count, last_updated}
    """
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            query = """
                SELECT 
                    patient_id, 
                    COUNT(*) as file_count, 
                    MAX(updated_at) as last_updated 
                FROM submissions 
                GROUP BY patient_id 
                ORDER BY last_updated DESC
            """
            cur.execute(query)
            rows = cur.fetchall()
            
            directory = []
            for row in rows:
                directory.append({
                    "patient_id": row[0],
                    "file_count": row[1],
                    "last_updated": row[2].isoformat() if row[2] else None
                })
                
            cur.close()
        return directory
    except Exception as e:
        logger.error(f"Failed to fetch patient directory: {e}")
        return []

def get_patient_history(patient_id: str) -> list:
    """Retrieves all submissions for a specific patient, sorted by date."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT
                    id, patient_id, original_filename, created_at, updated_at, status,
                    processing_stage, status_message, progress_percent, error_message,
                    session_file_count, processing_completed_at, processing_duration_seconds,
                    status_history, fhir_bundle, file_path, doctor_notes, ai_summary, raw_extraction
                FROM submissions 
                WHERE patient_id = %s 
                ORDER BY updated_at DESC, created_at DESC
                """,
                (patient_id,)
            )
            rows = cur.fetchall()
            history = [submission_row_to_dict(row) for row in rows]
                
            cur.close()
        return history
    except Exception as e:
        logger.error(f"Failed to fetch history for {patient_id}: {e}")
        return []
