---
name: build-project
description: Take a new product/project from a raw idea to working code as a resumable, file-backed pipeline. Use when the user wants to "start a new project", "build a new app", "I have an idea for…", "let's brainstorm a product", "spec out a new feature/product", or otherwise wants the brainstorm → PRD → tech spec → plan → build → review loop. Brainstorms interactively with the user, writes PRD.md and TECH_SPEC.md, then hands off to task-planner → code-writer or junior-code-writer (per batch complexity) → code-reviewer (with fix rounds). Carries state in in-repo markdown files so a fresh session resumes from the files instead of re-explaining the idea.
hooks:
  PreToolUse:
    - matcher: "Edit|Write|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/build-project/pipeline-guard.js"'
---

# build-project

> **Agent names:** the sub-agents ship in the `development-pipeline` plugin, so their
> registered names are `development-pipeline:ui-designer`, `development-pipeline:task-planner`,
> `development-pipeline:code-reviewer`,
> `development-pipeline:code-writer` and `development-pipeline:junior-code-writer`. Always pass
> the full prefixed name as `subagent_type`, even where this file says just `code-writer` etc.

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
- **Back half (sub-agents only, via the Agent tool)**:
  - `design` → `Agent(subagent_type: "development-pipeline:ui-designer", prompt: MODE: design, TASK_DIR: .pipeline/product)`
  - `plan` → `Agent(subagent_type: "development-pipeline:task-planner", prompt: MODE: plan, points at PRD.md + TECH_SPEC.md)`
  - `build` → route per batch Complexity (see **Batch routing** in `pipeline-core.md`), then
    `Agent(subagent_type: "development-pipeline:code-reviewer", prompt: …)`; fix rounds route to `code-writer` (senior)
- **You MUST NOT** author `DESIGN.md`/`PLAN.md`/`IMPL_NOTES.md`/`REVIEW.md` yourself, and MUST NOT
  use Edit/Write on any source or test file — not even scaffolding "to get things started."
- **Self-check at the plan gate**: the moment `TECH_SPEC.md` is confirmed, your next
  action is an Agent tool call (to `ui-designer` when the product has a UI and no
  `DESIGN.md` yet, otherwise to `task-planner`) — not writing a design or steps yourself.
- The only exception is when the Agent tool is unavailable or a launch fails twice;
  then say so explicitly to the user before doing anything inline.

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
3. Use `AskUserQuestion` for genuine forks — offer a recommended option first, and keep one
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
`TECH_SPEC.md` and `CLAUDE.md` from disk themselves.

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

- **The front half is interactive by design.** Use `AskUserQuestion` for genuine forks and
  confirm at each gate before writing `PRD.md` or `TECH_SPEC.md`. Every `brainstorm` and
  `spec` question batch reserves one of its four slots for open user input — see **Reserve
  a slot for the user** in `pipeline-core.md`.
- **Files are the memory.** Never re-request an idea that already lives in `PRD.md` or
  `TECH_SPEC.md`. Resuming is re-invoking the skill in the project directory.
- **Don't skip ahead.** No stack decisions during `brainstorm`; no code before `PLAN.md`.
- **v1 is the minimum product that tests the riskiest assumption** — prefer boring
  architecture with few moving parts, and push back if a simpler product would do.

New empty project? Offer to scaffold the repo and a starter `CLAUDE.md` once `TECH_SPEC.md`
is settled.
