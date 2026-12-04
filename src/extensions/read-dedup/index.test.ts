import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReadDedup } from "../../shared/ReadDedup";
import {
  beginReadCall,
  fileRevision,
  makeStub,
  processReadResult,
} from "./index";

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

function call(
  toolCallId: string,
  path: string,
  input: Record<string, unknown> = {}
) {
  return { toolCallId, input: { path, ...input } };
}

function result(
  toolCallId: string,
  path: string,
  text: string,
  input: Record<string, unknown> = {}
) {
  return {
    toolCallId,
    input: { path, ...input },
    content: [{ type: "text", text }],
    isError: false,
  };
}

/** Simulate one full read cycle: pre-stat, then result processing. */
function simulateRead(
  toolCallId: string,
  path: string,
  text: string,
  input: Record<string, unknown> = {}
) {
  beginReadCall(call(toolCallId, path, input), dir);
  return processReadResult(result(toolCallId, path, text, input), dir);
}

describe("read dedup flow", () => {
  test("first read passes through, exact repeat returns the stub", () => {
    writeFileSync(join(dir, "a.ts"), "x".repeat(2000));
    expect(simulateRead("c1", "a.ts", "x".repeat(2000))).toBeUndefined();

    const second = simulateRead("c2", "a.ts", "x".repeat(2000));
    expect(second).toBeDefined();
    const text = second?.content[0]?.text ?? "";
    expect(text).toContain("[unchanged]");
    expect(text).toContain("a.ts");
    expect(text.length).toBeLessThan(280);
  });

  test("hit counts bytes saved against the original output size", () => {
    writeFileSync(join(dir, "a.ts"), "y".repeat(2000));
    simulateRead("c1", "a.ts", "y".repeat(2000));
    simulateRead("c2", "a.ts", "y".repeat(2000));
    expect(ReadDedup.drainStats().bytesSaved).toBeGreaterThan(1500);
  });

  test("same file read through different windows is not deduped", () => {
    writeFileSync(join(dir, "a.ts"), "z".repeat(2000));
    simulateRead("c1", "a.ts", "z".repeat(1500), { offset: 1, limit: 100 });
    expect(
      simulateRead("c2", "a.ts", "z".repeat(1500), { offset: 100, limit: 100 })
    ).toBeUndefined();
  });

  test("file modified between reads is not deduped", () => {
    writeFileSync(join(dir, "a.ts"), "before");
    simulateRead("c1", "a.ts", "before");
    writeFileSync(join(dir, "a.ts"), "after-and-longer");
    expect(simulateRead("c2", "a.ts", "after-and-longer")).toBeUndefined();
  });

  test("file modified mid-read is never recorded — the core race fix", () => {
    // The original design stat'ed the file only after the read finished.
    // A write landing between the read and that stat would pair new
    // metadata with old bytes, making every later read return a stub for
    // content the model never received. Pre/post revision comparison makes
    // this read untrusted instead.
    writeFileSync(join(dir, "a.ts"), "b".repeat(2000));
    beginReadCall(call("c1", "a.ts"), dir);
    // The write lands while the read is in flight.
    writeFileSync(join(dir, "a.ts"), "d".repeat(2000));
    expect(
      processReadResult(result("c1", "a.ts", "b".repeat(2000)), dir)
    ).toBeUndefined();

    // The next read must be a fresh full read, not a stub against the
    // untrusted first read.
    const next = simulateRead("c2", "a.ts", "d".repeat(2000));
    expect(next).toBeUndefined();
    // And only after that trusted read may a further repeat dedup.
    const repeat = simulateRead("c3", "a.ts", "d".repeat(2000));
    expect(repeat).toBeDefined();
  });

  test("image results are never deduped", () => {
    writeFileSync(join(dir, "img.png"), "png-bytes");
    beginReadCall(call("c1", "img.png"), dir);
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
    beginReadCall(call("c1", "a.ts"), dir);
    const event = {
      toolCallId: "c1",
      input: { path: "a.ts" },
      content: [{ type: "text", text: "File not found" }],
      isError: true,
    };
    expect(processReadResult(event, dir)).toBeUndefined();
  });

  test("missing files are never deduped", () => {
    beginReadCall(call("c1", "does-not-exist.ts"), dir);
    const event = {
      toolCallId: "c1",
      input: { path: "does-not-exist.ts" },
      content: [{ type: "text", text: "" }],
      isError: false,
    };
    expect(processReadResult(event, dir)).toBeUndefined();
  });

  test("the same tool result processed twice never stubs the first read", () => {
    // Double-instantiated extensions deliver the same events to two handlers
    // sharing module state; the second pass must recognize the consumed call.
    writeFileSync(join(dir, "a.ts"), "x".repeat(300));
    beginReadCall(call("c1", "a.ts"), dir);
    beginReadCall(call("c1", "a.ts"), dir);
    const event = result("c1", "a.ts", "x".repeat(300));
    expect(processReadResult(event, dir)).toBeUndefined();
    expect(processReadResult(event, dir)).toBeUndefined();
  });

  test("result without a matching tool_call passes through harmlessly", () => {
    writeFileSync(join(dir, "a.ts"), "x".repeat(300));
    expect(
      processReadResult(result("orphan", "a.ts", "x".repeat(300)), dir)
    ).toBeUndefined();
  });

  test("relative and canonical paths of the same file share one entry", () => {
    writeFileSync(join(dir, "a.ts"), "s".repeat(2000));
    simulateRead("c1", "a.ts", "s".repeat(2000));
    const repeat = simulateRead("c2", "./a.ts", "s".repeat(2000));
    expect(repeat).toBeDefined();
  });

  test("small files are never stubbed — a hit must never be a net loss", () => {
    // The stub costs ~230 chars; below the gate it would replace less than
    // it costs, making the context more expensive than no cache at all.
    writeFileSync(join(dir, "tiny.txt"), "small");
    simulateRead("c1", "tiny.txt", "small");
    const repeat = simulateRead("c2", "tiny.txt", "small");
    expect(repeat).toBeUndefined();
  });

  test("files just above the gate are stubbed", () => {
    writeFileSync(join(dir, "big.ts"), "b".repeat(1200));
    simulateRead("c1", "big.ts", "b".repeat(1200));
    const repeat = simulateRead("c2", "big.ts", "b".repeat(1200));
    expect(repeat).toBeDefined();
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
    simulateRead("c1", "a.ts", "c".repeat(2000));
    const repeat = simulateRead("c2", "a.ts", "c".repeat(2000));
    expect(repeat).toBeDefined();
    // A read with an explicit offset is a different cache key: full content.
    const forced = simulateRead("c3", "a.ts", "c".repeat(2000), { offset: 1 });
    expect(forced).toBeUndefined();
  });
});

describe("fileRevision", () => {
  test("revision changes when content is appended", () => {
    writeFileSync(join(dir, "a.ts"), "one");
    const first = fileRevision("a.ts", dir);
    writeFileSync(join(dir, "a.ts"), "one-two");
    const second = fileRevision("a.ts", dir);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first?.revision).not.toBe(second?.revision);
  });

  test("missing files return undefined", () => {
    expect(fileRevision("nope.ts", dir)).toBeUndefined();
  });

  test("directories return undefined", () => {
    expect(fileRevision(".", dir)).toBeUndefined();
  });
});
