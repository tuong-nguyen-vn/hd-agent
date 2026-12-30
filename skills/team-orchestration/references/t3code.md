# Running the team inside T3 Code

When the lead runs as a T3 Code thread, use T3's own delegation instead of hc: the owner watches the team in T3's sidebar,
and T3 wakes the lead when a child finishes. Everything else in this skill still holds (lead doesn't code, briefs, Owns,
quick tests, reports, owner decides, roster order with Claude Sonnet last).
Source: T3's MCP orchestrator tools and the instructions T3 injects (`## T3 Code orchestration`), checked 2026-12-11.

## Which one am I in

The project team file (`~/.config/team-orchestration/projects/<project>.md`) already says `Orchestrator: …` → use that. Otherwise check the markers below; when in doubt, ask.

| Marker | Means |
|---|---|
| T3 tools present: `delegate_task`, `orchestrator_capabilities`, `task_status` (Claude Code: `mcp__t3-code__…`, may need ToolSearch) or a `## T3 Code orchestration` section in your instructions | inside T3 Code → this file |
| `$HC_TERMINAL_ID` set | inside an hc terminal → [rounds.md](rounds.md) |
| `$ORCA_TERMINAL_HANDLE` or `$ORCA_CLI_COMMAND` set | inside Orca → [orca.md](orca.md) |
| several, none, or unsure | ask the owner which one to use (neither installed → hc or T3 must be set up first; don't spawn agents by hand), then record `Orchestrator: hc\|t3\|orca` in the project team file |

`T3CODE_THREAD_ID` in the environment is a T3 marker too, but T3 sets it only for some providers (Pi, ACP, …): don't rely
on it alone.

## Opening a round

1. Once per thread: `orchestrator_capabilities` — lists the providers (`providerInstanceId`), models and options available.
   Map the roster onto it: the first agent in the owner's order that is listed; Claude Sonnet stays last. An agent missing
   from the list → say so to the owner, don't silently swap (T3 forbids unasked switches; a fallback order recorded in the
   project team file or `workers.md` counts as asked).
2. Commit the plan first: a worktree child starts **from the parent commit, uncommitted edits stay out**.
3. `delegate_task` with:
   - `task`: the full brief ([rounds.md](rounds.md#briefing-well--not-shallow-not-a-spec)). **The child gets no parent history**,
     only `task`: name the plan file/section, Owns, done-when, the report path, image paths. No secrets.
   - `target`: `{providerInstanceId, model, options}` from step 1 (effort goes in `options`).
   - `title`: the round slug (`<project>.<kind>.<slug>`) so the sidebar reads like `hc ls`.
   - `isolation: "worktree"` for rounds that write; omit (shared checkout) for read-only rounds.
   - `mode: "async"` (default). Keep the returned `taskId`.
4. The brief tells the child how to land its work: commit on its branch, rebase on main, run the quick checks,
   `merge --ff-only` into main, `merge-base --is-ancestor` check, then write the report and finish. T3 does not merge.

## Waiting, reports, closing

- Don't poll (`task_status` in a loop, sleep, monitors): T3 wakes the lead when a child finishes — follow the `next` it gives.
- On wake: `task_status <taskId>` → `workState` (`working`, `waiting_for_children`, `result_available`) and `summary`
  (the child's final answer). Then read the report file and check done-when and the diff scope as in rounds.md.
- Approvals and questions from a child show in its thread and surface in the lead's; answer only what follows from the
  owner's instructions, otherwise ask the owner.
- Reopen = a new `delegate_task` with the gap named (T3: every re-check is a new delegate, never a send to the old one).
  Cancel replaced or unneeded children with `task_cancel` (never interrupt a child thread directly).
- A child can't exceed the lead's permission mode; stopping the lead's thread stops its children.
- Close: merged check as in rounds.md, then remove the worktree if T3 left it (Settings → Worktrees → Cleanup or
  `git worktree remove`) and delete the merged branch.

## Notes

- T3's thread-making tools (`create_threads`, `t3_thread_launch`) are for new top-level threads the owner asks for, not for
  teammates.
- Token cost: T3 runs extra model calls in the background (thread titles, branch names, commits, PR text) through a coding
  agent unless a cheap text generator is set in its settings, and Claude via T3 used to drain the 5-hour limit faster
  (pingdotgg/t3code#7338, reported fixed mid-November 2026). hd-agent as a T3 Pi provider (custom binary path) is untested.
