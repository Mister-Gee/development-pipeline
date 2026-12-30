---
name: build-project
description: "Take a new product/project from a raw idea to working code as a resumable, file-backed pipeline. Use when the user wants to \"start a new project\", \"build a new app\", \"I have an idea for…\", \"let's brainstorm a product\", \"spec out a new feature/product\", or otherwise wants the brainstorm → PRD → tech spec → plan → build → review loop. Brainstorms interactively with the user, writes PRD.md and TECH_SPEC.md, then hands off to task-planner → code-writer or junior-code-writer (per batch complexity) → code-reviewer (with fix rounds). Carries state in in-repo markdown files so a fresh session resumes from the files instead of re-explaining the idea. Explicitly trigger when the user invokes $build-project or asks to continue the build-project workflow."
---

# build-project

## Codex delegation reliability contract

Apply this contract before the phase-specific rules below. It supersedes any Claude-specific
tool syntax or fallback wording that remains in the source workflow.

### Role loading and task labels

Use this exact installed role map:

- feature scoper -> `{{CODEX_AGENTS_DIR}}/feature-scoper.toml`
- ui designer -> `{{CODEX_AGENTS_DIR}}/ui-designer.toml`
- task planner -> `{{CODEX_AGENTS_DIR}}/task-planner.toml`
- code reviewer -> `{{CODEX_AGENTS_DIR}}/code-reviewer.toml`
- senior writer -> `{{CODEX_AGENTS_DIR}}/code-writer.toml`
- junior writer -> `{{CODEX_AGENTS_DIR}}/junior-code-writer.toml`

`task_name is only a task label`; it does not load or bind an installed role. Every launch must
use a unique task label, and the label must not be treated as proof that the TOML was loaded.
Every self-contained dispatch message must begin
`ROLE: installed <role>. First read <absolute TOML path> and follow its developer_instructions.`
using the matching path above, then include `PARENT_TASK: <canonical parent path>`, the dispatch
header from `pipeline-core.md` (`TASK_DIR`, `MODE`, `PLAN`, `SCOPE`, and `FOCUS`, `DESIGN` and
`PARALLEL` whenever that file calls for them), and the repository/workspace
path. Name files; never paste their contents.

### Preflight

Before every spawn, prove the execution path is healthy:

1. Read this skill and one small repository file.
2. Run one trivial read-only repository command such as `git status --short`.
3. Do not spawn if either operation hangs, times out, or reports an infrastructure failure.

Report `TOOL_FAILURE` and preserve the current phase when preflight fails. Spawning more workers
cannot repair an unhealthy execution provider.

### Dispatch

- Dispatch a selected worker phase; never tell a worker to invoke or reread an orchestration skill.
- Prefer `fork_turns: "none"` with a self-contained task packet. Otherwise inherit the smallest
  useful number of turns. Do not pass the full conversation or large raw error dumps.
- Permit only one writer in a checkout at a time.
- Every dispatch packet must include `PARENT_TASK: <canonical parent path>`. Require the worker
  to immediately call
  `collaboration.send_message(target=<PARENT_TASK>, message="READY: <phase> - <first action>")`
  before substantive work.
- Require the worker to call the same mailbox transport with
  `PROGRESS: <phase> - <completed checkpoint or long operation>` after meaningful checkpoints
  and immediately before any operation expected to outlast one watchdog window.
- Writing READY or PROGRESS only in the worker response stream does not satisfy the mailbox
  contract.

### Watchdog

1. Wait at most 60 seconds for meaningful progress or a tool result.
2. If none arrives, send one concise status request, call `list_agents`, and capture the first
   snapshot of the relevant artifacts and worktree state (for example, hashes, status, or diff
   statistics). Wait once more for at most 60 seconds, then call `list_agents` again and capture
   the second snapshot.
3. Mailbox timeout alone never authorizes interrupt_agent. Never call `interrupt_agent` merely
   to discover state. If the worker is `running` with current tool activity, a previously
   announced long operation, a status transition, or artifact/diff growth between the two
   snapshots, treat that evidence as progress, do not interrupt, and begin another bounded
   monitoring window.
4. Interrupt only when the worker remains `running`, does not answer the status request, has no
   current tool activity or previously announced long operation, and the two snapshots remain
   unchanged for the full stall window.
5. Retry at most once for a plausibly transient failure. The retry must call `spawn_agent` with
   `fork_turns: "none"` and a new unique task label such as
   `<role>_<scope>_retry_1_<timestamp>` so both the canonical task path and agent ID are new.
   `followup_task must never be used for a retry`.
6. Before retrying a writer, inspect the existing diff and artifacts. If any partial source or
   test diff exists, dispatch a fresh senior `code-writer` regardless of the original batch
   complexity. Tell it to recover from the current worktree without discarding correct partial
   work, and include the original plan scope plus the observed partial paths.

Do not repeatedly nudge, recursively spawn replacements, or wait indefinitely. After two
genuinely independent launches fail, stop the delegated phase with `TOOL_FAILURE` for execution
or provider failures, or `BLOCKED` for domain or task blockers. Retain `UNVERIFIABLE` for an
incomplete independent review. The orchestrator must not offer inline takeover of delegated
scope. Preserve partial diffs and artifacts for a future delegated continuation.

### Required worker completion envelope

```text
RESULT: DONE | BLOCKED | HANDOFF | ESCALATE | TOOL_FAILURE
MODE: <mode it ran>
WROTE: <pipeline files written, absolute paths, or none>
ITEMS_DONE: <IDs, or none>
ITEMS_BLOCKED: <IDs, or none>
QUESTIONS: <Q-IDs added to QUESTIONS.md, or none>
PLAN_DEFECTS: <item IDs the plan got wrong, or none>
FOLLOW_UP: <yes | none>
VERDICT: <reviewer only: PASS | FAIL | CONDITIONAL_PASS | AUDIT>
```

This is the return block `pipeline-core.md` describes, with one extra value: `TOOL_FAILURE`, for
hung commands, unreadable files, or unavailable execution infrastructure. `DONE` is invalid when
a required artifact is absent or required verification was not run.

The greenfield counterpart to `review-fix`. Same philosophy — **state lives in files, work
is delegated to the sub-agents, the pipeline is resumable** — but it starts from an idea
instead of existing code. It exists so a product goes idea → PRD → spec → plan → code →
review without the user re-explaining the vision every session or losing the thread between
phases.

This skill is orchestration glue over the installed agents — `ui-designer`, `task-planner`,
`code-writer`, `junior-code-writer` and `code-reviewer`.
The skill itself owns the *front half* (brainstorm → PRD → spec); the *back half*
(plan → build → review → fix) is delegated to the agents — **mandatorily**, see the
Delegation Contract below.

## Delegation Contract (HARD RULE — read first)

The known failure mode of this skill is the main agent sliding from spec-writing straight
into planning and coding itself. The front/back split is a hard boundary:

- **Front half (you do directly)**: brainstorm with the user, write `PRD.md` and
  `TECH_SPEC.md`. That is ALL you author.
- **Back half (sub-agents only, via Codex collaboration subagent tools)**:
  - `design` → `spawn_agent(task_name: "ui_designer_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: MODE: design, TASK_DIR: .pipeline/product, fork_turns: "none")`
  - `plan` → `spawn_agent(task_name: "task_planner_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: MODE: plan, points at PRD.md + TECH_SPEC.md, fork_turns: "none")`
  - `build` → route per batch Complexity (see **Batch routing** in `pipeline-core.md`), then
    `spawn_agent(task_name: "code_reviewer_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: …, fork_turns: "none")`; fix rounds route to `code-writer` (senior)
- **You MUST NOT** author `DESIGN.md`/`PLAN.md`/`IMPL_NOTES.md`/`REVIEW.md` yourself, and MUST NOT
  use Edit/Write on any source or test file — not even scaffolding "to get things started."
- **Self-check at the plan gate**: the moment `TECH_SPEC.md` is confirmed, your next
  action is an Agent tool call (to `ui-designer` when the product has a UI and no
  `DESIGN.md` yet, otherwise to `task-planner`) — not writing a design or steps yourself.
- No exception permits inline takeover of delegated scope. If the Codex collaboration subagent
  tools are unavailable or two genuinely independent launches fail, stop with `TOOL_FAILURE`
  for execution or provider failures, `BLOCKED` for domain or task blockers, or `UNVERIFIABLE`
  for an incomplete independent review. The orchestrator must not offer inline takeover; preserve
  partial diffs and artifacts for a future delegated continuation.

## Gate 0 — is the pipeline worth it? (new projects only; skip on resume)

A full pass is a brainstorm plus four sub-agent invocations per milestone — two of them on
the pipeline's most expensive tier — before any code exists. That is the right price for a
product and the wrong price for a script.

Before starting `brainstorm`, judge the ask. **If it is a single-file script or utility —
one user (the author), no persistence, no deployment target, no second session expected —**
put it to them rather than starting the pipeline:

> "This sounds like a single script rather than a project. `PRD.md` + `TECH_SPEC.md` +
> a planned build would be more ceremony than it's worth. I can just write it and run it,
> or run the full pipeline if you expect this to grow."

**The user's answer decides — never skip the pipeline silently.** If they choose direct,
the Delegation Contract is lifted for that script only. If they choose the pipeline, or
don't answer, proceed to `brainstorm` as normal.

Anything with users beyond the author, stored data, a deployment target, or an expectation
of being resumed later is a project — run the pipeline. This gate exists to skip ceremony
on throwaway work, never to skip planning on real work.

This gate is the **only** exception to the no-inline-takeover rule in the Codex delegation
contract above, and it applies only before any sub-agent has been dispatched. Once the
pipeline has started, the contract holds in full.

## Required reading (before your first back-half dispatch)

**Read `pipeline-core.md` (in this skill's folder) now.** It carries the rules this skill
depends on and does not repeat: where the files live (`.pipeline/`), the dispatch and
return formats, the delegation guard, `QUESTIONS.md`, the design step, batch routing, parallel waves,
straight-through (`auto`) mode, metrics, review and fix rounds, the standing rules, and the engineering
guardrails.

## Artifacts (single source of truth, written to the task folder)

Front half (this skill authors these, in `.pipeline/product/`):
- `PRD.md` — problem, target users, goals + non-goals, user stories, success metrics, constraints, open questions
- `TECH_SPEC.md` — stack rationale, architecture, data model, key interfaces, external deps, milestones, risks

Design (the `ui-designer` agent authors this, once, in `.pipeline/product/`):
- `DESIGN.md` — only for products with a user interface: direction, tokens, components,
  every screen with its states and copy, and the design checks the reviewer verifies

Back half (the agents author these, in one task folder per milestone, for example
`.pipeline/20261012-build-project-m1-accounts/`):
- `PLAN.md` — atomic steps with definition of done, each batch with a `Complexity` field (from `task-planner`)
- `IMPL_NOTES.md` — what was built, per step / fix round
- `REVIEW.md` — `code-reviewer`'s verdict (PASS / FAIL / CONDITIONAL_PASS) and findings
- `QUESTIONS.md` — every question an agent raised and every answer the user gave
- `HANDOFF.md` — written by `junior-code-writer` if it cannot finish a batch; the remaining
  items go to `code-writer` (senior)

Once these exist they are the memory. A new session resumes by re-invoking the skill — never
ask the user to re-describe the product if `PRD.md`/`TECH_SPEC.md` exist.

## Modes

`auto` is a flag, not a mode: it can accompany any mode or task name (see **Straight-through
mode** in `pipeline-core.md`). So is `serial`, which builds one batch at a time even when the
plan allows several at once (see **Parallel waves**).

Dispatch on the argument; with no argument, **infer the phase** from what exists
and continue: no `PRD.md` (in `.pipeline/product/`, or the repo root for an older project) → `brainstorm`; `PRD.md` only → `spec`;
`+TECH_SPEC.md` saying `UI surface: yes`, design not switched off, and the design beside it not
yet settled (see **Design step**: missing, has a `PENDING` section, or not `Approved`) → `design`; otherwise, with no unfinished milestone folder → `plan` (the next milestone); a milestone
folder whose `PLAN.md` has unticked items → `build`; all ticked and no `REVIEW.md` → `build`'s
review step; a `REVIEW.md` with a failing verdict → `build`'s fix round.

### `brainstorm`
Be a sharp thinking partner, not a stenographer. Interactively pull the idea into shape:
1. Understand the **problem and the user** before the solution.
2. Pressure-test scope: what's explicitly **in v1** vs deferred.
3. Use the available user-input mechanism for genuine forks — offer a recommended option first, and keep one
   of the four slots open for whatever the user wants to raise.
4. Converge. Summarize the direction and get a yes before writing the PRD.

Do **not** jump to a tech stack or code here — that's `spec`. Do not write files until the
user confirms the direction.

### `prd`
Write `.pipeline/product/PRD.md` from the brainstorm. Flag unresolved questions explicitly rather than
inventing answers. Confirm with the user.

### `spec`
Write `.pipeline/product/TECH_SPEC.md` from `PRD.md`. Recommend a stack with rationale, sketch the
architecture, data model, key interfaces, milestones, and top technical risks. Put one line
near the top that the later phases read: `UI surface: yes — <web | mobile | desktop | game, and the UI
stack>` or `UI surface: no`. Confirm before planning.

### `design`
Only when `TECH_SPEC.md` says `UI surface: yes`. Follow **Design step** in `pipeline-core.md`
with `TASK_DIR: .pipeline/product`: run the design script, dispatch `ui-designer` with
`MODE: design`, settle its questions, show the user the design, and record their yes in its
`Approved:` line. It runs once for the product, before the first milestone is planned. From
then on every dispatch to the planner, the senior writer and the reviewer carries
`DESIGN: .pipeline/product/DESIGN.md`. A later milestone that reaches a screen the design
lacks is handled by **Keeping it true** in `pipeline-core.md`.

### `plan`
Create the milestone's task folder (`<YYYYMMDD>-build-project-m<N>-<slug>`), then delegate to
`task-planner` with that `TASK_DIR` and `MODE: plan`, pointing it at `.pipeline/product/PRD.md` +
`.pipeline/product/TECH_SPEC.md`. It produces `PLAN.md` in the task folder
with atomic steps, test cases, verification commands, definition of done, and **a `Complexity`
field on each batch** (MECHANICAL / GUIDED / STRUCTURAL) — that field is what `build` uses
to route to the right code-writer. Plan **one milestone per task folder**.

Decisions from `brainstorm` and `spec` that a writer could trip over but that the PRD and
spec don't state outright go into the task folder's `QUESTIONS.md`, already `ANSWERED`.

### `build`

Follow **Batch routing**, **Parallel waves**, **After each batch returns** and **Review and fix rounds** in
`pipeline-core.md`. The dispatch for every batch is the four-line header (`TASK_DIR`,
`MODE`, `PLAN: PLAN.md`, `SCOPE: Batch N`, plus `DESIGN:` when the product has a design and
`PARALLEL: yes` in a wave) and nothing else — the writers read `PLAN.md`,
`TECH_SPEC.md` and `AGENTS.md` / `CLAUDE.md` from disk themselves.

What is specific to this skill:

- **Don't stop between batches.** When a batch comes back green, tick it and dispatch the
  next one. Stop only for a question, a plan defect the planner can't settle, or a red
  check the writer couldn't fix.
- **With `auto`**, also go from a passed milestone straight into planning and building the
  next one, until the spec is delivered or a stop condition in **Straight-through mode**
  (in `pipeline-core.md`) applies. Without it, stop after each milestone's review.
- **Review once per milestone.** After the last batch, dispatch `code-reviewer` with
  `MODE: review` over the whole milestone's diff. A milestone's batches are interdependent,
  so a per-batch verdict could only be partial.
- **On PASS**, advance to the next milestone's `plan` → `build` until the spec is delivered.

Keep milestones small enough that one review at the end is still a review of something
reviewable. If a milestone's diff has grown too large to audit as a unit, split the
milestone in `plan` — don't add review rounds inside it.

### `status`
Run `npx development-pipeline status` and relay it. Add what it cannot see: which phase the pipeline is in, milestones planned / built / passed,
any open questions in `PRD.md` or `QUESTIONS.md`, and whether `HANDOFF.md` is present.

## Feedback, rules, and guardrails

See `pipeline-core.md` (in this skill's folder) — questions, standing rules, and
the engineering guardrails. The front half of this skill adds four of its own:

- **The front half is interactive by design.** Use the available user-input mechanism for genuine forks and
  confirm at each gate before writing `PRD.md` or `TECH_SPEC.md`. Every `brainstorm` and
  `spec` question batch reserves one of its four slots for open user input — see **Reserve
  a slot for the user** in `pipeline-core.md`.
- **Files are the memory.** Never re-request an idea that already lives in `PRD.md` or
  `TECH_SPEC.md`. Resuming is re-invoking the skill in the project directory.
- **Don't skip ahead.** No stack decisions during `brainstorm`; no code before `PLAN.md`.
- **v1 is the minimum product that tests the riskiest assumption** — prefer boring
  architecture with few moving parts, and push back if a simpler product would do.

New empty project? Offer to scaffold the repo and a starter `AGENTS.md` / `CLAUDE.md` once `TECH_SPEC.md`
is settled.
