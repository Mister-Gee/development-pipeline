---
name: migrate
description: Move a codebase from one thing to another — a framework or library version, an API, a datastore, a language feature or a pattern — as a resumable, file-backed pipeline. Use when the user asks to "migrate from X to Y", "move to the new API", "upgrade the framework to v<N>" (when code must change, not just a version number), "convert these to TypeScript", "switch ORMs", or wants the inventory → staged plan → site-by-site change → review loop. Plans in stages that keep the product working and names the rollback for each. State lives in in-repo markdown files (FEATURE_SPEC.md, IMPL_PLAN.md, IMPL_NOTES.md, REVIEW.md).
hooks:
  PreToolUse:
    - matcher: "Edit|Write|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/migrate/pipeline-guard.js"'
---

# migrate

> **Agent names:** the sub-agents ship in the `development-pipeline` plugin, so their
> registered names are `development-pipeline:feature-scoper`, `development-pipeline:task-planner`,
> `development-pipeline:code-reviewer`, `development-pipeline:code-writer` and
> `development-pipeline:junior-code-writer`. Always pass
> the full prefixed name as `subagent_type`, even where this file says just `code-writer` etc.

A resumable pipeline for "move this codebase from X to Y". The scoper inventories every
place the old thing is used and works out whether old and new can coexist; the planner
stages the move so the product keeps working at each step (bring in the new, move the
usage sites, remove the old); the writers do it — the repeated call-site changes are cheap
rote work for the junior writer — and the reviewer confirms nothing of the old is left
behind by accident.

It runs on the same machinery as `review-implement`: state lives in files under `.pipeline/`, the
work is done by sub-agents, and a new session resumes from the files. What makes it this
pipeline is one extra line on **every** dispatch, to every agent:

```
FOCUS: migration
```

That line switches each agent to its rules for this kind of work (see **Focused pipelines**
in `pipeline-core.md`). Never leave it off.

## Delegation Contract (HARD RULE — read first)

You are the **orchestrator only**. The known failure mode of this skill is the main agent
doing the scoping, the planning or the coding itself "because it's faster". Do not.

- **You MUST NOT**: inventory the usage sites yourself, author
  `FEATURE_SPEC.md`/`IMPL_PLAN.md`/`IMPL_NOTES.md`/`REVIEW.md` content yourself, or use Edit/Write
  on any source or test file. Your only direct writes are ticking checkboxes in
  `IMPL_PLAN.md` and small bookkeeping edits to the artifacts the sub-agents produced.
- **You MUST** launch the sub-agents via the Agent tool:
  - `scope` → `Agent(subagent_type: "development-pipeline:feature-scoper", prompt: …)`
  - `plan` → `Agent(subagent_type: "development-pipeline:task-planner", prompt: …)`
  - `next` → route per batch Complexity (see **Batch routing** in `pipeline-core.md`)
  - `review`/`rereview` → `Agent(subagent_type: "development-pipeline:code-reviewer", prompt: …)`
- **Self-check before every phase**: if you are about to Read more than a handful of
  source files, or about to write findings, spec, plan or code text yourself, stop — that
  work belongs to a sub-agent. Compose its prompt and launch it instead.
- The only exception is when the Agent tool is unavailable or a launch fails twice;
  then say so explicitly to the user before doing anything inline.

## Gate 0 — is the pipeline worth it? (new runs only; skip on resume)

A full pass is at least four sub-agent invocations, two of them on the pipeline's most
expensive tier. That is the right price for a migration with more than a handful of usage sites and the wrong price for replacing one call.

If the old thing is used in two files or fewer and no stored data is involved, offer to make the change directly and run the verification.

**The user's answer decides — never skip the pipeline silently.** If they choose direct,
the Delegation Contract is lifted for that change only. If they choose the pipeline, or
don't answer, proceed to `scope` as normal. Run the pipeline when in doubt.

## Required reading (before your first dispatch)

**Read `pipeline-core.md` (in this skill's folder) now.** It carries the rules this skill
depends on and does not repeat: where the files live (`.pipeline/`), the dispatch and
return formats, the delegation guard, `QUESTIONS.md`, focused pipelines, batch routing,
parallel waves, straight-through (`auto`) mode, metrics, review and fix rounds, the
standing rules, and the engineering guardrails. Read it once per session, before Gate 0.

## Artifacts (single source of truth, written to the task folder)

- `FEATURE_SPEC.md` — **From → To**, the **Inventory** of every usage site grouped by shape, whether old
  and new can **coexist**, and the **Data and Rollback** picture (what is stored, what is
  irreversible, how each stage is undone).
- `IMPL_PLAN.md` — an ordered **checklist** derived from the spec. Items are grouped
  into **batches** (`### Batch 1`, …) each with a `Complexity` field set by
  `task-planner`.
- `IMPL_NOTES.md` — appended per implement pass: what changed, per item.
- `REVIEW.md` — the reviewer's verdict (PASS / FAIL / CONDITIONAL_PASS) on the work.
- `QUESTIONS.md` — every question an agent raised and every answer the user gave.
- `HANDOFF.md` — written by `junior-code-writer` if it cannot finish a batch; the remaining
  items go to `code-writer` (senior).

Each run gets its own task folder (see **Where the files live**), named
`<YYYYMMDD>-migrate-<slug>`.

## Modes

`auto` is a flag, not a mode: it can accompany any mode or task name (see **Straight-through
mode** in `pipeline-core.md`). So is `serial`, which builds one batch at a time even when the
plan allows several at once (see **Parallel waves**).

Dispatch on the argument; with no argument, **infer the phase** from which artifacts exist
in the task folder being resumed and continue (no artifacts → `scope`; `FEATURE_SPEC.md`
only → `plan`; `IMPL_PLAN.md` with unchecked items → `next`; all items checked and no
`REVIEW.md` → `review`; `REVIEW.md` with a failing verdict → the fix round in `review`
step 2).

### `scope`
1. Read `CLAUDE.md` (and any repo architecture docs) for context.
2. Delegate scoping to `feature-scoper` with `MODE: scope` and `FOCUS: migration`, and the
   request in the user's words. Read-only: no edits. It maps the code and writes
   `FEATURE_SPEC.md`, with any open questions in `QUESTIONS.md`.
3. Summarize the spec to the user: the from → to, the size of the inventory, whether it can be staged, and anything irreversible. Put every `OPEN` question to them with
   `AskUserQuestion` and write the answers into `QUESTIONS.md` **before** planning. Then stop
   for direction unless they said to proceed straight through.

### `plan`
1. Delegate to `task-planner` with `MODE: plan` and `FOCUS: migration`, pointing it at
   `FEATURE_SPEC.md`. It produces `IMPL_PLAN.md`: an ordered checklist grouped into batches,
   each with a `Complexity` field (MECHANICAL / GUIDED / STRUCTURAL) and a `## Waves`
   section. Don't ask for a batch size; the planner's own rules set it.
2. Read the plan's batch split before going on (see **Cost-efficient routing** in
   `pipeline-core.md`). The plan should be staged (introduce, move, remove), with the repeated usage-site changes in MECHANICAL batches and a `Risk:` line on any batch that touches stored data or removes the old path.
3. Relay any per-item user overrides into the planner's prompt. Do not implement yet.

### `next`

Follow **Batch routing**, **Parallel waves** and **After each batch returns** in
`pipeline-core.md`. The dispatch is the header (`TASK_DIR`, `MODE: implement`,
`PLAN: IMPL_PLAN.md`, `SCOPE: Batch N`, `FOCUS: migration`, plus `PARALLEL: yes` in a wave)
and nothing else — the writers read the plan and `CLAUDE.md` from disk themselves.
**Always send `MODE: implement` here.**

Once the batch is ticked (including any junior follow-up), **report the result and stop so
the user can test between batches** — unless the skill was invoked with `auto`, in which
case follow **Straight-through mode** in `pipeline-core.md`.

### `review`
1. Every item in `IMPL_PLAN.md` is ticked: delegate to `code-reviewer` with `MODE: review`
   and `FOCUS: migration`. It checks the diff against the plan and the focus checks, and
   writes `REVIEW.md` with a verdict.
2. On FAIL/CONDITIONAL_PASS, follow **Review and fix rounds** in `pipeline-core.md`:
   `code-writer` in `MODE: fix` with `FOCUS: migration` (it reads `REVIEW.md` itself — don't copy findings into
   `IMPL_PLAN.md`), junior for any `Junior-fixable` findings, then `rereview`.

### `rereview`
1. Delegate to `code-reviewer` with `MODE: rereview` and `FOCUS: migration` — continue the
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

- **Every stage leaves the product working.** Never plan or accept a step that only works once a later step lands, unless the spec says old and new cannot coexist — and then say so to the user before building.
- **Data is not code.** Any batch that changes stored data or a schema carries a `Risk:` line, names its backup or rollback step as an item, and pauses for the user's yes even in `auto`. No agent runs a migration against anything but a local or test database.
- **Finish it.** The last stage removes the old path. A migration that stops with both in place is recorded as unfinished in your report, not as done.
- **No design step.** A migration has no new visible surface; never run the design step here.
- A version bump that needs no code change is `deps-upgrade`, not this skill: say so and offer it.
- When you put a batch of questions to the user, reserve one of the four `AskUserQuestion`
  slots for open user input — see **Reserve a slot for the user** in `pipeline-core.md`.
