#!/usr/bin/env node
// Optional Claude Code status-line recorder (installed with `--usage`).
//
// Claude Code hands its status-line command a JSON document on stdin that includes how much
// of the 5-hour and 7-day usage limits is spent. Nothing else exposes those numbers, so
// this script saves them to ~/.claude/pipeline-usage.json, where pipeline-capacity.js reads
// them to decide how many writers to run at once.
//
// It then runs the status line the user had before (recorded in
// ~/.claude/development-pipeline/statusline.json) and prints that command's output, so the
// status line looks the same. With no earlier status line it prints the two percentages.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const HOME = path.join(os.homedir(), '.claude');
const USAGE_FILE = path.join(HOME, 'pipeline-usage.json');
const ORIGINAL_FILE = path.join(HOME, 'development-pipeline', 'statusline.json');

let input = '';
try {
  input = fs.readFileSync(0, 'utf8');
} catch {
  // No stdin: nothing to record.
}

let five = null;
let seven = null;
try {
  const limits = JSON.parse(input).rate_limits || {};
  const pick = (w) => (w && Number.isFinite(Number(w.used_percentage)) ? Number(w.used_percentage) : null);
  five = pick(limits.five_hour);
  seven = pick(limits.seven_day);
  if (five !== null || seven !== null) {
    fs.writeFileSync(USAGE_FILE, `${JSON.stringify({ ts: new Date().toISOString(), five_hour: five, seven_day: seven })}\n`);
  }
} catch {
  // A status line must never fail because of the recorder.
}

let original = null;
try {
  original = JSON.parse(fs.readFileSync(ORIGINAL_FILE, 'utf8')).command || null;
} catch {
  // No earlier status line.
}

if (original) {
  const r = spawnSync(original, { input, shell: true, encoding: 'utf8', timeout: 5000 });
  process.stdout.write(r.stdout || '');
} else if (five !== null || seven !== null) {
  const show = (label, v) => (v === null ? null : `${label} ${Math.round(v)}%`);
  process.stdout.write([show('5h', five), show('7d', seven)].filter(Boolean).join(' · '));
}
