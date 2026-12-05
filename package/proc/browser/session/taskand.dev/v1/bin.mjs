#!/usr/bin/env node
// proc://taskand.dev/browser/session/v1 — sesja przeglądarki jako ZASÓB URI
// Kontrakt: credential via broker, purposeScoped, neverInJson.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const FORBIDDEN = ['cookies', 'cookie', 'password', 'passwd', 'token', 'secret', 'authorization', 'bearer'];
const ACTIONS = new Set(['start', 'status', 'stop']);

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
if (!input.action) fail('brak wymaganego pola action');
if (!ACTIONS.has(input.action)) fail('nieznana akcja: ' + input.action);

// neverInJson: żadna wartość sekretu nie może pojawić się w kontrakcie.
const probe = JSON.stringify(input).toLowerCase();
for (const key of FORBIDDEN) {
  if (probe.includes('"' + key + '"')) {
    fail('credentials are never accepted in JSON (credential via broker)');
  }
}

const sessionId = input.sessionId || 'session://browser/s-' + randomBytes(4).toString('hex');
const runtime = process.env.TASKAND_BROWSER_RUNTIME || 'node';

if (runtime === 'twin') {
  const adapter = process.env.TASKAND_TWIN_ADAPTER;
  if (!adapter) fail('TASKAND_TWIN_ADAPTER is required for the twin runtime');
  const runner = /\.(mjs|js)$/.test(adapter) ? process.execPath : adapter;
  const runnerArgs = runner === process.execPath ? [adapter] : [];
  const result = spawnSync(runner, runnerArgs, {
    input: JSON.stringify({ ...input, sessionId }),
    encoding: 'utf8',
    timeout: Number(process.env.TASKAND_TWIN_TIMEOUT_MS || 60000),
  });
  if (result.error) fail('twin adapter unavailable: ' + result.error.code);
  if (result.status !== 0) {
    process.stderr.write((result.stderr || '').slice(0, 1000));
    process.exit(result.status === 2 ? 2 : 1);
  }
  let payload;
  try {
    payload = JSON.parse(result.stdout || '{}');
  } catch {
    fail('twin adapter returned invalid JSON');
  }
  process.stdout.write(JSON.stringify({
    ok: true,
    sessionId,
    runtime: 'twin',
    container: payload.container || null,
    cdpPort: payload.cdpPort || null,
    novncUrl: payload.novncUrl || null,
    grantRef: payload.grantRef || null,
    action: input.action,
  }, null, 2) + '\n');
  process.exit(0);
}

if (input.action === 'start') {
  process.stdout.write(JSON.stringify({
    ok: true,
    sessionId,
    runtime: 'node',
    container: 'taskand-browser-' + Date.now(),
    lifecycle: 'start -> navigate -> stop',
    credential: 'via broker (purposeScoped, neverInJson)',
  }, null, 2) + '\n');
  process.exit(0);
}

if (input.action === 'status') {
  process.stdout.write(JSON.stringify({ ok: true, sessionId, runtime: 'node', state: 'unknown' }, null, 2) + '\n');
  process.exit(0);
}

if (input.action === 'stop') {
  process.stdout.write(JSON.stringify({ ok: true, stopped: true, sessionId }, null, 2) + '\n');
  process.exit(0);
}
