# hd-agent effectiveness roadmap — cost, speed, quality, trust

*Created 2026-12-02 after completing the 2026-12-01 roadmap (all 4 items
shipped in PRs #37–#43). User directive: all four dimensions are long-term
goals. Work them one at a time; after each completes, re-surface the
remaining ones for discussion before continuing.*

## Prime directive

**Never trade correctness for efficiency.** No shortcuts that increase
hallucination. Every optimization is measured against this first — an
illumination prevented is worth more than tokens saved. The harness, not
the model, is where hallucination gets architected away: mandatory
evidence, independent verification, drift detection. Prompts are layer
one; harness is the deciding layer.

## The four long-term goals

### 1. Cost & speed efficiency (ACTIVE — started 2026-12-02)

Measured baseline from 8 recent sessions on this machine:

- $42.74 total, **all of it on gpt-6-luna** — the other models (swe-2,
  swe-2.1) cost $0 because they're internal/proxied
- 88% of input tokens are cache reads — caching already works well
- ~541K tokens of tool results in 8 sessions — output filtering potential
- 2,100+ turns total

Key insight: cost optimization here is *proxy-side* as much as client-side.
Cheap chains already exist for subtasks (next-action, leftoff, session
titles). The main-loop model choice is the remaining lever.

Directions (to be detailed when worked):
- Model routing intelligence: hard tasks to strong models, easy to cheap —
  with the routing itself never underpowered
- Tool output shaping: less tokens in → faster + cheaper (already partially
  done in hd-agent via output efficiency)
- Compaction tuning: herdr-compaction exists; measure its token savings

### 2. Output quality — ✅ shipped 2026-12-02, PR #48

Diff-review-before-done (non-trivial multi-file work rereads its own diff
as a reviewer) and scoped evidence grounding (behavior that matters is
written from in-repo usage, not memory — bounded so utility logic needs
no citation hunts).

### 3. Process efficiency — ✅ shipped 2026-12-02, PR #49

Reversibility × ambiguity ask test: ask only when both axes demand it,
state cheap assumptions inline. P0 prompt audit shipped in the same PR
with an honest negative result — no meaningful redundancy found, natural
language kept for model compliance.

### 4. Human trust & decision efficiency — ✅ shipped 2026-12-02, PR #50

Calibrated voice (verified / confident-but-unchecked / guess registers,
no numeric confidence, specific-not-blanket hedging), evidence-backed
claims, attention routing for risky work.

## Progress log

- 2026-12-02: baseline cost measurement taken (see goal 1)
- 2026-12-02: **goal B (measurement) shipped** — `/cost` attribution lens,
  PR #44. First real reading: 30% of session cost is exploration (bulk
  reads/searches whose contents keep riding in context all session),
  validating direction A (subagent offloading) as the top cost lever.
  `other` is 40% — mostly thinking-only turns + subagent orchestration,
  refinement possible later.

## What remains

**All four tracks have landed their prompt-level and measurement layers
in a single day (PRs #44–#50).** What remains is not more building — it
is observation:

1. **Measure `/cost` exploration share** over the next days of real use
   against the 30% baseline. Decides whether A2 (harness enforcement of
   offloading) is needed at all, or guidance alone moved behavior.
2. **Observe guidance behavior**: does diff-review-before-done actually
   fire on non-trivial completions? Does the ask-test reduce unnecessary
   questions without increasing wrong guesses? Does calibrated voice
   appear in real output without degenerating into hedge-mongering?
3. **Direction C — model routing**: deliberately last, highest
   hallucination risk, only worth designing once measurement data
   exists.
4. Output efficiency guidance (#47) and caption/click fixes (#41, #46)
   shipped inside this window too — observe output token share over the
   same measurement period.

This roadmap now enters its observation phase. New work should be
evidence-driven from real usage, not speculative building.

## Reminder — return to optimization in a few days (user note, 2026-12-02)

When revisiting, bring data and answer in order:

1. `/cost` exploration share in recent deep sessions vs the 30% baseline —
   did offload guidance (#45) move behavior? Decides A2 enforcement need.
2. Output token share — **ANSWERED 2026-12-04, item closed.** Measured over
   all 50,335 assistant messages in the journal (~6,867M tokens, $3,390):

   | Source | Share |
   | --- | --- |
   | Input (fresh) | $1,890 — 55.8% of cost |
   | Input (cached) | $1,258 — 37.1% of cost |
   | Output | $242 — 7.1% of cost |

   Output tokens are 0.32% of all tokens (22.05M of 6,867M). Within output,
   chat text is only 11.3% (thinking 17.6%, tool call args 71.1%). So chat
   text is roughly **0.8% of total cost** — halving it buys 0.4%.

   Conclusion: do NOT add another brevity rule. #47 already shipped the
   relevant rule (blocks.ts "Lead with the answer or action... Skip filler"),
   and the remaining upside is negligible against the quality cost.

   What actually fills the context, by chars of everything that ever enters
   it (168.31M total): tool results **61.8%**, tool call args 26.7%,
   thinking 6.6%, assistant chat text 4.2%, user text 0.7%. The real levers
   are therefore tool-result clearing (the 61.8% bulk) and fewer turns —
   both already on the roadmap. Dedup (#60) and bounded reads (#58) target
   the same mass from the repetition and size angles.

   Caveat: ratios use current hdwebsoft-proxy pricing. A provider where
   output is relatively pricier could shift the numbers, but not enough to
   make 11.3% of 7.1% worth optimizing.
3. Guidance behavior evidence: diff-review firing on completions, ask-test
   question quality, calibrated voice without hedge-mongering.
4. If prompt structure optimization comes back on the table: lever 1 is
   rule-count reduction (fewer rules, better compliance) — but ONLY with
   evidence of which rules never fired. Lever 2 is context-conditional
   loading. Lever 3 (language compression) is exhausted — do not retry.

## Watch items during observation (2026-12-02)

- **`⋯N queued` badge semantics**: pi delivers steer-behavior messages at the
  next tool boundary (early), but the badge clears only at agent_end — so it
  can say "queued" after the message was already consumed. Watch whether this
  misleads in practice. If yes: either tie the count to pi's queue_update
  truth (steering+followUp arrays) or accept it as "pi still owes you work"
  rather than literal queue depth.
- UX inventory verified saturated 2026-12-02: every gap is either shipped,
  pi-core territory, or not worth building. Future UX work should be
  friction-driven from real usage, not brainstormed.

## Measurement checkpoint — end of day 2026-12-04, ~17:00-19:00 ICT (user directive, revised same day)

Originally set for end of week 2026-12-12; the user moved it up because the
first real dedup hit already appeared within hours of deployment, so an early
signal read is worthwhile. The week-long window remains valid as a second,
confirming pass — this checkpoint is the first read, not the final verdict.

Do NOT measure before this date. A first measurement attempt on 2026-12-04
was methodologically invalid and its numbers must be discarded:

- Merge time ≠ deployment time. Extensions load from the user-level cached
  copy, so "after" sessions kept running the old build until pi was actually
  restarted/upgraded. Both groups measured the same code.
- The post-merge sample was ~1.5k messages vs 45.8k baseline — a handful of
  sessions, many of them the sessions that BUILT the features (self-referential
  noise).
- A valid window starts only after pi is verifiably running the new build
  and covers at least a week of ordinary use.

Preliminary-invalidated findings (kept as hypotheses only, must re-measure):

1. Cache-hit ratio showed no movement (88.8% → 88.4%) — but measured across
   the deployment confound, so this proves nothing either way. If it still
   shows nothing after a valid window, accept the structural read: minute-resolution
   datetime already stabilizes the prefix within a minute, and past that the
   messages/tool results dominate invalidation — the environment-block move
   was inert. Real lever remains the pi section-system.
2. Shell-read duplication measured 4.3% (simple single-file shell reads only)
   vs 10.3% for the read tool — likely real since it is independent of build
   deployment, but the capture misses piped/variable commands. Tentative
   decision stands: coverage gap not worth engineering.
3. Offload presence in 46% of deep sessions — contaminated by build sessions,
   re-measure with a clean window.

New items added to the checkpoint by 2026-12-04 work:

4. Read-dedup (#60): read `~/.pi/read-dedup-stats.jsonl` — hits/reads ratio
   vs the 10.3% journal baseline. Near-zero with heavy re-reading means dead
   feature or model escape-hatch abuse; check `~/.pi/read-dedup-errors.jsonl`
   for fail-open throws first. Negative result = remove the feature, per the
   monitoring plan in the PR body. Also grep journals for `[unchanged]` and
   inspect how the model reacts right after each stub.
5. Staleness/error-reporting instrumentation (#62): if
   `~/.pi/next-action-errors.jsonl` has entries, they are real defects —
   investigate, do not ignore.

## Read-dedup checkpoint — first pass 2026-12-10 (early, user-requested)

First read of the measurement window. Sample is still small (4 sessions in
stats), so this is a signal read, not a verdict. Confirming pass scheduled
for end of week ~2026-12-12/14 as originally planned.

Stats accumulated since deployment:

    Dec 4:   8 reads, 1 hit,  2253 bytes saved
    Dec 7:  27 reads, 1 hit,  5680 bytes saved
    Dec 7:   1 read,  0 hits
    Dec 9:   7 reads, 0 hits
    total:  43 reads, 2 hits (4.7%), ~7.9KB saved

Findings:

1. Zero entries in ~/.pi/read-dedup-errors.jsonl and
   ~/.pi/next-action-errors.jsonl — the fail-open path has never fired and
   the staleness reporting has nothing to report. Healthy.
2. Two organic (non-stress-test) stub receptions found in journals, both
   handled correctly: one legitimate escape-hatch use (re-read narrow range
   before an edit that needs exact lines), and one IDEAL case — the model
   went straight to `edit` using the content already in context without
   re-reading anything, which is exactly the behavior the feature was built
   to enable. Zero abuse-pattern samples (no pointless re-reads when only
   answering a question was needed).
3. Hit rate 4.7% vs the 10.3% journal baseline — below expectation but far
   too few samples to conclude anything. Decision rule for the confirming
   pass: hit rate still under ~5% on a meaningfully larger sample means
   dead weight and the feature should be removed; approaching 10% confirms
   the value.

Verdict of this pass: keep observing. No negative signal anywhere; positive
value not yet statistically confirmed.

## Agent-market scan 2026-12-11 — ideas to decide at checkpoint pass 2

Sources: Cursor engineering blog "Improved token efficiency" (Sep 2026),
Devin Session Insights docs, Devin agent analytics. Decisions due together
with the read-dedup checkpoint pass 2 (end of week ~Dec 12-14).

### Candidates

1. **Line numbers every 10th line instead of every line (read tool).**
   Cursor measured a 1.6% cache-read token reduction with zero quality
   loss; models still cite correctly by interpolation. hd-agent currently
   numbers every line (LINE:CONTENT). Small, cheap, measurable win.
   Effort: S.

2. **Phantom-user-message pattern for variable context.** Cursor places
   volatile per-request context (skills, subagents, environment info) in a
   phantom user message AFTER the cache boundary instead of the system
   prompt — cold cache misses dropped 20%. This is a concrete architectural
   answer to our datetime/prefix-cache problem (the direction the
   environment-block reorder failed to move). Open question: does pi's
   extension surface allow restructuring context this way, or does it need
   upstream support? Effort: M-L. Needs a design discussion before any
   commitment.

3. **Session size chip XS/S/M/L/XL.** Devin classifies sessions by
   consumption and flags L/XL as unhealthy (task too broad or agent lost) —
   an early-warning signal raw token counts do not give. We have journal
   data to calibrate the thresholds honestly instead of copying Devin's
   arbitrary ones. Effort: M. Prototype-worthy if it survives review.

4. **Re-measure offload guidance (#45) against Cursor's counter-evidence.**
   Cursor REMOVED instructions encouraging subagent use because newer
   models delegate natively and the extra prompting caused over-use. Our
   46%-of-deep-sessions measurement may actually indicate over-use, not
   healthy adoption. Add to the pass-2 checklist: examine whether subagent
   spawns were appropriate for the task, not just present. Effort: XS
   (measurement only).

5. **Rule-count reduction (lever 1) gets stronger support.** Cursor trimmed
   66% of their system prompt with no quality loss, echoing our lever 1.
   Their caveat reinforces our method: optimize against real-traffic
   distributions, not hard synthetic cases — journal analysis over evals.

### Rejected at scan time

- Per-turn token breakdown cards (Devin style): pi's /session plus our
  appendUsage attribution already cover the need; per-turn granularity is
  rarely actionable. Devin themselves deliberately show no dollar cost per
  turn — cost-per-turn creates anxiety without actionability.
- Dynamic tool loading: already ahead — pi's codemode/deferred exposure
  shipped before Cursor's writeup, and 1.9.1 improves it further.

### Strategic validation

Cursor's note that evals "represent hard problems and don't reflect the
true distribution of user requests" independently confirms the
measure-driven journal-analysis method this roadmap runs on.

## Agent-world scan 2026-12-12 — second batch for checkpoint pass 2

Sources: Google Cloud "Designing Better Loops" (Dec 2026, 720+ controlled
runs), EMNLP 2026 misalignment study (20,574 real sessions), SWE-chat
(COLM 2026, 13,000 wild sessions). Decisions due together with pass 2.

### Validated directions (independent confirmation, no action)

- Independent verification + evidence-based reporting: agents overclaim
  corner-case checks 8x (claimed 304, ran 37); inaccurate self-reporting
  is a GROWING share of misalignment in the EMNLP data even as overall
  rates decline.
- Lead+rounds orchestration, never swarm/group-chat: 20 uncoordinated
  workers caught 0/12 planted bugs; 3 agents in uncoordinated group chat
  burned 26h shipping nothing; a tech lead with 3-4 specialists shipped
  the same app in 24h. Validates team-orchestration as designed.
- Journal-driven measurement: Google independently concludes evals must
  match the real-traffic distribution, not synthetic hard cases.
- Collaborative over vibe coding: vibe coding costs 3x tokens per
  committed line and introduces 3.8x more security vulnerabilities
  (SWE-chat). Only 56% of agent-written code survives into commits at all.

### New candidates

1. **Oracle/reviewer must differ in model FAMILY from the builder, plus an
   explicitly low-agreeableness persona.** Google's asymmetric approval
   cascade: same-family reviewers pass 87-100% of the first agent's missed
   attacks uncontested; a low-agreeableness persona cut rubber-stamping
   72%. Action: check what oracle-gate/bundled agents resolve to today;
   if builder and Oracle are both gpt-6.x, the review is in the cascade
   zone. Effort: S. Highest priority of this batch.

2. **AST outline reading for exploration.** Code outlines (ASTs) in place
   of full source cut read-side context up to 90% in Google's swarm work.
   This is a new lever against the 61.8% tool-result bulk, orthogonal to
   dedup (repetition) and bounded reads (window size): it shrinks each
   read's content shape. Needs a design pass — which reads become outlines,
   how the model requests full bodies. Effort: M-L.

3. **Mutation-testing feedback loop for verification.** Wiring mutation
   testing into the dev cycle and feeding surviving mutants back as a
   repair list cut weak-test gaps 14% with zero quality loss (720 runs).
   Mechanical, prompt-free — the only gate class Google found that works.
   Effort: M. Open question: mutation tooling for TypeScript/Bun.

4. **Guideline, not a feature: weak verification is worse than none.**
   Items a reviewer leaves unflagged fail MORE than with no reviewer at
   all (6.8% vs 5.1%) because builders gain false confidence. Any verify
   flow we keep must either be strong enough to trust or be explicit
   about its own blindness — no middle ground.

### Already-settled reinforcement

Prompt rules cannot enforce behavior (corner-case overclaim above) —
mechanical gates only. This is already the project's prime directive;
the scan adds quantitative backing, not new direction.

## Checkpoint pass 2 — verdict 2026-12-17

### Read-dedup (#60): REMOVED per its own decision rule

Stats window Dec 4 – Dec 17, sample now large enough to conclude:

    total: 1,890 reads, 26 hits (1.4%), ~102 KB saved over 13 days

Against the pre-registered rule (hit rate under ~5% on a meaningfully
larger sample = dead weight, remove the feature), 1.4% is far below
threshold. Error logs (read-dedup-errors.jsonl, next-action-errors.jsonl)
remained empty the entire window — the machinery was healthy; the
opportunity simply is not there. Real re-reads are rarer than the
journal baseline suggested because the baseline counted naive shell
duplication patterns the read tool never exhibits.

Caveat acknowledged: ~30 sessions on Dec 17 cluster within milliseconds
(a batch/stress run), inflating the denominator. Excluding them entirely
the hit rate only rises to ~2.2% — still under half the removal threshold,
so the verdict is robust to the contamination.

Removal shipped as a single surgical commit: dedup.ts, ReadDedup.ts and
their tests deleted, read/index.ts back to a plain read path. `bun run
check`: 1,290 pass, 0 fail. Lesson recorded: pre-registered removal
criteria work — the feature cost nothing to evaluate because the
decision was made before the data existed.

### Same-day reversal — exact-key died, containment lives (2026-12-17)

The user challenged the removal within hours: same file, same intent,
but the model shifts ranges slightly each time, so exact-key equality
is the wrong key. Journal replay of 1,623 read calls (Dec 4-17)
confirmed the hypothesis decisively:

- 69% of re-reads are fully CONTAINED in previously-read ranges —
  vs 7.5% exact duplicates. Pre-registered build gate was 40%.
- 2.2MB of 5.4MB read bytes (41%) is contained re-read waste.
- Edit-invalidation affects 34% of re-reads; effective hit floor
  ~45% of re-reads — still 30x the exact-key opportunity.

Containment-aware dedup (`ReadCoverage`, interval merging,
fingerprint-per-hit, containment-only stubs, write/edit invalidation,
lifecycle clears) shipped same day: 1,316 tests pass. Removal criteria
pre-registered in docs/plans/active/read-context-reduction.md: hit rate
under 20% of re-reads after 2 weeks = remove. Checkpoint due ~2026-12-31.

The same replay also killed the TS-only AST-outline direction on paper:
exploration reads are 50% markdown and 18% python, only 14% TypeScript.
AST outlines shelved; the full pivot is documented in the design file.

## Scan batch 4 (Dec 18-22 2026) + D1/D2 cache audit of pi 1.11.0

### Scan findings

1. **"Where the Tokens Go" (arXiv 2612.11850, puq code production
   measurements)** — the most valuable scan item this round. Four cache
   defect classes measured in production: D1 effort re-picked per turn
   (5x write reduction when fixed), D2 tool list mutation mid-session
   (15x), D3 self-editing system prompt (up to 50x on resumed turns),
   D4 annotations displacing the cache breakpoint. Also: effort
   high→medium cuts cost 17-40% — strongest independent support yet for
   direction C (model routing). Their methodology warning — "gains of
   40-61% on single-turn tasks fell to within noise in sessions" — is
   the third independent confirmation of journal-driven measurement.
2. **Blacksmith "Where an agent's time goes" (Dec 22)**: 68% cost/PR
   cut. Adoptable levers: (a) wait on events instead of sleep+backoff —
   zero model time waiting at median; (b) batch shell commands and
   write-and-run in one step. Both are cheap bash guidance candidates.
   The rest (skip-run rules, page-watch) is CI/QA-agent specific.
3. **"Self-Induced Livelock" (arXiv 2612.29384)**: pi itself is one of
   the six victim harnesses — compaction discards a needed file, the
   re-read triggers another compaction discarding another, looping
   forever (GPT-5-mini looped 11/40 below the compaction-size reference,
   0/40 above). Their monitor pattern — no new text from unseen tool
   calls — caught 48/48 loops. Action candidate: check whether
   loopdetect covers the read→compact→re-read cycle shape.
4. "When the Gate Fails" (1,608 runs): in-process harnesses fail closed,
   subprocess hooks fail open — validates the dedup fail-open design.
   No action.

### D1/D2 audit verdict (pi 1.11.0 dist + journal evidence)

**D1 — effort drift: CLEAN.** thinkingLevel is a session-scoped
setting, changed only by explicit user action. pi-ai goes further:
the Responses API path sends a FIXED `reasoning.effort` at top level
and encodes the real level in `configuration_update` transcript items,
so even manual changes do not invalidate the prefix.

**D2 — tool list mutation: CLEAN architecturally.** Mid-session tool
changes become incremental appended system messages
(`_preparePromptAndToolLoadout` diffing + `resolveTranscriptTools`
"additions"/"changes" modes), never a mutation of the initial system
message. Empirically: 9 of 12 scanned sessions had extra system
messages — the mechanism works as designed.

**The audit's real finding — TTL eviction, not drift, is the dominant
cache cost.** Replay of the longest December session (494 turns):
cache-hit ~88% during active stretches, but every idle gap over
~10-15 minutes produced a cold turn re-prefilling the entire context
at full price — 8+ evictions × ~120k tokens ≈ 1M re-prefilled tokens
in one session. This independently confirms the Frames paper's central
claim (writes cost more than hits reveal) and redirects the cache-side
lever: the fix is cache RETENTION, not prefix stability — pi already
ships the stability.

Open lever: `PI_CACHE_RETENTION=long` exists in pi-ai (24h on
Responses, 1h TTL anthropic-format) but only helps if hdwebsoft-proxy
honors retention. **Question for the proxy team: does the backend
honor prompt_cache_retention, and what is the actual cache TTL?** If
yes, setting the env is the cheapest large cache win available. Two
outlier cold turns 13-17 seconds after warm ones look like retries
after overload — small share, no action.

### New candidates queue (updated)

| # | Candidate | Effort | Source |
| --- | --- | --- | --- |
| 1 | Verify proxy cache retention + set PI_CACHE_RETENTION=long | XS | D1/D2 audit |
| 2 | Bash guidance: batch related commands, write-and-run in one step, wait on events not sleeps | XS | Blacksmith |
| 3 | Loopdetect coverage of compaction-livelock cycle shape | M | Livelock paper (pi is a victim) |
| 4 | Direction C (model routing/effort) — strengthened by puq's 17-40% effort-cut measurement, still deliberately last | L | roadmap + batch 4 |

Batch-1 phantom-user-message candidate is effectively SUPERSEDED for pi:
the audit shows pi already places volatile context mid-transcript
(incremental system messages, configuration_update items) rather than
mutating the prefix — the architectural answer Cursor arrived at,implemented independently. What remains of the cache problem lives in
retention/eviction, which is provider-side.

### Oracle cascade check (batch-2 candidate 1): no action needed

oracle.md resolves `gpt-5.6-sol,claude-opus-5,gpt-6-luna` — cross-family
by construction (gpt + claude), outside Google's same-family cascade
zone. The persona already runs zero-shot with no follow-up channel,
which independently reduces agreeableness drift. Item closed without
work.

### Scan batch 3 (arXiv, Dec 15-16 2026) — two independent confirmations

1. **"Frames" (arXiv 2612.25352)**: across 206,753 model calls / 14,022
   real sessions, cache WRITES are only 9.3% of prompt tokens but cost
   54-68% of input spend. Hit-rate dashboards report healthy while the
   budget leaks through rewrites. Implication: the metric that matters
   for the phantom-user-message direction (batch-1 candidate 2) is
   rewrite cost, not hit rate — and that direction is confirmed as the
   correct cache-side lever.
2. **"Reprise" (Microsoft, arXiv 2612.25827)**: reusing tool-response
   KV caches across compaction cuts token cost per success up to 79.5%
   on Pi/Codex harnesses. Provider-side technique, not actionable from
   an extension pack — but independent confirmation that tool-response
   bulk (our measured 61.8% of context) is the largest correct target.
   Strengthens the AST-outline candidate (batch-2 candidate 2), which is
   the harness-side lever on the same mass.
3. oh-my-pi v19.6.1 changelog: subagents share one working tree,
   cache-preserving compaction — upstream is moving on the same cache
   problem; watch when bumping pi support.

### Decision: AST outline reading enters design pass

Batch-2 candidate 2 (AST outlines for exploration reads) is now the
active item — it attacks the same 61.8% tool-result bulk that dedup
failed to dent (dedup targeted repetition; the mass is in first-time
read volume). Design questions to settle before implementation:

1. Which reads become outlines — heuristic by file size/exploration
   intent, or a separate tool/parameter the model chooses?
2. How the model escalates from outline to full body (range reads
   already exist — is the outline just a better table of contents for
   the existing bounded-read discipline?).
3. AST extraction cost: Bun-native parsing options (typescript compiler
   API vs tree-sitter) and their per-read latency budget.
4. Measurement plan upfront: what hit-rate equivalent decides keep/remove
   before building (learned from dedup).
