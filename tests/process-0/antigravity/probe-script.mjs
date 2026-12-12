#!/usr/bin/env node
// Harmless Process 0 capability test script
import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve(import.meta.dirname, 'sample-artifact.txt');
const content = fs.readFileSync(targetPath, 'utf8');
console.log(JSON.stringify({
  ok: true,
  timestamp: new Date().toISOString(),
  targetPath,
  lines: content.trim().split('\n').length,
  content: content.trim(),
}, null, 2));
