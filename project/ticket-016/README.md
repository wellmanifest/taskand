# Ticket 016: Derive the proc catalog from the filesystem and refuse to drop bindings

- **ID**: ticket-016
- **Owner**: agent:cline
- **Status**: IN_PROGRESS
- **Workflow state**: EDIT
- **Created**: 2026-12-06

## Goal and scope

`operations/catalog.mjs` carried a hand-written list of four procs. Running
`--generate` therefore rebuilt `package/proc-catalog.json` from a stale list and **silently dropped two bindings** (`browser/grant`, `connector/agy/token`), while
`--verify` kept reading all six from the file — a generate/verify round trip
quietly shrank coverage. Found while refreshing digests for ticket-015.

## What changed

| Before | After |
| --- | --- |
| four-entry `procs` literal | `discoverProcs()` walks `package/proc` for `proc.yaml` and reads its `uri` |
| generate always writes | generate refuses with exit 2 when the scan lost a binding the catalog already had |
| order depended on the literal | order is path-sorted, so output is deterministic |

## Acceptance criteria

- [x] AC-01 generation reports six processes; `--verify` passes
- [x] AC-02 a copy with one proc removed exits 2, names `proc/web/analyze/taskand.dev/v1`, and leaves the catalog untouched
- [x] AC-03 `make test` green (bundle-check + conformance + 50 unit tests)

`bundle.json` is regenerated because it pins `operations/catalog.mjs` itself.
`package/proc-catalog.json` is deliberately **not** touched here: this ticket
repairs the tool, and the catalog's current content is already correct.

## Tracking boundary

This directory contains the minimal reviewed intent. Optional participant prose
and raw command logs are not required delivery output.

<!-- ticket-radar:start -->
## Ticket Radar

Initial planned-scope estimate; advisory only, not execution or merge approval.

| Measure | Initial assessment |
| --- | --- |
| Impact score | 48/100 |
| Complexity | M |
| Estimated effort | 44 min |
| Planning budget | 30 min |
| Split recommended | yes |

Diagnostics: RADAR-ACCEPTANCE-MISSING, RADAR-BUDGET-EXCEEDED.
<!-- ticket-radar:end -->
