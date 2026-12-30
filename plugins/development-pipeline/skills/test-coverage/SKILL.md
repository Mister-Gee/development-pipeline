---
name: test-coverage
description: Find behaviour that no test protects and add the missing tests, as a resumable, file-backed pipeline. Use when the user asks to "improve test coverage", "add tests for this module", "find what is untested", "write the missing tests", "raise coverage", or wants the audit → test-plan → write tests → review loop. Adds tests only. It does not change production code, and it reports real bugs it finds instead of quietly fixing them. State lives in in-repo markdown files (AUDIT.md, FIX_PLAN.md, IMPL_NOTES.md, REVIEW.md).
hooks:
  PreToolUse:
    - matcher: "Edit|Write|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/test-coverage/pipeline-guard.js"'
---

# test-coverage

> **Agent names:** the sub-agents ship in the `development-pipeline` plugin, so their
> registered names are `development-pipeline:code-reviewer`, `development-pipeline:task-planner`,
> `development-pipeline:code-writer` and `development-pipeline:junior-code-writer`. Always pass
> the full prefixed name as `subagent_type`, even where this file says just `code-writer` etc.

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
- **You MUST** launch the sub-agents via the Agent tool:
  - `audit` → `Agent(subagent_type: "development-pipeline:code-reviewer", prompt: …)`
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
expensive tier. That is the right price for covering a module or a codebase and the wrong price for one test.

If the user wants a test or two for one named function, offer to write them directly.

**The user's answer decides — never skip the pipeline silently.** If they choose direct,
the Delegation Contract is lifted for that change only. If they choose the pipeline, or
don't answer, proceed to `audit` as normal. Run the pipeline when in doubt.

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
1. Read `CLAUDE.md` for context.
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
and nothing else — the writers read the plan and `CLAUDE.md` from disk themselves.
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
- When you put a batch of questions to the user, reserve one of the four `AskUserQuestion`
  slots for open user input — see **Reserve a slot for the user** in `pipeline-core.md`.
