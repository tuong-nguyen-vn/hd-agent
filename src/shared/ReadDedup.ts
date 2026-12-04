/**
 * Session-scoped memoization metadata for read tool results.
 *
 * The cache does not store file content — only the stat fingerprint
 * (mtime + size) of the read that produced output the model already has.
 * A repeat read of the same path+range with an unchanged fingerprint can
 * therefore be answered with a stub instead of re-injecting the bytes.
 *
 * Deliberately simple: every failure mode of this cache is cheap and
 * self-healing — a wrong stub costs one explicit-offset re-read, because
 * the stub itself tells the model how to force a fresh read. Expensive
 * prevention (pre/post stat pairing, nanosecond revisions) protects
 * against races that effectively never happen, at a complexity cost that
 * is paid every day. mtime+size equality is treated as "unchanged", the
 * same tradeoff Claude Code, opencode, and hermes-agent all accepted.
 *
 * The hard boundaries that remain are the ones whose failure is NOT
 * self-healing:
 * - entries must be cleared whenever prior results leave the context
 *   (compaction, tree navigation, session switch) — a dangling reference
 *   gives the model no way to know content is missing
 * - small files are never stubbed — a hit must never cost more than it saves
 */

export type ReadDedupVerdict = "fresh" | "hit" | "already-processed";

type ReadDedupEntry = {
  readonly mtimeMs: number;
  readonly size: number;
  readonly toolCallId: string;
};

type Stats = { reads: number; hits: number; bytesSaved: number };

export class ReadDedup {
  private static entries = new Map<string, ReadDedupEntry>();
  private static hitCount = 0;
  private static readCount = 0;
  private static bytesSaved = 0;

  static key(
    path: string,
    offset: number | undefined,
    limit: number | undefined
  ): string {
    return `${path}|${offset ?? ""}|${limit ?? ""}`;
  }

  /**
   * Classify one read result against the cache. "fresh" results are recorded
   * so later repeats can hit; "hit" means the fingerprint matches an entry
   * already represented in the model's context.
   */
  static classify(args: {
    key: string;
    toolCallId: string;
    mtimeMs: number;
    size: number;
  }): ReadDedupVerdict {
    const existing = this.entries.get(args.key);
    // If the extension is ever instantiated twice in one process, the second
    // handler pass must not treat the first pass's fresh read as a hit.
    if (existing?.toolCallId === args.toolCallId) {
      return "already-processed";
    }
    this.readCount++;
    if (
      existing &&
      existing.mtimeMs === args.mtimeMs &&
      existing.size === args.size
    ) {
      this.hitCount++;
      return "hit";
    }
    this.entries.set(args.key, {
      mtimeMs: args.mtimeMs,
      size: args.size,
      toolCallId: args.toolCallId,
    });
    return "fresh";
  }

  static recordHit(bytesReplaced: number): void {
    this.bytesSaved += Math.max(0, bytesReplaced);
  }

  /** Drop every entry whose key belongs to the given path (any window). */
  static invalidatePath(path: string): void {
    const prefix = `${path}|`;
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }

  /** Drop all entries — required when prior read results leave the context. */
  static clear(): void {
    this.entries.clear();
  }

  /**
   * Return accumulated stats and zero the counters, so a stats flush never
   * double-counts when more than one shutdown handler fires.
   */
  static drainStats(): Stats {
    const stats = {
      reads: this.readCount,
      hits: this.hitCount,
      bytesSaved: this.bytesSaved,
    };
    this.hitCount = 0;
    this.readCount = 0;
    this.bytesSaved = 0;
    return stats;
  }

  static resetForTests(): void {
    this.entries.clear();
    this.hitCount = 0;
    this.readCount = 0;
    this.bytesSaved = 0;
  }
}
