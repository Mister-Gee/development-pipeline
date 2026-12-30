---
name: security-audit
description: Audit a codebase for security vulnerabilities and drive the fixes to completion as a resumable, file-backed pipeline. Use when the user asks for a "security audit", "security review", "find vulnerabilities", "check for injection / auth / secrets problems", "harden this app", or wants the audit → fix-plan → fix → review loop for security issues in their own code. Static analysis of the repository only. It never scans or attacks a running system. State lives in in-repo markdown files (AUDIT.md, FIX_PLAN.md, IMPL_NOTES.md, REVIEW.md).
hooks:
  PreToolUse:
    - matcher: "Edit|Write|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/security-audit/pipeline-guard.js"'
---

# security-audit

> **Agent names:** the sub-agents ship in the `development-pipeline` plugin, so their
> registered names are `development-pipeline:code-reviewer`, `development-pipeline:task-planner`,
> `development-pipeline:code-writer` and `development-pipeline:junior-code-writer`. Always pass
> the full prefixed name as `subagent_type`, even where this file says just `code-writer` etc.

A resumable pipeline for "find the security holes in this codebase and close them". The
reviewer audits the code statically for vulnerabilities, you choose which to fix, the
planner turns them into batches, the writers fix the causes, and the reviewer confirms each
hole is actually closed.

It runs on the same machinery as `review-fix`: state lives in files under `.pipeline/`, the
work is done by sub-agents, and a new session resumes from the files. What makes it this
pipeline is one extra line on **every** dispatch, to every agent:

```
FOCUS: security
```

That line switches each agent to its rules for this kind of work (see **Focused pipelines**
in `pipeline-core.md`). Never leave it off.

## Delegation Contract (HARD RULE — read first)

You are the **orchestrator only**. The known failure mode of this skill is the main agent
doing the audit, the planning or the coding itself "because it's faster". Do not.

- **You MUST NOT**: run the security audit yourself, author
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
expensive tier. That is the right price for an audit and usually the right price for a single vulnerability too, because a fix that is not reviewed is how one hole becomes two.

If the user names one specific, small issue (for example "escape this one output"), you may offer to fix it directly — but recommend the pipeline, and never skip it for anything touching authentication, authorization, secrets, payments or stored personal data.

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

- `AUDIT.md` — the vulnerabilities found, each with an `Exploit:` line (how it is reached and what it gives an attacker) and a `CWE:` where known, each with an ID (`F-001`…), a severity (BLOCKER / MAJOR / MINOR) and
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
`<YYYYMMDD>-security-audit-<slug>`.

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
1. Read `CLAUDE.md` for context. Before dispatching, run `git check-ignore -q .pipeline/x`. If `.pipeline/` is **not** ignored, stop and ask: `AUDIT.md` will describe unfixed vulnerabilities, and the user must either let you add the ignore line or say plainly that they accept the file being committable.
2. Delegate the audit to `code-reviewer` with `MODE: audit` and `FOCUS: security`, plus any
   area the user named (a folder, a package) in a sentence. Read-only: no edits in this
   phase. It writes `AUDIT.md` with stable finding IDs and severities.
3. Summarize the findings by severity. If any finding is a leaked secret, tell the user plainly that removing it from the code does not un-leak it and it must be rotated. **Stop here even with `auto`**: ask which findings to act on,
   and record the choice in `QUESTIONS.md` as an `ANSWERED` entry titled exactly
   `Findings to act on`, so the planner plans only those. Nothing found, or nothing chosen →
   close the task (see **Closing a task early** in `pipeline-core.md`).

### `plan`
1. Delegate to `task-planner` with `MODE: plan` and `FOCUS: security`, pointing it at
   `AUDIT.md`. It produces `FIX_PLAN.md`: an ordered checklist grouped into batches,
   each with a `Complexity` field (MECHANICAL / GUIDED / STRUCTURAL) and a `## Waves`
   section. Don't ask for a batch size; the planner's own rules set it.
2. Read the plan's batch split before going on (see **Cost-efficient routing** in
   `pipeline-core.md`). Each fixed vulnerability should have a regression test item where a test is feasible.
3. Relay any per-item user overrides into the planner's prompt. Do not implement yet.

### `next`

Follow **Batch routing**, **Parallel waves** and **After each batch returns** in
`pipeline-core.md`. The dispatch is the header (`TASK_DIR`, `MODE: implement`,
`PLAN: FIX_PLAN.md`, `SCOPE: Batch N`, `FOCUS: security`, plus `PARALLEL: yes` in a wave)
and nothing else — the writers read the plan and `CLAUDE.md` from disk themselves.
**Always send `MODE: implement` here.**

Once the batch is ticked (including any junior follow-up), **report the result and stop so
the user can test between batches** — unless the skill was invoked with `auto`, in which
case follow **Straight-through mode** in `pipeline-core.md`.

### `review`
1. Every item in `FIX_PLAN.md` is ticked: delegate to `code-reviewer` with `MODE: review`
   and `FOCUS: security`. It checks the diff against the plan and the focus checks, and
   writes `REVIEW.md` with a verdict.
2. On FAIL/CONDITIONAL_PASS, follow **Review and fix rounds** in `pipeline-core.md`:
   `code-writer` in `MODE: fix` with `FOCUS: security` (it reads `REVIEW.md` itself — don't copy findings into
   `FIX_PLAN.md`), junior for any `Junior-fixable` findings, then `rereview`.

### `rereview`
1. Delegate to `code-reviewer` with `MODE: rereview` and `FOCUS: security` — continue the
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

- **Static and local only.** The audit reads the repository. No agent runs an exploit, scans a network, or calls a production system, and nobody installs a scanning tool without the user asking.
- **Never copy a secret.** Findings name the file, line and kind of secret, never the value — not in `AUDIT.md`, not in your summary, not in a question.
- **Fix the cause.** A fix that blocks the one input from the finding and leaves the sibling paths open is not a fix; the reviewer checks for it.
- **This is not a guarantee.** Say in your final report what the audit did not cover (its "Not Reviewed" section). A clean audit means nothing was found, not that nothing is there.
- When you put a batch of questions to the user, reserve one of the four `AskUserQuestion`
  slots for open user input — see **Reserve a slot for the user** in `pipeline-core.md`.
