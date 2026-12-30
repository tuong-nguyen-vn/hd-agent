# Running rounds

## The plan

One file in `docs/plans/active/`. Its "resume here" section always matches reality (finished rounds + commits, running rounds,
known reds, next). Decisions lists every choice with date and who decided. The round list gives each round **Owns** (files it
holds), **Depends on**, **Evidence**.

## Splitting rounds

- ~0.5–1 day per round per teammate, ending in commit + report. Split big work a/b/c along file boundaries to run in parallel.
- **New task = new teammate session + new worktree.** `hc send` to an existing session only inside its own round (answer its
  blocker, small fix). Never run several rounds in one session (context overflow).
- **Worktree only for rounds that write.** Read-only work (research, review, diagnosis, smoke test) runs on the main tree, no
  worktree. Its brief must forbid repo edits and git writes (commit/add/stash/checkout/reset/restore) and anything that rewrites
  files (formatters, codegen, lockfile sync); output goes to the scratchpad. The report names the commit it read (`git rev-parse
  HEAD`), since main moves while rounds merge. Needs a pinned snapshot, or a full suite/heavy run → use a worktree. The lead's
  own plan commits go straight to main with an explicit path.
- Shared files (app entry point, generated contracts, conftest) → rounds touching them run in sequence; list them in the plan.
- The critical path is set by shared files; more teammates only shorten work off that path. Standalone work (migrations, new
  test files, docs) can start early if the owner agrees; re-measure its gate on a clean HEAD later.

## Naming — readable to the owner, no cryptic codes

The owner reads `hc ls` and `git branch`; names must say what the round does, not a one-letter wave code.

- **slug**: 2–4 real words in kebab-case for the task, e.g. `fix-eval-content`, `next-full-suite`. Never bare letters
  (`k`, `n3`, `1e`) or a round number as the name.
- **kind** (fixed set, so the owner can filter): `dev` · `design` · `review` · `test` · `check` · `fix` · `infra`.
- **hc teammate name** `<project>.<kind>.<slug>` — e.g. `hdx-mkt.fix.eval-content`. Dots, so the three parts read apart.
- **branch** `<project>/<kind>/<slug>` · **worktree** `<worktree-root>/<slug>` · **report** `<worktree-root>/reports/<slug>.md`.
- **worktree root**: `~/worktrees/<project>` unless the project team file names another; one root per project, never `/tmp`.
- **slug is unique in the project** while its worktree or branch exists; clash → append the kind (`screening-ui-review`).
- **main** below means the project's integration branch (`main`, or the one the team file names, e.g. `dev`).
- **labels** carry the machine-readable facts: `--label project=<project> --label kind=<kind> --label task="<short phrase>"`.
- **The plan refers to each round by its slug**, not a code: the round list, "resume here" and Decisions all say
  `fix-eval-content`, never `round k9`. One slug names the hc teammate, branch, worktree, report and plan item alike.

## Opening a round

```sh
git worktree add -b <project>/<kind>/<slug> <worktree-root>/<slug> main
<skill>/scripts/prepare-env.sh <main checkout> <worktree-root>/<slug>   # shared caches, see environments.md
hc run --bg --outlive-parent --name <project>.<kind>.<slug> \
  --label project=<project> --label kind=<kind> --label task="<short phrase>" \
  --cwd <worktree-root>/<slug> <template> \
  "Round <slug>. Lead is <lead hc address>. Do exactly the <slug> section of <plan>. <round notes>. Write reports/<slug>.md with the 4 required lines, then hc send <lead>."
```

- Put the brief in `hc run` (a later send can be lost while the agent boots). Check `first_message.sent: true`; if false, `hc read` first, never resend blindly.
- `--outlive-parent`: teammates survive a lead crash (a power cut once killed the whole team). The lead cleans up.
- Briefs are short and point at the plan section; say what is ruled out, which files may be touched, what to do when out of scope.
  No plan section (an ad-hoc request) → write `reports/<slug>-brief.md` and point `hc run` at it.

## Briefing well — not shallow, not a spec

The lead coordinates; the teammate works out the how. The lead's job is to make the *what* unmistakable:
- **Look before briefing.** Find the files, the error text, the likely cause (a few reads) so the brief names real paths. A brief
  written without looking ("fix the bug in X") is the usual shallow brief; writing the solution is the opposite mistake.
- **Carry the owner's words.** Quote the owner's request as given; anything the lead adds is marked as the lead's suggestion.
- **Say what is checked and what is a guess.** "Verified: …" vs "Suspected: … — confirm first". A guess stated as fact gets
  "confirmed" by the teammate.
- **Images (screenshots, mockups) go in as absolute paths** in the brief: hd-agent attaches image paths in an incoming message
  straight to an image-capable model, so the teammate sees them from the first message.
- **Test line, always**: "Test only: <the tests of the files you change, + the package typecheck>. Do NOT run the full suite,
  e2e, whole packages or evals — the lead runs those once at the end." Never write "run all tests" in a brief or template.
- **End with "done when"**: 1–3 checks anyone can run (a repro that fails before and passes after, a command, a visible result).
- **Before sending, reread against the request**: every point the owner asked for is in the brief, nothing the owner did not ask
  for slipped in. Unsure what the owner meant → ask the owner, don't let the teammate guess.
- Owner changes the request mid-round → update the brief file and `hc send` only the change ("Change to brief: …").
- Template and model come from the project's roster ([agents.md](agents.md), [project-team.md](project-team.md)). Never pass the task
  as a CLI argument of the agent (idle before the run starts → `hc wait` returns at once); always through `hc run <template> "task"`.
- Before an hd-agent round: key preflight (hdwebsoft-proxy key exists in `~/.pi/agent/auth.json`, don't print it). After
  sending the task, status still `idle` with no report → treat as a missing key/failed start and fall back
  ([agents.md](agents.md#when-a-teammate-is-stuck)).

## Waiting and reading reports

- Wait with `hc wait --children any --timeout 580` in the background; never sleep or poll.
- Results: `children` (a teammate changed status — maybe just a step, not the round), `message` (an `<hc from=…>` arrives as next
  input; can be stale from a closed round), `timeout` (a check-in; wait again).
- **Health check on every wake-up** (teammates die mid-round, hang on a background job, or loop): run a watchdog that snapshots
  each teammate's screen and compares with the last run — flags DEAD (program exited), BLOCKED (permission dialog/question),
  STALE (working but screen unchanged ≥20 min), IDLE (idle/done ≥10 min without a report), LOOP (same action line repeated),
  CTX (≥300k tokens). Use the watchdog the project's team file names, if any. On a flag: `hc read` the screen, then nudge with
  `hc send`, approve a safe blocked command, or kill and reopen the round in a fresh session on the same worktree.
- Every report has **4 required lines**: (1) tests: passed/red counts and command; (2) ratchet debt before/after; (3) review-checklist
  mapping; (4) cost: model, effort, tokens used, times the round was reopened (feeds roster tuning in [agents.md](agents.md)). Read the report file before summarizing; never infer success from what was expected.
- **Check the result against the brief, not the report's own claims**: each "done when" item met (rerun the cheapest one
  yourself), `git diff --stat main..<branch>` stays inside the allowed files, and the owner's request is answered as asked —
  not a narrower or different version. Gap → reopen with the gap named, don't merge.
- A teammate stopping for **insufficient authority** (must touch files outside its Owns) is correct behavior: decide the route.
  Pattern that worked: a **temporary bridge** — one small commit lands it on main first, other rounds rebase and share it, the plan
  names the round that removes it.

## Merging and closing a round

```sh
# chain the whole close on the ancestor check: a teammate can report a pre-rebase sha, or its ff-only can lose a race
# with the lead's own plan commit — then the branch is NOT on main
git merge-base --is-ancestor <project>/<kind>/<slug> main && { hc kill <t>; hc rm <t>; \
  git worktree remove --force <worktree> && git branch -d <project>/<kind>/<slug>; }
```

Also drop what the round created on shared services ([environments.md](environments.md#cleaning-up)).
Then update "resume here", tick the plan item, commit the plan, open the next round right away if a slot is free.
