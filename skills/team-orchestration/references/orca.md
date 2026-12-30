# Running the team inside Orca

When the lead runs in Orca ([stablyai/orca](https://github.com/stablyai/orca)), use Orca's orchestration instead of hc: the owner
watches the workers in Orca, and Orca wakes the lead. Everything else in this skill still holds (lead doesn't code, briefs, Owns,
quick tests, reports, owner decides, roster order).
Source: the guides in Orca's repo, read 2026-12-30. Not yet run end to end with this skill: check the first round closely.

## Which one am I in

The project team file says `Orchestrator: …` → use that. Otherwise `$ORCA_TERMINAL_HANDLE` or `$ORCA_CLI_COMMAND` set → Orca. hc or T3
markers present too ([t3code.md](t3code.md#which-one-am-i-in)) → ask the owner, then record `Orchestrator: orca`.

## Before the first command

1. Resolve the executable (`ORCA` below): `$ORCA_CLI_COMMAND` if set; else, on Linux outside an Orca terminal, `orca-ide` (bare `orca`
   is the GNOME screen reader); else `orca`.
2. Run `ORCA skills get orchestration` and follow it. It matches the installed version: **where it differs from this file, it wins.**
   Unknown command → ask the owner to update Orca, don't guess.

## Opening a round

1. Map the roster to Orca: `ORCA agent models` shows which installed agent has which model. First in the owner's order that is
   available. Pass `--model` only for a model the owner named; the order in `workers.md` or the project team file counts as named.
   An agent missing from Orca → tell the owner, don't silently swap.
2. Commit the plan first. A new worktree starts from the **project's default branch**, not yours: another integration branch, or commits
   not on it yet → add `--base-branch <branch>`.
3. Write the brief to a file ([rounds.md](rounds.md#briefing-well--not-shallow-not-a-spec)); it must stand alone. Then:

   ```sh
   ORCA orchestration worker-start --environment local --spec-file <brief.md> \
     --worktree new-child --name <slug> --agent <agent> --setup run
   ```

   Read-only round → `--worktree current`, no `--name`. Let `worker-start` make the checkout: no `git worktree add` yourself.
4. Keep the `dispatch_id` from each receipt in the plan's round list. Several independent rounds: start them from one shell command, at most
   about 4 at once (reference `parallel-start`), within the teammate limit.
5. `failedStage` in the result → don't rerun; load the reference `recovery-and-cleanup`.

`--setup run` runs the repo's `orca.yaml` setup script. That file is the project's: propose a setup line for shared
dependencies ([environments.md](environments.md#dependencies)) to the owner. Without one, the brief's first step is `prepare-env.sh`.

## Waiting, reports, closing

- After starting workers, **end the turn**. Never poll, sleep or run `check` in a loop: that takes the mail Orca would wake you with.
- `question` → `ORCA orchestration reply --id <message_id> --body '<answer>'` when the answer follows from the plan, else ask the owner.
- `escalation` → look at `worker-show` before anything. `lost` or `unverifiable` does not prove the worker stopped: no second worker.
- `worker_done` → read the report file and check it as in [rounds.md](rounds.md#waiting-and-reading-reports). A claim is not a result.
- Reopen or steer the same round: `ORCA orchestration send --to dispatch:<dispatch_id> --subject '<slug>' --body '<gap>'`. Next agent in the
  chain → a new `worker-start` on that round's existing worktree with a short handoff.
- Recent output: `ORCA orchestration worker-read --dispatch <dispatch_id>`. Never type into a worker's terminal.
- Close: ancestor check as in rounds.md, clean its services ([environments.md](environments.md#cleaning-up)), then
  `ORCA worktree rm --worktree id:<repoId>::<path>`. If it refuses, tell the owner; `--force` only with their agreement.

## hc → Orca

| hc | Orca |
|---|---|
| `hc run <template> "task"` | `worker-start --spec-file …` (no templates: put the project's shared rules in the brief) |
| `hc send <t>` | `send --to dispatch:<id>` |
| `hc wait --children` | end the turn |
| `hc read <t>` | `worker-read --dispatch <id>` |
| `hc ls` | `worker-list --environment local` |
| `hc kill` | `worker-stop --dispatch <id>` |
