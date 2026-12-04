import { beforeEach, describe, expect, test } from "bun:test";
import { ReadDedup } from "./ReadDedup";

const REV1 = "1:100:50:1000:1000";
const REV2 = "1:100:60:2000:2000";

beforeEach(() => {
  ReadDedup.resetForTests();
});

describe("beginRead/endRead pairing", () => {
  test("matching pre/post revisions are trusted", () => {
    ReadDedup.beginRead("c1", REV1);
    const end = ReadDedup.endRead("c1", REV1);
    expect(end).toEqual({ revision: REV1 });
  });

  test("mismatched pre/post revisions are untrusted", () => {
    ReadDedup.beginRead("c1", REV1);
    const end = ReadDedup.endRead("c1", REV2);
    expect(end).toEqual({ untrusted: true });
  });

  test("missing file on either side is untrusted", () => {
    ReadDedup.beginRead("c1", null);
    expect(ReadDedup.endRead("c1", REV1)).toEqual({ untrusted: true });
    ReadDedup.beginRead("c2", REV1);
    expect(ReadDedup.endRead("c2", null)).toEqual({ untrusted: true });
  });

  test("endRead consumes the pending entry exactly once", () => {
    ReadDedup.beginRead("c1", REV1);
    ReadDedup.endRead("c1", REV1);
    expect(ReadDedup.endRead("c1", REV1)).toBeUndefined();
  });

  test("double begin for the same call does not overwrite the first", () => {
    ReadDedup.beginRead("c1", REV1);
    ReadDedup.beginRead("c1", REV2);
    expect(ReadDedup.endRead("c1", REV1)).toEqual({ revision: REV1 });
  });

  test("endRead without a begin returns undefined", () => {
    expect(ReadDedup.endRead("never-began", REV1)).toBeUndefined();
  });
});

describe("classify", () => {
  test("first read is fresh and recorded", () => {
    const verdict = ReadDedup.classify({
      key: ReadDedup.key("a.ts", undefined, undefined),
      toolCallId: "c1",
      revision: REV1,
    });
    expect(verdict).toBe("fresh");
  });

  test("same toolCallId never reprocesses (double-instantiation guard)", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", revision: REV1 });
    expect(ReadDedup.classify({ key, toolCallId: "c1", revision: REV1 })).toBe(
      "already-processed"
    );
    expect(ReadDedup.drainStats().hits).toBe(0);
  });

  test("repeat read with same revision hits", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", revision: REV1 });
    expect(ReadDedup.classify({ key, toolCallId: "c2", revision: REV1 })).toBe(
      "hit"
    );
  });

  test("changed revision is fresh and re-records", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", revision: REV1 });
    expect(ReadDedup.classify({ key, toolCallId: "c2", revision: REV2 })).toBe(
      "fresh"
    );
    expect(ReadDedup.classify({ key, toolCallId: "c3", revision: REV2 })).toBe(
      "hit"
    );
  });

  test("different windows of the same file are different keys", () => {
    ReadDedup.classify({
      key: ReadDedup.key("a.ts", 10, 50),
      toolCallId: "c1",
      revision: REV1,
    });
    expect(
      ReadDedup.classify({
        key: ReadDedup.key("a.ts", 50, 100),
        toolCallId: "c2",
        revision: REV1,
      })
    ).toBe("fresh");
  });

  test("invalidatePath drops every window of the file", () => {
    const full = ReadDedup.key("a.ts", undefined, undefined);
    const ranged = ReadDedup.key("a.ts", 1, 20);
    ReadDedup.classify({ key: full, toolCallId: "c1", revision: REV1 });
    ReadDedup.classify({ key: ranged, toolCallId: "c2", revision: REV1 });
    ReadDedup.invalidatePath("a.ts");
    expect(
      ReadDedup.classify({ key: full, toolCallId: "c3", revision: REV1 })
    ).toBe("fresh");
    expect(
      ReadDedup.classify({ key: ranged, toolCallId: "c4", revision: REV1 })
    ).toBe("fresh");
  });

  test("clear drops entries and pending reads", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", revision: REV1 });
    ReadDedup.beginRead("c9", REV1);
    ReadDedup.clear();
    expect(ReadDedup.classify({ key, toolCallId: "c2", revision: REV1 })).toBe(
      "fresh"
    );
    expect(ReadDedup.endRead("c9", REV1)).toBeUndefined();
  });
});

describe("drainStats", () => {
  test("returns accumulated stats then zeros the counters", () => {
    const key = ReadDedup.key("a.ts", undefined, undefined);
    ReadDedup.classify({ key, toolCallId: "c1", revision: REV1 });
    ReadDedup.classify({ key, toolCallId: "c2", revision: REV1 });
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
