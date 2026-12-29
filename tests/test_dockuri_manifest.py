# SPDX-License-Identifier: Apache-2.0
"""Conformance and live read-only invocation tests for operations/dockuri.json."""

from __future__ import annotations

import importlib
import inspect
import json
import re
import sys
import unittest
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / "operations" / "dockuri.json"
SECRET_PATTERN = re.compile(
    r"(?:"
    + "gh"
    + r"p_|"
    + "github_"
    + r"pat_|"
    + "sk"
    + r"-[A-Za-z0-9_-]{12,}|"
    + "AK"
    + r"IA[0-9A-Z]{16}|"
    + "PRIV"
    + r"ATE KEY|"
    + r"bearer\s+[A-Za-z0-9._-]{16,})",
    re.IGNORECASE,
)


def _load_strict(path: Path) -> dict:
    def unique_object(pairs: list[tuple[str, object]]) -> dict:
        result: dict = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f"duplicate JSON key: {key}")
            result[key] = value
        return result

    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_object)


class TaskandDockuriManifestTests(unittest.TestCase):
    def test_manifest_is_closed_read_only_and_secret_free(self) -> None:
        raw_text = MANIFEST_PATH.read_text(encoding="utf-8")
        self.assertIsNone(SECRET_PATTERN.search(raw_text))

        manifest = _load_strict(MANIFEST_PATH)
        self.assertEqual(manifest["schema"], "wellmanifest.dockuri/manifest/v1")
        self.assertEqual(manifest["app"], "wellmanifest-taskand")
        self.assertEqual(manifest["repository"], "https://github.com/wellmanifest/taskand")
        self.assertEqual(manifest["authority"], "catalog_only_no_execution_grant")
        self.assertIs(manifest["grants_execution_authority"], False)

        ops = manifest["operations"]
        self.assertEqual(len(ops), 5)
        self.assertEqual(len({op["id"] for op in ops}), 5)
        self.assertEqual(len({op["uri"] for op in ops}), 5)

        for op in ops:
            self.assertTrue(op["uri"].startswith("proc://wellmanifest-taskand/"))
            self.assertTrue(op["uri"].endswith("/v1"))
            self.assertTrue(op["effects"])
            self.assertTrue(set(op["effects"]).issubset({"pure", "read"}))
            self.assertEqual(op["inputSchema"]["type"], "object")
            self.assertIs(op["inputSchema"]["additionalProperties"], False)

    def test_all_five_runtime_refs_resolve_match_signatures_and_invoke(self) -> None:
        if str(ROOT) not in sys.path:
            sys.path.insert(0, str(ROOT))
        manifest = _load_strict(MANIFEST_PATH)
        resolved: dict[str, object] = {}
        for op in manifest["operations"]:
            rel_path, symbol = op["runtimeRef"].split(":", 1)
            self.assertTrue(rel_path.startswith("operations/"), rel_path)
            mod_name = rel_path.removesuffix(".py").replace("/", ".")
            module = importlib.import_module(mod_name)
            target = getattr(module, symbol, None)
            self.assertTrue(callable(target), f"{op['runtimeRef']} is not callable")
            params = set(inspect.signature(target).parameters)
            self.assertTrue(set(op["inputSchema"]["required"]).issubset(params))
            self.assertTrue(set(op["inputSchema"]["properties"]).issubset(params))
            resolved[op["id"]] = target

        ts = resolved["parse_timestamp"]("2026-09-13T12:00:00Z")
        self.assertIsInstance(ts, datetime)

        self.assertIsNone(
            resolved["validate_schema"](
                {"ok": True},
                {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["ok"],
                    "properties": {"ok": {"type": "boolean"}},
                },
            )
        )

        incident = {
            "kind": "UNKNOWN",
            "attemptsUsed": 0,
            "maxAttempts": 3,
            "noProgressAttempts": 0,
            "maxNoProgressAttempts": 2,
            "preservation": "VERIFIED",
            "twin": "PASS",
            "retryAfter": None,
        }
        route, diag = resolved["recovery_route"](incident, ts)
        self.assertEqual((route, diag), ("DIAGNOSE_ONLY", "TKD-RECOVERY-UNKNOWN"))

        from operations.standard_fixtures import DeliveryAdmissionBase

        obs = DeliveryAdmissionBase().observation()
        decision = resolved["evaluate_delivery"](obs, now=obs["observedAt"])
        self.assertIn("route", decision)
        self.assertIn("inputDigest", decision)
        self.assertIs(decision["grantsAuthority"], False)

        digest = "sha256:" + "a" * 64
        plan = {
            "stepId": "staging-step-01",
            "environment": "staging",
            "processUri": "proc://taskand.dev/staging/smoke/v1",
            "planDigest": digest,
            "mode": "simulate",
            "approval": {
                "approved": True,
                "approver": "human:owner",
                "approvedAt": "2026-12-24T08:00:00Z",
                "planDigest": digest,
            },
            "evidence": [{"ref": "artifact:sha256:smoke", "sha256": "b" * 64}],
        }
        receipt = resolved["adapt_staging_plan"](plan, now="2026-12-24T08:05:00Z")
        self.assertEqual(receipt["status"], "SIMULATED")
        self.assertIs(receipt["executed"], False)
        self.assertIs(receipt["grantsAuthority"], False)


if __name__ == "__main__":
    unittest.main()
