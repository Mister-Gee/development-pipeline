#!/usr/bin/env node
// Generates the Codex port (codex/agents/*.toml, codex/skills/*) from the Claude Code
// sources in plugins/development-pipeline, so the two never drift apart.
//
//   node scripts/build-codex.js          write the files
//   node scripts/build-codex.js --check  exit 1 if any generated file is out of date
//
// Edit the Claude sources or the templates in scripts/codex-templates/, then re-run.
// Never edit the generated files by hand.
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PLUGIN = path.join(ROOT, 'plugins', 'development-pipeline');
const CODEX = path.join(ROOT, 'codex');
const TEMPLATES = path.join(__dirname, 'codex-templates');
const SKILLS = ['build-project', 'review-fix', 'review-implement', 'security-audit', 'test-coverage', 'deps-upgrade', 'refactor', 'migrate'];

// Codex model per agent. Edit here, not in the generated TOML.
const AGENTS = {
  'feature-scoper': { model: 'gpt-6-luna', effort: 'high' },
  'ui-designer': { model: 'gpt-6-sol', effort: 'medium' },
  'task-planner': { model: 'gpt-6-sol', effort: 'medium' },
  'code-writer': { model: 'gpt-6-sol', effort: 'low' },
  'junior-code-writer': { model: 'gpt-6-luna', effort: 'high' },
  'code-reviewer': { model: 'gpt-6-astra', effort: 'low' },
};

const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

function parse(md) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(md); // hooks: in the frontmatter are Claude-only and dropped
  if (!m) throw new Error('missing frontmatter');
  const field = (k) => {
    const f = new RegExp(`^${k}: (.*)$`, 'm').exec(m[1]);
    if (!f) throw new Error(`missing ${k}`);
    return f[1].trim();
  };
  return { name: field('name'), description: field('description'), body: m[2].replace(/^\n+/, '') };
}

// Replace a markdown section (heading line through the line before the next heading of the
// same or higher level, or a horizontal rule) with new text.
function replaceSection(text, heading, replacement) {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`section not found: ${heading}`);
  const level = heading.match(/^#+/)[0].length;
  const rest = text.slice(start + 1 + heading.length);
  const end = new RegExp(`\\n(?:#{1,${level}} |---\\n)`).exec(rest);
  const tail = end ? rest.slice(end.index) : '';
  return `${text.slice(0, start + 1)}${replacement.trim()}\n${tail}`;
}

function must(text, pattern, replacement, label) {
  const out = text.replace(pattern, replacement);
  if (out === text) throw new Error(`pattern did not match: ${label}`);
  return out;
}

// Wording that differs between the two tools, applied to every generated file.
function common(text) {
  return text
    .replace(/`CLAUDE\.md`/g, '`AGENTS.md` / `CLAUDE.md`')
    .replace(/`AskUserQuestion`/g, 'the available user-input mechanism')
    .replace(/via the Agent tool/g, 'via Codex collaboration subagent tools')
    .replace(/an Agent tool call to/g, 'a `spawn_agent` call to');
}

function buildAgent(name) {
  const src = parse(read(path.join(PLUGIN, 'agents', `${name}.md`)));
  const body = common(src.body).trimEnd();
  if (body.includes("'''")) throw new Error(`${name}: body contains ''' and cannot be a TOML literal string`);
  const protocol = read(path.join(TEMPLATES, 'worker-protocol.md')).trim();
  const { model, effort } = AGENTS[name];
  return [
    `name = ${JSON.stringify(src.name)}`,
    `description = ${JSON.stringify(src.description)}`,
    `model = ${JSON.stringify(model)}`,
    `model_reasoning_effort = ${JSON.stringify(effort)}`,
    `developer_instructions = '''`,
    protocol,
    '',
    '---',
    '',
    body,
    `'''`,
    '',
  ].join('\n');
}

const NO_TAKEOVER = `- No exception permits inline takeover of delegated scope. If the Codex collaboration subagent
  tools are unavailable or two genuinely independent launches fail, stop with \`TOOL_FAILURE\`
  for execution or provider failures, \`BLOCKED\` for domain or task blockers, or \`UNVERIFIABLE\`
  for an incomplete independent review. The orchestrator must not offer inline takeover; preserve
  partial diffs and artifacts for a future delegated continuation.`;

const GATE_NOTE = `This gate is the **only** exception to the no-inline-takeover rule in the Codex delegation
contract above, and it applies only before any sub-agent has been dispatched. Once the
pipeline has started, the contract holds in full.`;

function buildSkill(name) {
  const src = parse(read(path.join(PLUGIN, 'skills', name, 'SKILL.md')));
  const contract = read(path.join(TEMPLATES, 'contract.md')).trim();
  let body = src.body;
  body = must(body, /\n> \*\*Agent names:\*\*[\s\S]*?\n\n/, `\n${contract}\n\n`, `${name}: agent-names note`);
  body = must(
    body,
    /Agent\(subagent_type: "development-pipeline:([a-z-]+)", prompt: ([^)]*)\)/g,
    (_, agent, prompt) =>
      `spawn_agent(task_name: "${agent.replace(/-/g, '_')}_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: ${prompt}, fork_turns: "none")`,
    `${name}: Agent() calls`,
  );
  body = must(
    body,
    /- The only exception is when the Agent tool is unavailable or a launch fails twice;\s+then\s+say so explicitly to the user before doing anything inline\./,
    NO_TAKEOVER,
    `${name}: inline exception`,
  );
  // Append the Codex note to the end of the Gate 0 section.
  body = must(body, /(\n## Gate 0[^\n]*\n[\s\S]*?)(\n## )/, (_, gate, next) => `${gate}\n${GATE_NOTE}\n${next}`, `${name}: Gate 0`);
  const description = `${src.description} Explicitly trigger when the user invokes $${name} or asks to continue the ${name} workflow.`;
  return `---\nname: ${src.name}\ndescription: ${JSON.stringify(description)}\n---\n\n${common(body)}`;
}

const GUARD = `## Delegation guard (\`.pipeline/.active\`)

If the package was installed with \`--hooks\` and the hook was trusted with \`/hooks\`, a
guard runs before every file edit. While the marker file \`.pipeline/.active\` exists and no
sub-agent is running, it refuses edits to anything outside \`.pipeline/\`. Codex does not
tell the hook which agent made a call, so the guard cannot stop you editing while a worker
is running: the Delegation Contract above still binds you then.

- **Write the marker** as soon as the task folder is chosen, and again whenever you resume:
  \`printf '%s\\n' "<task folder name>" > .pipeline/.active\`
- **Remove it** (\`rm -f .pipeline/.active\`) when the task's review passes, when you stop
  for a user decision, and when the user chooses to work directly at Gate 0.
- **If the guard refuses you**, dispatch a writer. Do not route around it with shell commands.
- **If a worker reports its own edits were refused**, create \`.pipeline/.guard-off\`, tell
  the user, and re-dispatch.

The marker is ignored when it is more than a day old.`;

const CONTINUE = `### Continue an agent instead of starting a new one

In Codex, don't. Every dispatch is a fresh worker with a new task label (see the delegation
contract in this skill), because a finished worker cannot be relied on to resume. Wherever
these rules say "continue the same writer" or "continue the same reviewer", launch a fresh
worker in the same role with the new \`MODE\` and \`SCOPE\`. Nothing is lost: the files are
the state, and \`QUESTIONS.md\` carries every answer.`;

const RESERVE = `### Leave room for the user (interactive phases only)

A batch of questions you wrote can only surface forks *you* already thought of. So when an
interactive phase (build-project's \`brainstorm\` and \`spec\`, review-implement's \`scope\`,
review-fix's fix-choice questions) puts several questions to the user at once, end with one
open question: "Anything I haven't asked about — a concern, a constraint, or a question of
your own?" If the user raises something, resolve it before moving to the next phase.`;

function buildCore() {
  let core = read(path.join(PLUGIN, 'skills', 'build-project', 'pipeline-core.md'));
  core = replaceSection(core, '## Delegation guard (`.pipeline/.active`)', GUARD);
  core = replaceSection(core, '### Continue an agent instead of starting a new one', CONTINUE);
  core = replaceSection(core, '### Reserve a slot for the user (interactive phases only)', RESERVE);
  core = must(
    core,
    'Every dispatch starts with these lines, then at most a few sentences of task-specific\ndirection:',
    'After the `ROLE:` and `PARENT_TASK:` lines the delegation contract in this skill requires,\nevery dispatch carries these lines, then at most a few sentences of task-specific direction:',
    'core: dispatch intro',
  );
  core = must(
    core,
    'pipeline-capacity.js" "<TASK_DIR>/<plan file>"`',
    'pipeline-capacity.js" "<TASK_DIR>/<plan file>" --codex`',
    'core: capacity command',
  );
  core = must(
    core,
    /and, on `auto`, how much of the usage\nlimit is already spent — three writers with plenty left, two past half, one when a limit is\nclose\./,
    'Codex gives a skill no way to read how much usage is left, so `auto` means two writers.\nNever dispatch more workers at once than `agents.max_concurrent_threads_per_session` in the\nCodex config allows.',
    'core: capacity sizing',
  );
  core = must(core, '<path to FEATURE_SPEC.md or TECH_SPEC.md>"`', '<path to FEATURE_SPEC.md or TECH_SPEC.md>" --codex`', 'core: design command');
  core = must(core, 'REASON: 5-hour limit 41% used, 7-day limit 22% used', 'REASON: no recent usage reading, so the default of 2', 'core: capacity example');
  core = must(core, 'together — 41% of\n   the 5-hour limit used`', 'together — default of 2`', 'core: wave announcement');
  core = must(core, "each agent's `model:` frontmatter", "each agent's `model` line in its TOML file", 'core: model config');
  return common(core);
}

// Files every skill folder carries a copy of. build-project holds the source.
const SHARED = ['pipeline-core.md', 'pipeline-guard.js', 'pipeline-capacity.js', 'pipeline-design.js', 'pipeline-design-lint.js', 'design-checklist.md', 'design-antislop.md', 'design-motion.md', 'design-game.md'];

function outputs() {
  const out = new Map();
  for (const f of SHARED) {
    const src = read(path.join(PLUGIN, 'skills', 'build-project', f));
    for (const s of SKILLS.slice(1)) out.set(path.join(PLUGIN, 'skills', s, f), src);
  }
  for (const a of Object.keys(AGENTS)) out.set(path.join(CODEX, 'agents', `${a}.toml`), buildAgent(a));
  const core = buildCore();
  for (const s of SKILLS) {
    const skill = buildSkill(s).replace(/\*\*Reserve a slot\s+for the user\*\*/g, '**Leave room for the user**');
    out.set(path.join(CODEX, 'skills', s, 'SKILL.md'), skill);
    out.set(path.join(CODEX, 'skills', s, 'pipeline-core.md'), core);
    for (const f of SHARED.slice(1)) out.set(path.join(CODEX, 'skills', s, f), read(path.join(PLUGIN, 'skills', 'build-project', f)));
  }
  return out;
}

function main() {
  const check = process.argv.includes('--check');
  const stale = [];
  for (const [file, content] of outputs()) {
    const current = fs.existsSync(file) ? read(file) : null;
    if (current === content) continue;
    stale.push(path.relative(ROOT, file));
    if (!check) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
  }
  if (check && stale.length) {
    console.error(`Codex port is out of date (run: node scripts/build-codex.js):\n  ${stale.join('\n  ')}`);
    process.exit(1);
  }
  console.log(check ? 'Codex port is up to date.' : `Wrote ${stale.length} file(s).${stale.map((f) => `\n  ${f}`).join('')}`);
}

main();
