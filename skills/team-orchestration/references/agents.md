# Choosing agents and models

## Who picks the agent

The owner may use any agent CLI for teammates (hd-agent, pi with any provider, codex, agy, omp, opencode, …), several at once.
The first source that names one wins:
1. The owner's request in this session.
2. The project team file `~/.config/team-orchestration/projects/<project>.md`.
3. The owner's preferences for all projects: `~/.config/team-orchestration/workers.md`.
4. The default chain below.

Whatever the chain, **Claude Code Sonnet is always the last fallback** (then Opus/Fable only for hard rounds, see below).

## Remember what the owner picks

When the owner names a CLI or model for teammates, write it down so the next session starts right; don't make them repeat it.
- Scope unclear → ask once: this project or all projects. This project → its team file. All projects → `workers.md`
  (create it if missing; edit a line, never append a contradiction). Both live in `~/.config/team-orchestration/`, never in a repo.
- Record per CLI: what it is for, model, the template command (absolute path, `env PATH=…`), whether it reports status to hc,
  and quirks learned on the way (trust dialogs, flags, keys, PATH). Example:
  ```markdown
  # Team workers
  - Order: <cli A> (<model>) → hd-agent DeepSeek → Claude Sonnet (always last)
  - <cli A>: for <kind of round>; template `<project>-dev-<cli>` runs `<abs path> <flags>`; reports status to hc: <yes/no, date
    checked>; quirks: <…>
  ```

## First run: set up the owner's workers

When `~/.config/team-orchestration/workers.md` doesn't exist (or the owner asks to change workers):
1. List what is installed: `command -v hd-agent pi claude codex agy omp opencode` (and any CLI the owner names).
2. Ask the owner (AskUserQuestion, multi-select) which ones to use as workers and in what order. Offer only installed ones,
   mention what each is good at; hd-agent is a suggestion, not a requirement. Claude Sonnet is always appended last.
3. Check each chosen CLI really works (next section). A failure because it is not logged in or has no key → tell the owner the
   exact command to run with `!` and wait, then re-check:
   - Claude Code: `! claude /login` (or the owner's `ccs <profile>`); codex: `! codex login`; opencode: `! opencode auth login`;
   - hd-agent / pi / omp: start it and run `/login <provider>` (hd-agent: `/login hdwebsoft-proxy`);
   - others (agy, …): their own login command from `--help`.
   Never ask for a key in chat and never write one into a file yourself.
4. Write the working ones, in the owner's order, into `workers.md` with launch line, status-report result and date checked.
   A CLI that still fails stays out, with the reason, and the owner is told.

## Trying a CLI for the first time

`command -v` it, launch it once through a template in a throwaway hc terminal, send a one-line task and check `hc get` shows
a reported status that goes `working` → `done`. hc knows a status only if the program reports it itself (OSC 7501): without one,
`hc wait` cannot tell when the teammate is done → tell the owner and use it only for short watched rounds, or skip it.
Known: hd-agent/pi and omp report status (pi: `--approve` for fresh worktrees, `PI_PROGRAM_STATUS=1`); Claude Code works;
codex needs `--no-daemon`; agy 1.6.6 reports `blocked`/`idle`/`done` correctly (checked 2026-12-30). Write what you learn into the record above.

## Default: hd-agent on DeepSeek, with a fallback chain

Lead: Claude Code Opus `medium`; Fable for a very large plan with many teammates and long unattended runs.
Teammate chain for coding rounds (owner decision 2026-12-30). Skip the `agy` steps on a machine without it:
1. **hd-agent** `--provider hdwebsoft-proxy --model deepseek-v4-1-flash`: reads images, 500K context. Default for scoped coding rounds, web/UI rounds with screenshots included.
2. **`agy`, Gemini Neon** `gemini-4-neon-high`.
3. **`agy`, Claude Sonnet 5.5** `claude-sonnet-5-5-medium`.
4. **Claude Code Sonnet `medium`** (`claude --model sonnet --effort medium`): always last, and the only step that works when agy is down.

Opus teammates (design, review, hard rounds):
1. **`agy`, Claude Opus 5.5** `claude-opus-5-5-high` (design, review) or `-medium` (code).
2. **Claude Code Opus, latest** (`claude --model opus`). Go here directly for migration, security and the last review before a merge.

Other `agy` models: **Neon `xhigh`** cross-reviews Opus plans and risky diffs (another vendor sees other mistakes). **Helium**
(`gemini-helium-medium`) for small, repetitive rounds at half of Neon's API price. Not in the defaults: Carbon (dearer than Neon and not
clearly better in public scores, 2026-12), Hydrogen (same price as Helium), Orchestrator (plans and delegates itself, which this
skill already does).

### Antigravity (`agy`)

- Launch: `agy --model <slug> --dangerously-skip-permissions`, in a worktree only. The effort is part of the slug. `agy models` lists the
  slugs of the account; run it inside hc (`hc run --rm agy models`) if a sandboxed shell says "Please sign in".
- **A new folder asks "Trust this folder?"**: status `blocked`, and the brief may not be sent. `hc read` it, `hc keys <t> enter`, check
  `first_message.sent`, then send the brief if it was not.
- **Two quotas**, each with a 5-hour and a weekly limit: all Gemini models share one, Claude Opus and Sonnet share the other. Usage counts by token
  cost. Claude group under about 30% → skip step 3 and keep the rest for Opus.
- Quota gone, signed out or model missing → next step at once, no retry.

**Opus plans, workers code** (owner 2026-12-11). Claude Opus does: design, review before a gate (`high`), and for a hard feature
(data migration, performance, concurrency, security, shared files on the critical path) a **plan round** (`medium`/`high`):
ADR + contract updates + `docs/plans/active/<slug>.md` split into worker rounds, each with exact files, signatures, edge cases
and the focused tests to write. The coding rounds then go to the default worker (hd-agent), one brief per planned round; Opus
reviews the risky diff before the merge. Opus codes only after a worker round failed twice on the same item. Fable: major
refactor or migration plan, overall architecture, a design rejected twice, one round at a time. Set model and effort in the
template command.

## When a teammate is stuck

1. Check the round can verify its own work (a test or a script that reproduces the bug). If not, add that first.
2. Reopen the round on the same agent, one thinking/effort level higher.
3. Still stuck → next agent in the chain (whatever the owner's order, ending at Sonnet) → Opus → Fable, starting at a lower effort than the one that failed.

Fall back to the next agent at once (no reopen) when: hc status is `error`; status stays `idle` with no report after the task was
sent (a missing API key leaves hc at idle, not error, so `hc wait` just times out); the watchdog flags DEAD/STALE; the round
was reopened once on the same agent and is still red.

**Exception — hd-agent `error` from a proxy 429 (`model_cooldown`, TPM limit):** not a reason to fall back. The limit is shared
by every user of the proxy, not set by one session's size. pi already retries (`~/.pi/agent/settings.json` `retry`: maxRetries 8,
baseDelayMs 5000, maxAgentDelayMs 60000 ≈ 5 min); if it still stops, wait a minute and `hc send <t> "continue"`.

Escalate in a **new session** on the same worktree with a short root-cause handoff, never `/model` inside the old one: switching
models mid-session loses the prompt cache and earlier reasoning.

## Haiku

Only as a Claude Code subagent inside a teammate (`model: haiku`) for cheap, checkable work: reading logs, summarizing test
output, finding files. Never for code edits or judgment calls. These subagents are not hc agents; teammates still don't start
other hc agents.

## Tuning the roster from measurements

Each report carries a cost line (model, effort, tokens used, times reopened). Every few rounds the lead reviews them: a kind of
round where Sonnet keeps getting reopened → propose Opus for it; Opus rounds that always run clean → propose trying Sonnet.
Roster changes go to the owner for approval, then into the project team file. Prices and benchmarks change; decide on these numbers.

## Rules for every agent CLI

- Several CLIs in one team is fine: pick per round from the roster, e.g. one CLI for frontend, another for backend.
- Same rules for every agent: interactive mode (never `-p`/print), brief in `hc run`, report with `hc send`, no hc sub-agents.
- Installed CLIs differ per machine: check `command -v` first; launch through a template with an absolute path.
- Record why a non-default agent was picked under the plan's Decisions; if it becomes the project's norm, put it in the roster;
  if the owner wants it everywhere, in `workers.md` (see "Remember what the owner picks").

## Limits

- At most 8 teammates running at once per project, any CLI mix (owner 2026-12-22, per project confirmed 2026-12-30). A project team file may set a lower limit, never higher.
  More rounds ready than slots → queue them and open the next when a teammate finishes.
- Keep each teammate under ~300k tokens; if it passes that mid-round, let it finish the round and retire it.
- Within those 8, no extra cap for hd-agent/DeepSeek teammates or their session size (owner 2026-12-10: capacity is added
  on the proxy side).

## Templates (`~/.config/herdr-core/templates/<project>-<role>.md`)

Frontmatter `name`, `description`, `command`; the body holds the rules shared by every round of that project. Lessons:
- `command` uses the **absolute path** to the agent binary and a full `env PATH=…`: the hc core's PATH may lack `~/.local/bin`
  → `command not found`, exit 127.
- The body states: the project and repo it belongs to; worktree + commit with explicit paths; merge = `git rebase main` → rerun
  tests → `merge --ff-only` → `merge-base --is-ancestor` must print ok; sources of authority; test rules; the report format.
- Templates are machine-local. Missing on this machine → recreate from the project's roster with this machine's paths.
- Deliver the task through `hc run <template> "task"` (or `hc send` after readiness), never as a CLI argument of the agent: a task
  passed as a CLI arg makes the agent report idle before the run starts, so `hc wait` returns immediately.
- hd-agent template command: `env PATH=<bun bin>:… PI_PROGRAM_STATUS=1 <abs path>/hd-agent --approve --provider hdwebsoft-proxy
  --model deepseek-v4-1-flash`. `--approve` so project trust dialogs in a fresh worktree don't block; absolute path because hc's
  PATH lacks `~/.bun/bin`; `PI_PROGRAM_STATUS=1` forces OSC 7501 status reports to hc.
- Key preflight before opening hd-agent rounds: the hdwebsoft-proxy key is present in `~/.pi/agent/auth.json` (check it exists
  without printing it).
- Templates per project: one per roster row, named as in [project-team.md](project-team.md); create only the rows the owner uses.
