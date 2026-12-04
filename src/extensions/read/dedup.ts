import { appendFileSync, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ReadDedup } from "../../shared/ReadDedup";

const STATS_PATH = `${process.env.HOME}/.pi/read-dedup-stats.jsonl`;
const ERRORS_PATH = `${process.env.HOME}/.pi/read-dedup-errors.jsonl`;

// Fail-open means dedup errors degrade to a plain read — invisible by
// design. But a permanently broken dedup must not be invisible forever:
// it would show up only as a mysteriously zero hit rate in the stats.
// Each distinct error is therefore appended to the error log exactly
// once per process — same pattern as next-action's reporting.
const reported = new Set<string>();
export function reportOnce(where: string, err: unknown): void {
  const key = `${where}:${err instanceof Error ? err.message : String(err)}`;
  if (reported.has(key)) {
    return;
  }
  reported.add(key);
  try {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      where,
      error: err instanceof Error ? err.message : String(err),
    });
    appendFileSync(ERRORS_PATH, line + "\n");
  } catch {
    // Reporting itself must never break the read path either.
  }
}

// Below this size the stub (~230 chars) saves too little to be worth the
// reference indirection — and for the smallest files it would actually cost
// more than the content it replaces. The gate is deliberately coarse: exact
// savings do not matter, only that a hit is never a net loss.
export const MIN_STUBBABLE_BYTES = 1024;

export function makeStub(path: string): string {
  // The escape hatch is deliberate: re-reading is the model's memory-refresh
  // mechanism in long sessions, and a stubbed read must never be a dead end.
  // Because the cache key includes the window, any different range bypasses
  // dedup naturally — the stub says so, turning a soft block into an
  // informed choice.
  return (
    `[unchanged] ${path} has not changed since your earlier identical read ` +
    `in this session — refer to that tool result instead of re-reading. ` +
    `If you no longer have that content available, read a narrower range ` +
    `(e.g. start=1) to force a fresh read.`
  );
}

function fingerprint(
  absolutePath: string
): { mtimeMs: number; size: number } | undefined {
  try {
    const stat = statSync(absolutePath);
    if (!stat.isFile()) {
      return undefined;
    }
    return { mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return undefined;
  }
}

/**
 * Decide whether this read can be answered with a stub instead of disk
 * content. Returns the stub text on a hit, undefined otherwise.
 *
 * Correctness argument for stat-first: a hit requires the current
 * fingerprint to equal the fingerprint of the read the model already saw.
 * At that moment the bytes on disk are exactly the bytes the model has —
 * anything written afterward is irrelevant because the hit does not read.
 */
export function tryDedup(
  absolutePath: string,
  start: number,
  end: number | undefined
): string | undefined {
  ReadDedup.recordRead();
  const stat = fingerprint(absolutePath);
  if (!stat) {
    return undefined;
  }
  const key = ReadDedup.key(absolutePath, start, end);
  const entry = ReadDedup.lookup(key);
  if (!entry) {
    return undefined;
  }
  if (entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
    return undefined;
  }
  if (entry.contentLen < MIN_STUBBABLE_BYTES) {
    return undefined;
  }
  const stub = makeStub(absolutePath);
  ReadDedup.recordHit(entry.contentLen - stub.length);
  return stub;
}

/** Record a completed read so later identical reads can be deduplicated. */
export function recordRead(
  absolutePath: string,
  start: number,
  end: number | undefined,
  contentLen: number
): void {
  const stat = fingerprint(absolutePath);
  if (!stat) {
    return;
  }
  ReadDedup.store(ReadDedup.key(absolutePath, start, end), {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    contentLen,
  });
}

/**
 * Wire cache invalidation and stats flushing. The stub refers to an earlier
 * result; if that result leaves the context, the reference dangles, so
 * compaction, tree navigation, and session switches all force a full clear.
 */
export function registerDedupLifecycle(pi: ExtensionAPI): void {
  pi.on("session_compact", () => ReadDedup.clear());
  pi.on("session_tree", () => ReadDedup.clear());
  pi.on("session_before_switch", () => ReadDedup.clear());

  pi.on("session_shutdown", () => {
    const stats = ReadDedup.drainStats();
    ReadDedup.clear();
    if (stats.reads === 0) {
      return;
    }
    try {
      mkdirSync(dirname(STATS_PATH), { recursive: true });
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        reads: stats.reads,
        hits: stats.hits,
        bytesSaved: stats.bytesSaved,
      });
      appendFileSync(STATS_PATH, line + "\n");
    } catch {
      // Measurement must never break the session.
    }
  });
}
