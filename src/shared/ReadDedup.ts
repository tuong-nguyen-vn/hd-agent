/**
 * Session-scoped memoization metadata for read tool results.
 *
 * The cache does not store file content — only the filesystem revision
 * (dev + inode + size + mtime/ctime nanoseconds) of the read that produced
 * output the model already has. A repeat read of the same path+range with
 * an unchanged revision can therefore be answered with a stub instead of
 * re-injecting the bytes.
 *
 * The revision is captured twice per read — before and after execution —
 * and the result is only cacheable when both captures match. A post-only
 * stat can pair new metadata with old bytes when a write lands mid-read,
 * which would make later reads return a stub for content the model never
 * received. That race is the primary correctness risk of the design.
 *
 * Correctness boundaries:
 * - keyed on the exact input (canonical path, offset, limit); different
 *   windows never share entries
 * - revision equality is treated as "unchanged", accepting the theoretical
 *   risk of metadata-preserving rewrites (industry-standard tradeoff)
 * - entries must be cleared whenever prior results leave the context
 *   (compaction, tree navigation, session switch)
 * - toolCallId dedup protects against double-instantiated extensions turning
 *   the first genuine read into a stub
 */

export type ReadDedupVerdict = "fresh" | "hit" | "already-processed";

type ReadDedupEntry = {
  readonly revision: string;
  readonly toolCallId: string;
};

type Stats = { reads: number; hits: number; bytesSaved: number };

export class ReadDedup {
  private static entries = new Map<string, ReadDedupEntry>();
  private static pending = new Map<string, string | null>();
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
   * Record the pre-execution revision for a read call. `null` means the
   * file could not be stat'ed, which disables caching for this call.
   */
  static beginRead(toolCallId: string, revision: string | null): void {
    // Guard against double-instantiated extensions recording twice.
    if (!this.pending.has(toolCallId)) {
      this.pending.set(toolCallId, revision);
    }
  }

  /**
   * Close out a read call. Returns the trusted revision only when the
   * pre- and post-execution revisions match — proof the file did not move
   * while the bytes were being read. Returns undefined when no begin was
   * recorded (already consumed, or double delivery).
   */
  static endRead(
    toolCallId: string,
    postRevision: string | null
  ): { revision: string } | { untrusted: true } | undefined {
    if (!this.pending.has(toolCallId)) {
      return undefined;
    }
    const pre = this.pending.get(toolCallId) ?? null;
    this.pending.delete(toolCallId);
    if (pre === null || postRevision === null || pre !== postRevision) {
      return { untrusted: true };
    }
    return { revision: pre };
  }

  /**
   * Classify one read result against the cache. "fresh" results are recorded
   * so later repeats can hit; "hit" means the revision matches an entry
   * already represented in the model's context.
   */
  static classify(args: {
    key: string;
    toolCallId: string;
    revision: string;
  }): ReadDedupVerdict {
    const existing = this.entries.get(args.key);
    if (existing?.toolCallId === args.toolCallId) {
      return "already-processed";
    }
    this.readCount++;
    if (existing && existing.revision === args.revision) {
      this.hitCount++;
      return "hit";
    }
    this.entries.set(args.key, {
      revision: args.revision,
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
    this.pending.clear();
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
    this.pending.clear();
    this.hitCount = 0;
    this.readCount = 0;
    this.bytesSaved = 0;
  }
}
