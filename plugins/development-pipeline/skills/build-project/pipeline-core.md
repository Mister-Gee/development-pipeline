# Pipeline Core

Shared rules for every skill in this package: `build-project`, `review-implement`,
`review-fix`, and the focused pipelines `security-audit`, `test-coverage`, `deps-upgrade`,
`refactor` and `migrate`. Each of those skills instructs you to read this file before its first dispatch. Everything here
applies to all three; anything skill-specific (Gate 0, Modes) stays in the skill itself.

Where this file says **"the plan file"**, read it as whichever the calling skill uses:
`FIX_PLAN.md` (review-fix, security-audit, test-coverage, deps-upgrade), `IMPL_PLAN.md`
(review-implement, refactor, migrate), or `PLAN.md` (build-project).

---

## Where the files live (`.pipeline/`)

New tasks keep every pipeline file under `.pipeline/` at the repo root, never loose in the
root itself.

```
.pipeline/
  product/                                # build-project only
    PRD.md  TECH_SPEC.md  DESIGN.md
  20261007-review-fix-auth-audit/         # one folder per task
    AUDIT.md  FIX_PLAN.md  IMPL_NOTES.md  REVIEW.md  QUESTIONS.md
  20261009-review-implement-csv-export/
    FEATURE_SPEC.md  DESIGN.md  IMPL_PLAN.md  IMPL_NOTES.md  REVIEW.md  QUESTIONS.md
  20261012-build-project-m1-accounts/     # build-project: one folder per milestone
    PLAN.md  IMPL_NOTES.md  REVIEW.md  QUESTIONS.md
  20261015-deps-upgrade-react-19/         # focused pipelines use the review-fix or review-implement layout
    AUDIT.md  FIX_PLAN.md  IMPL_NOTES.md  REVIEW.md  QUESTIONS.md
```

`HANDOFF.md` appears in a task folder only while a junior batch is waiting for the senior
writer. During a parallel wave each writer keeps its own `IMPL_NOTES.batch-<N>.md` (and
`HANDOFF.batch-<N>.md`), which you merge when the wave is back. `QUESTIONS.md` appears the first time anyone has a question for the user.

- **Task folder name:** `<YYYYMMDD>-<skill>-<short-kebab-slug>`. Take the date from the
  shell (`date +%Y%m%d`), not from memory. The folder name is the Task ID every agent copies
  into its files.
- **Older tasks at the repo root (1.x layout) still work.** If the repo root has `PLAN.md`,
  `FIX_PLAN.md`, `IMPL_PLAN.md`, `FEATURE_SPEC.md`, `REVIEW.md`, `IMPL_NOTES.md` or
  `HANDOFF.md`, that is a task too: call it **root**. Offer once to move it into a
  `.pipeline/` task folder (named from its Task ID, or `<YYYYMMDD>-<skill>-legacy`), using
  `git mv` for tracked files. **Never move anything without a yes**: a root `PLAN.md` may be
  the project's own document. If the user declines, keep working with it in place using
  `TASK_DIR: .`. For build-project, look for `PRD.md` / `TECH_SPEC.md` in
  `.pipeline/product/` first, then at the repo root.
- **Git-ignore `.pipeline/`.** The first time you create `.pipeline/` in a git repo, add a
  `.pipeline/` line to `.gitignore` (create the file if needed). Pipeline files are local
  working state, and an `AUDIT.md` or `REVIEW.md` can describe security problems that are
  not fixed yet, which must never reach a public repo. This is the one edit outside the task
  folder you may make. If the user later removes the line, don't add it back.
- **List task folders with the shell** (`ls -d .pipeline/*/`). Search tools such as Glob and
  Grep may skip git-ignored folders.

### Choosing the task

1. **Split the argument.** Take out the flags `auto` and `serial` first: they are never a
   mode or a task name. The **first** remaining word is the mode only if it is one of this
   skill's mode names **and** nothing follows it, or what follows matches an existing task.
   (`/deps-upgrade next` on its own is the mode; `/migrate next 14 to 15` is a request
   about Next.js.) Anything else is a **task reference**. This skill's task folders are
   exactly those named `<8 digits>-<this skill's name>-…`; a folder that merely contains the
   skill's name further along belongs to another skill.
2. **A task reference was given:** match it against this skill's task folders (and **root**),
   ignoring case, the date and the skill name. Try, in order: the exact slug; slugs
   containing every word of the reference; the closest slug. `root` or `legacy` means the
   root task.
   - one match → resume it, even if it is finished or was abandoned
   - several → ask the user which one, newest first
   - none → the reference is a new request: start a new task with a slug made from it
3. **No task reference:** resume this skill's one **unfinished** task. A task is finished
   when every plan file in its folder is fully ticked, its `REVIEW.md` verdict is PASS and
   its plan's "Deferred Phases" section says None (see **Phases**) — or when its folder
   holds a `CLOSED` file (see **Closing a task early**).
   If several are unfinished, ask which one, newest first, and remind the user they can pass
   a name next time. If none are, start a new task.
4. **Starting a new task:** create its folder before the first dispatch. In a git repo,
   also do two things in the same shell call:
   - Run `git status --porcelain`. If the tree has uncommitted changes, tell the user once
     that the pipeline's work will be mixed in with them and is easier to undo from a clean
     tree or its own branch, and let them choose to go on.
   - Record where the task started, so the reviewer judges only this task's changes:
     `i="$(git rev-parse --git-dir)/pipeline-snap-index"; rm -f "$i"; GIT_INDEX_FILE="$i" git read-tree HEAD && GIT_INDEX_FILE="$i" git add -A && GIT_INDEX_FILE="$i" git write-tree > "<TASK_DIR>/baseline-tree.txt"; rm -f "$i"`

Never delete or rewrite another task's folder. Old folders are history; because every task
has its own folder, nothing needs clearing before a new one starts.

---

## Delegation guard (`.pipeline/.active`)

The skill ships a hook, `pipeline-guard.js`, that runs before every file edit. While the
marker file `.pipeline/.active` exists it **refuses your own edits to anything outside
`.pipeline/`**, and refuses source edits by the planner, scoper, designer and reviewer. Writers are
not affected. This is the Delegation Contract enforced by the harness instead of by trust.

- **Write the marker** as soon as the task folder is chosen, and again whenever you resume:
  `printf '%s\n' "<task folder name>" > .pipeline/.active`
- **Remove it** (`rm -f .pipeline/.active`) when the task's review passes, when you stop
  because the user must decide something and they may want to edit code meanwhile, and
  when the user chooses to work directly. At Gate 0 "direct", never write it.
- **If the guard refuses you**, that is the contract working: dispatch a writer. Do not
  route around it with shell commands (`sed`, `echo >`, `git apply`) — the hook cannot see
  those, which is exactly why doing so is a contract violation.
- **If a writer reports its own edits were refused**, the guard has misread who is calling.
  Create `.pipeline/.guard-off` (the guard then allows everything), tell the user, and
  re-dispatch. Don't delete that file yourself afterwards.

The marker is ignored when it is more than a day old, so a crashed session cannot lock the
repo.

---

## The dispatch (what you send every sub-agent)

Every dispatch starts with these lines, then at most a few sentences of task-specific
direction:

```
TASK_DIR: <task folder, or . for the root task>
MODE: <the agent's mode for this run — see the table>
PLAN: <plan file name>            (omit before a plan exists)
SCOPE: <batch number, item IDs, or finding IDs>   (omit when the mode needs none)
FOCUS: <value>                    (every agent, in the focused pipelines only — see Focused pipelines)
DESIGN: <path to DESIGN.md>       (planner, senior writer, reviewer: only when the task has a settled design)
PARALLEL: yes                     (writers only, and only in a parallel wave)
```

| Agent | Modes |
|-------|-------|
| `feature-scoper` | `scope` |
| `ui-designer` | `design`, `revise` |
| `task-planner` | `plan`, `amend` |
| `code-writer` | `implement`, `fix`, `handoff` |
| `junior-code-writer` | `implement`, `follow-up`, `minor-fix` |
| `code-reviewer` | `audit` (whole codebase), `review`, `rereview` |

- **Always name the MODE.** Agents fall back to guessing from which files exist only when
  you forget, and that guess is wrong in review-fix, where `AUDIT.md` is present from the
  first batch.
- **Name files; never paste them.** Every agent has its own Read tool. Don't paste file
  contents, item text, or file lists into a prompt.
- **One batch per writer dispatch.** Several writers may run at once, each on its own
  batch: see **Parallel waves**.

## The return (what every sub-agent sends back)

Every agent ends its final message with this block. Read it first; open the files only for
what the block points you to.

```
RESULT: DONE | BLOCKED | HANDOFF | ESCALATE
MODE: <mode it ran>
WROTE: <pipeline files written, full paths>
ITEMS_DONE: <IDs, or none>
ITEMS_BLOCKED: <IDs, or none>
QUESTIONS: <Q-IDs it added to QUESTIONS.md, or none>
PLAN_DEFECTS: <item IDs the plan got wrong, or none>
FOLLOW_UP: <writers: yes if it left a junior follow-up list in IMPL_NOTES.md, else none>
VERDICT: <reviewer only: PASS | FAIL | CONDITIONAL_PASS | AUDIT | none>
JUNIOR_FIXABLE: <reviewer only: IDs of findings tagged Junior-fixable, or none>
```

| RESULT | Meaning | What you do |
|--------|---------|-------------|
| `DONE` | The run finished and its file exists | Run the checks below, then continue |
| `BLOCKED` | Some or all items could not be done | See **Questions** and **Plan defects** |
| `HANDOFF` | Junior stopped mid-batch and wrote `HANDOFF.md` | See **Handoff handling** |
| `ESCALATE` | The agent refused to start or go on (two fix rounds used, wrong routing, a missing input file, Task ID mismatch). It changed nothing | Fix the routing if the reason is yours (wrong agent or mode, missing file); otherwise stop and tell the user why |

A return with no block is a failed dispatch: treat it like a missing file below.

### Checks after every return

1. For a `DONE` or `BLOCKED` return, the file the run was meant to produce exists in
   `TASK_DIR`: `FEATURE_SPEC.md` after scope, `DESIGN.md` after design or revise, `AUDIT.md` after audit, the plan file after
   plan, `IMPL_NOTES.md` after a writer, `REVIEW.md` after review or rereview. A `HANDOFF`
   return needs `HANDOFF.md` instead, and an `ESCALATE` return needs no file.
2. No pipeline file appeared outside `TASK_DIR`. Compare the `WROTE:` paths with
   `git status --porcelain --untracked-files=all` and a listing of the repo root.
3. Move a stray into `TASK_DIR` (that counts as bookkeeping) and tell the user. If the
   expected file is missing, the dispatch failed: re-dispatch once, then stop and report.

### Continue an agent instead of starting a new one

A fresh agent re-reads the plan, the spec and the source files before it does anything. An
agent you already ran still has all of that loaded. So when the next step belongs to the
**same agent on the same batch or task**, continue it (send it a follow-up message with the
new `MODE` and `SCOPE`) instead of launching a new one:

- the user answered a question that blocked it
- the batch's verification came back red and the same writer should fix it
- the senior writer that built the code now runs its fix round
- the reviewer that wrote `REVIEW.md` now runs the re-review
- the planner amends a plan it wrote

Launch a fresh agent when the earlier one is gone (new session, or the tool reports it is
unavailable), when the next step belongs to a different agent, or when the next step is a
new batch. Nothing is lost either way: the files are the state.

---

## Questions (`QUESTIONS.md`)

Sub-agents cannot talk to the user. Every question from any agent, and every answer the user
gives, lives in one file per task: `<TASK_DIR>/QUESTIONS.md`. Agents read it at the start of
every run, so an answer given once is never asked again, in this session or a later one.

```markdown
# Questions

Task ID: [task-id]

## Q-001 — [one-line question]
From: [agent] ([mode], [item or finding ID])
Status: OPEN | ANSWERED
Context: [what the agent found, with file:line]
Options: [the realistic choices]
Recommendation: [the agent's pick and why, or "none"]
Answer: [written by the orchestrator, in the user's words]
```

- **Agents append entries; only you write `Answer:` and flip `Status:`.**
- **When a return lists `QUESTIONS:`**, read those entries and put them to the user with
  `AskUserQuestion`, the agent's recommendation first. Write each answer into the file, then
  continue the agent that asked (see above) so it can finish the blocked items: a writer or
  scoper in the mode it was in, the planner with `MODE: amend` and the Q-IDs as `SCOPE`.
- **Don't invent answers to keep the pipeline moving.** If the user's answer changes scope,
  say so and send the affected items back to `task-planner` in `amend` mode.
- Questions you ask the user yourself in an interactive phase (brainstorm, spec, scope
  review) whose answers a later agent needs go in the file too, already `ANSWERED`.

### Plan defects go to the planner, not the user

When a writer's return lists `PLAN_DEFECTS:`, the plan is provably wrong (it names a file,
function or signature that doesn't exist, or the change as written cannot compile). The user
can't usually help with that. Dispatch `task-planner` with `MODE: amend` and those item IDs;
it reads the evidence in `IMPL_NOTES.md` and rewrites only those items. Then **route the
batch again by its `Complexity`** — an amended batch can change class — with those item IDs
as `SCOPE`. Go to the user only if the planner returns a question of its own.

Only items that live in the plan file can be plan defects. A blocked follow-up item or
minor fix is never sent to the planner (see below).

### Reserve a slot for the user (interactive phases only)

A batch of questions you wrote can only surface forks *you* already thought of. So when an
interactive phase — build-project's `brainstorm` and `spec`, review-implement's `scope`, and
any batch of fix-choice questions review-fix's `plan` puts to the user — sends **more than
one question in a call**, spend at most three slots on your own forks and give the remaining
one to the user:

- header: `Your call` (or `Anything else`)
- question: "Anything I haven't asked about — a concern, a constraint, or a question of your
  own?"
- options: "Nothing — carry on" first, as the low-friction default, then "I have a question"
  and "I want to change something you've already decided"

`AskUserQuestion` accepts **at most 4 questions per call** — this is one of those four
reserved, never a fifth appended. Each question carries 2–4 options and the harness adds
"Other" itself, so never author an "Other" option.

If the user picks anything other than "carry on", **resolve it before moving to the next
phase** — it is a fork, and the answer may change the artifact you were about to write.

Scope: question *batches* in those phases only. A single clarifying question mid-plan or
mid-implementation stays a single question.

---

## Focused pipelines (`FOCUS`)

Five skills are the same machinery pointed at one kind of work. Each sends one extra header
line, `FOCUS: <value>`, on **every** dispatch of the task, to every agent. The agents carry
the rules for each value; you only have to send the line.

| Skill | `FOCUS` | Starts with | Then plans into |
|-------|---------|-------------|-----------------|
| `security-audit` | `security` | `code-reviewer`, `MODE: audit` → `AUDIT.md` | `FIX_PLAN.md` |
| `test-coverage` | `tests` | `code-reviewer`, `MODE: audit` → `AUDIT.md` | `FIX_PLAN.md` |
| `deps-upgrade` | `dependencies` | `code-reviewer`, `MODE: audit` → `AUDIT.md` | `FIX_PLAN.md` |
| `refactor` | `refactor` | `feature-scoper`, `MODE: scope` → `FEATURE_SPEC.md` | `IMPL_PLAN.md` |
| `migrate` | `migration` | `feature-scoper`, `MODE: scope` → `FEATURE_SPEC.md` | `IMPL_PLAN.md` |

- The three audit-first skills behave like `review-fix` from `plan` onward; the two
  scope-first skills behave like `review-implement`. Everything else in this file applies
  unchanged: routing, waves, questions, metrics, review and fix rounds.
- `review-fix`, `review-implement` and `build-project` send no `FOCUS` line.
- "Every dispatch" includes the ones after the first build: `amend`, `fix`, `minor-fix`,
  `follow-up`, `handoff`, `rereview`, a wave repair, and continuing an agent with a new
  `MODE`. A fix round without the line is how a test-only task ends up patching production
  code.
- A task keeps the focus it started with. Never add, drop or change the line on resume: the
  task folder's name carries the skill, and the skill fixes the focus.
- After an audit-first skill's audit, always stop for the user to choose which findings to
  act on, and record the choice in `QUESTIONS.md` as an `ANSWERED` entry titled exactly
  `Findings to act on`. The planner refuses to plan without it, so a session that ended
  before the user chose resumes at that question, not at `plan`. If the audit found
  nothing, or the user chooses nothing, close the task (see **Closing a task early**).
- None of the five runs the design step.

---

## Design step (`DESIGN.md`)

Work the user will see is designed before it is planned. `ui-designer` writes `DESIGN.md`:
the direction, the tokens and components, every screen with its states and exact copy, and
a list of design checks. The planner plans from it, the writers build from it and the
reviewer checks against it.

**When it runs** — after the scope or the tech spec is settled, before `plan`:

- review-implement: `FEATURE_SPEC.md` says `UI surface: yes`. The design goes in the task
  folder.
- build-project: `TECH_SPEC.md` says `UI surface: yes`. One design covers the whole product:
  dispatch with `TASK_DIR: .pipeline/product`. Every milestone plans from it.
- Never for any other skill (a fix, a refactor or an upgrade does not change the look), for a spec that says
  `UI surface: no`, for an older root task (`TASK_DIR: .`), or when the script below prints
  `DESIGN: off` (`"design": "off"` in `.pipeline/config.json`).

**A design is settled** when `DESIGN.md` exists, no section in it is marked `PENDING Q-D…`,
and its header says `Approved: yes` or `Approved: auto`. A settled design is never redone.
One that exists but is not settled (a session ended mid-step) is picked up at step 3.

**How:**

1. Run the script beside this file, naming the spec being designed from:
   `node "<folder this file is in>/pipeline-design.js" "<path to FEATURE_SPEC.md or TECH_SPEC.md>"`
   It prints what is being built (`web`, `mobile`, `desktop`, `game`) and which design
   guides to use: the bundled references for that platform (the checklist, the generic-look
   and motion references, the game reference), plus up to two design skills the user has
   installed. A `LIBRARIES:` line appears when `.pipeline/config.json` pre-approves UI
   libraries (`"designLibraries": ["motion", "sonner"]`). Relay any `NOTE:` line to the user.
2. Dispatch `ui-designer` with `TASK_DIR`, `MODE: design`, and the script's `PLATFORM:`,
   `GUIDES:` and (when printed) `LIBRARIES:` lines copied exactly. Send the same lines with
   every later `MODE: revise`. Don't open the guides yourself.
3. Run the post-return checks. The designer's questions are numbered `Q-D001`, `Q-D002` … in
   the `QUESTIONS.md` beside `DESIGN.md`. Put every `OPEN` one to the user, write the
   answers in, and continue the designer with `MODE: revise` and those IDs as `SCOPE`.
4. **Show the user the design before planning from it:** the Direction and the list of
   screens in a few lines, with the file's path, and ask whether to plan from it or change
   something. For each change they ask for, add an entry to that `QUESTIONS.md` as
   `Q-D00N`, already `ANSWERED` in their words, then dispatch `MODE: revise` with those IDs.
5. On their yes, record it: `sed -i 's/^Approved:.*/Approved: yes/' "<path to DESIGN.md>"`.
   That header line is the only part of the file you ever change. With `auto`, skip the
   confirmation in step 4 and write `Approved: auto`; questions still stop.

**The `DESIGN:` line.** Once a design is settled, every dispatch to `task-planner`,
`code-writer` and `code-reviewer` for a task it covers carries one more header line:
`DESIGN: <path to DESIGN.md>`. Agents use a design only when given that line, so a
`DESIGN.md` never leaks into work it was not made for. Send it for a review-implement task
whose own folder holds the design, and for every build-project milestone once
`.pipeline/product/DESIGN.md` is settled. Never send it in any other skill, and never to junior
(the plan quotes what junior needs).

**Keeping it true.** `DESIGN.md` is the designer's file. When something later shows the
design must change, change the design first, then the plan:

- The user changes what a screen shows or says → record it as an answered `Q-D` entry
  beside the design and dispatch `MODE: revise` with that ID, before the planner's `amend`.
- A planner or writer question that starts `Design gap:` (a screen, state or string the
  design lacks — common when a later build-project milestone reaches a screen nobody
  designed) is not put to the user. Copy it into the design's `QUESTIONS.md` as a `Q-D`
  entry with `Answer: design it`, dispatch `MODE: revise` with that ID, then answer the
  original question with "See DESIGN.md <section>" and continue the agent that asked. Take
  it to the user only if the designer comes back with a question of its own.

---

## Batch routing (every implement dispatch)

Which batch is next, and whether more than one can go out together, comes from the capacity
script (see **Parallel waves**). Each batch it names is routed like this:

```
1. HANDOFF.md exists in the task folder
   → code-writer, MODE: handoff

2. Otherwise read the next unticked batch's Complexity field in the plan file
   → MECHANICAL            → junior-code-writer, MODE: implement
   → GUIDED or STRUCTURAL  → code-writer, MODE: implement

3. A writer's return says FOLLOW_UP: yes
   → junior-code-writer, MODE: follow-up, SCOPE: that batch
```

### After each batch returns

1. Read the return block and run the checks above.
2. `HANDOFF` → **Handoff handling**. `QUESTIONS` / `PLAN_DEFECTS` → the sections above.
3. `FOLLOW_UP: yes` → dispatch junior in `follow-up` mode before ticking anything, and do
   step 4 after it returns. The senior may have skipped the full verification because the
   build cannot pass until the follow-up lands; junior runs it.
4. **Run the plan's incremental check yourself** (the fast one) and read the exit code. (A
   batch built in a parallel wave is checked by the wave's steps instead.) The
   last writer on the batch already ran the full verification and recorded exit codes in
   `IMPL_NOTES.md`, and the reviewer re-runs it independently; a third full run here buys
   nothing.
   - Recorded results green and your check green → tick the batch's done items.
   - Red, and `IMPL_NOTES.md` shows with evidence that the failure was there before this
     batch ("Pre-existing Issues") → tick the done items, tell the user once, and continue.
   - Otherwise red → don't start the next batch on a broken tree. Continue the same writer
     with the failing output. If it is red again, give the batch to `code-writer` (if junior
     had it) or stop and tell the user (if senior had it).
5. A blocked item stays unticked. A batch with blocked items is not finished. What junior
   blocked and marked "needs senior" goes to `code-writer` with `MODE: implement`:
   - plan items → `SCOPE:` the item IDs
   - follow-up items (`T-004-f1`) → `SCOPE: Batch N follow-up <IDs>`; the senior reads them
     from the follow-up list in `IMPL_NOTES.md`
   - minor fixes (`Mi1`, `N1`) → no further dispatch. They are minor by definition: leave
     them open and list them in your report to the user.
6. **An item blocked as `test failed`** (a test written to the plan fails against the code
   as it is — common in `test-coverage`, and in a refactor's characterization batch) goes
   **once** to `code-writer`, `MODE: implement`, `SCOPE:` that item, with one sentence:
   "Classify the failing test: is the plan's expected result wrong, or is the code?" It
   changes no production code. Then:
   - expectation wrong (`PLAN_DEFECTS`) → planner `amend`, and the item is built again
   - code wrong (a `QUESTIONS` entry starting `Bug:`) → put it to the user. Unless they
     want it handled inside this task, **drop the item**: tick it and append the reason,
     `- [x] F-007 — … — DROPPED: bug in the code, see Q-003`. A dropped item counts as done
     everywhere; list every dropped item in your final report.
   You may drop an item only on the user's word, never to get past a block yourself.

### Handoff handling (`HANDOFF.md` exists)

`junior-code-writer` could not finish its batch. The remaining items go to `code-writer`
with `MODE: handoff` — never back to junior.

- `code-writer` reads `HANDOFF.md` itself, completes the remaining items and deletes the file.
- Do not re-run the items `HANDOFF.md` lists as completed.
- Once the batch is finished, tick **all** of its items: junior's and senior's together.

---

## Parallel waves (several writers at once)

Batches that cannot collide can be built at the same time. The planner decides which: the
plan's `## Waves` section puts batches that share no file and need nothing from each other
on one line (`Wave 2: Batch 2, Batch 3`). A plan without that section is built one batch at
a time. So is everything when the skill is invoked with `serial`: add `--serial` to the
command below on every call of that invocation. (`--set off` makes it permanent for the repo.)

**Ask the capacity script what to dispatch.** Before every implement dispatch, run the
script that sits beside this file:

`node "<folder this file is in>/pipeline-capacity.js" "<TASK_DIR>/<plan file>"`

```
WRITERS: 2
WAVE: 2
BATCHES: Batch 2, Batch 3
REASON: 5-hour limit 41% used, 7-day limit 22% used
```

It reads the plan, finds the next unticked batches, checks that batches sharing a wave
really name no file in common, and sizes the answer to the user's usage: `.pipeline/config.json`
(`"parallel"`: `"auto"`, `"off"` or a number up to 4) and, on `auto`, how much of the usage
limit is already spent — three writers with plenty left, two past half, one when a limit is
close. `WRITERS: 1` means dispatch the one batch it names, exactly as in **Batch routing**. It also
answers 1 while any question in `QUESTIONS.md` is `OPEN`. A `PENDING:` line means an
earlier wave was dispatched but never finished (a session ended mid-wave): dispatch
nothing, and finish that wave from step 3 below with the files it lists.
Don't second-guess the answer, and don't raise the number yourself. If the user asks for
more or fewer writers, set it for them: add `--set auto|off|<n>` to the same command. If the
script cannot run, build one batch at a time.

**Running a wave** (`WRITERS` is 2 or more):

1. Say in one line what is about to run and why (`Wave 2: Batches 2 and 3 together — 41% of
   the 5-hour limit used`). Then prepare the task folder, in one shell call:
   - create `QUESTIONS.md` (a `# Questions` title and a `Task ID:` line) and `IMPL_NOTES.md`
     (a `# Implementation Notes` title and a `Task ID:` line) if either is missing, so no
     two writers race to create them;
   - **baseline:** if `IMPL_NOTES.md` records no full verification result yet for this
     task, run the plan's full verification now and save each command's exit code and the
     names of any failing tests to `<TASK_DIR>/baseline.txt`. Parallel writers cannot tell
     an old failure from a new one; this file can.
2. Dispatch the named batches **in one message**, each routed by its own `Complexity`
   (**Batch routing**), each with one extra header line after `SCOPE`: `PARALLEL: yes`.
3. Wait for every writer. Then handle the wave as a whole, in this order:
   1. **Returns.** Read each return block, run the post-return checks and append a metrics
      line per writer, with `"wave"` set. A parallel writer's notes file is
      `IMPL_NOTES.batch-<N>.md`; a parallel junior's handoff file is `HANDOFF.batch-<N>.md`.
   2. **Merge the notes**, in batch order:
      `for n in 2 3; do f="<TASK_DIR>/IMPL_NOTES.batch-$n.md"; [ -f "$f" ] && cat "$f" >> "<TASK_DIR>/IMPL_NOTES.md" && rm "$f"; done`
   3. **Loose ends, one at a time, as ordinary dispatches without the `PARALLEL` line:** a
      handoff (rename that batch's `HANDOFF.batch-<N>.md` to `HANDOFF.md` when its turn
      comes, then **Handoff handling**), a `FOLLOW_UP: yes`, `PLAN_DEFECTS`, and items
      junior blocked for the senior. Add one sentence to each of these dispatches: "Wave N
      is not verified yet: record a failure in a file outside this batch, don't fix or
      revert anything for it." Put all of the wave's questions to the user in one
      `AskUserQuestion` call.
   4. **Run the plan's full verification yourself, once.** Parallel writers skip it, so this
      replaces the incremental check of **After each batch returns**. Green → tick the done
      items of every batch in the wave. Red, but every failure is already in `baseline.txt`
      or under "Pre-existing Issues" in `IMPL_NOTES.md` → that counts as green: tick, and
      tell the user once. A blocked item stays unticked.
4. **If that verification is red with a failure that is new**, save the last 80 lines of output to
   `<TASK_DIR>/wave-failure.log`. Dispatch `code-writer` with `MODE: implement` and
   `SCOPE: repair Wave N` (continue one of the wave's senior writers if the failing files
   are plainly its own). Green afterwards → delete the log and tick. Still red → stop and
   tell the user; never start the next wave on a broken tree.
5. Run the script again for the next step.

**Never in parallel:** the planner, the scoper, the reviewer, fix rounds, handoffs,
follow-up lists and minor fixes; a STRUCTURAL batch or one with a `Risk:` line (the script
refuses these); and anything while a question from an earlier wave is still `OPEN`.

**If a parallel writer blocked an item with `needs a file outside this batch`**, the plan's
waves were wrong. (This is the writer holding back, not the delegation guard: leave the
guard alone.) Finish the wave as above, then
dispatch `task-planner` with `MODE: amend` and `SCOPE: re-wave Batch N, Batch M` so the
rest of the plan is corrected before the next wave.

---

## Phases (a plan too big for one file)

The planner plans at most one phase per plan file and lists the rest under "Deferred
Phases". When a phase's review passes and that section is not "None", the task is **not
finished**:

1. Archive the phase, in one shell call: rename the plan file, `IMPL_NOTES.md` and
   `REVIEW.md` to `<name>.phase-<N>.md` (`FIX_PLAN.phase-1.md`, …), and write a fresh
   `baseline-tree.txt` (the command in **Choosing the task**).
2. Dispatch `task-planner` with `MODE: plan` and one sentence: "Phase <N+1>: plan the
   deferred work listed in `<archived plan file>`." It writes a new plan file under the
   usual name.
3. Carry on as normal. Each phase gets its own review and its own two fix rounds.

With `auto`, go from one phase to the next without stopping. Without it, report the phase
and stop.

## Closing a task early (`CLOSED`)

Some tasks end with nothing to build: an audit that found nothing, a user who chose none of
the findings, a task the user abandons. Write one line saying why into `<TASK_DIR>/CLOSED`
(`printf '%s\n' "audit found nothing to fix" > "<TASK_DIR>/CLOSED"`), remove the marker,
and say so in your report. A closed task counts as finished and is never resumed unless
the user names it.

---

## Straight-through mode (`auto`)

When the skill is invoked with `auto` (for example `/review-implement auto`, or
`/review-fix auth auto`), run the back half without stopping between steps:

1. After each batch passes **After each batch returns** (or each wave passes **Parallel
   waves**), tick it and dispatch the next.
2. After the last batch, dispatch the review. On FAIL or CONDITIONAL_PASS run the fix round,
   the junior minor fixes and the rereview without asking, up to the cap.
3. On PASS, run any `JUNIOR_FIXABLE` minor fixes, remove the marker and give **one** final
   report: what was built, verification results, the verdict, anything left open, and the
   `metrics` numbers for the task.

`auto` never skips a stop that exists to protect the user. **Stop and ask** when:

- a return lists `QUESTIONS:` (or the planner cannot settle a plan defect)
- a batch is still red after the same writer's one retry
- an agent returns `ESCALATE` for a reason that is not your own routing mistake
- the review still fails after two fix rounds
- the next batch carries a `Risk:` line in the plan (a migration or schema change, deleting
  files or data, a new dependency, auth, permissions or payments) — show the batch and get
  a yes before dispatching it

`auto` covers `plan` onward. The interactive phases stay interactive: Gate 0, build-project's
`brainstorm`, `prd` and `spec` confirmations, and the scope questions in review-implement.
The design step runs without its confirmation (see **Design step**).
In review-fix and the audit-first focused pipelines, `auto` still stops once after the audit
so the user can choose which findings to act on. Without `auto`, each skill keeps its usual stops.

---

## Metrics (`.pipeline/metrics.jsonl`)

After **every** sub-agent return, append one line to `.pipeline/metrics.jsonl`. Do it in the
same shell call as the post-return checks, so it costs no extra step:

```bash
printf '%s\n' '{"ts":"'"$(date -u +%Y-%m-%dT%H:%M:%SZ)"'","task":"<task folder>","agent":"code-writer","mode":"implement","scope":"Batch 2","complexity":"GUIDED","wave":null,"result":"DONE","verdict":null,"tokens":81234,"duration_ms":240000}' >> .pipeline/metrics.jsonl
```

- `agent`, `mode`, `scope`, `result`, `verdict` come from the dispatch and the return block.
  Use the plain agent name, without a plugin prefix.
- `complexity` is the batch's class for writer runs, `null` otherwise.
- `wave` is the wave number for a writer dispatched with `PARALLEL: yes`, `null` otherwise.
- `tokens` and `duration_ms` come from the usage the harness reports for the sub-agent run;
  write `null` when it reports none. Never estimate them.

The file is append-only and never read by agents. The user reads it with
`npx development-pipeline metrics` (junior share, blocked and handoff rates, first-pass
review rate, tokens per agent); `npx development-pipeline status` shows every task's phase.
In a `status` request, run that command instead of opening each task's files.

---

## Review and fix rounds

- **The reviewer is the dominant cost.** Review once per task (build-project: once per
  milestone), when every batch is ticked — never per batch.
- **Fix rounds read `REVIEW.md` directly.** On FAIL or CONDITIONAL_PASS, dispatch
  `code-writer` with `MODE: fix`. Do not copy findings into the plan file; the plan stays a
  record of what was planned.
- **Minor findings go to junior.** If `REVIEW.md` tags any MINOR or NIT finding
  `Junior-fixable: yes` (the reviewer's return lists them as `JUNIOR_FIXABLE:`), dispatch
  `junior-code-writer` with `MODE: minor-fix` and those finding IDs as `SCOPE`, after the
  senior's fix round — or on its own after a PASS. This is not a fix round and does not
  count against the cap. After a PASS it needs no re-review: junior runs the full
  verification, you run the incremental check, and you list what changed in your report.
- **Design lint before a review of designed work.** When the review dispatch will carry a
  `DESIGN:` line, first run `node "<folder this file is in>/pipeline-design-lint.js" "<TASK_DIR>"`
  (before `review` and before each `rereview`). It writes `<TASK_DIR>/design-lint.txt`: lines
  the task added that match a known generic-look pattern. The reviewer reads it as leads.
  Don't act on it yourself, and carry on if it prints `LINT: unavailable`.
- **Re-review covers the fix, not the whole task.** Dispatch `code-reviewer` with
  `MODE: rereview` (continue the same reviewer when you can). It checks each prior finding
  and reviews only what changed since its last review. The one exception is a review that
  stopped at a failing build (`Coverage: build-only` in `REVIEW.md`): nothing was judged
  yet, so the reviewer does the full review then. Dispatch `MODE: rereview` either way.
- **Cap: 2 fix rounds.** A third FAIL goes to the user, with the open findings.

---

## Cost-efficient routing (apply at plan and dispatch)

- **Savings live at plan time.** `task-planner` decides how much work is MECHANICAL. When
  you read a new plan, check the split: a GUIDED batch that is only GUIDED because a note
  says "update the callers accordingly" is under-specified, not hard. Ask the planner (in
  `amend` mode, `SCOPE: re-split Batch N`) to move those edits into a MECHANICAL batch.
- **Junior lanes.** Work that needs no judgment belongs to junior whenever the plan can
  spell it out: repeated rote edits, tests whose inputs and expected outputs are written in
  the plan, scaffolding and config, docs and changelog, named dependency version bumps,
  follow-up lists a senior left, and tagged minor findings.
- **A junior batch that blocks costs the cheap run plus a senior redo.** Don't push work
  onto junior that the plan hasn't fully specified.

---

## Naming models (a convention for these files)

**Instructions describe tiers; only configuration names models.** Model names change with
every release, so prose that says "runs on <model>" is wrong the moment the assignment
moves.

- **In prose**, describe the tier and why it matters: "the pipeline's most expensive tier",
  "the cheapest-tier writer".
- **In configuration**, use the real value: each agent's `model:` frontmatter. That is the
  single source of truth for which agent sits on which tier.

---

## Rules

- **Never re-request context that already lives in the repo.** `CLAUDE.md`, the artifacts,
  `QUESTIONS.md` and repo docs are the context. Read them; don't ask the user to re-paste
  them or re-answer a recorded question.
- **Look before you edit.** The read-only phases (`scope`, `design`, `audit`, `review`, `plan`) make
  no code changes.
- **State is the files.** If interrupted, resuming is just re-invoking the skill in the repo.

---

## Engineering guardrails (apply at every phase)

1. **Think before coding.** Surface assumptions and genuine forks explicitly, in the
   artifact and to the user. If something is confusing, say so rather than planning
   around it.
2. **Simplicity first.** Plan and build the *minimum* that satisfies the goal — no
   speculative abstractions, no unrequested configurability, no error handling for
   impossible scenarios. If a simpler approach exists, say so before building the
   complicated one.
3. **Surgical changes.** Every changed line in a batch must trace to a specific plan item
   or finding. A change orphaning its own imports or variables cleans them up; pre-existing
   dead code gets *mentioned*, never deleted.
4. **Goal-driven execution.** Every item carries a binary verification. A batch is not
   ticked until its checks actually ran and passed: the writer's recorded exit codes plus
   your own incremental check (for a parallel wave: your own full verification), with the
   reviewer's independent full run before PASS.
