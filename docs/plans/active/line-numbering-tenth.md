# Plan — read tool: line numbers every 10th line

First team-orchestration run on this project. Small scoped round, chosen to
exercise the full lifecycle (brief → worktree → report → PR) with minimal risk.

## Resume here

- Rounds finished: none
- Rounds running: none yet
- Known reds: none
- Next: dev.tenth-line-numbering

## Decisions

- 2026-12-11 (owner, via AskUserQuestion): format — lines at positions 1 and
  every multiple of 10 render `N:content`; lines in between render plain
  content without the prefix. Based on Cursor's measurement: ~1.6%
  cache-read token reduction with zero quality loss.
- 2026-12-11 (lead): PR flow applies — this repo never commits directly to
  upstream main (standing owner request in the project team file). The round
  ends in a PR, not a direct merge.

## Rounds

### dev.tenth-line-numbering
- **Owns**: src/extensions/read/read.ts, src/extensions/read/index.ts (tool
  description text only), src/extensions/read/read.test.ts,
  src/extensions/read/render.test.ts, src/extensions/read/dedup.test.ts
  (only if format-dependent)
- **Depends on**: nothing
- **Evidence**: read.ts:153 renders `${lineNumber}:${line}` for every line;
  the format contract appears only in read/index.ts tool description and
  read.ts itself (verified by grep — no other consumer parses it)
- **Done when**:
  1. Lines 1, 10, 20, … render `N:content`; other lines render plain content
  2. Tool description in read/index.ts updated to describe the new format
  3. All existing tests updated and green; new test cases cover: numbering
     at boundaries (line 1, 10, 11), ranged reads starting mid-file
     (e.g. start=25 → line 25 is plain unless divisible by 10, line 30 numbered)
  4. `bun run check` passes
