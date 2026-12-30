// Read-only views over a repo's .pipeline/ folder: `status` (every task and its phase) and
// `metrics` (a summary of .pipeline/metrics.jsonl). Plain file parsing — no model tokens.
'use strict';

const fs = require('fs');
const path = require('path');

const PLAN_FILES = ['PLAN.md', 'IMPL_PLAN.md', 'FIX_PLAN.md'];
const SKILLS = ['build-project', 'review-fix', 'review-implement', 'security-audit', 'test-coverage', 'deps-upgrade', 'refactor', 'migrate'];

const readIf = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null);

// Checklist items and batches of one plan file. Only the Implementation Plan counts:
// the Test Cases and Definition of Done checklists are not work items.
function parsePlan(text) {
  const end = text.search(/^## (Test Cases|Verification|Definition of Done)\b/m);
  const body = end === -1 ? text : text.slice(0, end);
  const batches = [];
  let current = null;
  for (const line of body.split('\n')) {
    const heading = /^#{2,4}\s+Batch\s+([A-Za-z0-9]+)/i.exec(line);
    if (heading) {
      current = { name: heading[1], complexity: '?', total: 0, done: 0 };
      batches.push(current);
      continue;
    }
    const complexity = /^\s*\**Complexity\**\s*:\**\s*(\w+)/i.exec(line);
    if (complexity && current) current.complexity = complexity[1].toUpperCase();
    const item = /^\s*(?:[-*]|\d+\.)\s+\[( |x|X)\]\s/.exec(line);
    if (item) {
      if (!current) {
        current = { name: '-', complexity: '?', total: 0, done: 0 };
        batches.push(current);
      }
      current.total += 1;
      if (item[1] !== ' ') current.done += 1;
    }
  }
  const total = batches.reduce((n, b) => n + b.total, 0);
  const done = batches.reduce((n, b) => n + b.done, 0);
  return { batches, total, done };
}

// A design is settled once nothing in it is pending and the user (or auto mode) approved it.
function designState(file) {
  const text = readIf(file);
  if (text === null) return 'none';
  if (/PENDING Q-/.test(text)) return 'questions';
  return /^Approved:\s*(yes|auto)\b/im.test(text) ? 'settled' : 'unconfirmed';
}

function readTask(dir, name, designOff) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  const m = new RegExp(`^(\\d{8})-(${SKILLS.join('|')})-(.+)$`).exec(name);
  const planFile = PLAN_FILES.find(has) || null; // archived phases (FIX_PLAN.phase-1.md) are history, not the live plan
  const plan = planFile ? parsePlan(readIf(path.join(dir, planFile))) : null;
  const review = readIf(path.join(dir, 'REVIEW.md'));
  const verdict = review ? (/^## Verdict:\s*(\w+)/m.exec(review) || [])[1] || null : null;
  const round = review ? (/^Review round:\s*(\d+)/m.exec(review) || [])[1] || null : null;
  const questions = readIf(path.join(dir, 'QUESTIONS.md')) || '';
  const openQuestions = (questions.match(/^Status:\s*OPEN\b/gm) || []).length;
  const closed = (readIf(path.join(dir, 'CLOSED')) || '').trim().split('\n')[0] || null;
  const planText = planFile ? readIf(path.join(dir, planFile)) : '';
  const deferredBody = (/^## Deferred Phases\s*\n([\s\S]*?)(?=\n## |\n---|$)/m.exec(planText) || [])[1] || '';
  const deferred = /\S/.test(deferredBody.replace(/<!--[\s\S]*?-->/g, '')) && !/^\W*none\b/i.test(deferredBody.trim());
  const handoff = fs.readdirSync(dir).some((f) => /^HANDOFF(\.batch-[\w.-]+)?\.md$/.test(f));

  let phase;
  if (!plan) {
    const spec = readIf(path.join(dir, 'FEATURE_SPEC.md'));
    const design = designState(path.join(dir, 'DESIGN.md'));
    if (design === 'settled') phase = 'designed — plan next';
    else if (design === 'questions') phase = 'design — questions open';
    else if (design === 'unconfirmed') phase = 'design — waiting for your confirmation';
    else if (spec && !designOff && m && m[2] === 'review-implement' && /^\W*UI surface\W*:\W*yes\b/im.test(spec)) phase = 'scoped — design next';
    else if (spec) phase = 'scoped — plan next';
    else if (has('AUDIT.md') || (review && !verdict)) phase = 'audited — plan next';
    else phase = 'started — nothing written yet';
  } else if (plan.total === 0) {
    phase = 'planned — no items found in the plan';
  } else if (plan.done < plan.total) {
    const next = plan.batches.find((b) => b.done < b.total);
    phase = `building — next: Batch ${next.name} (${next.complexity})`;
  } else if (!verdict) {
    phase = 'built — review next';
  } else if (verdict === 'PASS') {
    phase = deferred ? 'phase passed — next phase to plan' : 'done — review passed';
  } else {
    phase = `review ${verdict} — fix round next`;
  }
  if (handoff) phase += ' [junior handoff waiting for senior]';
  if (has('CLOSED')) phase = `closed — ${closed || 'no reason given'}`;

  return {
    name,
    date: m ? m[1] : null,
    skill: m ? m[2] : null,
    slug: m ? m[3] : name,
    planFile,
    items: plan ? { done: plan.done, total: plan.total } : null,
    batches: plan ? plan.batches : [],
    verdict,
    reviewRound: round ? Number(round) : null,
    openQuestions,
    handoff,
    finished: has('CLOSED') || (verdict === 'PASS' && !!plan && plan.done === plan.total && !deferred),
    phase,
  };
}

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

function collect(start) {
  const root = findPipeline(start);
  if (!root) return null;
  const entries = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory());
  let designOff = false;
  try {
    const config = JSON.parse(readIf(path.join(root, 'config.json')) || '{}') || {};
    designOff = config.design === false || String(config.design || '').toLowerCase() === 'off';
  } catch {
    // unreadable config: treat design as on
  }
  const tasks = entries
    .filter((e) => e.name !== 'product')
    .map((e) => readTask(path.join(root, e.name), e.name, designOff))
    .sort((a, b) => (a.name < b.name ? 1 : -1));
  const product = fs.existsSync(path.join(root, 'product'))
    ? {
        prd: fs.existsSync(path.join(root, 'product', 'PRD.md')),
        techSpec: fs.existsSync(path.join(root, 'product', 'TECH_SPEC.md')),
        design: designState(path.join(root, 'product', 'DESIGN.md')),
      }
    : null;
  const active = (readIf(path.join(root, '.active')) || '').trim() || null;
  return { root, product, active, tasks };
}

function status(start, asJson) {
  const data = collect(start);
  if (!data) {
    console.log(asJson ? 'null' : 'No .pipeline/ folder found here or in any parent folder.');
    return;
  }
  if (asJson) return console.log(JSON.stringify(data, null, 2));

  console.log(data.root);
  if (data.product) {
    console.log(`  product: PRD.md ${data.product.prd ? 'yes' : 'no'}, TECH_SPEC.md ${data.product.techSpec ? 'yes' : 'no'}, DESIGN.md ${data.product.design}`);
  }
  if (data.active) console.log(`  active (edits by the main agent are blocked): ${data.active.split('\n')[0]}`);
  if (!data.tasks.length) return console.log('  No tasks yet.');

  const open = data.tasks.filter((t) => !t.finished);
  const closed = data.tasks.filter((t) => t.finished);
  const print = (t) => {
    const items = t.items ? `${t.items.done}/${t.items.total} items` : 'no plan';
    const batches = t.batches.length ? `, ${t.batches.filter((b) => b.done === b.total && b.total).length}/${t.batches.length} batches` : '';
    const junior = t.batches.filter((b) => b.complexity === 'MECHANICAL').length;
    const mix = t.batches.length ? `, ${junior} junior` : '';
    console.log(`  ${t.name}`);
    console.log(`      ${t.phase}`);
    console.log(`      ${items}${batches}${mix}${t.openQuestions ? `, ${t.openQuestions} open question(s)` : ''}`);
  };
  if (open.length) {
    console.log(`\nUnfinished (${open.length})`);
    open.forEach(print);
  }
  if (closed.length) {
    console.log(`\nFinished (${closed.length})`);
    closed.forEach(print);
  }
}

function readMetrics(root) {
  const text = readIf(path.join(root, 'metrics.jsonl'));
  if (!text) return [];
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // A malformed line is skipped rather than failing the whole report.
    }
  }
  return rows;
}

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a');

function summarize(rows) {
  const writers = rows.filter((r) => r.agent === 'code-writer' || r.agent === 'junior-code-writer');
  const junior = writers.filter((r) => r.agent === 'junior-code-writer');
  const firstReviews = rows.filter((r) => r.agent === 'code-reviewer' && r.mode === 'review');
  const byAgent = {};
  for (const r of rows) {
    const a = (byAgent[r.agent || 'unknown'] = byAgent[r.agent || 'unknown'] || { runs: 0, tokens: 0, ms: 0 });
    a.runs += 1;
    a.tokens += Number(r.tokens) || 0;
    a.ms += Number(r.duration_ms) || 0;
  }
  return {
    dispatches: rows.length,
    tasks: new Set(rows.map((r) => r.task)).size,
    writerRuns: writers.length,
    juniorRuns: junior.length,
    juniorShare: pct(junior.length, writers.length),
    juniorHandoffOrBlocked: pct(junior.filter((r) => r.result === 'HANDOFF' || r.result === 'BLOCKED').length, junior.length),
    blockedRate: pct(rows.filter((r) => r.result === 'BLOCKED').length, rows.length),
    firstPassReview: pct(firstReviews.filter((r) => r.verdict === 'PASS').length, firstReviews.length),
    fixRounds: rows.filter((r) => r.agent === 'code-writer' && r.mode === 'fix').length,
    parallelRuns: writers.filter((r) => r.wave !== undefined && r.wave !== null).length,
    parallelWaves: new Set(writers.filter((r) => r.wave !== undefined && r.wave !== null).map((r) => `${r.task}/${r.wave}`)).size,
    tokens: rows.reduce((n, r) => n + (Number(r.tokens) || 0), 0),
    byAgent,
  };
}

function metrics(start, asJson, taskFilter) {
  const root = findPipeline(start);
  if (!root) return console.log(asJson ? 'null' : 'No .pipeline/ folder found here or in any parent folder.');
  let rows = readMetrics(root);
  if (taskFilter) rows = rows.filter((r) => String(r.task || '').toLowerCase().includes(taskFilter.toLowerCase()));
  const s = summarize(rows);
  if (asJson) return console.log(JSON.stringify(s, null, 2));
  if (!rows.length) return console.log(`No metrics recorded in ${path.join(root, 'metrics.jsonl')}.`);

  console.log(`${path.join(root, 'metrics.jsonl')}${taskFilter ? `  (task filter: ${taskFilter})` : ''}`);
  console.log(`  dispatches:                  ${s.dispatches} across ${s.tasks} task(s)`);
  console.log(`  junior share of writer runs: ${s.juniorShare} (${s.juniorRuns} of ${s.writerRuns})`);
  console.log(`  junior blocked or handed off: ${s.juniorHandoffOrBlocked}`);
  console.log(`  blocked returns (all agents): ${s.blockedRate}`);
  console.log(`  first review passed:         ${s.firstPassReview}`);
  console.log(`  fix rounds:                  ${s.fixRounds}`);
  console.log(`  writer runs in parallel:     ${s.parallelRuns} of ${s.writerRuns}, in ${s.parallelWaves} wave(s)`);
  console.log(`  tokens recorded:             ${s.tokens.toLocaleString('en-US')}`);
  console.log('\n  agent                 runs      tokens   minutes');
  for (const [agent, a] of Object.entries(s.byAgent).sort((x, y) => y[1].tokens - x[1].tokens)) {
    console.log(`  ${agent.padEnd(20)} ${String(a.runs).padStart(5)} ${a.tokens.toLocaleString('en-US').padStart(11)} ${(a.ms / 60000).toFixed(1).padStart(9)}`);
  }
}

module.exports = { status, metrics, collect, parsePlan, summarize, SKILLS };
