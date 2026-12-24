"""Effect-free adapter mapping one approved staging plan step to a proc:// URI and receipt (TK-01)."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any
from urllib.parse import urlsplit

try:
    from operations.delivery import _parse_rfc3339, _reject_surrogates
except ImportError:  # pragma: no cover - direct script execution
    from delivery import _parse_rfc3339, _reject_surrogates

RECEIPT_SCHEMA = "taskand.staging-step-receipt/v1"
_STEP_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$", re.ASCII)
_SHA256_RE = re.compile(r"^[a-f0-9]{64}$", re.ASCII)
_DIGEST_RE = re.compile(r"^sha256:[a-f0-9]{64}$", re.ASCII)


def _validate_process_uri(value: Any) -> str:
    if not isinstance(value, str) or not value.startswith("proc://"):
        raise ValueError("Expected a canonical proc:// URI")
    if any(ch.isspace() or ch in "\\?#" or ord(ch) < 32 or ord(ch) == 127 for ch in value):
        raise ValueError("Unsafe characters in proc:// URI")
    parsed = urlsplit(value)
    if parsed.scheme != "proc" or not parsed.netloc or not parsed.path or parsed.path == "/":
        raise ValueError("proc:// URI must include authority and process path")
    if ".." in parsed.path.split("/") or "//" in parsed.path:
        raise ValueError("Traversal or duplicate separator in proc:// URI")
    return value


def _canonical_digest(payload: dict[str, Any]) -> str:
    encoded = json.dumps(
        payload, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode("utf-8")
    return "sha256:" + hashlib.sha256(encoded).hexdigest()


def _has_valid_approval(approval: Any, expected_plan_digest: str) -> bool:
    if not isinstance(approval, dict):
        return False
    if approval.get("approved") is not True:
        return False
    approver = approval.get("approver")
    if not isinstance(approver, str) or not approver.strip():
        return False
    if approval.get("planDigest") != expected_plan_digest:
        return False
    approved_at = approval.get("approvedAt")
    try:
        _parse_rfc3339(approved_at)
    except (TypeError, ValueError):
        return False
    return True


def _has_valid_evidence(evidence: Any) -> bool:
    if not isinstance(evidence, list) or not evidence:
        return False
    for item in evidence:
        if not isinstance(item, dict):
            return False
        ref = item.get("ref")
        sha = item.get("sha256")
        if not isinstance(ref, str) or not ref.strip():
            return False
        if not isinstance(sha, str) or _SHA256_RE.fullmatch(sha) is None:
            return False
    return True


def adapt_staging_plan(plan: dict[str, Any], *, now: str) -> dict[str, Any]:
    """Produce a deterministic, effect-free receipt for one staging step.

    Missing approval or evidence blocks promotion. Simulation executes no effects
    and never grants access or authority.
    """
    _reject_surrogates(plan)
    _parse_rfc3339(now)
    if not isinstance(plan, dict):
        raise ValueError("Plan must be a JSON object")
    if plan.get("environment") != "staging":
        raise ValueError("Adapter accepts only environment='staging'")
    step_id = plan.get("stepId")
    if not isinstance(step_id, str) or _STEP_ID_RE.fullmatch(step_id) is None:
        raise ValueError("Invalid stepId")
    process_uri = _validate_process_uri(plan.get("processUri"))
    mode = plan.get("mode", "simulate")
    if mode not in ("simulate", "apply"):
        raise ValueError("Unsupported mode; expected 'simulate' or 'apply'")
    expected_plan_digest = plan.get("planDigest")
    if not isinstance(expected_plan_digest, str) or _DIGEST_RE.fullmatch(expected_plan_digest) is None:
        raise ValueError("Expected sha256-pinned planDigest")

    input_digest = _canonical_digest({"plan": plan, "evaluatedAt": now})
    if mode != "simulate":
        status, promotion_allowed, diagnostic = "BLOCKED", False, "TKD-PLAN-SIMULATION-ONLY"
    elif not _has_valid_approval(plan.get("approval"), expected_plan_digest):
        status, promotion_allowed, diagnostic = "BLOCKED", False, "TKD-PLAN-APPROVAL"
    elif not _has_valid_evidence(plan.get("evidence")):
        status, promotion_allowed, diagnostic = "BLOCKED", False, "TKD-PLAN-EVIDENCE"
    else:
        status, promotion_allowed, diagnostic = "SIMULATED", True, "TKD-PLAN-SIMULATED"

    return {
        "schema": RECEIPT_SCHEMA,
        "stepId": step_id,
        "processUri": process_uri,
        "environment": "staging",
        "mode": mode,
        "status": status,
        "promotionAllowed": promotion_allowed,
        "executed": False,
        "effects": [],
        "grantsAccess": False,
        "grantsAuthority": False,
        "inputDigest": input_digest,
        "diagnostic": diagnostic,
    }
