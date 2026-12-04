/**
 * Session-scoped memoization metadata for read tool results.
 *
 * The cache does not store file content — only the stat fingerprint
 * (mtime + size) of the read that produced output the model already has.
 * A repeat read of the same path+range with an unchanged fingerprint can
 * therefore be answered with a stub instead of re-injecting the bytes.
 *
 * Deliberately simple: every failure mode of this cache is cheap and
 * self-healing — a wrong stub costs one ranged re-read, because the stub
 * itself tells the model how to force a fresh read. mtime+size equality is
 * treated as "unchanged", the same tradeoff Claude Code, opencode, and
 * hermes-agent all accepted.
 *
 * The hard boundary that remains: entries must be cleared whenever prior
 * results leave the context (compaction, tree navigation, session switch),
 * because a dangling reference gives the model no way to know content is
 * missing.
 */

export type ReadDedupEntry = {
  readonly mtimeMs: number;
  readonly size: number;
  /** Length in chars of the output the model received, for the size gate. */
  readonly contentLen: number;
};

type Stats = { reads: number; hits: number; bytesSaved: number };

export class ReadDedup {
  private static entries = new Map<string, ReadDedupEntry>();
  private static hitCount = 0;
  private static readCount = 0;
  private static bytesSaved = 0;

  /**
   * Key on the normalized range: the read tool defaults start to 1, so a
   * bare full-file read and start=1 produce identical output and share a
   * key. end stays as given because EOF is data-dependent.
   */
  static key(
    absolutePath: string,
    start: number,
    end: number | undefined
  ): string {
    return `${absolutePath}|${start}|${end ?? ""}`;
  }

  static lookup(key: string): ReadDedupEntry | undefined {
    return this.entries.get(key);
  }

  static store(key: string, entry: ReadDedupEntry): void {
    this.entries.set(key, entry);
  }

  static recordRead(): void {
    this.readCount++;
  }

  static recordHit(bytesReplaced: number): void {
    this.hitCount++;
    this.bytesSaved += Math.max(0, bytesReplaced);
  }

  /** Drop every entry whose key belongs to the given path (any window). */
  static invalidatePath(absolutePath: string): void {
    const prefix = `${absolutePath}|`;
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
