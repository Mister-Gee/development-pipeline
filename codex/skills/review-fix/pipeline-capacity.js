#!/usr/bin/env node
// Says how many writers the orchestrator may run at once, and which batches come next.
//
//   node pipeline-capacity.js [<plan file>] [--serial] [--codex] [--set auto|off|<1-4>]
//
// Prints:
//   WRITERS: <n>            how many writers to dispatch together
//   WAVE: <n>               the wave the next batches belong to (only with a plan file)
//   BATCHES: Batch 2, ...   the unticked batches to dispatch now (only with a plan file)
//   PENDING: <files>        an earlier wave was dispatched but never finished: finish it first
//   REASON: <why>
//
// Inputs: .pipeline/config.json ("parallel": "auto" | "off" | 1-4, default "auto") and, on
// "auto", ~/.claude/pipeline-usage.json, which the optional status-line recorder keeps
// current with the share of the 5-hour and 7-day usage limits already spent.
// Any error prints WRITERS: 1 — when in doubt, build one batch at a time.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_WRITERS = 4;
const USAGE_FILE = path.join(os.homedir(), '.claude', 'pipeline-usage.json');
const USAGE_MAX_AGE_MS = 30 * 60 * 1000;

const readIf = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null);

function findPipeline(start) {
  let dir = path.resolve(start);
  for (;;) {
    const p = path.join(dir, '.pipeline');
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) return p;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function readSetting(pipelineDir) {
  const text = pipelineDir ? readIf(path.join(pipelineDir, 'config.json')) : null;
  if (!text) return 'auto';
  const value = JSON.parse(text.replace(/^\uFEFF/, '')).parallel;
  if (value === undefined || value === null || value === 'auto') return 'auto';
  if (value === 'off' || value === false) return 'off';
  const n = Number(value);
  if (Number.isInteger(n) && n >= 1 && n <= MAX_WRITERS) return n;
  throw new Error(`.pipeline/config.json: "parallel" must be "auto", "off" or 1-${MAX_WRITERS}`);
}

function readUsage(file, now) {
  const text = readIf(file);
  if (!text) return null;
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null; // half-written or damaged: the same as no reading
  }
  const at = Date.parse(data.ts);
  if (!Number.isFinite(at) || now - at > USAGE_MAX_AGE_MS || at - now > USAGE_MAX_AGE_MS) return null;
  const num = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  const five = num(data.five_hour);
  const seven = num(data.seven_day);
  if (five === null && seven === null) return null;
  return { five, seven };
}

// The usage-based ceiling. Parallel writers finish sooner but spend the limit faster, so
// the closer the user is to a limit, the fewer run together.
function ceiling(setting, usage) {
  if (setting === 'off') return { writers: 1, reason: 'parallel is off in .pipeline/config.json' };
  if (typeof setting === 'number') return { writers: setting, reason: `fixed at ${setting} in .pipeline/config.json` };
  if (!usage) return { writers: 2, reason: 'no recent usage reading, so the default of 2' };
  const five = usage.five === null ? 0 : usage.five;
  const seven = usage.seven === null ? 0 : usage.seven;
  const seen = `5-hour limit ${usage.five === null ? 'unknown' : `${Math.round(five)}% used`}, 7-day limit ${usage.seven === null ? 'unknown' : `${Math.round(seven)}% used`}`;
  if (five >= 80 || seven >= 90) return { writers: 1, reason: `${seen}: close to a limit` };
  if (five >= 50 || seven >= 80) return { writers: 2, reason: seen };
  return { writers: 3, reason: seen };
}

// Batches of the Implementation Plan, with the files each one names, plus the Waves section.
// Plans are written by a model, so the parser accepts the common variations (bold or plain
// field names, `*` bullets, file lists as sub-bullets) and, where it cannot read something,
// records that instead of guessing: an unreadable batch is never run in parallel.
function parsePlan(text) {
  const end = text.search(/^## (Test Cases|Verification|Definition of Done)\b/m);
  const body = end === -1 ? text : text.slice(0, end);
  const batches = [];
  const waves = [];
  let current = null;
  let item = null; // the checklist item being read
  let fileIndent = -1; // indentation of the File(s) line whose sub-bullets are being read
  let inWaves = false;
  const cleanPath = (p) => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/:\d+(-\d+)?$/, '').toLowerCase();
  const addFiles = (line) => {
    let n = 0;
    for (const m of line.split('←')[0].matchAll(/`([^`]+)`/g)) {
      current.files.add(cleanPath(m[1]));
      n += 1;
    }
    if (n && item) item.hasFile = true;
  };
  const closeItem = () => {
    if (item && current && !item.hasFile) current.unreadable = true;
    item = null;
    fileIndent = -1;
  };
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\*\*/g, ''); // bold markers carry no meaning here
    const heading = /^#{2,4}\s+Batch\s+([A-Za-z0-9]+)/i.exec(line);
    if (heading) {
      closeItem();
      current = { name: heading[1], complexity: '?', risk: false, total: 0, done: 0, files: new Set(), unreadable: false };
      batches.push(current);
      inWaves = false;
      continue;
    }
    if (/^#{1,4}\s/.test(line)) {
      closeItem();
      inWaves = /^#{2,4}\s+Waves\b/i.test(line);
      if (inWaves) current = null;
      continue;
    }
    if (inWaves) {
      const wave = /^\s*(?:[-*]\s+)?Wave\s+([A-Za-z0-9]+)\s*:\s*(.+)$/i.exec(line);
      if (wave) {
        const names = (wave[2].match(/[A-Za-z0-9]+/g) || []).filter((w) => !/^(batch|batches|and)$/i.test(w));
        waves.push({ name: wave[1], batches: names });
      }
      continue;
    }
    if (!current) continue;
    const complexity = /^\s*Complexity\s*:\s*(\w+)/i.exec(line);
    if (complexity && !item) current.complexity = complexity[1].toUpperCase();
    if (/^\s*Risk\s*:\s*\S/i.test(line) && !item) current.risk = true;
    const box = /^\s*(?:[-*]|\d+\.)\s+\[( |x|X)\]\s/.exec(line);
    if (box) {
      closeItem();
      item = { hasFile: false };
      current.total += 1;
      if (box[1] !== ' ') current.done += 1;
      continue;
    }
    const indent = raw.search(/\S/);
    if (/^\s*[-*]\s+Files?(\(s\))?\s*:/i.test(line)) {
      fileIndent = indent;
      addFiles(raw);
      continue;
    }
    if (fileIndent !== -1) {
      if (indent > fileIndent && /^\s*[-*]\s/.test(line)) addFiles(raw);
      else if (raw.trim()) fileIndent = -1;
    }
  }
  closeItem();
  return { batches, waves };
}

// Which batches to dispatch now, and whether they are safe to run together.
function nextStep(planText) {
  const { batches, waves } = parsePlan(planText);
  if (!batches.some((b) => b.total > 0)) throw new Error('no checklist items found under any "### Batch N" heading; read the plan yourself');
  const open = batches.filter((b) => b.done < b.total || b.total === 0);
  if (!open.length) return { wave: null, names: [], solo: 'every batch is ticked' };
  const byName = new Map(batches.map((b) => [b.name, b]));
  const first = open[0];
  if (first.total === 0) return { wave: null, names: [first.name], solo: `Batch ${first.name} has no checklist items the script can read; check the plan` };
  const wave = waves.find((w) => w.batches.includes(first.name));
  if (!wave) return { wave: null, names: [first.name], solo: waves.length ? `Batch ${first.name} is on no line of the Waves section` : 'the plan has no Waves section' };

  const members = wave.batches.map((n) => byName.get(n)).filter((b) => b && open.includes(b));
  if (members.length < 2) return { wave: wave.name, names: [first.name], solo: `Wave ${wave.name} has one batch left` };
  const alone = (why) => ({ wave: wave.name, names: [first.name], solo: `${why}, so Wave ${wave.name} runs one batch at a time` });
  const unknown = members.find((b) => !['MECHANICAL', 'GUIDED', 'STRUCTURAL'].includes(b.complexity));
  if (unknown) return alone(`Batch ${unknown.name} has no readable Complexity`);
  const unsafe = members.find((b) => b.complexity === 'STRUCTURAL' || b.risk);
  if (unsafe) return alone(`Batch ${unsafe.name} is STRUCTURAL or carries a Risk line`);
  const nofiles = members.find((b) => b.unreadable || b.files.size === 0);
  if (nofiles) return alone(`Batch ${nofiles.name} has an item with no readable File(s) line, so overlap cannot be ruled out`);
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const shared = [...members[i].files].find((f) => members[j].files.has(f));
      if (shared) return alone(`Batch ${members[i].name} and Batch ${members[j].name} both name ${shared}`);
    }
  }
  return { wave: wave.name, names: members.map((b) => b.name), solo: null };
}

// Files a wave leaves behind until the orchestrator has merged, repaired and ticked it.
function pendingWaveFiles(taskDir) {
  try {
    return fs.readdirSync(taskDir).filter((f) => /^(IMPL_NOTES|HANDOFF)\.batch-.+\.md$/.test(f) || f === 'wave-failure.log').sort();
  } catch {
    return [];
  }
}

function openQuestions(taskDir) {
  const text = readIf(path.join(taskDir, 'QUESTIONS.md'));
  return text ? (text.match(/^Status:\s*OPEN\b/gm) || []).length : 0;
}

function run(argv, cwd) {
  const args = { plan: null, codex: false, serial: false, set: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--codex') args.codex = true;
    else if (argv[i] === '--serial') args.serial = true;
    else if (argv[i] === '--set') args.set = argv[++i];
    else if (!argv[i].startsWith('--')) args.plan = argv[i];
    else throw new Error(`unknown option ${argv[i]}`);
  }
  const pipelineDir = findPipeline(args.plan ? path.dirname(path.resolve(cwd, args.plan)) : cwd);

  if (args.set !== null) {
    if (!pipelineDir) throw new Error('no .pipeline/ folder here; run a pipeline skill first');
    const value = /^\d+$/.test(String(args.set)) ? Number(args.set) : args.set;
    if (!(value === 'auto' || value === 'off' || (Number.isInteger(value) && value >= 1 && value <= MAX_WRITERS))) {
      throw new Error(`--set takes auto, off or 1-${MAX_WRITERS}`);
    }
    const file = path.join(pipelineDir, 'config.json');
    const config = readIf(file) ? JSON.parse(readIf(file)) : {};
    config.parallel = value;
    fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  }

  // A damaged config must not hide which batch is next: fall back to one writer.
  let writers;
  let reason;
  try {
    const setting = readSetting(pipelineDir);
    // The usage reading is Claude Code's; it says nothing about a Codex plan.
    const usage = args.codex || setting !== 'auto' ? null : readUsage(USAGE_FILE, Date.now());
    ({ writers, reason } = ceiling(setting, usage));
  } catch (e) {
    writers = 1;
    reason = `${e.message}; one batch at a time until it is fixed`;
  }
  if (args.serial) {
    writers = 1;
    reason = 'serial was asked for';
  }
  const lines = [];

  if (args.plan) {
    const text = readIf(path.resolve(cwd, args.plan));
    if (text === null) throw new Error(`plan file not found: ${args.plan}`);
    const taskDir = path.dirname(path.resolve(cwd, args.plan));
    const step = nextStep(text);
    let names = step.names;
    const pending = pendingWaveFiles(taskDir);
    const open = openQuestions(taskDir);
    if (pending.length) {
      lines.push(`PENDING: ${pending.join(', ')}`);
      writers = 1;
      names = [];
      reason = 'an earlier wave was dispatched but not finished; finish it before dispatching anything';
    } else if (open && !step.solo && writers > 1) {
      writers = 1;
      names = names.slice(0, 1);
      reason = `${open} question(s) still OPEN in QUESTIONS.md, so no parallel work until they are answered`;
    } else if (step.solo) {
      writers = 1;
      reason = step.solo;
    } else if (writers === 1) {
      names = names.slice(0, 1);
    } else {
      names = names.slice(0, writers);
      writers = names.length;
    }
    if (step.wave !== null) lines.push(`WAVE: ${step.wave}`);
    lines.push(`BATCHES: ${names.length ? names.map((n) => `Batch ${n}`).join(', ') : 'none'}`);
  }
  return [`WRITERS: ${writers}`, ...lines, `REASON: ${reason}`].join('\n');
}

function main(argv, cwd) {
  try {
    console.log(run(argv, cwd));
  } catch (e) {
    console.log(`WRITERS: 1\nREASON: capacity check failed (${e.message}); build one batch at a time`);
  }
}

if (require.main === module) main(process.argv.slice(2), process.cwd());

module.exports = { main, run, parsePlan, nextStep, ceiling, readUsage, USAGE_FILE };
