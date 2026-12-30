# Tests and environment

These rules hold for any stack: backend, web, mobile, CLI, infra, AI prompts and evals. Examples name tools only to make the
rule concrete; map them to the project's own runners.

## Two levels of testing

**1. Round (quick, every task).** A teammate proves only what it touched:
- tests of the changed files, plus their direct callers, plus the project's architecture/lint-style rule tests;
- the typecheck/build of the package or app it changed (e.g. `tsc`, `mypy` on changed files, `cargo check`, `go vet ./pkg`);
- UI work: at most one end-to-end spec for the screen it changed;
- AI/prompt work: the affected eval cases, real run, once;
- low parallelism (e.g. `-n 2`, one worker per package).

The round reports "quick tests green; thorough check pending".

**2. Check round (thorough, once per module or batch).** After a large module lands, or after a batch of small fixes is merged,
the lead opens one dedicated test teammate, pinned to one commit, that runs everything:
- full unit/integration suites of every package;
- full e2e;
- full real-eval groups, plus repeat runs to measure flakiness;
- VM, deploy and upgrade scenarios;
- contract, parity and schema checks.

That round fixes nothing. It separates real reds from load flakiness by re-running single files, and reports. The lead groups the
real reds by area and opens **one fix round per area, several workers in parallel**, each testing only its own fix; then one
re-check round on the merged result. Wave gates are check rounds. Batch end = every round of the batch merged, not one round.

Why: seven rounds running whole suites at once saturated the CPU and made every round 2–3× slower. Per-round VM scenarios queued
on one stack lock and stretched a web round to ~2 h (2026-11-17, hdx-hive). Small UI/eval fix rounds that each ran the full web
suite, auth e2e and two 30-minute real-eval passes made the owner ask to keep rounds quick and test thoroughly once per module
(2026-11-17, hdx-mkt).

## Keeping rounds quick

- **No re-run after a clean rebase.** Rebasing onto main with no conflict in the round's files → push on. Re-run only the quick
  tests of files that conflicted. Never re-run e2e/VM/eval because main moved.
- **Templates, briefs and plan acceptance must not demand thorough checks per round.** Any line such as "run the full suite before
  reporting", "e2e green", "VM scenario green" or "real eval twice" silently overrides this file. Put those under the check round.
- **Watch for it on every wake-up**: a worker whose screen shows a whole-suite run (`pytest` on a whole dir, `npm test`, `bun test`
  with no path, full e2e) → `hc send` it to stop and run only its own tests. Owners noticed this before the lead did, three times.
- **The lead's own briefs are the usual leak.** Templates can say "quick tests only" while the lead writes "npm test, typecheck,
  e2e …" into a fix-round brief. A round brief names only the quick checks listed above.
- Slow test runs go in an hc terminal (`hc run --bg --rm --no-notify --name <id>-test "…"` + `hc wait <id>-test`) so the teammate
  stays reachable. hc terminals do not inherit the caller's PATH or env: pass them explicitly.
- Reds not caused by the round (compare with main): record them in the report and don't chase them. The lead groups them into a
  fix round and lists them as known reds in the plan.
- Missing machine tools (e.g. ffmpeg) → ask the owner to install them (`! brew install …`).

## Environment

- **Isolated per-project environment.** Nothing is installed into the machine's global interpreters. Examples:
  - Python: one `.venv` per worktree via `uv sync --locked`, run with `uv run`;
  - Node: one `node_modules` per worktree, no global installs;
  - other stacks: their lockfile + local toolchain.
  Separate folders, shared disk blocks: [environments.md](environments.md) shows how, and how to share database servers.
- **Prefer native services over containers when the owner asks.** For example, one shared local Postgres where tests create
  randomly named DBs with the project's prefix, so worktrees and projects don't collide. The lead cleans only its own prefix
  when idle. Containers/VMs are for image, deploy and upgrade rounds.
- **Shared test services: never self-destruct, never tie to a teammate.**
  - A helper that "starts" a shared service must only start it and keep its data; create fresh only when no data exists.
  - Destructive commands (down/clean) refuse on the shared instance without an explicit lead flag.
  - Take a lock so parallel callers don't race.
  - Start the service in its own session (`setsid`), so closing the teammate terminal that happened to start it does not stop it.
  - Log every restart.

  (2026-11-16: an `up` that wiped the cluster when postgres was down, plus postgres dying with the closed teammate's terminal,
  broke every other round's tests for an afternoon.)
- **Test hygiene that keeps check rounds green under load.** Tests reset any process-wide caches of settings/config after each
  test. Startup timeouts are generous (tens of seconds, not 5 s). Long-running or time-skipping workflow engines are cleaned up
  after each test. Concurrency tests force real overlap (barrier), not hope. (2026-11-17, hdx-mkt: four "flaky under load"
  families were all test-order or test-design bugs, not load.)
