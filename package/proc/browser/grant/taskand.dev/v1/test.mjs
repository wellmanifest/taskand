import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const bin = 'proc/browser/grant/taskand.dev/v1/bin.mjs';
const env = { ...process.env, TASKAND_GRANT_DIR: mkdtempSync(join(tmpdir(), 'grants-')) };

function run(payload) {
  const r = spawnSync('node', [bin], { input: payload === undefined ? '' : JSON.stringify(payload), encoding: 'utf8', env });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

function ok(condition, message) {
  if (!condition) { console.error('FAIL:', message); process.exit(1); }
}

const session = 'session://browser/s-test';
const scope = 'scope://lockerless/heyasa/tellmesh';

// 1. mint
const mint = run({ action: 'mint', sessionId: session, scope, ttl: 120 });
ok(mint.status === 0, 'mint should succeed: ' + mint.err);
const grant = JSON.parse(mint.out);
ok(grant.grantId && grant.grantId.startsWith('grant:'), 'mint must return a grantId');
ok(grant.singleUse === true, 'grant must be single use');

// 2. redeem once
const first = run({ action: 'redeem', grantId: grant.grantId });
ok(first.status === 0, 'first redeem should succeed: ' + first.err);

// 3. second redeem fails closed (exit 2)
const second = run({ action: 'redeem', grantId: grant.grantId });
ok(second.status === 2, 'second redeem must fail closed, got ' + second.status);

// 4. revoke and confirm status
ok(run({ action: 'revoke', grantId: grant.grantId }).status === 0, 'revoke should succeed');
const status = JSON.parse(run({ action: 'status', grantId: grant.grantId }).out);
ok(status.revoked === true, 'status must report revoked');

// 5. contract failures
ok(run({ action: 'mint', sessionId: 'nope', scope }).status === 2, 'bad sessionId must exit 2');
ok(run({ action: 'mint', sessionId: session, scope: 'https://x/y/z' }).status === 2, 'bad scope must exit 2');
ok(run({ action: 'mint', sessionId: session, scope, ttl: 5 }).status === 2, 'ttl below 60 must exit 2');
ok(run({ action: 'mint', sessionId: session, scope, ttl: 9999 }).status === 2, 'ttl above 3600 must exit 2');
ok(run().status === 2, 'empty input must exit 2');

// 6. a grant may name the service it exposes, not only the project
const service = 'service://personauth/heyasa/prod/docs';
const scoped = run({ action: 'mint', sessionId: session, scope, service, ttl: 120 });
ok(scoped.status === 0, 'mint with service should succeed: ' + scoped.err);
const scopedGrant = JSON.parse(scoped.out);
ok(scopedGrant.service === service, 'mint must echo the service reference');
ok(!('tokenSha256' in scopedGrant), 'the value behind the reference must never travel');

const scopedStatus = JSON.parse(run({ action: 'status', grantId: scopedGrant.grantId }).out);
ok(scopedStatus.service === service, 'status must report the service reference');

const scopedRedeemOut = run({ action: 'redeem', grantId: scopedGrant.grantId });
ok(scopedRedeemOut.status === 0, 'redeem with service should succeed: ' + scopedRedeemOut.err);
ok(JSON.parse(scopedRedeemOut.out).service === service, 'redeem must echo the service reference');

// 7. the service grammar is enforced, and omitting it stays valid
ok(run({ action: 'mint', sessionId: session, scope, service: 'service://personauth/heyasa/prod' }).status === 2,
  'a scope is not a service reference (3 segments)');
ok(run({ action: 'mint', sessionId: session, scope, service: 'service://personauth/heyasa/prod/Docs' }).status === 2,
  'uppercase service segment must exit 2');
ok(run({ action: 'mint', sessionId: session, scope, service: 'docs' }).status === 2,
  'a bare name must exit 2');
const plain = JSON.parse(run({ action: 'mint', sessionId: session, scope, ttl: 120 }).out);
ok(plain.service === undefined, 'service stays optional');

console.log('grant/v1: 18 assertions OK');
