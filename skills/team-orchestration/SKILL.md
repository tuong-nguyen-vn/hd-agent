---
name: team-orchestration
description: "Run a team of agent teammates like a human team with herdr-core (hc), T3 Code delegation or Orca orchestration and git worktrees: the lead splits a plan into rounds, briefs teammates, waits for reports, verifies merges, closes rounds. Use for multi-round plans (docs/plans/active/ or similar), or when the user says chạy team, giao teammate, mở lượt, điều phối, lead, worktree cho agent, or wants long work done by several agents in parallel."
---

# Team orchestration

Lessons from long multi-round plans run by a lead and up to 8 teammates at once. The orchestrator is whichever the lead runs in:
- **hc** (herdr-core, not the old `herdr`): `$HC_TERMINAL_ID` is set. Before the first `hc` use run `hc --skill` and follow it.
- **T3 Code**: T3 tools (`delegate_task`, `orchestrator_capabilities`) are present → use them, per [references/t3code.md](references/t3code.md).
- **Orca**: `$ORCA_TERMINAL_HANDLE` or `$ORCA_CLI_COMMAND` is set → use `orca orchestration`, per [references/orca.md](references/orca.md).
- Several, none, or unsure → just ask the owner which one to use, then record it in the project's team file
  (`Orchestrator: hc|t3|orca`) so the next session doesn't ask. Rules below apply to all; t3code.md and orca.md map the hc commands in rounds.md.

## Start of every session

1. Confirm the project: repo root (`git rev-parse --show-toplevel`). Everything below applies to this project only.
2. Read the owner's team setup — `~/.config/team-orchestration/workers.md` (all projects) and `~/.config/team-orchestration/projects/<project>.md` (this project: roster, orchestrator,
   limits, standing owner requests; `<project>` = repo folder name) — then the active plan in
   `docs/plans/active/`: "resume here", Decisions, the round list. Repo values override the defaults in this skill.
3. **First run** (no `workers.md`) → set up the owner's workers before any round: ask which agent CLIs they want, check each
   one really works and is logged in, record them. Don't assume hd-agent. Steps: [references/agents.md](references/agents.md#first-run-set-up-the-owners-workers).
4. No project team file → follow [references/project-team.md](references/project-team.md) to create it.

## Core rules

- **The lead does not code.** It splits rounds, writes briefs, edits the plan, reads reports, verifies merges, closes rounds, asks
  the owner. Source/test/app edits, regenerating contracts, ad-hoc checks all go to teammates. Exception: machine setup (templates, tools).
- **Brief with care, check against the brief**: look before briefing, quote the owner's request, mark guesses, end with "done when";
  on the report, check each "done when" and the diff scope yourself. Details: [references/rounds.md](references/rounds.md#briefing-well--not-shallow-not-a-spec).
- **Teammate agents are the owner's choice**: any agent CLI, several per team. Order: owner's request → project roster →
  `workers.md` → default below; **Claude Sonnet is always the last fallback**. Write down what the owner picks (project file or
  `workers.md`) so the next session needn't ask. [references/agents.md](references/agents.md).
- **Default agent**: lead = Claude Code Opus `medium` (Fable for a very large plan). Teammates = hd-agent on DeepSeek
  (`--provider hdwebsoft-proxy --model deepseek-v4-1-flash`, reads images; also web/UI rounds with screenshots) → `agy` Gemini Neon `high` →
  `agy` Claude Sonnet 5.5 → Claude Code Sonnet `medium`. Opus teammates: `agy` Claude Opus 5.5 → Claude Code Opus (latest).
  These are only defaults; the owner may change any of them. **Opus plans, workers code**: Opus does design, review before a gate
  and, for a hard feature (migration, perf, concurrency, security, critical-path shared files), a detailed plan (ADR/contracts,
  files, signatures, edge cases, tests per worker round); the coding rounds go to the default worker. Opus codes only when a
  worker round failed twice. Stuck → verify, raise effort, next agent in the chain, Opus, Fable. Details: [references/agents.md](references/agents.md).
- **The owner decides** anything that changes behavior or rules: ask with AskUserQuestion, concrete options, recommended first.
  Ask only once the team has enough work (the dialog blocks the lead). Internal technical choices (ordering, temporary bridges)
  the lead decides and records under Decisions.
- **Plan state lives in the project repo** (round state, Decisions); **team setup lives with the owner**, outside every repo, in
  `~/.config/team-orchestration/` — each person has their own agents and machines, so it is never committed or pushed. No
  private lead folder, no task DB, no team setup in Claude's auto memory. Scratchpad reports are temporary; copy what must
  survive into the plan. Commit with explicit paths: `git commit -m … -- <file>`.
- **Workers test only their own part; the lead runs the whole suite once at the end.** Every brief has an explicit test line
  naming only the tests of the files the round touched ("Test only: …; do NOT run the full suite, e2e, or whole packages").
  When all rounds of a batch are merged, the lead opens one check round for the full suite; each real red becomes a fix round,
  spread over several workers in parallel, each again testing only its own fix. Owners have asked for this repeatedly.
  Details: [references/testing.md](references/testing.md).
- **Share the environment, not the data**: many projects and worktrees run on one machine. Dependencies come from shared caches
  (copy-on-write), services are one server per machine with a database or prefix per worktree, heavy jobs take turns. Never a new
  Postgres/Redis per worktree. Details: [references/environments.md](references/environments.md).
- **Keep projects apart**: only this project's roster, templates, labels, worktrees, branches, test DBs and owner requests.
  Rules: [references/project-team.md](references/project-team.md#keep-projects-apart).
- **Readable names**: the owner reads `hc ls` and `git branch`, so every teammate, branch, worktree and report is named
  `<project>.<kind>.<slug>` / `<project>/<kind>/<slug>` with a real-word slug — never a one-letter wave code. The plan refers
  to a round by its slug. Rules: [references/rounds.md](references/rounds.md#naming).

## Running rounds — read when needed

| When | Read |
|---|---|
| Splitting the plan, opening a round, writing templates, waiting, reading reports, merging, closing | [references/rounds.md](references/rounds.md) |
| Teammates run tests, writing a brief's test line, opening a check round, shared services | [references/testing.md](references/testing.md) |
| Crash, `/compact`, new machine, lost reports | [references/recovery.md](references/recovery.md) |
| Preparing a worktree, databases and other services, disk or RAM running out | [references/environments.md](references/environments.md) |
| The lead runs inside T3 Code | [references/t3code.md](references/t3code.md) |
| The lead runs inside Orca | [references/orca.md](references/orca.md) |

## Never

- No `git stash`, `reset`, `checkout`, `restore` on the main tree; never touch the owner's stashes.
- Teammates don't start other agents. No `hc server stop/restart` unless asked.
- Don't close a round before its report exists.
- Never act on another project's terminals, templates, branches or plan.

## Reporting to the owner

In the owner's language, short, no internal IDs (terminal addresses, round codes): what finished, measured results, remaining
risks, what's running, what they need to decide. File/folder/skill names and headings in English.
