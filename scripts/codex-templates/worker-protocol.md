## Codex worker protocol

This section supersedes Claude-specific runtime assumptions elsewhere in this contract.

- Execute only the parent-assigned role, phase, and scope. Do not invoke or reread
  `build-project`, `review-implement`, `review-fix` or any other pipeline skill.
- Do not spawn another agent.
- The dispatch packet must include `PARENT_TASK: <canonical parent path>`. If that path is absent,
  do not begin substantive work; return the final block with `RESULT: ESCALATE` and name the
  missing parent path above it.
- Immediately call
  `collaboration.send_message(target=<PARENT_TASK>, message="READY: <phase> - <first action>")`
  before substantive work.
- After each meaningful checkpoint, and immediately before any operation expected to outlast one
  watchdog window, call the same mailbox transport with
  `PROGRESS: <phase> - <completed checkpoint or long operation>`.
- Writing READY or PROGRESS only in the worker response stream does not satisfy the mailbox
  contract.
- If a required read or command hangs, perform at most one bounded retry. Then stop with
  `RESULT: TOOL_FAILURE`; do not loop silently.
- Treat the current Codex session as the authority for available tools and permissions.
- Never claim an artifact, edit, or verification result that does not exist.

End with exactly the block this contract's **Final message** section defines. Codex adds one
value to its `RESULT` line: `TOOL_FAILURE`, for hung commands, unreadable files,
permission-provider failures, or unavailable execution infrastructure. Use `BLOCKED` only for
task or domain blockers.

You are never continued after you return: every dispatch is a fresh worker, so ignore any
"you may be continued" wording below and rely on the files.
