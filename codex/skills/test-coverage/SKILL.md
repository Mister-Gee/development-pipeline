---
name: test-coverage
description: "Find behaviour that no test protects and add the missing tests, as a resumable, file-backed pipeline. Use when the user asks to \"improve test coverage\", \"add tests for this module\", \"find what is untested\", \"write the missing tests\", \"raise coverage\", or wants the audit → test-plan → write tests → review loop. Adds tests only. It does not change production code, and it reports real bugs it finds instead of quietly fixing them. State lives in in-repo markdown files (AUDIT.md, FIX_PLAN.md, IMPL_NOTES.md, REVIEW.md). Explicitly trigger when the user invokes $test-coverage or asks to continue the test-coverage workflow."
---

# test-coverage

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

A resumable pipeline for "find what is untested here and write the tests". The reviewer
maps which behaviours no test would catch breaking, you choose which to cover, the planner
writes each test out, the writers add them (most of this is cheap, rote work for the
junior writer), and the reviewer checks that each new test would really fail if the
behaviour broke.

It runs on the same machinery as `review-fix`: state lives in files under `.pipeline/`, the
work is done by sub-agents, and a new session resumes from the files. What makes it this
pipeline is one extra line on **every** dispatch, to every agent:

```
FOCUS: tests
```

That line switches each agent to its rules for this kind of work (see **Focused pipelines**
in `pipeline-core.md`). Never leave it off.

## Delegation Contract (HARD RULE — read first)

You are the **orchestrator only**. The known failure mode of this skill is the main agent
doing the test audit, the planning or the coding itself "because it's faster". Do not.

- **You MUST NOT**: audit the tests yourself, author
  `AUDIT.md`/`FIX_PLAN.md`/`IMPL_NOTES.md`/`REVIEW.md` content yourself, or use Edit/Write
  on any source or test file. Your only direct writes are ticking checkboxes in
  `FIX_PLAN.md` and small bookkeeping edits to the artifacts the sub-agents produced.
- **You MUST** launch the sub-agents via Codex collaboration subagent tools:
  - `audit` → `spawn_agent(task_name: "code_reviewer_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: …, fork_turns: "none")`
  - `plan` → `spawn_agent(task_name: "task_planner_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: …, fork_turns: "none")`
  - `next` → route per batch Complexity (see **Batch routing** in `pipeline-core.md`)
  - `review`/`rereview` → `spawn_agent(task_name: "code_reviewer_<mode>_<task_id>_attempt_<n>_<timestamp_or_nonce>", message: …, fork_turns: "none")`
- **Self-check before every phase**: if you are about to Read more than a handful of
  source files, or about to write findings, spec, plan or code text yourself, stop — that
  work belongs to a sub-agent. Compose its prompt and launch it instead.
- No exception permits inline takeover of delegated scope. If the Codex collaboration subagent
  tools are unavailable or two genuinely independent launches fail, stop with `TOOL_FAILURE`
  for execution or provider failures, `BLOCKED` for domain or task blockers, or `UNVERIFIABLE`
  for an incomplete independent review. The orchestrator must not offer inline takeover; preserve
  partial diffs and artifacts for a future delegated continuation.

## Gate 0 — is the pipeline worth it? (new runs only; skip on resume)

A full pass is at least four sub-agent invocations, two of them on the pipeline's most
expensive tier. That is the right price for covering a module or a codebase and the wrong price for one test.

If the user wants a test or two for one named function, offer to write them directly.

**The user's answer decides — never skip the pipeline silently.** If they choose direct,
the Delegation Contract is lifted for that change only. If they choose the pipeline, or
don't answer, proceed to `audit` as normal. Run the pipeline when in doubt.

This gate is the **only** exception to the no-inline-takeover rule in the Codex delegation
contract above, and it applies only before any sub-agent has been dispatched. Once the
pipeline has started, the contract holds in full.

## Required reading (before your first dispatch)

**Read `pipeline-core.md` (in this skill's folder) now.** It carries the rules this skill
depends on and does not repeat: where the files live (`.pipeline/`), the dispatch and
return formats, the delegation guard, `QUESTIONS.md`, focused pipelines, batch routing,
parallel waves, straight-through (`auto`) mode, metrics, review and fix rounds, the
standing rules, and the engineering guardrails. Read it once per session, before Gate 0.

## Artifacts (single source of truth, written to the task folder)

- `AUDIT.md` — the missing and worthless tests, each with `Behaviour:` (input and expected result), `Where:` (the test file and a test to copy) and `Rote:`; real defects found along the way are listed as `Bug:` findings, each with an ID (`F-001`…), a severity (BLOCKER / MAJOR / MINOR) and
  a location. It has no verdict.
- `FIX_PLAN.md` — an ordered **checklist** made from the findings you chose. Items are
  grouped into **batches** (`### Batch 1`, …) each with a `Complexity` field set by
  `task-planner`.
- `IMPL_NOTES.md` — appended per implement pass: what changed, per item.
- `REVIEW.md` — the reviewer's verdict (PASS / FAIL / CONDITIONAL_PASS) on the work.
- `QUESTIONS.md` — every question an agent raised and every answer the user gave.
- `HANDOFF.md` — written by `junior-code-writer` if it cannot finish a batch; the remaining
  items go to `code-writer` (senior).

Each run gets its own task folder (see **Where the files live**), named
`<YYYYMMDD>-test-coverage-<slug>`.

## Modes

`auto` is a flag, not a mode: it can accompany any mode or task name (see **Straight-through
mode** in `pipeline-core.md`). So is `serial`, which builds one batch at a time even when the
plan allows several at once (see **Parallel waves**).

Dispatch on the argument; with no argument, **infer the phase** from which artifacts exist
in the task folder being resumed and continue (no artifacts → `audit`; `AUDIT.md` and no
`ANSWERED` "Findings to act on" entry in `QUESTIONS.md` → `audit` step 3; `AUDIT.md` with
that entry → `plan`; `FIX_PLAN.md` with unchecked items → `next`; all items checked and no
`REVIEW.md` → `review`; `REVIEW.md` with a failing verdict → the fix round in `review`
step 2).

### `audit`
1. Read `AGENTS.md` / `CLAUDE.md` for context.
2. Delegate the audit to `code-reviewer` with `MODE: audit` and `FOCUS: tests`, plus any
   area the user named (a folder, a package) in a sentence. Read-only: no edits in this
   phase. It writes `AUDIT.md` with stable finding IDs and severities.
3. Summarize: the coverage baseline if there is one, the untested behaviours by severity, and — separately — any `Bug:` findings, which are yours to decide and are not part of the test plan. **Stop here even with `auto`**: ask which findings to act on,
   and record the choice in `QUESTIONS.md` as an `ANSWERED` entry titled exactly
   `Findings to act on`, so the planner plans only those. Nothing found, or nothing chosen →
   close the task (see **Closing a task early** in `pipeline-core.md`).

### `plan`
1. Delegate to `task-planner` with `MODE: plan` and `FOCUS: tests`, pointing it at
   `AUDIT.md`. It produces `FIX_PLAN.md`: an ordered checklist grouped into batches,
   each with a `Complexity` field (MECHANICAL / GUIDED / STRUCTURAL) and a `## Waves`
   section. Don't ask for a batch size; the planner's own rules set it.
2. Read the plan's batch split before going on (see **Cost-efficient routing** in
   `pipeline-core.md`). Nearly every item should be MECHANICAL: a test whose input and expected output are written in the plan is junior work. A plan that is mostly GUIDED is under-specified; send it back with `MODE: amend` and `SCOPE: re-split Batch N`.
3. Relay any per-item user overrides into the planner's prompt. Do not implement yet.

### `next`

Follow **Batch routing**, **Parallel waves** and **After each batch returns** in
`pipeline-core.md`. The dispatch is the header (`TASK_DIR`, `MODE: implement`,
`PLAN: FIX_PLAN.md`, `SCOPE: Batch N`, `FOCUS: tests`, plus `PARALLEL: yes` in a wave)
and nothing else — the writers read the plan and `AGENTS.md` / `CLAUDE.md` from disk themselves.
**Always send `MODE: implement` here.**

Once the batch is ticked (including any junior follow-up), **report the result and stop so
the user can test between batches** — unless the skill was invoked with `auto`, in which
case follow **Straight-through mode** in `pipeline-core.md`.

### `review`
1. Every item in `FIX_PLAN.md` is ticked: delegate to `code-reviewer` with `MODE: review`
   and `FOCUS: tests`. It checks the diff against the plan and the focus checks, and
   writes `REVIEW.md` with a verdict.
2. On FAIL/CONDITIONAL_PASS, follow **Review and fix rounds** in `pipeline-core.md`:
   `code-writer` in `MODE: fix` with `FOCUS: tests` (it reads `REVIEW.md` itself — don't copy findings into
   `FIX_PLAN.md`), junior for any `Junior-fixable` findings, then `rereview`.

### `rereview`
1. Delegate to `code-reviewer` with `MODE: rereview` and `FOCUS: tests` — continue the
   same reviewer when you can. It checks each prior finding and only what the fix round
   changed, and overwrites `REVIEW.md`.
2. Still failing → another fix round. Cap fix rounds at 2 before escalating to the user.

### `status`
Run `npx development-pipeline status` and relay it. If the command is unavailable, print a
compact progress view: which artifact phase the pipeline is in, item counts, batches done /
remaining, the latest review verdict, and whether HANDOFF.md is present.

## Feedback, rules, and guardrails

See `pipeline-core.md` (in this skill's folder) — questions, standing rules, and the
engineering guardrails. Additions specific to this skill:

- **Tests only.** No batch changes production code. Code that cannot be tested without changing it comes back as a question for the user.
- **A failing new test is a finding, not a problem to solve.** If a test written to the plan fails because the code is wrong, the writer removes it and blocks the item. Report the bug to the user; never let a writer bend the test or patch the code to get green.
- **Behaviour over percentage.** The goal is tests that would catch a break, not a coverage number. Tests that execute code without asserting anything are worse than none.
- When you put a batch of questions to the user, reserve one of the four the available user-input mechanism
  slots for open user input — see **Leave room for the user** in `pipeline-core.md`.
