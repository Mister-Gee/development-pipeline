#!/usr/bin/env node
// Lists lines a task added that match a known "generic look" pattern, for the reviewer.
//
//   node pipeline-design-lint.js "<TASK_DIR>" [--dir <repo>]
//
// Compares the tree the task started from (<TASK_DIR>/baseline-tree.txt; the last commit
// when missing; nothing when the repo has no commit yet) with a snapshot of the working
// tree, looks only at added lines in interface files, and writes
// <TASK_DIR>/design-lint.txt:
//
//   LINT: 4 candidates in 2 files
//   src/app/page.tsx:12  gradient-text  gradient-filled text
//
// Only the first line is printed; the rest is for the reviewer, in the file.
// Every line is a candidate, not a finding: a search cannot tell a brand colour from a
// default one. The reviewer checks each against the design. No source file is changed,
// nothing is downloaded, and any failure prints "LINT: unavailable" and exits 0, so a
// review never depends on this script.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const MAX_LINES = 80;
const MAX_PER_RULE = 8;
// Kinds of file: m = web markup, s = styles, j = scripts, n = native interface code.
const MARKUP = /\.(jsx|tsx|vue|svelte|astro|html?|mdx|erb|php|ejs|hbs|twig|liquid|cshtml|razor)$/i;
const STYLE = /\.(css|scss|sass|less|styl)$/i;
const SCRIPT = /\.(js|mjs|cjs|ts|mts)$/i;
const NATIVE = /\.(dart|swift|kt|xaml)$/i;
const SKIP = /(^|\/)(node_modules|\.pipeline)\/|\.min\.|\.(test|spec|stories)\.|(^|\/)__tests__\//i;

const FOCUS_KEPT = /focus-visible|focus:ring|focus:outline|focus:border|focus-within|box-shadow/;
// Each rule: id, kinds it applies to, a pattern or a test on one added line, message.
const RULES = [
  ['transition-all', 'ms', /\btransition-all\b|transition(-property)?\s*:\s*all\b/, 'animates every property; name the properties'],
  ['purple-gradient', 'ms', /\b(from|via|to)-(purple|violet|indigo|fuchsia)-\d+\b|gradient\([^)]*(purple|violet|indigo|#6366f1|#8b5cf6|#a855f7|#7c3aed)/i, 'purple or indigo gradient'],
  ['gradient-text', 'ms', /bg-clip-text|background-clip\s*:\s*text/, 'gradient-filled text'],
  ['glow', 'ms', /shadow-\[0_0_|drop-shadow-\[0_0_|\bshadow-(purple|violet|indigo|blue|pink|cyan|fuchsia)-\d+\/|box-shadow\s*:\s*0\s+0\s+\d{2,}px/, 'coloured glow'],
  ['glass', 'ms', /\bbackdrop-blur(-\w+)?\b|backdrop-filter\s*:\s*blur/, 'blurred translucent surface'],
  ['eyebrow', 'ms', /\buppercase\b.*\btracking-(wide|wider|widest)\b|\btracking-(wide|wider|widest)\b.*\buppercase\b/, 'tracked upper-case label'],
  ['hover-scale', 'm', /\bhover:(scale-1(0[2-9]|[1-9]\d)|-translate-y-[1-9])\b/, 'lift or scale on hover'],
  ['loop', 'm', /\banimate-(bounce|ping)\b/, 'looping attention animation'],
  ['off-scale-spacing', 'm', /(^|[\s"'`:])-?(([mp][trblxyse]?)|((gap|space)(-[xy])?))-\[\d+(\.\d+)?px\]/, 'spacing value that is not on the scale'],
  ['from-zero', 'msj', /\bscale-0\b|scale\(\s*0\s*\)|\bscale\s*:\s*0\s*[,}]/, 'enters from scale 0'],
  ['ease-in', 'ms', /\bease-in\b(?!-)/, 'ease-in on interface motion'],
  ['slow', 'ms', /\bduration-(700|1000)\b|\bduration-\[\d{4,}ms\]/, 'interface motion of 700ms or more'],
  ['focus-removed', 'ms', (t) => /\boutline-none\b|outline\s*:\s*(none|0)\b/.test(t) && !FOCUS_KEPT.test(t), 'focus outline removed; check it is replaced'],
  ['default-font', 'msj', /font-family\s*:\s*['"]?(Inter|Roboto|Arial|Poppins|Open Sans|Lato)\b|\b(Inter|Roboto|Poppins|Open_Sans|Lato)\s*\(\s*\{/, 'default typeface'],
  ['emoji', 'mn', /\p{Emoji_Presentation}/u, 'emoji in the interface'],
  ['hype', 'mn', /\b(seamless(ly)?|supercharge[ds]?|unleash|unlock (the|your) (full |true )?(power|potential)|elevate your|revolutioni[sz]e[ds]?|next-generation|cutting-edge|game-chang\w+|effortless(ly)?|blazing(ly)? fast)\b/i, 'hype word in copy'],
  ['invented-proof', 'mn', /\b(trusted|loved|used|chosen)\s+by\s+(over\s+|more than\s+)?\d[\d,.]*\s*[kKmM]?\+?|\b\d[\d,.]*\s*[kKmM]?\+\s+(happy\s+)?(customers|users|teams|developers|companies|businesses)\b/i, 'a usage claim; check the spec supplies it'],
  ['placeholder', 'mn', /lorem ipsum|all rights reserved/i, 'placeholder or stock text'],
  // 3D scenes: names that changed in recent three.js releases, and one common slip.
  ['three-changed', 'mj', /\b(PCFSoftShadowMap|GTAOPass|SSAOPass|Water2|Refractor|SubsurfaceScatteringShader)\b/, 'changed in recent three.js releases; confirm it exists in the installed version'],
  ['pixel-ratio', 'mj', /setPixelRatio\(\s*(window\.)?devicePixelRatio\s*\)/, 'device pixel ratio not capped'],
];

function kind(file) {
  if (SKIP.test(file)) return '';
  if (MARKUP.test(file)) return 'm';
  if (STYLE.test(file)) return 's';
  if (SCRIPT.test(file)) return 'j';
  if (NATIVE.test(file)) return 'n';
  return '';
}

function git(cwd, args, extra) {
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'ignore'],
    input: '',
    ...extra,
  });
}

// The working tree as a tree object, tracked and untracked files alike, without touching
// the real index (the same snapshot the reviewer takes).
function snapshot(repo, hasHead) {
  const gitDir = path.resolve(repo, git(repo, ['rev-parse', '--git-dir']).trim());
  const index = path.join(gitDir, `pipeline-lint-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    fs.rmSync(index, { force: true });
    if (hasHead) git(repo, ['read-tree', 'HEAD'], { env });
    git(repo, ['add', '-A'], { env });
    return git(repo, ['write-tree'], { env }).trim();
  } finally {
    fs.rmSync(index, { force: true });
    fs.rmSync(`${index}.lock`, { force: true });
  }
}

// Added lines between two trees, as [{ file, line, text }]. Hunk sizes are counted, so a
// content line that happens to start with "+++" or "---" is never taken for a header.
function addedLines(repo, base, tree) {
  const out = [];
  const diff = git(repo, ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', base, tree, '--']);
  let file = null;
  let oldLeft = 0;
  let newLeft = 0;
  let n = 0;
  for (const raw of diff.split('\n')) {
    if (oldLeft > 0 && raw.startsWith('-')) {
      oldLeft--;
    } else if (newLeft > 0 && raw.startsWith('+')) {
      newLeft--;
      if (file) out.push({ file, line: n, text: raw.slice(1).replace(/\r$/, '') });
      n++;
    } else if (raw.startsWith('diff --git ')) {
      file = null;
      oldLeft = newLeft = 0;
    } else if (raw.startsWith('+++ ')) {
      // git ends a name that contains spaces with a tab
      file = raw.startsWith('+++ b/') ? raw.slice(6).replace(/[\t\r]+$/, '') : null;
    } else if (raw.startsWith('@@')) {
      const m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
      if (!m) continue;
      oldLeft = m[1] === undefined ? 1 : Number(m[1]);
      newLeft = m[3] === undefined ? 1 : Number(m[3]);
      n = Number(m[2]);
    }
  }
  return out;
}

function lint(lines) {
  const hits = [];
  const perRule = new Map();
  for (const { file, line, text } of lines) {
    const k = kind(file);
    if (!k || text.length > 2000) continue;
    for (const [id, where, test, msg] of RULES) {
      if (!where.includes(k)) continue;
      if (!(typeof test === 'function' ? test(text) : test.test(text))) continue;
      const count = (perRule.get(id) || 0) + 1;
      perRule.set(id, count);
      if (count <= MAX_PER_RULE) hits.push({ file, line, id, msg });
    }
  }
  return { hits, perRule };
}

// A file name is the one thing in the output that comes from the repo. Keep the characters
// a path needs and turn anything else into "?", so a name cannot read as an instruction.
const safePath = (p) => p.replace(/[^\w./@()[\]+-]/g, '?').slice(0, 200);

function report(dir, task) {
  const repo = git(dir, ['rev-parse', '--show-toplevel']).trim();
  let hasHead = true;
  try {
    git(repo, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  } catch {
    hasHead = false;
  }
  // With no baseline: the last commit, or the empty tree in a repo with no commit yet.
  let base = hasHead ? 'HEAD' : git(repo, ['mktree']).trim();
  if (task) {
    try {
      const tree = fs.readFileSync(path.join(task, 'baseline-tree.txt'), 'utf8').trim();
      if (/^[0-9a-f]{7,64}$/i.test(tree)) base = tree;
    } catch {
      // no baseline recorded
    }
  }
  const { hits, perRule } = lint(addedLines(repo, base, snapshot(repo, hasHead)));
  const filesHit = new Set(hits.map((h) => h.file)).size;
  const total = [...perRule.values()].reduce((a, b) => a + b, 0);
  const body = [`LINT: ${total} candidate${total === 1 ? '' : 's'} in ${filesHit} file${filesHit === 1 ? '' : 's'}`];
  for (const h of hits.slice(0, MAX_LINES)) body.push(`${safePath(h.file)}:${h.line}  ${h.id}  ${h.msg}`);
  const shown = Math.min(hits.length, MAX_LINES);
  if (total > shown) {
    const more = [...perRule].filter(([, c]) => c > MAX_PER_RULE).map(([id, c]) => `${id} x${c}`);
    body.push(`(${total - shown} more not listed${more.length ? `: ${more.join(', ')}` : ''})`);
  }
  return body;
}

function main(argv, cwd) {
  let dir = cwd;
  let task = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir') dir = argv[++i] || cwd;
    else if (!argv[i].startsWith('--')) task = path.resolve(cwd, argv[i]);
  }
  let body;
  try {
    body = report(dir, task);
  } catch (e) {
    const first = String((e && e.message) || e).split('\n')[0];
    const why = /^Command failed: git/.test(first)
      ? `git ${(/^Command failed: git (?:-c \S+ )?([\w-]+)/.exec(first) || [])[1] || 'command'} failed; is this a git repository with the task's starting tree?`
      : first.replace(/[^\w .:,'-]/g, '?').slice(0, 120);
    body = [`LINT: unavailable (${why})`];
  }
  // Always replace the file, so a failed run never leaves an earlier run's leads behind.
  try {
    if (task && fs.existsSync(task)) fs.writeFileSync(path.join(task, 'design-lint.txt'), `${body.join('\n')}\n`);
  } catch {
    // the summary below is still printed
  }
  console.log(body[0]);
  return body;
}

if (require.main === module) main(process.argv.slice(2), process.cwd());

module.exports = { main, report, lint, kind, addedLines, RULES };
