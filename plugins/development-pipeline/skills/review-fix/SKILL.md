---
name: review-fix
description: Run a full codebase review and drive the fixes to completion as a resumable, file-backed pipeline. Use when the user asks to "review this codebase", "do a full code review", "plan the fixes", "implement the fix plan", "copy the plan to an md file", or otherwise wants the review → fix-plan → per-fix implementation → re-review loop. Carries state in in-repo markdown files (AUDIT.md, FIX_PLAN.md, IMPL_NOTES.md, REVIEW.md) so a fresh session resumes from the files instead of a re-pasted mega-prompt.
hooks:
  PreToolUse:
    - matcher: "Edit|Write|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/review-fix/pipeline-guard.js"'
---

# review-fix

> **Agent names:** the sub-agents ship in the `development-pipeline` plugin, so their
> registered names are `development-pipeline:task-planner`, `development-pipeline:code-reviewer`,
> `development-pipeline:code-writer` and `development-pipeline:junior-code-writer`. Always pass
> the full prefixed name as `subagent_type`, even where this file says just `code-writer` etc.

A resumable pipeline for the recurring "review a codebase, plan the fixes, implement
them one prompt at a time, review again" workflow. It exists to kill three specific
failure modes seen repeatedly in past sessions:

1. **Re-pasted mega-prompts** — a fresh session per fix, each re-attaching architecture
   docs. Fix: **state lives in files** (`AUDIT.md`, `FIX_PLAN.md`, `IMPL_NOTES.md`),
   and project context comes from `CLAUDE.md`. Never ask the user to re-paste context
   that already exists in the repo.
2. **"Prompt is too long"** — one giant plan/implement prompt blowing the length limit.
   Fix: fixes are **batched**; each implement pass takes one small batch.
3. **Lost work / duplicate sessions** — re-running a plan from scratch. Fix: the plan is
   a **checklist**; completed items are ticked and skipped on resume.

This skill is orchestration glue over the installed agents — `code-reviewer`,
`task-planner`, `code-writer` and `junior-code-writer`.
Delegating to them is **mandatory, not preferred** — see the Delegation Contract below.

## Delegation Contract (HARD RULE — read first)

You are the **orchestrator only**. The known failure mode of this skill is the main
agent doing the review, planning, or coding itself "because it's faster". Do not.

- **You MUST NOT**: run the code audit yourself, author `AUDIT.md`/`REVIEW.md`/`FIX_PLAN.md`/
  `IMPL_NOTES.md` content yourself, or use Edit/Write on any source or test file.
  Your only direct writes are ticking checkboxes in `FIX_PLAN.md` and small
  bookkeeping edits to the artifacts the sub-agents produced.
- **You MUST** launch the sub-agents via the Agent tool:
  - `review`/`rereview` → `Agent(subagent_type: "development-pipeline:code-reviewer", prompt: …)`
  - `plan` → `Agent(subagent_type: "development-pipeline:task-planner", prompt: …)`
  - `next` → route per batch Complexity (see **Batch routing** in `pipeline-core.md`)
- **Self-check before every phase**: if you are about to Read more than a handful of
  source files, or about to write findings/plan/code text yourself, stop — that work
  belongs to a sub-agent. Compose its prompt and launch it instead.
- The only exception is when the Agent tool is unavailable or a launch fails twice;
  then say so explicitly to the user before doing anything inline.

## Gate 0 — is the pipeline worth it? (new runs only; skip on resume)

A full pass is at least four sub-agent invocations (audit → plan → fix → review), two of
them on the pipeline's most expensive tier. That is the right price for a codebase audit and the
wrong price for one known bug.

Before dispatching `review`, judge the request. **If the user is pointing at a specific
known defect rather than asking for a codebase-wide audit, and the fix plausibly touches
≤2 files**, put it to them rather than dispatching:

> "You've named a specific bug rather than asked for an audit. The full review → plan →
> fix → re-review pipeline is probably overkill. I can fix it directly and run the
> project's verification, or run the pipeline anyway if you want the findings and review
> artifacts."

**The user's answer decides — never skip the pipeline silently.** If they choose direct,
the Delegation Contract is lifted for that fix only. If they choose the pipeline, or
don't answer, proceed to `review` as normal.

An explicit request to "review the codebase" is never a candidate for this gate — that
*is* the pipeline's job. Run the pipeline when in doubt, and always when the defect
touches auth, permissions, persistence, migrations, money, or data integrity. This gate
exists to skip ceremony on small work — never to skip review on risky work.

## Required reading (before your first dispatch)

**Read `pipeline-core.md` (in this skill's folder) now.** It carries the rules this skill
depends on and does not repeat: where the files live (`.pipeline/`), the dispatch and
return formats, the delegation guard, `QUESTIONS.md`, batch routing, parallel waves,
straight-through (`auto`) mode, metrics, review and fix rounds, the standing rules, and the engineering
guardrails. Read it once per session, before Gate 0.

## Artifacts (single source of truth, written to the task folder)

- `AUDIT.md` — findings from the codebase audit, each with an ID (`F-001`…), severity
  (BLOCKER / MAJOR / MINOR), location, likely cause and a direction. It has no verdict.
  **Older tasks:** a task started before `AUDIT.md` existed keeps its audit in a
  `REVIEW.md` whose findings are `F-001`… and which has no `## Verdict:` line. When you
  resume one, rename that file to `AUDIT.md` (bookkeeping; tell the user) before any
  dispatch — otherwise the review of the fixes would overwrite it.
- `FIX_PLAN.md` — an ordered **checklist**. Each item: `- [ ] F-00N — summary`
  followed by a short implementation note and the files it touches. Items grouped
  into **batches** (`### Batch 1`, `### Batch 2`, …) each with a `Complexity` field
  (MECHANICAL / GUIDED / STRUCTURAL) set by `task-planner`.
- `IMPL_NOTES.md` — appended per implement pass: what changed, per finding.
- `REVIEW.md` — the reviewer's verdict (PASS / FAIL / CONDITIONAL_PASS) on the fixes.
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
and continue (no artifacts → `review`; `AUDIT.md` only → `plan`; `FIX_PLAN.md` with
unchecked items → `next`; all items checked and no `REVIEW.md` → `rereview` step 1;
`REVIEW.md` with a failing verdict → `rereview` step 2, the fix round).

### `review`
1. Read `CLAUDE.md` (and any repo review/contract docs) for context.
2. Delegate the audit to `code-reviewer` with `MODE: audit`. Read-only: no edits in this
   phase. It writes `AUDIT.md` with stable finding IDs and severities.
3. Summarize the top items to the user; stop for direction unless they said to proceed
   straight through.

### `plan`
1. Delegate to `task-planner` with `MODE: plan`, pointing it at `AUDIT.md`. It produces
   `FIX_PLAN.md`: an ordered checklist grouped into batches, each with a `Complexity` field
   (MECHANICAL / GUIDED / STRUCTURAL). Don't ask for a batch size; the planner's own rules
   set it.
2. Read the plan's batch split before going on (see **Cost-efficient routing** in
   `pipeline-core.md`): small, fully specified fixes belong in MECHANICAL batches.
3. Relay any per-item user overrides into the planner's prompt. Do not implement yet.

### `next`

Follow **Batch routing**, **Parallel waves** and **After each batch returns** in
`pipeline-core.md`. The
dispatch is the four-line header (`TASK_DIR`, `MODE: implement`, `PLAN: FIX_PLAN.md`,
`SCOPE: Batch N`, plus `PARALLEL: yes` in a wave) and nothing else — the writers read the plan and `CLAUDE.md` from disk
themselves. **Always send `MODE: implement` here**: `AUDIT.md` sits in the folder from the
start, and a writer left to guess could mistake it for a failed review.

What is specific to this skill: once the batch is ticked (including any junior follow-up),
**report the result and stop so the user can test between batches** — unless the skill was
invoked with `auto`, in which case follow **Straight-through mode** in `pipeline-core.md`.

### `rereview`
1. Every item in `FIX_PLAN.md` is ticked: delegate to `code-reviewer` with `MODE: review`.
   It checks the diff against `FIX_PLAN.md`, confirms each planned finding is actually
   resolved, and writes `REVIEW.md` with a verdict. `AUDIT.md` is left as it was.
2. On FAIL/CONDITIONAL_PASS, follow **Review and fix rounds** in `pipeline-core.md`:
   `code-writer` in `MODE: fix` (it reads `REVIEW.md` itself — don't copy findings into
   `FIX_PLAN.md`), junior for any `Junior-fixable` findings, then `code-reviewer` with
   `MODE: rereview`. Cap fix rounds at 2 before escalating to the user.

### `status`
Run `npx development-pipeline status` and relay it. If the command is unavailable, print a compact progress view: total findings by severity, batches done / remaining,
which artifact phase the pipeline is in, and whether HANDOFF.md is present.

## Feedback, rules, and guardrails

See `pipeline-core.md` (in this skill's folder) — questions, standing rules, and
the engineering guardrails. Two additions specific to this skill:

- In `plan`, state assumptions explicitly. If a finding has multiple plausible fixes,
  present the options with a recommendation — never pick one silently. When that goes out as
  a batch of questions, reserve one of the four `AskUserQuestion` slots for open user input —
  see **Reserve a slot for the user** in `pipeline-core.md`.
- The fix is the *minimum* change that resolves the finding. Every changed line must trace
  to a specific finding ID, and pre-existing dead code gets mentioned in `IMPL_NOTES.md`,
  never deleted as a drive-by.
