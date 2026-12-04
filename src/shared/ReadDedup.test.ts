import { beforeEach, describe, expect, test } from "bun:test";
import { ReadDedup } from "./ReadDedup";

const ENTRY = { mtimeMs: 100, size: 50, contentLen: 2000 };

beforeEach(() => {
  ReadDedup.resetForTests();
});

describe("ReadDedup", () => {
  test("store and lookup round-trip", () => {
    const key = ReadDedup.key("/repo/a.ts", 1, undefined);
    expect(ReadDedup.lookup(key)).toBeUndefined();
    ReadDedup.store(key, ENTRY);
    expect(ReadDedup.lookup(key)).toEqual(ENTRY);
  });

  test("key normalizes start and keeps end distinct", () => {
    expect(ReadDedup.key("/a.ts", 1, undefined)).toBe("/a.ts|1|");
    expect(ReadDedup.key("/a.ts", 1, 50)).toBe("/a.ts|1|50");
    expect(ReadDedup.key("/a.ts", 1, 50)).not.toBe(
      ReadDedup.key("/a.ts", 50, 100)
    );
    expect(ReadDedup.key("/a.ts", 1, 50)).not.toBe(
      ReadDedup.key("/a.ts", 1, undefined)
    );
  });

  test("invalidatePath drops every window of the file", () => {
    ReadDedup.store(ReadDedup.key("/a.ts", 1, undefined), ENTRY);
    ReadDedup.store(ReadDedup.key("/a.ts", 1, 20), ENTRY);
    ReadDedup.store(ReadDedup.key("/other.ts", 1, undefined), ENTRY);
    ReadDedup.invalidatePath("/a.ts");
    expect(
      ReadDedup.lookup(ReadDedup.key("/a.ts", 1, undefined))
    ).toBeUndefined();
    expect(ReadDedup.lookup(ReadDedup.key("/a.ts", 1, 20))).toBeUndefined();
    expect(ReadDedup.lookup(ReadDedup.key("/other.ts", 1, undefined))).toEqual(
      ENTRY
    );
  });

  test("clear drops all entries (compaction boundary)", () => {
    const key = ReadDedup.key("/a.ts", 1, undefined);
    ReadDedup.store(key, ENTRY);
    ReadDedup.clear();
    expect(ReadDedup.lookup(key)).toBeUndefined();
  });

  test("drainStats returns accumulated stats then zeros the counters", () => {
    ReadDedup.recordRead();
    ReadDedup.recordRead();
    ReadDedup.recordHit(500);
    const first = ReadDedup.drainStats();
    expect(first).toEqual({ reads: 2, hits: 1, bytesSaved: 500 });
    expect(ReadDedup.drainStats()).toEqual({
      reads: 0,
      hits: 0,
      bytesSaved: 0,
    });
  });
});
