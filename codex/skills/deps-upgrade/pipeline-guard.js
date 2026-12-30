#!/usr/bin/env node
// Delegation guard for the development-pipeline skills. Runs as a PreToolUse hook on the
// file-editing tools (and, with --codex, on SubagentStart / SubagentStop).
//
// While a pipeline is active (the orchestrator wrote .pipeline/.active), it refuses:
//   - edits by the MAIN agent to anything outside .pipeline/   -> "delegate to a writer"
//   - edits by the planner, scoper or reviewer outside .pipeline/ -> "you are read-only"
// Everything else passes. It fails open: any error, missing marker or stale marker allows
// the edit, so a bug here can never lock a session. Creating .pipeline/.guard-off turns it off.
//
// It does not see edits made through shell commands (sed, echo >, git apply).
'use strict';

const fs = require('fs');
const path = require('path');

const STALE_MS = 24 * 60 * 60 * 1000;
const READ_ONLY_AGENTS = ['task-planner', 'feature-scoper', 'ui-designer', 'code-reviewer'];
const CODEX = process.argv.includes('--codex');

function findPipeline(start) {
  let dir = path.resolve(start);
  for (;;) {
    const p = path.join(dir, '.pipeline');
    try {
      if (fs.statSync(p).isDirectory()) return p;
    } catch {
      // keep walking up
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// File paths a tool call will write to. Claude Code: file_path / notebook_path.
// Codex: apply_patch carries a patch whose headers name the files.
function targets(input) {
  const ti = input.tool_input || {};
  const out = [];
  if (typeof ti.file_path === 'string') out.push(ti.file_path);
  if (typeof ti.notebook_path === 'string') out.push(ti.notebook_path);
  if (typeof ti.command === 'string' && /apply_patch|\*\*\* Begin Patch/.test(`${input.tool_name} ${ti.command}`)) {
    const re = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm;
    let m;
    while ((m = re.exec(ti.command))) out.push(m[1].trim());
  }
  return out;
}

function inside(file, dir) {
  const rel = path.relative(dir, file);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }),
  );
  process.exit(0);
}

// Codex does not tell a PreToolUse hook which agent made the call, so track running
// sub-agents in a file and treat "at least one running" as "may be a sub-agent".
function trackSubagent(pipeline, input) {
  const file = path.join(pipeline, '.agents');
  // Several workers can start in the same instant, so never read-modify-write: append one
  // line per event and count. A log left over from an old session is discarded first.
  const start = input.hook_event_name === 'SubagentStart';
  try {
    if (start && Date.now() - fs.statSync(file).mtimeMs > STALE_MS) fs.unlinkSync(file);
  } catch {
    // no file yet
  }
  fs.appendFileSync(file, start ? '+\n' : '-\n');
}

function subagentRunning(pipeline) {
  try {
    const file = path.join(pipeline, '.agents');
    if (Date.now() - fs.statSync(file).mtimeMs > STALE_MS) return false;
    const events = fs.readFileSync(file, 'utf8').split('\n');
    return events.filter((e) => e === '+').length > events.filter((e) => e === '-').length;
  } catch {
    return false;
  }
}

function run(input) {
  const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const pipeline = findPipeline(cwd);
  if (!pipeline) return;

  if (fs.existsSync(path.join(pipeline, '.guard-off'))) return; // manual off switch

  const marker = path.join(pipeline, '.active');
  let task;
  try {
    if (Date.now() - fs.statSync(marker).mtimeMs > STALE_MS) return;
    task = fs.readFileSync(marker, 'utf8').split('\n')[0].trim() || 'a pipeline task';
  } catch {
    return; // no marker: no pipeline is running
  }

  const event = input.hook_event_name;
  if (event === 'SubagentStart' || event === 'SubagentStop') {
    if (CODEX) trackSubagent(pipeline, input);
    return;
  }
  if (event && event !== 'PreToolUse') return;

  const files = targets(input).map((f) => path.resolve(cwd, f));
  if (!files.length) return;
  const repo = path.dirname(pipeline);
  const outside = files.filter((f) => !inside(f, pipeline) && f !== path.join(repo, '.gitignore'));
  if (!outside.length) return;
  const shown = path.relative(repo, outside[0]) || outside[0];

  const agentType = String(input.agent_type || '').split(':').pop();
  const isSubagent = Boolean(input.agent_id) || (CODEX && subagentRunning(pipeline));

  if (isSubagent) {
    if (READ_ONLY_AGENTS.includes(agentType)) {
      deny(`${agentType} is read-only on source files: it may only write inside .pipeline/. Refused: ${shown}. Record what you found in your pipeline file instead.`);
    }
    return;
  }

  deny(
    `Pipeline active (${task}): the orchestrator does not edit source files. Refused: ${shown}. ` +
      'Dispatch code-writer or junior-code-writer for this change (see Batch routing in pipeline-core.md). ' +
      'You may edit files inside .pipeline/. If the user chose to work directly, delete .pipeline/.active first.',
  );
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  try {
    run(JSON.parse(raw || '{}'));
  } catch {
    // fail open
  }
  process.exit(0);
});
