#!/usr/bin/env node
// development-pipeline installer: copies the skills and sub-agents into Claude Code and/or Codex.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const PKG_ROOT = path.resolve(__dirname, '..');
const PLUGIN_DIR = path.join(PKG_ROOT, 'plugins', 'development-pipeline');
const CODEX_SRC = path.join(PKG_ROOT, 'codex');
const SKILLS = ['build-project', 'review-fix', 'review-implement', 'security-audit', 'test-coverage', 'deps-upgrade', 'refactor', 'migrate'];
const AGENTS = ['feature-scoper', 'ui-designer', 'task-planner', 'code-writer', 'junior-code-writer', 'code-reviewer'];
const VERSION = require(path.join(PKG_ROOT, 'package.json')).version;

const HELP = `development-pipeline v${VERSION}

Usage:
  npx development-pipeline [install] [options]
  npx development-pipeline uninstall [options]
  npx development-pipeline status [--json] [--dir <path>]
  npx development-pipeline metrics [--json] [--task <name>] [--dir <path>]
  npx development-pipeline capacity [--plan <file>] [--set auto|off|<1-4>]

Views (read-only, run inside a repo that has a .pipeline/ folder):
  status            Every pipeline task and the phase it is in
  metrics           Summary of .pipeline/metrics.jsonl: junior share, blocked and
                    handoff rates, first-pass review rate, tokens per agent
  capacity          How many writers the skills will run at once here, and why.
                    --set changes it for this repo (.pipeline/config.json)

Targets (default: every tool found on this machine; both if neither is found):
  --claude          Claude Code  (~/.claude/skills, ~/.claude/agents)
  --codex           Codex        ($CODEX_HOME or ~/.codex)

Options:
  --project         Claude Code only: install into ./.claude in the current directory
  --force           Overwrite skills/agents that already exist with the same name
  --hooks           Codex only: add the delegation guard to hooks.json (experimental).
                    Claude Code needs no flag: the guard ships inside each skill
  --usage           Claude Code only: record your usage limits from the status line so
                    parallel writers are sized to what is left. Wraps your current
                    status line (it keeps showing); removed again by uninstall
  -h, --help        Show this help
  -v, --version     Show the version

Skills installed: ${SKILLS.join(', ')}
Agents installed: ${AGENTS.join(', ')}
`;

function parseArgs(argv) {
  const opts = { cmd: 'install', claude: false, codex: false, project: false, force: false, json: false, dir: process.cwd(), task: null, plan: null, set: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === 'install' || a === 'uninstall' || a === 'status' || a === 'metrics' || a === 'capacity') opts.cmd = a;
    else if (a === '--json') opts.json = true;
    else if (a === '--dir' || a === '--task' || a === '--plan' || a === '--set') {
      const value = argv[++i];
      if (!value) throw new Error(`${a} needs a value\n\n${HELP}`);
      opts[a.slice(2)] = value;
    }
    else if (a === '--claude') opts.claude = true;
    else if (a === '--codex') opts.codex = true;
    else if (a === '--project') opts.project = true;
    else if (a === '--force' || a === '-f') opts.force = true;
    else if (a === '--hooks') opts.hooks = true;
    else if (a === '--usage') opts.usage = true;
    else if (a === '-h' || a === '--help') opts.cmd = 'help';
    else if (a === '-v' || a === '--version') opts.cmd = 'version';
    else throw new Error(`Unknown argument: ${a}\n\n${HELP}`);
  }
  return opts;
}

function claudeDir(project) {
  return project ? path.join(process.cwd(), '.claude') : path.join(os.homedir(), '.claude');
}

function codexDir() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

function pickTargets(opts) {
  if (opts.claude || opts.codex) return opts;
  const hasClaude = fs.existsSync(claudeDir(false));
  const hasCodex = fs.existsSync(codexDir());
  return { ...opts, claude: hasClaude || !hasCodex, codex: hasCodex || !hasClaude };
}

// The plugin build refers to agents as "development-pipeline:<name>". A plain ~/.claude
// install registers them without the prefix, so strip it and the note that explains it.
// The guard hook's path uses ${CLAUDE_PLUGIN_ROOT}, which only a plugin install defines, so
// write the real install path instead.
function toStandaloneClaudeSkill(text, skillsDir) {
  return text
    .replace(/\n> \*\*Agent names:\*\*[\s\S]*?\n\n/, '\n\n')
    .replace(/development-pipeline:/g, '')
    .split('${CLAUDE_PLUGIN_ROOT}/skills').join(skillsDir.split(path.sep).join('/'));
}

const GUARD_MARK = 'pipeline-guard.js';

// Codex hooks live in one user-level file, so merge our entries in and leave the rest alone.
function codexHookEntries(root) {
  const guard = path.join(root, 'skills', 'build-project', GUARD_MARK).split(path.sep).join('/');
  const handler = { type: 'command', command: `node "${guard}" --codex` };
  return {
    PreToolUse: { matcher: '^(apply_patch|Edit|Write)$', hooks: [handler] },
    SubagentStart: { hooks: [handler] },
    SubagentStop: { hooks: [handler] },
  };
}

function withoutGuard(groups) {
  return (groups || []).filter((g) => !JSON.stringify(g).includes(GUARD_MARK));
}

function writeCodexHooks(root, install) {
  const file = path.join(root, 'hooks.json');
  let data = {};
  if (fs.existsSync(file)) {
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      throw new Error(`${file} is not valid JSON; fix or remove it, then re-run with --hooks.`);
    }
  } else if (!install) return false;
  data.hooks = data.hooks || {};
  const entries = codexHookEntries(root);
  for (const event of Object.keys(entries)) {
    const kept = withoutGuard(data.hooks[event]);
    if (install) kept.push(entries[event]);
    if (kept.length) data.hooks[event] = kept;
    else delete data.hooks[event];
  }
  writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
  return true;
}

// The status-line recorder is the only way to learn how much of the usage limit is left.
// It replaces the status-line command with a wrapper that saves the numbers and then runs
// the command that was there before, which is kept so uninstall can put it back.
function writeUsageRecorder(install) {
  const home = path.join(os.homedir(), '.claude');
  const dir = path.join(home, 'development-pipeline');
  const script = path.join(dir, 'usage-statusline.js');
  const saved = path.join(dir, 'statusline.json');
  const file = path.join(home, 'settings.json');
  let settings = {};
  if (fs.existsSync(file)) {
    try {
      settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      throw new Error(`${file} is not valid JSON; fix it, then re-run with --usage.`);
    }
  } else if (!install) return false;
  const ours = (s) => !!s && typeof s.command === 'string' && s.command.includes('usage-statusline.js');
  if (install) {
    writeFile(script, fs.readFileSync(path.join(__dirname, 'usage-statusline.js')));
    if (!ours(settings.statusLine)) {
      const previous = settings.statusLine || null;
      writeFile(saved, `${JSON.stringify({ command: previous && previous.command ? previous.command : null, statusLine: previous }, null, 2)}\n`);
    }
    settings.statusLine = { ...(settings.statusLine || {}), type: 'command', command: `node "${script.split(path.sep).join('/')}"` };
  } else {
    if (!ours(settings.statusLine)) return false;
    let previous = null;
    try {
      previous = JSON.parse(fs.readFileSync(saved, 'utf8')).statusLine;
    } catch {
      // Nothing was saved: there was no status line before.
    }
    if (previous) settings.statusLine = previous;
    else delete settings.statusLine;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  writeFile(file, `${JSON.stringify(settings, null, 2)}\n`);
  return true;
}

function writeFile(dest, content) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
}

function copyDir(src, dest, transform) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d, transform);
    else if (transform && entry.name === 'SKILL.md') writeFile(d, transform(fs.readFileSync(s, 'utf8')));
    else fs.copyFileSync(s, d);
  }
}

// A skill folder is ours when it carries pipeline-core.md. The original three names are
// always ours; the newer names are common words ("refactor", "migrate"), so a folder of the
// same name that lacks the marker is the user's own skill and is never touched.
const ORIGINAL = ['build-project', 'review-fix', 'review-implement'];
function foreignSkill(dest) {
  return fs.existsSync(dest) && !ORIGINAL.includes(path.basename(dest)) && !fs.existsSync(path.join(dest, 'pipeline-core.md'));
}

// Returns true when the item may be written; records a skip otherwise.
function claim(dest, force, report) {
  if (path.basename(path.dirname(dest)) === 'skills' && foreignSkill(dest)) {
    report.foreign.push(dest);
    return false;
  }
  if (fs.existsSync(dest) && !force) {
    report.skipped.push(dest);
    return false;
  }
  fs.rmSync(dest, { recursive: true, force: true });
  report.written.push(dest);
  return true;
}

function installClaude(opts, report) {
  const root = claudeDir(opts.project);
  for (const s of SKILLS) {
    const dest = path.join(root, 'skills', s);
    if (claim(dest, opts.force, report)) {
      copyDir(path.join(PLUGIN_DIR, 'skills', s), dest, (t) => toStandaloneClaudeSkill(t, path.join(root, 'skills')));
    }
  }
  for (const a of AGENTS) {
    const dest = path.join(root, 'agents', `${a}.md`);
    if (claim(dest, opts.force, report)) writeFile(dest, fs.readFileSync(path.join(PLUGIN_DIR, 'agents', `${a}.md`)));
  }
  return root;
}

function installCodex(opts, report) {
  const root = codexDir();
  const agentsDir = path.join(root, 'agents');
  const agentsPath = agentsDir.split(path.sep).join('/');
  for (const s of SKILLS) {
    const dest = path.join(root, 'skills', s);
    if (claim(dest, opts.force, report)) {
      copyDir(path.join(CODEX_SRC, 'skills', s), dest, (t) => t.split('{{CODEX_AGENTS_DIR}}').join(agentsPath));
    }
  }
  for (const a of AGENTS) {
    const dest = path.join(agentsDir, `${a}.toml`);
    if (claim(dest, opts.force, report)) writeFile(dest, fs.readFileSync(path.join(CODEX_SRC, 'agents', `${a}.toml`)));
  }
  if (opts.hooks) {
    writeCodexHooks(root, true);
    report.notes.push(`Codex: delegation guard added to ${path.join(root, 'hooks.json')}. Run /hooks in Codex and trust it, or Codex will skip it.`);
  }
  return root;
}

function uninstall(root, agentExt, report) {
  const targets = [
    ...SKILLS.map((s) => path.join(root, 'skills', s)),
    ...AGENTS.map((a) => path.join(root, 'agents', `${a}${agentExt}`)),
  ];
  for (const t of targets) {
    if (path.basename(path.dirname(t)) === 'skills' && foreignSkill(t)) {
      report.foreign.push(t);
      continue;
    }
    if (fs.existsSync(t)) {
      fs.rmSync(t, { recursive: true, force: true });
      report.written.push(t);
    }
  }
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  if (opts.cmd === 'help') return console.log(HELP);
  if (opts.cmd === 'version') return console.log(VERSION);
  if (opts.cmd === 'status') return require('./status').status(opts.dir, opts.json);
  if (opts.cmd === 'metrics') return require('./status').metrics(opts.dir, opts.json, opts.task);
  if (opts.cmd === 'capacity') {
    const args = [...(opts.plan ? [opts.plan] : []), ...(opts.set ? ['--set', opts.set] : []), ...(opts.codex ? ['--codex'] : [])];
    return require(path.join(PLUGIN_DIR, 'skills', 'build-project', 'pipeline-capacity.js')).main(args, opts.dir);
  }
  if (opts.project && opts.codex) {
    console.error('--project applies to Claude Code only; run --codex separately without it.');
    process.exit(1);
  }

  opts = pickTargets(opts);
  const report = { written: [], skipped: [], notes: [], foreign: [] };
  const done = [];

  if (opts.cmd === 'uninstall') {
    if (opts.claude) {
      uninstall(claudeDir(opts.project), '.md', report);
      if (!opts.project && writeUsageRecorder(false)) report.written.push('status-line usage recorder (your earlier status line is restored)');
      done.push('Claude Code');
    }
    if (opts.codex) {
      uninstall(codexDir(), '.toml', report);
      writeCodexHooks(codexDir(), false);
      done.push('Codex');
    }
    console.log(`Removed ${report.written.length} item(s) from ${done.join(' and ')}.`);
    report.written.forEach((p) => console.log(`  - ${p}`));
    report.foreign.forEach((p) => console.log(`  left alone (not installed by this package): ${p}`));
    return;
  }

  if (opts.claude) done.push(`Claude Code -> ${installClaude(opts, report)}`);
  if (opts.claude && opts.usage) {
    writeUsageRecorder(true);
    report.notes.push('Claude Code: the status line now records your usage limits to ~/.claude/pipeline-usage.json. Your earlier status line still shows.');
  }
  if (opts.codex) done.push(`Codex -> ${installCodex(opts, report)}`);

  console.log(`development-pipeline v${VERSION}`);
  done.forEach((d) => console.log(`  ${d}`));
  if (report.skipped.length) {
    console.log(`\nSkipped ${report.skipped.length} item(s) that already exist (re-run with --force to overwrite):`);
    report.skipped.forEach((p) => console.log(`  - ${p}`));
  }
  if (report.foreign.length) {
    console.log(`\nNot installed: ${report.foreign.length} skill folder(s) with the same name already exist and are not from this package.`);
    console.log('Rename or remove yours to install these:');
    report.foreign.forEach((p) => console.log(`  - ${p}`));
  }
  report.notes.forEach((n) => console.log(`\n${n}`));
  console.log(`\nRestart Claude Code / Codex, then run one of: ${SKILLS.map((s) => `/${s}`).join(', ')}`);
  console.log('(in Codex, use $ instead of /).');
}

main();
