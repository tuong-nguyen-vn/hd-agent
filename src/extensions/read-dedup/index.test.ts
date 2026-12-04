import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReadDedup } from "../../shared/ReadDedup";
import { makeStub, processReadResult } from "./index";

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

function result(
  toolCallId: string,
  path: string,
  text: string,
  input: Record<string, unknown> = {}
) {
  return processReadResult(
    {
      toolCallId,
      input: { path, ...input },
      content: [{ type: "text", text }],
      isError: false,
    },
    dir
  );
}

describe("read dedup", () => {
  test("first read passes through, exact repeat returns the stub", () => {
    writeFileSync(join(dir, "a.ts"), "x".repeat(2000));
    expect(result("c1", "a.ts", "x".repeat(2000))).toBeUndefined();

    const second = result("c2", "a.ts", "x".repeat(2000));
    expect(second).toBeDefined();
    const text = second?.content[0]?.text ?? "";
    expect(text).toContain("[unchanged]");
    expect(text).toContain("a.ts");
    expect(text.length).toBeLessThan(300);
  });

  test("hit counts bytes saved against the original output size", () => {
    writeFileSync(join(dir, "a.ts"), "y".repeat(2000));
    result("c1", "a.ts", "y".repeat(2000));
    result("c2", "a.ts", "y".repeat(2000));
    expect(ReadDedup.drainStats().bytesSaved).toBeGreaterThan(1500);
  });

  test("same file read through different windows is not deduped", () => {
    writeFileSync(join(dir, "a.ts"), "z".repeat(2000));
    result("c1", "a.ts", "z".repeat(1500), { offset: 1, limit: 100 });
    expect(
      result("c2", "a.ts", "z".repeat(1500), { offset: 100, limit: 100 })
    ).toBeUndefined();
  });

  test("file modified between reads is not deduped", () => {
    writeFileSync(join(dir, "a.ts"), "before");
    result("c1", "a.ts", "before");
    writeFileSync(join(dir, "a.ts"), "after-and-longer");
    expect(result("c2", "a.ts", "after-and-longer")).toBeUndefined();
  });

  test("image results are never deduped", () => {
    writeFileSync(join(dir, "img.png"), "png-bytes");
    const event = {
      toolCallId: "c1",
      input: { path: "img.png" },
      content: [
        { type: "image", data: "...", mimeType: "image/png" },
        { type: "text", text: "note" },
      ],
      isError: false,
    };
    expect(processReadResult(event, dir)).toBeUndefined();
  });

  test("error results are never deduped", () => {
    writeFileSync(join(dir, "a.ts"), "content");
    const event = {
      toolCallId: "c1",
      input: { path: "a.ts" },
      content: [{ type: "text", text: "File not found" }],
      isError: true,
    };
    expect(processReadResult(event, dir)).toBeUndefined();
  });

  test("missing files are never deduped", () => {
    const event = {
      toolCallId: "c1",
      input: { path: "does-not-exist.ts" },
      content: [{ type: "text", text: "" }],
      isError: false,
    };
    expect(processReadResult(event, dir)).toBeUndefined();
  });

  test("the same tool result processed twice never stubs the first read", () => {
    // Double-instantiated extensions deliver the same event to two handlers
    // sharing module state; the second pass must recognize the toolCallId.
    writeFileSync(join(dir, "a.ts"), "x".repeat(2000));
    expect(result("c1", "a.ts", "x".repeat(2000))).toBeUndefined();
    expect(result("c1", "a.ts", "x".repeat(2000))).toBeUndefined();
  });

  test("path spellings that resolve equal share one entry", () => {
    writeFileSync(join(dir, "a.ts"), "s".repeat(2000));
    result("c1", "a.ts", "s".repeat(2000));
    expect(result("c2", "./a.ts", "s".repeat(2000))).toBeDefined();
  });

  test("small files are never stubbed — a hit must never be a net loss", () => {
    // The stub costs ~230 chars; below the gate it would replace less than
    // it costs, making the context more expensive than no cache at all.
    writeFileSync(join(dir, "tiny.txt"), "small");
    result("c1", "tiny.txt", "small");
    expect(result("c2", "tiny.txt", "small")).toBeUndefined();
  });

  test("files just above the gate are stubbed", () => {
    writeFileSync(join(dir, "big.ts"), "b".repeat(1200));
    result("c1", "big.ts", "b".repeat(1200));
    expect(result("c2", "big.ts", "b".repeat(1200))).toBeDefined();
  });

  test("stub references the earlier result rather than restating content", () => {
    expect(makeStub("src/foo.ts")).toContain("refer to that tool result");
  });

  test("stub carries the escape hatch — an explicit offset forces a fresh read", () => {
    // Re-reading is the model's memory-refresh mechanism; without the hatch,
    // a stubbed read in a long session is a dead end.
    expect(makeStub("src/foo.ts")).toContain("explicit offset");
  });

  test("the escape hatch actually works — explicit offset bypasses dedup", () => {
    writeFileSync(join(dir, "a.ts"), "c".repeat(2000));
    result("c1", "a.ts", "c".repeat(2000));
    expect(result("c2", "a.ts", "c".repeat(2000))).toBeDefined();
    // A read with an explicit offset is a different cache key: full content.
    expect(
      result("c3", "a.ts", "c".repeat(2000), { offset: 1 })
    ).toBeUndefined();
  });
});
