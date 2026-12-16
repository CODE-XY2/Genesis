import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

test('Process 0 harmless probe script executes and reads modified file', () => {
  const scriptPath = path.resolve(import.meta.dirname, 'probe-script.mjs');
  const stdout = execFileSync(process.execPath, [scriptPath], { encoding: 'utf8' });
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.lines, 2);
  assert.match(parsed.content, /Process 0 Modified Line/);
});
