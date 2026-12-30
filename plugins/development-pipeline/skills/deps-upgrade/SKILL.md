---
name: deps-upgrade
description: Upgrade a project's dependencies safely as a resumable, file-backed pipeline. Use when the user asks to "upgrade dependencies", "update packages", "bump to the latest versions", "fix npm audit / vulnerable packages", "upgrade <package> to v<N>", or wants the inventory → upgrade-plan → one group at a time → review loop. Separates safe patch and minor bumps from major upgrades with breaking changes, and verifies after every group. State lives in in-repo markdown files (AUDIT.md, FIX_PLAN.md, IMPL_NOTES.md, REVIEW.md).
hooks:
  PreToolUse:
    - matcher: "Edit|Write|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/deps-upgrade/pipeline-guard.js"'
---

# deps-upgrade

> **Agent names:** the sub-agents ship in the `development-pipeline` plugin, so their
> registered names are `development-pipeline:code-reviewer`, `development-pipeline:task-planner`,
> `development-pipeline:code-writer` and `development-pipeline:junior-code-writer`. Always pass
> the full prefixed name as `subagent_type`, even where this file says just `code-writer` etc.

A resumable pipeline for "get these dependencies up to date without breaking the build".
The reviewer inventories what is outdated or vulnerable and what each upgrade would break,
you choose which upgrades to take, the planner puts each group in its own batch, the
writers apply them one group at a time with the full verification after each, and the
reviewer confirms nothing else moved.

It runs on the same machinery as `review-fix`: state lives in files under `.pipeline/`, the
work is done by sub-agents, and a new session resumes from the files. What makes it this
pipeline is one extra line on **every** dispatch, to every agent:

```
FOCUS: dependencies
```

That line switches each agent to its rules for this kind of work (see **Focused pipelines**
in `pipeline-core.md`). Never leave it off.

## Delegation Contract (HARD RULE — read first)

You are the **orchestrator only**. The known failure mode of this skill is the main agent
doing the dependency audit, the planning or the coding itself "because it's faster". Do not.

- **You MUST NOT**: work out the upgrades yourself, author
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
expensive tier. That is the right price for a round of upgrades or one major-version jump, and the wrong price for a single patch bump.

If the user names one package and a patch or minor version, offer to bump it directly and run the project's verification.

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

- `AUDIT.md` — one finding per upgrade group, each with `Upgrade:` (package, from → to, step size), `Command:`, `Breaking:` (changes that touch this repo, with the usage sites) and `Rote:`, each with an ID (`F-001`…), a severity (BLOCKER / MAJOR / MINOR) and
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
`<YYYYMMDD>-deps-upgrade-<slug>`.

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
1. Read `CLAUDE.md` for context. Then check `git status`: if the tree has uncommitted changes, tell the user an upgrade is much easier to undo from a clean tree or its own branch, and let them decide.
2. Delegate the audit to `code-reviewer` with `MODE: audit` and `FOCUS: dependencies`, plus any
   area the user named (a folder, a package) in a sentence. Read-only: no edits in this
   phase. It writes `AUDIT.md` with stable finding IDs and severities.
3. Summarize as a short table: package, from → to, patch/minor/major, vulnerability or not, and what breaks. **Stop here even with `auto`**: ask which findings to act on,
   and record the choice in `QUESTIONS.md` as an `ANSWERED` entry titled exactly
   `Findings to act on`, so the planner plans only those. Nothing found, or nothing chosen →
   close the task (see **Closing a task early** in `pipeline-core.md`).

### `plan`
1. Delegate to `task-planner` with `MODE: plan` and `FOCUS: dependencies`, pointing it at
   `AUDIT.md`. It produces `FIX_PLAN.md`: an ordered checklist grouped into batches,
   each with a `Complexity` field (MECHANICAL / GUIDED / STRUCTURAL) and a `## Waves`
   section. Don't ask for a batch size; the planner's own rules set it.
2. Read the plan's batch split before going on (see **Cost-efficient routing** in
   `pipeline-core.md`). Patch and minor bumps belong in MECHANICAL batches; every major upgrade must be a batch of its own with a `Risk:` line.
3. Relay any per-item user overrides into the planner's prompt. Do not implement yet.

### `next`

Follow **Batch routing**, **Parallel waves** and **After each batch returns** in
`pipeline-core.md`. The dispatch is the header (`TASK_DIR`, `MODE: implement`,
`PLAN: FIX_PLAN.md`, `SCOPE: Batch N`, `FOCUS: dependencies`, plus `PARALLEL: yes` in a wave)
and nothing else — the writers read the plan and `CLAUDE.md` from disk themselves.
**Always send `MODE: implement` here.** Every batch changes the manifest and lockfile, so the capacity script will run them one at a time; that is correct here.

Once the batch is ticked (including any junior follow-up), **report the result and stop so
the user can test between batches** — unless the skill was invoked with `auto`, in which
case follow **Straight-through mode** in `pipeline-core.md`.

### `review`
1. Every item in `FIX_PLAN.md` is ticked: delegate to `code-reviewer` with `MODE: review`
   and `FOCUS: dependencies`. It checks the diff against the plan and the focus checks, and
   writes `REVIEW.md` with a verdict.
2. On FAIL/CONDITIONAL_PASS, follow **Review and fix rounds** in `pipeline-core.md`:
   `code-writer` in `MODE: fix` with `FOCUS: dependencies` (it reads `REVIEW.md` itself — don't copy findings into
   `FIX_PLAN.md`), junior for any `Junior-fixable` findings, then `rereview`.

### `rereview`
1. Delegate to `code-reviewer` with `MODE: rereview` and `FOCUS: dependencies` — continue the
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

- **Verified group by group.** Every major upgrade is a batch of its own with the full verification after it. Patch and minor bumps may share a batch, one item per group, with the incremental check after each item, so a red result still points at one upgrade.
- **If the audit shows an upgrade needs real code changes across many files,** that is a migration: say so and offer `/migrate` for it instead of planning it here.
- **Never two major upgrades in one batch,** and every major upgrade pauses for the user's yes in `auto` (its `Risk:` line does that).
- **Only what was chosen.** Writers run the exact command in the item. An upgrade that drags in an unplanned major version of something else is a blocked item and a question.
- **Installing packages changes the machine.** The writers run the project's own package manager, pinned to the exact version in the item, and nothing else: no global installs, no `update`, no `audit fix`, no `--force`. A failed bump is undone with the package manager (reinstall the old version), not by editing the manifest.
- When you put a batch of questions to the user, reserve one of the four `AskUserQuestion`
  slots for open user input — see **Reserve a slot for the user** in `pipeline-core.md`.
