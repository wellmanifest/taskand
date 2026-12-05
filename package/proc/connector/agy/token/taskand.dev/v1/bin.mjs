#!/usr/bin/env node
// proc://taskand.dev/connector/agy/token/v1 — token agenta mintowany W SESJI
// Kontrakt: wartość tokenu nigdy nie trafia do JSON; zwracamy referencję CAS.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const ACTIONS = new Set(['mint', 'quota']);
const SESSION = /^session:\/\/browser\/[A-Za-z0-9._-]{1,64}$/;
const SCOPE = /^scope:\/\/[a-z0-9][a-z0-9.-]{0,62}\/[a-z0-9][a-z0-9-]{0,62}\/[a-z0-9][a-z0-9-]{0,62}$/;
const ARTIFACT = /^artifact:[A-Za-z0-9._-]{1,80}@sha256:[a-f0-9]{64}$/;
const FORBIDDEN = ['cookies', 'cookie', 'password', 'passwd', 'token', 'secret', 'authorization', 'bearer', 'api_key', 'apikey'];

function fail(message) {
  process.stderr.write('kontrakt fail: ' + message + '\n');
  process.exit(2);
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
if (!SESSION.test(input.sessionId || '')) fail('sessionId must match session://browser/<id>');
if (!SCOPE.test(input.scope || '')) fail('scope must match scope://<domain>/<organization>/<project>');

// neverInJson: klucze sekretów są odrzucane, zanim cokolwiek zostanie wykonane.
const probe = JSON.stringify(input).toLowerCase();
for (const key of FORBIDDEN) {
  if (probe.includes('"' + key + '"')) fail('credentials are never accepted in JSON (credential via broker)');
}

const adapter = process.env.TASKAND_AGY_ADAPTER;
if (!adapter) fail('TASKAND_AGY_ADAPTER is required (e.g. premote)');

const runner = /\.(mjs|js)$/.test(adapter) ? process.execPath : adapter;
const args = runner === process.execPath ? [adapter] : [];
const result = spawnSync(runner, args, {
  input: JSON.stringify(input),
  encoding: 'utf8',
  timeout: Number(process.env.TASKAND_AGY_TIMEOUT_MS || 120000),
});
if (result.error) fail('agy adapter unavailable: ' + result.error.code);
if (result.status !== 0) {
  process.stderr.write((result.stderr || '').slice(0, 1000));
  process.exit(result.status === 2 ? 2 : 1);
}

let payload;
try {
  payload = JSON.parse(result.stdout || '{}');
} catch {
  fail('agy adapter returned invalid JSON');
}

if (input.action === 'quota') {
  const quota = payload.quota && typeof payload.quota === 'object' ? payload.quota : {};
  process.stdout.write(JSON.stringify({ ok: true, action: 'quota', sessionId: input.sessionId, quota }, null, 2) + '\n');
  process.exit(0);
}

const ref = payload.tokenRef;
if (typeof ref !== 'string' || !ARTIFACT.test(ref)) {
  fail('adapter must return a CAS reference artifact:<name>@sha256:<digest>, never the value');
}
process.stdout.write(JSON.stringify({
  ok: true,
  action: 'mint',
  sessionId: input.sessionId,
  scope: input.scope,
  tokenRef: ref,
  expiresAt: payload.expiresAt || null,
}, null, 2) + '\n');
process.exit(0);
