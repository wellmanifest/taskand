import { spawnSync } from 'node:child_process';

// Test 1: start sesji
const r1 = spawnSync('node', ['proc/browser/session/taskand.dev/v1/bin.mjs'], {
  input: JSON.stringify({ action: 'start', headless: true })
});
if (r1.status !== 0) {
  console.error('Test 1 fail:', r1.stderr.toString());
  process.exit(1);
}
const res1 = JSON.parse(r1.stdout.toString());
if (!res1.sessionId || !res1.sessionId.startsWith('session://browser/')) {
  console.error('Test 1 invalid output:', res1);
  process.exit(1);
}

// Test 2: stop sesji
const r2 = spawnSync('node', ['proc/browser/session/taskand.dev/v1/bin.mjs'], {
  input: JSON.stringify({ action: 'stop', sessionId: res1.sessionId })
});
if (r2.status !== 0) {
  console.error('Test 2 fail:', r2.stderr.toString());
  process.exit(1);
}

// Test 3: fail-closed na pustym wejściu (exit 2)
const r3 = spawnSync('node', ['proc/browser/session/taskand.dev/v1/bin.mjs'], { input: '' });
if (r3.status !== 2) {
  console.error('Test 3 fail: oczekiwano exit 2, otrzymano', r3.status);
  process.exit(1);
}

console.log('proc://taskand.dev/browser/session/v1: testy kontraktu ✓ (fail-closed zachowany)');

// Test 4: credentials are never accepted in JSON (neverInJson)
const r4 = spawnSync('node', ['proc/browser/session/taskand.dev/v1/bin.mjs'], {
  input: JSON.stringify({ action: 'start', cookies: [{ name: 'a', value: 'b' }] })
});
if (r4.status !== 2) {
  console.error('Test 4 fail: credentials should be rejected with exit 2, got', r4.status);
  process.exit(1);
}

// Test 5: twin runtime delegates to the configured adapter
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'twin-adapter-'));
const adapter = join(dir, 'adapter.mjs');
writeFileSync(adapter, 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const i=JSON.parse(s);process.stdout.write(JSON.stringify({container:"twin-1",cdpPort:9284,novncUrl:"http://127.0.0.1:6080/vnc.html",sessionId:i.sessionId}));});');
const r5 = spawnSync('node', ['proc/browser/session/taskand.dev/v1/bin.mjs'], {
  input: JSON.stringify({ action: 'start' }),
  encoding: 'utf8',
  env: { ...process.env, TASKAND_BROWSER_RUNTIME: 'twin', TASKAND_TWIN_ADAPTER: adapter }
});
if (r5.status !== 0) {
  console.error('Test 5 fail:', r5.stderr);
  process.exit(1);
}
const res5 = JSON.parse(r5.stdout);
if (res5.runtime !== 'twin' || res5.cdpPort !== 9284) {
  console.error('Test 5 invalid output:', res5);
  process.exit(1);
}
