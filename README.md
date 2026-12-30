# development-pipeline

[![npm](https://img.shields.io/npm/v/development-pipeline)](https://www.npmjs.com/package/development-pipeline)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Resumable, file-backed software pipelines for **Claude Code** and **Codex**. A main agent
orchestrates, and dedicated sub-agents plan, write and review the code. All state lives in
markdown files under `.pipeline/` in your repo, so any fresh session picks up where the last
one stopped, and your project root stays clean.

| Skill | Use it for | State files |
|---|---|---|
| `build-project` | New product from a raw idea: brainstorm → PRD → tech spec → plan → build → review | `PRD.md`, `TECH_SPEC.md`, `PLAN.md`, `IMPL_NOTES.md`, `REVIEW.md` |
| `review-fix` | Audit an existing codebase and fix what it finds | `AUDIT.md`, `FIX_PLAN.md`, `IMPL_NOTES.md`, `REVIEW.md` |
| `review-implement` | Add a new feature to an existing codebase | `FEATURE_SPEC.md`, `IMPL_PLAN.md`, `IMPL_NOTES.md`, `REVIEW.md` |
| `security-audit` | Find security vulnerabilities in your own code (static audit) and fix the ones you choose | `AUDIT.md`, `FIX_PLAN.md`, `IMPL_NOTES.md`, `REVIEW.md` |
| `test-coverage` | Find behaviour no test protects and write the missing tests (tests only) | same as `security-audit` |
| `deps-upgrade` | Upgrade dependencies one group at a time, patch/minor separated from major | same as `security-audit` |
| `refactor` | Restructure code without changing what it does, pinned by tests | `FEATURE_SPEC.md`, `IMPL_PLAN.md`, `IMPL_NOTES.md`, `REVIEW.md` |
| `migrate` | Move from one framework, library version, API or datastore to another, in stages | same as `refactor` |

| Sub-agent | Role |
|---|---|
| `feature-scoper` | Maps the codebase for a feature request into `FEATURE_SPEC.md` |
| `ui-designer` | Designs anything the user will see, before it is planned, into `DESIGN.md`: tokens, components, every screen with its states and copy, and design checks the reviewer verifies |
| `task-planner` | Writes the batched plan, tagging each batch MECHANICAL / GUIDED / STRUCTURAL; amends items a writer proves wrong |
| `code-writer` | Senior implementer: GUIDED and STRUCTURAL batches, BLOCKER/MAJOR fixes, junior handoffs |
| `junior-code-writer` | Cheapest implementer for work that needs no judgment: MECHANICAL batches (rote edits, specified tests, scaffolding, docs, dependency bumps), follow-up lists a senior leaves, and tagged minor review findings |
| `code-reviewer` | Reviews the diff (PASS / FAIL / CONDITIONAL_PASS), re-reviews only what a fix changed, and audits a codebase into `AUDIT.md` |

## How the agents talk to each other

- **Dispatch:** the main agent sends each sub-agent four lines (`TASK_DIR`, `MODE`, `PLAN`,
  `SCOPE`). Agents read everything else from disk.
- **Return:** every sub-agent ends with a fixed block (`RESULT: DONE | BLOCKED | HANDOFF |
  ESCALATE`, files written, items done and blocked, question IDs), so the main agent
  routes on it without re-reading the files.
- **Questions:** every question an agent has for you, and every answer you give, is kept in
  the task's `QUESTIONS.md`. Later agents and later sessions read it, so nothing is asked twice.
- **Plan defects:** when a writer proves a plan item wrong, it goes back to the planner to
  amend, and to you only if it is a real choice.

## Straight-through mode

Add `auto` to run the back half without stopping between batches: `/review-implement auto`,
`/review-fix auth auto`, `/build-project auto`. The skill plans, builds every batch, reviews,
runs fix rounds and reports once at the end.

It still stops for: a question only you can answer, a batch that stays red after one retry,
a review that fails after two fix rounds, and any batch the planner marked risky (a
migration, deleting files, a new dependency, auth or payments). Brainstorm, PRD, spec and
scope questions stay interactive.

## Focused pipelines

Five skills reuse the same agents and rules for one kind of work each. They add a single
`FOCUS:` line to every dispatch, which switches each agent to its rules for that work.

| Skill | What the first step produces | What is different |
|---|---|---|
| `/security-audit` | A static audit: each vulnerability with how it is reached and what it gives an attacker | Reads the repo only: no scanning, no exploits, no tool installs. Secrets are reported by location, never by value. Each fix gets a regression test where feasible |
| `/test-coverage` | Behaviours no test would catch breaking, each with the input and expected result | Adds tests only. Most items are rote work for the junior writer. A new test that fails because the code is wrong is reported to you as a bug, never patched or bent |
| `/deps-upgrade` | An inventory: what is outdated or vulnerable, and what each upgrade breaks in this repo | One upgrade group per batch with the full verification after each. Major upgrades get their own batch and wait for your yes |
| `/refactor` | What moves, every caller, the behaviour that must not change, and the gaps in the tests | Missing tests are added first and must pass on the old code. Nobody edits a test to make it pass. Green after every batch |
| `/migrate` | Every usage site of the old thing, whether old and new can coexist, and what is irreversible | Staged: bring in the new, move the sites, remove the old. Data changes name their rollback and wait for your yes |

The three audit-first skills stop after the audit so you can choose what to act on. All five
work with `auto`, `serial`, parallel waves, `status` and `metrics` like the original skills.

## Design layer

Work with a visible surface gets designed before it is planned. When the scope (or, for a
new product, the tech spec) says `UI surface: yes`, the `ui-designer` agent writes
`DESIGN.md`: the direction, the tokens and components to use, every screen with its states,
exact copy, interactions, responsive behaviour and accessibility, and a list of design
checks. You see it and confirm it before planning. For a new product with no code yet, the
platform comes from the tech spec. After that:

- the planner plans the UI items from it and quotes tokens and copy into junior's items
- the writers build every listed state and use tokens instead of literal values
- the reviewer verifies each design check and reports them in `REVIEW.md`

**It uses the design skills you already have.** A script detects what the repo builds (web,
mobile, desktop or a game, from `package.json`, `pubspec.yaml`, `.csproj`, `Cargo.toml` and similar)
and looks among the skills you have installed (your own skill folder and installed plugins,
never a folder inside the repo being worked on) for known design skills:

| Platform | Skills it looks for, best first |
|---|---|
| Web | `frontend-design`, `design-taste-frontend`, `ui-ux-pro-max`, `web-design-guidelines`, `high-end-visual-design` |
| Mobile | `mobile-app-ui-design`, `ui-ux-pro-max`, `expo-design-system`, `vercel-react-native-skills`, `expo-ui` |
| Desktop | `ui-ux-pro-max`, `frontend-design`, `design-taste-frontend` |

The designer reads up to two of them as reference, plus the bundled references. Nothing is
downloaded; with no skills installed, the bundled references are used alone. An existing
design system in the repo always outranks any guide.

| Bundled reference | Read when | What it covers |
|---|---|---|
| `design-checklist.md` | always | the floor: hierarchy, type and spacing scales, states, forms, contrast, touch targets, keyboard use |
| `design-antislop.md` | web, mobile, desktop | what makes an interface look machine-made (default fonts, purple gradients, three identical cards, invented testimonials, forms that go nowhere) and what to do instead. Applies to new surfaces; never restyles an existing product |
| `design-motion.md` | web, mobile, desktop | when not to animate, timing and easing, reduced motion, and a catalogue of 21 named micro-interactions and transitions |
| `design-game.md` | a game or 3D scene | a rendering baseline (tone mapping, environment light, shadows, ambient occlusion, fog, bloom), opt-in effects with their cost, 2D look and game feel, budgets, and engine version traps |

**Motion and rendering are specified, then checked.** The design lists each animation in a
Motion table (pattern, trigger, duration, reduced-motion alternative) and, for a game, each
render setting and each piece of feedback. Every row gets a design check the reviewer
verifies. Nothing animates that the design does not list.

**A lint pass feeds the reviewer.** Before a review of designed work, a script lists the
lines the task added that match a known generic-look pattern (`transition: all`, gradient
text, emoji as icons, hype words, usage claims, an uncapped pixel ratio, three.js names
removed in recent releases) in `design-lint.txt`. They are leads the reviewer checks
against the design, never findings on their own.

**Libraries are opt-in.** The designer adds no UI or animation library unless the spec asks
or you pre-approve it. `"designLibraries"` accepts names from a fixed list: `motion`,
`animejs`, `motion-primitives`, `kokonut-ui`, `watermelon-ui`, `bklit-ui`,
`number-flow`, `sonner`.

In `.pipeline/config.json`, `"design": "off"` skips the step for a repo,
`"designSkills": ["name", "name"]` picks the guides yourself, and
`"designLibraries": ["motion", "sonner"]` pre-approves libraries.

## Parallel writers, sized to your usage

Batches that cannot collide are built at the same time. The planner marks them in the plan
(`## Waves` — batches on one line share no file and need nothing from each other), a script
double-checks the file lists, and each writer in a wave stays inside its own batch's files.
The full test run happens once, after the whole wave is back.

How many writers run together depends on how much of your usage limit is left:

| 5-hour limit used | 7-day limit used | Writers at once |
|---|---|---|
| under 50% | under 80% | 3 |
| under 80% | under 90% | 2 |
| 80% or more | 90% or more | 1 (no parallel work) |

Either column can pull the number down. Claude Code only exposes those numbers to the status
line, so reading them is opt-in:

```bash
npx development-pipeline --claude --usage
```

That wraps your status line (it keeps showing what it showed) and records the two
percentages. Without it, and in Codex, which has no way to read them, the default is 2.

```bash
npx development-pipeline capacity             # what it would use right now, and why
npx development-pipeline capacity --set 3     # fix the number for this repo (1-4)
npx development-pipeline capacity --set off   # never run writers in parallel here
npx development-pipeline capacity --set auto  # back to sizing by usage
```

Add `serial` to an invocation (`/review-implement serial`) to build one batch at a time just
this once. STRUCTURAL batches, risky batches, fix rounds and the review never run in
parallel. Writers share one working tree, so a wave that breaks the build is repaired by
the senior writer before the next wave starts.

## Delegation guard

The skills tell the main agent to delegate all code changes. A hook now enforces it. While a
pipeline is running (the skill writes `.pipeline/.active`), the hook refuses:

- edits by the main agent to anything outside `.pipeline/`
- source edits by the planner, scoper or reviewer

Writers are unaffected. Choosing "direct" at the skill's first gate, or deleting
`.pipeline/.active`, switches it off; so does creating `.pipeline/.guard-off`.

- **Claude Code:** nothing to set up. The hook is declared in each skill and is active only
  after you invoke one. It needs `node` on your PATH. Run `/hooks` to see it.
- **Codex (experimental):** install with `npx development-pipeline --codex --hooks`, then run
  `/hooks` in Codex and trust the new entries. Codex does not tell a hook which agent made
  an edit, so there the guard only blocks the main agent while no worker is running.

Limits: the hook does not see edits made through shell commands, and it allows everything
if it hits an error or the marker is more than a day old.

## Status and metrics

```bash
npx development-pipeline status     # every task in this repo and the phase it is in
npx development-pipeline metrics    # junior share, blocked/handoff rates, first-pass reviews, tokens per agent
```

Both read files only, so they cost no model usage. Add `--json` for machine output, and
`--task <name>` to limit `metrics` to one task. Metrics come from `.pipeline/metrics.jsonl`,
which the skill appends to after every sub-agent run.

## Where the files go

Since 2.0, everything goes into a `.pipeline/` folder, one subfolder per task:

```
.pipeline/
  product/                                # build-project: PRD.md, TECH_SPEC.md
  20261007-review-fix-auth-audit/         # AUDIT.md, FIX_PLAN.md, IMPL_NOTES.md, REVIEW.md
  20261009-review-implement-csv-export/   # FEATURE_SPEC.md, IMPL_PLAN.md, IMPL_NOTES.md, REVIEW.md
  20261012-build-project-m1-accounts/     # PLAN.md, IMPL_NOTES.md, REVIEW.md (one per milestone)
```

- Finished task folders are kept as history, and two tasks can run side by side.
- `.pipeline/` is git-ignored: the skill adds it to `.gitignore` the first time. Reviews can
  describe security problems that aren't fixed yet, so they shouldn't reach a public repo.
  Remove the line if you want the files tracked; the skill won't add it back.
- Older tasks whose files sit at the repo root (1.x) keep working where they are. The skill
  offers once to move them into `.pipeline/` and never moves anything without a yes.
- The skill tells every agent its task folder, and after each agent returns it checks the
  files landed there and moves any strays. Agents called directly, without a task folder,
  use the repo root as in 1.x.
- Each task folder also gets a `QUESTIONS.md` the first time an agent has a question for you.
- `review-fix` tasks started before `AUDIT.md` existed keep their audit in `REVIEW.md`; they still resume.

## Install with npx (Claude Code and/or Codex)

```bash
npx development-pipeline
```

By default this installs for every tool it finds (`~/.claude`, `~/.codex`). Options:

| Flag | Effect |
|---|---|
| `--claude` / `--codex` | Install for just that tool |
| `--project` | Claude Code only: install into `./.claude` of the current repo |
| `--force` | Overwrite skills or agents that already exist with the same names |
| `--hooks` | Codex only: add the delegation guard to `hooks.json` (experimental) |
| `--usage` | Claude Code only: record usage limits from the status line, to size parallel writers |
| `uninstall` | Remove everything this package installed (`npx development-pipeline uninstall`) |

Examples:

```bash
npx development-pipeline --claude            # Claude Code only, user-wide
npx development-pipeline --claude --project  # Claude Code only, this repo
npx development-pipeline --codex             # Codex only
npx development-pipeline@latest --force      # upgrade an existing install
```

Existing files with the same names are skipped unless you pass `--force`. Restart Claude Code
or Codex after installing. Requires Node.js 18+.

The npx install puts the agents under their plain names (`code-writer`, …). The plugin
install below registers them as `development-pipeline:code-writer`, …. Use one method, not both.

## Install: Claude Code (plugin)

```
/plugin marketplace add Mister-Gee/development-pipeline
/plugin install development-pipeline@development-pipeline
```

Then run `/build-project`, `/review-fix` or `/review-implement` in your repo. The sub-agents
are registered as `development-pipeline:task-planner`, `development-pipeline:code-writer`, etc.

Model choices are in each agent's frontmatter (`plugins/development-pipeline/agents/*.md`):
`opus` for planner, writer and reviewer, `sonnet` for the feature scoper, `haiku` for the
junior writer. Edit the `model:` line to change one. Reinstalling with `--force` overwrites
your edits, so note them first.

## Install: Codex (without npm)

```bash
git clone https://github.com/Mister-Gee/development-pipeline
cd development-pipeline/codex
sh install.sh                 # macOS / Linux / Git Bash
```

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1   # Windows
```

This copies the skills to `~/.codex/skills/` and the agent roles to `~/.codex/agents/`
(or `$CODEX_HOME`), and writes your agents path into each skill. Restart Codex, then invoke
`$build-project`, `$review-fix` or `$review-implement`.

The Codex agent roles set `model = "gpt-6-astra" | "gpt-6-sol" | "gpt-6-luna"` in
`codex/agents/*.toml`. Edit those lines if your account uses different models.

The Codex files are generated from the Claude Code sources. To change them, edit
`plugins/development-pipeline/` or `scripts/codex-templates/`, then run
`npm run build:codex`. `npm run check:codex` fails if they are out of date.

## Resuming

Re-invoke the same skill in the same repo:

- **No argument:** resumes the skill's one unfinished task, asking if there are several.
- **A task name, or part of one:** `/review-fix auth` resumes `.pipeline/20261007-review-fix-auth-audit/`.
  It works for finished or abandoned tasks too. `root` picks an older task at the repo root.
  If nothing matches, the text is treated as a new request.
- **A phase:** `/review-fix plan`, `/review-implement next`, `/review-fix status`. It can be
  combined with a name: `/review-fix auth status`.

## License

MIT © 2026 Gbenga Fakuade. See [LICENSE](LICENSE).
