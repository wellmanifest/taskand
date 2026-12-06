#!/usr/bin/env node
// proc://taskand.dev/browser/grant/v1 — krótkotrwały, jednorazowy grant na sesję
// Kontrakt: brak wartości sekretów w JSON; grant to referencja + TTL + scope.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';

const ACTIONS = new Set(['mint', 'redeem', 'revoke', 'status']);
const SESSION = /^session:\/\/browser\/[A-Za-z0-9._-]{1,64}$/;
const SCOPE = /^scope:\/\/[a-z0-9][a-z0-9.-]{0,62}\/[a-z0-9][a-z0-9-]{0,62}\/[a-z0-9][a-z0-9-]{0,62}$/;
// Opcjonalna referencja uslugi: ktora jednostka jest wystawiona, nie tylko w jakim projekcie.
const SERVICE = /^service:\/\/[a-z0-9][a-z0-9.-]{0,62}\/[a-z0-9][a-z0-9-]{0,62}\/[a-z0-9][a-z0-9-]{0,62}\/[a-z0-9][a-z0-9-]{0,62}$/;
const MAX_TTL = 3600;

function fail(message) {
  process.stderr.write('kontrakt fail: ' + message + '\n');
  process.exit(2);
}

function store() {
  const dir = process.env.TASKAND_GRANT_DIR || join(process.env.TMPDIR || '/tmp', 'taskand-grants');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function path(dir, id) {
  if (!/^grant:[A-Za-z0-9._-]{4,64}$/.test(id)) fail('invalid grant id');
  return join(dir, id.slice(6) + '.json');
}

let input;
try {
  const raw = readFileSync(0, 'utf8').trim();
  input = raw ? JSON.parse(raw) : {};
} catch {
  fail('niepoprawny JSON na wejściu');
}
if (!input || typeof input !== 'object' || Array.isArray(input)) fail('wejście musi być obiektem');
if (!ACTIONS.has(input.action)) fail('nieznana akcja: ' + input.action);

const dir = store();

if (input.action === 'mint') {
  if (!SESSION.test(input.sessionId || '')) fail('sessionId must match session://browser/<id>');
  if (!SCOPE.test(input.scope || '')) fail('scope must match scope://<domain>/<organization>/<project>');
  // Opcjonalne: grant moze nazwac usluge, ktora wystawia, a nie tylko projekt.
  if (input.service !== undefined && !SERVICE.test(input.service)) {
    fail('service must match service://<domain>/<organization>/<project>/<service>');
  }
  const ttl = Number(input.ttl ?? 900);
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > MAX_TTL) fail('ttl must be 60..' + MAX_TTL + ' seconds');

  const grantId = 'grant:' + randomBytes(8).toString('hex');
  const token = createHash('sha256').update(grantId + ':' + randomBytes(16).toString('hex')).digest('hex');
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
  const record = { grantId, sessionId: input.sessionId, scope: input.scope, service: input.service, tokenSha256: createHash('sha256').update(token).digest('hex'), expiresAt, singleUse: true, redeemed: false, revoked: false };
  writeFileSync(path(dir, grantId), JSON.stringify(record), { mode: 0o600 });
  process.stdout.write(JSON.stringify({ ok: true, grantId, scope: record.scope, service: record.service, expiresAt, singleUse: true, ttl }, null, 2) + '\n');
  process.exit(0);
}

if (input.action === 'redeem') {
  const file = path(dir, input.grantId || '');
  if (!existsSync(file)) fail('unknown grant');
  const record = JSON.parse(readFileSync(file, 'utf8'));
  if (record.revoked) fail('grant revoked');
  if (record.redeemed) fail('grant already redeemed (single use)');
  if (Date.parse(record.expiresAt) <= Date.now()) fail('grant expired');
  record.redeemed = true;
  writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
  process.stdout.write(JSON.stringify({ ok: true, grantId: record.grantId, sessionId: record.sessionId, scope: record.scope, service: record.service, redeemed: true }, null, 2) + '\n');
  process.exit(0);
}

if (input.action === 'revoke') {
  const file = path(dir, input.grantId || '');
  if (!existsSync(file)) fail('unknown grant');
  const record = JSON.parse(readFileSync(file, 'utf8'));
  record.revoked = true;
  writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
  process.stdout.write(JSON.stringify({ ok: true, grantId: record.grantId, revoked: true }, null, 2) + '\n');
  process.exit(0);
}

const file = path(dir, input.grantId || '');
if (!existsSync(file)) fail('unknown grant');
const record = JSON.parse(readFileSync(file, 'utf8'));
const expired = Date.parse(record.expiresAt) <= Date.now();
process.stdout.write(JSON.stringify({ ok: true, grantId: record.grantId, scope: record.scope, service: record.service, redeemed: record.redeemed, revoked: record.revoked, expired, expiresAt: record.expiresAt }, null, 2) + '\n');
process.exit(0);
