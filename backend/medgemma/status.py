from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


SUBMISSION_STAGE_DEFINITIONS: Dict[str, Dict[str, Any]] = {
    "files_stored": {
        "status": "queued",
        "progress_percent": 12,
        "status_message": "Files uploaded and stored locally.",
        "label": "Files Stored",
        "group": "intake",
    },
    "queued": {
        "status": "queued",
        "progress_percent": 18,
        "status_message": "Session queued for MedGemma processing.",
        "label": "Queued",
        "group": "intake",
    },
    "classification": {
        "status": "processing",
        "progress_percent": 28,
        "status_message": "Classifying the document set.",
        "label": "Classification",
        "group": "analysis",
    },
    "worker_started": {
        "status": "processing",
        "progress_percent": 24,
        "status_message": "Worker picked up the session and started processing.",
        "label": "Worker Started",
        "group": "intake",
    },
    "classification_reviewed": {
        "status": "processing",
        "progress_percent": 38,
        "status_message": "Document type identified. Preparing the extraction strategy.",
        "label": "Profiled",
        "group": "analysis",
    },
    "extraction": {
        "status": "processing",
        "progress_percent": 52,
        "status_message": "Extracting structured clinical evidence.",
        "label": "Extraction",
        "group": "analysis",
    },
    "parsing": {
        "status": "processing",
        "progress_percent": 58,
        "status_message": "Parsing model output into a structured record.",
        "label": "Parsing",
        "group": "analysis",
    },
    "parse_json_attempt": {
        "status": "processing",
        "progress_percent": 60,
        "status_message": "Trying the primary JSON parsing path.",
        "label": "JSON Parse",
        "group": "analysis",
    },
    "parse_tsv_retry": {
        "status": "processing",
        "progress_percent": 64,
        "status_message": "JSON parse unavailable. Retrying with the TSV parser.",
        "label": "Retry TSV",
        "group": "analysis",
    },
    "parse_ast_retry": {
        "status": "processing",
        "progress_percent": 67,
        "status_message": "TSV parse unavailable. Retrying with a literal-structure parser.",
        "label": "Retry AST",
        "group": "analysis",
    },
    "fallback_profile": {
        "status": "processing",
        "progress_percent": 69,
        "status_message": "Structured parse unavailable. Building a safe fallback record.",
        "label": "Safe Fallback",
        "group": "analysis",
    },
    "normalization": {
        "status": "processing",
        "progress_percent": 72,
        "status_message": "Normalizing values and checking consistency.",
        "label": "Normalization",
        "group": "clinical",
    },
    "fhir_generation": {
        "status": "processing",
        "progress_percent": 84,
        "status_message": "Building the HL7 FHIR R4 bundle.",
        "label": "FHIR Build",
        "group": "clinical",
    },
    "fhir_validation": {
        "status": "processing",
        "progress_percent": 92,
        "status_message": "Validating the generated bundle.",
        "label": "FHIR Check",
        "group": "clinical",
    },
    "persisting": {
        "status": "processing",
        "progress_percent": 97,
        "status_message": "Persisting artifacts and final output.",
        "label": "Persisting",
        "group": "finalization",
    },
    "completed": {
        "status": "completed",
        "progress_percent": 100,
        "status_message": "Session completed and ready for review.",
        "label": "Completed",
        "group": "finalization",
    },
    "failed": {
        "status": "failed",
        "progress_percent": 100,
        "status_message": "Session failed. Review the error and retry.",
        "label": "Failed",
        "group": "finalization",
    },
}

SUBMISSION_STAGE_ORDER: List[str] = [
    "files_stored",
    "queued",
    "classification",
    "worker_started",
    "classification_reviewed",
    "extraction",
    "parsing",
    "parse_json_attempt",
    "parse_tsv_retry",
    "parse_ast_retry",
    "fallback_profile",
    "normalization",
    "fhir_generation",
    "fhir_validation",
    "persisting",
    "completed",
]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def build_submission_state(
    stage: str,
    *,
    message: Optional[str] = None,
    progress_percent: Optional[int] = None,
    status: Optional[str] = None,
    error_message: Optional[str] = None,
) -> Dict[str, Any]:
    definition = SUBMISSION_STAGE_DEFINITIONS.get(stage, {})
    return {
        "status": status or definition.get("status", "processing"),
        "processing_stage": stage,
        "status_message": message or definition.get("status_message", ""),
        "progress_percent": progress_percent
        if progress_percent is not None
        else definition.get("progress_percent", 0),
        "error_message": error_message,
    }


def build_status_event(
    stage: str,
    *,
    status: str,
    status_message: str,
    progress_percent: int,
    error_message: Optional[str] = None,
) -> Dict[str, Any]:
    definition = SUBMISSION_STAGE_DEFINITIONS.get(stage, {})
    return {
        "stage": stage,
        "label": definition.get("label", stage.replace("_", " ").title()),
        "group": definition.get("group", "analysis"),
        "status": status,
        "status_message": status_message,
        "progress_percent": progress_percent,
        "error_message": error_message,
        "timestamp": _utc_now(),
    }


def initial_status_history(stage: str, state: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [
        build_status_event(
            stage,
            status=state["status"],
            status_message=state["status_message"],
            progress_percent=state["progress_percent"],
            error_message=state.get("error_message"),
        )
    ]
