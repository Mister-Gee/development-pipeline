---
name: review-implement
description: "Scope a new feature against the codebase and drive it to a working implementation as a resumable, file-backed pipeline. Use when the user asks to \"add a feature\", \"build this feature\", \"scope this out\", \"plan the feature\", \"implement the feature plan\", \"spec a new capability\", or otherwise wants the scope → feature-plan → per-batch implementation → review loop for NEW functionality (not bug fixes — use review-fix for those). Carries state in in-repo markdown files (FEATURE_SPEC.md, IMPL_PLAN.md, IMPL_NOTES.md, REVIEW.md) so a fresh session resumes from the files instead of a re-pasted mega-prompt. Explicitly trigger when the user invokes $review-implement or asks to continue the review-implement workflow."
---

# review-implement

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

A resumable pipeline for the recurring "scope a new feature, plan it, build it one
batch at a time, review it" workflow. It is the sibling of `review-fix`: same machinery,
but the input is a **feature request** and the output is **new functionality**, not a set
of fixes. It exists to kill three specific failure modes:

1. **Re-pasted mega-prompts** — a fresh session per batch, each re-attaching architecture
   docs and the feature description. Fix: **state lives in files** (`FEATURE_SPEC.md`,
   `IMPL_PLAN.md`, `IMPL_NOTES.md`), and project context comes from `AGENTS.md` / `CLAUDE.md`.
2. **"Prompt is too long"** — one giant plan/implement prompt blowing the length limit.
   Fix: implementation is **batched**; each implement pass takes one small batch.
3. **Lost work / duplicate sessions** — re-running a plan from scratch. Fix: the plan is
   a **checklist**; completed items are ticked and skipped on resume.

This skill is orchestration glue over the installed agents — `feature-scoper`,
`ui-designer`, `task-planner`, `code-writer`, `junior-code-writer` and `code-reviewer`.
Delegating to them is **mandatory, not preferred** — see the Delegation Contract below.

## Delegation Contract (HARD RULE — read first)

You are the **orchestrator only**. The known failure mode of this skill is the main
agent doing the scoping, planning, or coding itself "because it's faster". Do not.

- **You MUST NOT**: scope the codebase yourself, author `FEATURE_SPEC.md`/`DESIGN.md`/`IMPL_PLAN.md`/
  `IMPL_NOTES.md`/`REVIEW.md` content yourself, or use Edit/Write on any source or test
  file. Your only direct writes are ticking checkboxes in `IMPL_PLAN.md` and small
  bookkeeping edits to the artifacts the sub-agents produced.
- **You MUST** launch the sub-agents via Codex collaboration subagent tools:
  - `scope` → `spawn_agent(task_name: "feature_scoper_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: …, fork_turns: "none")`
  - `design` → `spawn_agent(task_name: "ui_designer_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: …, fork_turns: "none")`
  - `plan` → `spawn_agent(task_name: "task_planner_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: …, fork_turns: "none")`
  - `next` → route per batch Complexity (see **Batch routing** in `pipeline-core.md`)
  - `review`/`rereview` → `spawn_agent(task_name: "code_reviewer_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: …, fork_turns: "none")`
- **Self-check before every phase**: if you are about to Read more than a handful of
  source files, or about to write spec/plan/code text yourself, stop — that work belongs
  to a sub-agent. Compose its prompt and launch it instead.
- No exception permits inline takeover of delegated scope. If the Codex collaboration subagent
  tools are unavailable or two genuinely independent launches fail, stop with `TOOL_FAILURE`
  for execution or provider failures, `BLOCKED` for domain or task blockers, or `UNVERIFIABLE`
  for an incomplete independent review. The orchestrator must not offer inline takeover; preserve
  partial diffs and artifacts for a future delegated continuation.

## Required reading (before your first dispatch)

**Read `pipeline-core.md` (in this skill's folder) now.** It carries the rules this skill
depends on and does not repeat: where the files live (`.pipeline/`), the dispatch and
return formats, the delegation guard, `QUESTIONS.md`, the design step, batch routing, parallel waves,
straight-through (`auto`) mode, metrics, review and fix rounds, the standing rules, and the engineering
guardrails. Read it once per session, before Gate 0.

## Gate 0 — is the pipeline worth it? (new features only; skip on resume)

A full pass is at least four sub-agent invocations (scope → plan → implement → review), two
of them on the pipeline's most expensive tier. That is the right price for real feature work and
the wrong price for a small one.

Before dispatching `scope`, judge the request. **If it plausibly touches ≤2 files,
introduces no new interface, type, or module, and plugs into an integration point the user
already named**, put it to them rather than dispatching:

> "This looks like a ~N-file change. The full scope → plan → build → review pipeline is
> probably overkill here. I can make the change directly and run the project's
> verification, or run the pipeline anyway if you want the spec and review artifacts."

**The user's answer decides — never skip the pipeline silently.** If they choose direct,
the Delegation Contract is lifted for that change only. If they choose the pipeline, or
don't answer, proceed to `scope` as normal.

Run the pipeline when in doubt, and always when the change touches auth, permissions,
persistence, migrations, money, or anything user-facing and irreversible. This gate exists
to skip ceremony on small work — never to skip review on risky work.

This gate is the **only** exception to the no-inline-takeover rule in the Codex delegation
contract above, and it applies only before any sub-agent has been dispatched. Once the
pipeline has started, the contract holds in full.

## Artifacts (single source of truth, written to the task folder)

- `FEATURE_SPEC.md` — the scoped feature: what it does, the relevant existing files,
  where the new code hooks in, constraints, open questions, and acceptance criteria.
- `DESIGN.md` — only for features with a visible surface: direction, tokens, components,
  every screen with its states and copy, and the design checks the reviewer verifies.
- `IMPL_PLAN.md` — an ordered **checklist** derived from the spec. Each item:
  `- [ ] T-00N — summary` followed by a 1–3 line implementation note and the files it
  touches. Items grouped into **batches** each with a `Complexity` field
  (MECHANICAL / GUIDED / STRUCTURAL) set by `task-planner`.
- `IMPL_NOTES.md` — appended per implement pass: what was built, per item.
- `REVIEW.md` — the reviewer's verdict (PASS / FAIL / CONDITIONAL_PASS) with findings.
- `QUESTIONS.md` — every question an agent raised and every answer the user gave.
- `HANDOFF.md` — written by `junior-code-writer` if it cannot finish a batch; the remaining
  items go to `code-writer` (senior).

Each run gets its own task folder (see **Where the files live**), so nothing needs
clearing before a new task starts.

## Modes

`auto` is a flag, not a mode: it can accompany any mode or task name (see **Straight-through
mode** in `pipeline-core.md`). So is `serial`, which builds one batch at a time even when the
plan allows several at once (see **Parallel waves**).

Dispatch on the argument; with no argument, **infer the phase** from which artifacts exist in the task folder being resumed
and continue (no artifacts → `scope`; `FEATURE_SPEC.md` and no plan → `design` when the spec
says `UI surface: yes`, design is not switched off, and the design is not yet settled (see
**Design step**: missing, has a `PENDING` section, or not `Approved`), otherwise `plan`; `IMPL_PLAN.md` with
unchecked items → `next`; all items checked and no `REVIEW.md` → `review`; `REVIEW.md` with
a failing verdict → the fix round in `review` step 2).

### `scope`
1. Read `AGENTS.md` / `CLAUDE.md` (and any repo architecture/contract docs) for context.
2. Delegate scoping to `feature-scoper` with `MODE: scope` and the feature request in the
   user's words. Read-only: no edits. It maps the relevant parts of the codebase and writes
   `FEATURE_SPEC.md`, with any open questions in `QUESTIONS.md`.
3. Summarize the spec to the user. Put every `OPEN` question to them with
   the available user-input mechanism and write the answers into `QUESTIONS.md` **before** planning. One of
   the four slots is reserved for whatever the user wants to raise — see **Leave room for the user** in `pipeline-core.md`. Then stop for direction unless they said to proceed
   straight through.

### `design`
Only when `FEATURE_SPEC.md` says `UI surface: yes`. Follow **Design step** in
`pipeline-core.md`: run the design script, dispatch `ui-designer` with `MODE: design`, settle
its questions, show the user the design, and record their yes in its `Approved:` line before
planning. For a feature with no visible surface, say so in one line and go to `plan`. From
here on, every dispatch to the planner, the senior writer and the reviewer carries
`DESIGN: <TASK_DIR>/DESIGN.md`.

### `plan`
1. Delegate to `task-planner` with `MODE: plan`, pointing it at `FEATURE_SPEC.md` (and
   `DESIGN.md`, when there is one). It
   produces `IMPL_PLAN.md`: an ordered checklist grouped into batches, each with a
   `Complexity` field (MECHANICAL / GUIDED / STRUCTURAL). Don't ask for a batch size; the
   planner's own rules set it.
2. Read the plan's batch split before going on (see **Cost-efficient routing** in
   `pipeline-core.md`): rote work the planner left inside a GUIDED batch should come back as
   a MECHANICAL batch.
3. Relay any per-item user overrides into the planner's prompt. Do not implement yet.

### `next`

Follow **Batch routing**, **Parallel waves** and **After each batch returns** in
`pipeline-core.md`. The
dispatch is the four-line header (`TASK_DIR`, `MODE`, `PLAN: IMPL_PLAN.md`,
`SCOPE: Batch N`, plus `DESIGN:` when the task has a design and `PARALLEL: yes` in a wave)
and nothing else — the writers read the plan, `FEATURE_SPEC.md` and
`AGENTS.md` / `CLAUDE.md` from disk themselves.

What is specific to this skill: once the batch is ticked (including any junior follow-up),
**report the result and stop so the user can test between batches** — unless the skill was
invoked with `auto`, in which case follow **Straight-through mode** in `pipeline-core.md`.

### `review`
1. Delegate to `code-reviewer` with `MODE: review`: it checks the implemented diff against
   `IMPL_PLAN.md` and `FEATURE_SPEC.md` and writes `REVIEW.md`.
2. On FAIL/CONDITIONAL_PASS, follow **Review and fix rounds** in `pipeline-core.md`:
   `code-writer` in `MODE: fix` (it reads `REVIEW.md` itself — don't copy findings into
   `IMPL_PLAN.md`), junior for any `Junior-fixable` findings, then `rereview`.

### `rereview`
1. Delegate to `code-reviewer` with `MODE: rereview` — continue the same reviewer when you
   can. It checks each prior finding and only what the fix round changed, and overwrites
   `REVIEW.md`.
2. Still failing → another fix round. Cap fix rounds at 2 before escalating to the user.

### `status`
Run `npx development-pipeline status` and relay it. If the command is unavailable, print a compact progress view: which artifact phase the pipeline is in, item counts,
batches done / remaining, the latest review verdict, and whether HANDOFF.md is present.

## Feedback, rules, and guardrails

See `pipeline-core.md` (in this skill's folder) — questions, standing rules, and
the engineering guardrails. Two additions specific to this skill:

- In `scope`, open questions go in `QUESTIONS.md` and get resolved with
  the user **before** planning — a plan built on an unresolved assumption is a plan nobody
  signed off on.
- "Minimum that works" here means the minimum that satisfies the spec's acceptance
  criteria — not the minimum that compiles.
