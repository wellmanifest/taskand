# Verification: ticket-026

- `PYTHONDONTWRITEBYTECODE=1 python3 -B -m unittest discover -s tests -p test_dockuri_manifest.py -v`: `Ran 2 tests in 0.035s OK` (zero skips, recursive `_assert_closed_schema` over all 5 operations in `operations/dockuri.json`, exact-key/type parity for `recovery_route`, `evaluate_delivery`, and `adapt_staging_plan`).
- `PYTHONDONTWRITEBYTECODE=1 ruff check tests/test_dockuri_manifest.py`: `All checks passed!`.
- `PYTHONDONTWRITEBYTECODE=1 ./project/governance-check.sh`: `GOV-PASS: passed (0 errors, 0 warnings)`.
- Secret/host-path leak scan: `LEAK_HITS: []`; zero edits to `operations/dockuri.json` or `operations/*.py`; `grants_execution_authority: false`.
