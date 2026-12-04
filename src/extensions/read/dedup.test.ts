import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReadDedup } from "../../shared/ReadDedup";
import { makeStub, recordRead, tryDedup } from "./dedup";

let dir: string;

beforeEach(() => {
  ReadDedup.resetForTests();
  dir = join(
    tmpdir(),
    `read-dedup-test-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  mkdirSync(dir, { recursive: true });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function file(name: string, content: string): string {
  const p = join(dir, name);
  writeFileSync(p, content);
  return p;
}

describe("tryDedup", () => {
  test("no entry — miss", () => {
    const p = file("a.ts", "x".repeat(2000));
    expect(tryDedup(p, 1, undefined)).toBeUndefined();
  });

  test("recorded read with unchanged fingerprint — hit returns the stub", () => {
    const p = file("a.ts", "x".repeat(2000));
    recordRead(p, 1, undefined, 2000);
    const stub = tryDedup(p, 1, undefined);
    expect(stub).toBeDefined();
    expect(stub).toContain("[unchanged]");
    expect(stub).toContain(p);
  });

  test("hit counts bytes saved against the recorded output length", () => {
    const p = file("a.ts", "y".repeat(2000));
    recordRead(p, 1, undefined, 2000);
    tryDedup(p, 1, undefined);
    expect(ReadDedup.drainStats().bytesSaved).toBeGreaterThan(1500);
  });

  test("different windows are independent", () => {
    const p = file("a.ts", "z".repeat(2000));
    recordRead(p, 1, 100, 1500);
    expect(tryDedup(p, 100, 200)).toBeUndefined();
    expect(tryDedup(p, 1, 100)).toBeDefined();
  });

  test("modified file misses even with a recorded entry", () => {
    const p = file("a.ts", "before");
    recordRead(p, 1, undefined, 2000);
    writeFileSync(p, "after-and-longer");
    expect(tryDedup(p, 1, undefined)).toBeUndefined();
  });

  test("missing file misses", () => {
    expect(tryDedup(join(dir, "nope.ts"), 1, undefined)).toBeUndefined();
  });

  test("small files are never stubbed — a hit must never be a net loss", () => {
    const p = file("tiny.txt", "small");
    recordRead(p, 1, undefined, 80);
    expect(tryDedup(p, 1, undefined)).toBeUndefined();
  });

  test("files above the gate are stubbed", () => {
    const p = file("big.ts", "b".repeat(1200));
    recordRead(p, 1, undefined, 1200);
    expect(tryDedup(p, 1, undefined)).toBeDefined();
  });

  test("stub carries the escape hatch", () => {
    expect(makeStub("src/foo.ts")).toContain("force a fresh read");
  });

  test("the escape hatch actually works — a different range bypasses dedup", () => {
    const p = file("a.ts", "c".repeat(2000));
    recordRead(p, 1, undefined, 2000);
    expect(tryDedup(p, 1, undefined)).toBeDefined();
    // Reading a narrower window is a different cache key: full content.
    expect(tryDedup(p, 1, 5)).toBeUndefined();
  });

  test("every read is counted whether it hits or misses", () => {
    const p = file("a.ts", "x".repeat(2000));
    tryDedup(p, 1, undefined);
    recordRead(p, 1, undefined, 2000);
    tryDedup(p, 1, undefined);
    const stats = ReadDedup.drainStats();
    expect(stats.reads).toBe(2);
    expect(stats.hits).toBe(1);
  });
});
