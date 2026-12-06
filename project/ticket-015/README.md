# Ticket 015: Carry a service reference on a browser grant

- **ID**: ticket-015
- **Owner**: agent:cline
- **Status**: IN_PROGRESS
- **Workflow state**: EDIT
- **Created**: 2026-12-06

## Goal and scope

A grant already says *which project* it belongs to (`scope://`). It could not say
*which running unit* it exposes, so a consumer had to be told a port or a hostname
out of band. This ticket lets a grant carry an optional
`service://<domain>/<organization>/<project>/<service>` reference.

```json
{"action": "mint", "sessionId": "session://browser/s-test",
 "scope": "scope://lockerless/heyasa/tellmesh",
 "service": "service://personauth/heyasa/prod/docs", "ttl": 120}
```

The grammar is the same four-segment constraint prepanel validates, so a
reference accepted at mint time cannot be unparsable inside the panel. The field
is optional: without it, mint/redeem/status behave exactly as before.

## Acceptance criteria

- [x] AC-01 echo on every surface: mint, redeem and status all return `service`
- [x] AC-02 grammar enforced: 3-segment scope, uppercase segment and a bare name each exit 2
- [x] AC-03 no value behind the reference: `tokenSha256` is never echoed to the client
- [x] AC-04 optional: a mint without `service` leaves the key absent
- [x] AC-05 regression: `make test` green (bundle-check + conformance + 50 unit tests)

## Tooling defect found on the way

The package catalog pins a SHA-256 per proc file, so `make test` failed until the
three digests were refreshed. The obvious command,
`node operations/catalog.mjs --generate package`, **silently dropped two
bindings** (`browser/grant` and `connector/agy/token`): its `procs` array is a
hand-written four-entry list that was never extended.

Reverted rather than committed. `package/proc-catalog.json` keeps all six bindings
and only this ticket's three digests changed, computed directly. The generator bug
belongs to the `integration` workstream (`operations/**`) and gets its own ticket:
generation must derive from the filesystem and must refuse to write a catalog that
drops an existing binding.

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
