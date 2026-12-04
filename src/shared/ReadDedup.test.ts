import { beforeEach, describe, expect, test } from "bun:test";
import { ReadDedup } from "./ReadDedup";

beforeEach(() => {
  ReadDedup.resetForTests();
});

describe("ReadDedup", () => {
  test("first read is fresh and recorded", () => {
    const verdict = ReadDedup.classify({
      key: ReadDedup.key("a.ts", undefined, undefined),
      toolCallId: "c1",
      mtimeMs: 100,
      size: 50,
    });
    expect(verdict).toBe("fresh");
    expect(ReadDedup.stats().reads).toBe(1);
  });

  test("same toolCallId never reprocesses (double-instantiation guard)", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", mtimeMs: 100, size: 50 });
    const second = ReadDedup.classify({
      key,
      toolCallId: "c1",
      mtimeMs: 100,
      size: 50,
    });
    expect(second).toBe("already-processed");
    // And it does not count as a hit.
    expect(ReadDedup.stats().hits).toBe(0);
  });

  test("repeat read with same fingerprint hits", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", mtimeMs: 100, size: 50 });
    const verdict = ReadDedup.classify({
      key,
      toolCallId: "c2",
      mtimeMs: 100,
      size: 50,
    });
    expect(verdict).toBe("hit");
    expect(ReadDedup.stats().hits).toBe(1);
  });

  test("changed mtime is fresh and re-records", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", mtimeMs: 100, size: 50 });
    const verdict = ReadDedup.classify({
      key,
      toolCallId: "c2",
      mtimeMs: 200,
      size: 50,
    });
    expect(verdict).toBe("fresh");
    // The new fingerprint becomes the canonical one.
    const third = ReadDedup.classify({
      key,
      toolCallId: "c3",
      mtimeMs: 200,
      size: 50,
    });
    expect(third).toBe("hit");
  });

  test("changed size is fresh even with same mtime", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", mtimeMs: 100, size: 50 });
    expect(
      ReadDedup.classify({ key, toolCallId: "c2", mtimeMs: 100, size: 51 })
    ).toBe("fresh");
  });

  test("different windows of the same file are different keys", () => {
    ReadDedup.classify({
      key: ReadDedup.key("a.ts", 10, 50),
      toolCallId: "c1",
      mtimeMs: 100,
      size: 50,
    });
    const other = ReadDedup.classify({
      key: ReadDedup.key("a.ts", 50, 100),
      toolCallId: "c2",
      mtimeMs: 100,
      size: 50,
    });
    expect(other).toBe("fresh");
  });

  test("invalidatePath drops every window of the file", () => {
    const full = ReadDedup.key("a.ts", undefined, undefined);
    const ranged = ReadDedup.key("a.ts", 1, 20);
    ReadDedup.classify({ key: full, toolCallId: "c1", mtimeMs: 100, size: 50 });
    ReadDedup.classify({
      key: ranged,
      toolCallId: "c2",
      mtimeMs: 100,
      size: 50,
    });
    ReadDedup.invalidatePath("a.ts");
    expect(
      ReadDedup.classify({
        key: full,
        toolCallId: "c3",
        mtimeMs: 100,
        size: 50,
      })
    ).toBe("fresh");
    expect(
      ReadDedup.classify({
        key: ranged,
        toolCallId: "c4",
        mtimeMs: 100,
        size: 50,
      })
    ).toBe("fresh");
  });

  test("clear drops all entries (compaction boundary)", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", mtimeMs: 100, size: 50 });
    ReadDedup.clear();
    expect(
      ReadDedup.classify({ key, toolCallId: "c2", mtimeMs: 100, size: 50 })
    ).toBe("fresh");
  });

  test("key encoding distinguishes absent and explicit zero offset", () => {
    expect(ReadDedup.key("a.ts", undefined, undefined)).not.toBe(
      ReadDedup.key("a.ts", 0, undefined)
    );
  });
});
