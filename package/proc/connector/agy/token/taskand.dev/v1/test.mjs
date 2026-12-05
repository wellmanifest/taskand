import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const bin = 'proc/connector/agy/token/taskand.dev/v1/bin.mjs';
const session = 'session://browser/s-test';
const scope = 'scope://lockerless/heyasa/tellmesh';

const dir = mkdtempSync(join(tmpdir(), 'agy-adapter-'));
const secret = 'agy-secret-value-should-never-leak';
const digest = createHash('sha256').update(secret).digest('hex');
const adapter = join(dir, 'adapter.mjs');
writeFileSync(adapter, `let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const i=JSON.parse(s);if(i.action==="quota"){process.stdout.write(JSON.stringify({quota:{used:1,limit:10}}));return;}process.stdout.write(JSON.stringify({tokenRef:"artifact:agy-token@sha256:${digest}",expiresAt:"2030-01-01T00:00:00Z"}));});`);

function run(payload, env = {}) {
  const r = spawnSync('node', [bin], {
    input: payload === undefined ? '' : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, TASKAND_AGY_ADAPTER: adapter, ...env },
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

function ok(condition, message) {
  if (!condition) { console.error('FAIL:', message); process.exit(1); }
}

// 1. mint returns a CAS reference only
const mint = run({ action: 'mint', sessionId: session, scope });
ok(mint.status === 0, 'mint should succeed: ' + mint.err);
ok(!mint.out.includes(secret), 'the token value must never appear in stdout');
const res = JSON.parse(mint.out);
ok(/^artifact:[A-Za-z0-9._-]+@sha256:[a-f0-9]{64}$/.test(res.tokenRef), 'mint must return artifact:<name>@sha256:<digest>');
ok(res.tokenRef.endsWith(digest), 'artifact digest must match the adapter output');

// 2. quota passthrough
const quota = JSON.parse(run({ action: 'quota', sessionId: session, scope }).out);
ok(quota.ok === true && quota.quota && quota.quota.limit === 10, 'quota should be returned');

// 3. credentials are rejected before the adapter runs
ok(run({ action: 'mint', sessionId: session, scope, token: 'leak' }).status === 2, 'token key must exit 2');

// 4. contract failures
ok(run({ action: 'mint', sessionId: 'nope', scope }).status === 2, 'bad sessionId must exit 2');
ok(run({ action: 'mint', sessionId: session, scope: 'https://x/y' }).status === 2, 'bad scope must exit 2');
ok(run({ action: 'nope', sessionId: session, scope }).status === 2, 'unknown action must exit 2');
ok(run().status === 2, 'empty input must exit 2');

// 5. an adapter that returns a raw value instead of a reference fails closed
const rawAdapter = join(dir, 'raw.mjs');
writeFileSync(rawAdapter, 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.stringify({tokenRef:"agy-secret-value"})));');
const raw = run({ action: 'mint', sessionId: session, scope }, { TASKAND_AGY_ADAPTER: rawAdapter });
ok(raw.status === 2, 'a raw value instead of a CAS reference must exit 2');

console.log('connector/agy/token: 10 assertions OK');
