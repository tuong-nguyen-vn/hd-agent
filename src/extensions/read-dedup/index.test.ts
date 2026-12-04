import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReadDedup } from "../../shared/ReadDedup";
import { handleReadResult, makeStub } from "./index";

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

function readResult(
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

describe("handleReadResult", () => {
  test("first read returns undefined (passes through), repeat returns the stub", () => {
    writeFileSync(join(dir, "a.ts"), "x".repeat(500));
    const first = handleReadResult(
      readResult("c1", "a.ts", "x".repeat(500)),
      dir
    );
    expect(first).toBeUndefined();

    const second = handleReadResult(
      readResult("c2", "a.ts", "x".repeat(500)),
      dir
    );
    expect(second).toBeDefined();
    const text = second?.content[0]?.text ?? "";
    expect(text).toContain("[unchanged]");
    expect(text).toContain("a.ts");
    expect(text.length).toBeLessThan(150);
  });

  test("hit counts bytes saved against the original output size", () => {
    writeFileSync(join(dir, "a.ts"), "y".repeat(1000));
    handleReadResult(readResult("c1", "a.ts", "y".repeat(1000)), dir);
    handleReadResult(readResult("c2", "a.ts", "y".repeat(1000)), dir);
    expect(ReadDedup.stats().bytesSaved).toBeGreaterThan(800);
  });

  test("same file read through different windows is not deduped", () => {
    writeFileSync(join(dir, "a.ts"), "z".repeat(500));
    handleReadResult(
      readResult("c1", "a.ts", "z".repeat(100), { offset: 1, limit: 100 }),
      dir
    );
    const other = handleReadResult(
      readResult("c2", "a.ts", "z".repeat(100), { offset: 100, limit: 100 }),
      dir
    );
    expect(other).toBeUndefined();
  });

  test("modified file is not deduped", () => {
    writeFileSync(join(dir, "a.ts"), "before");
    handleReadResult(readResult("c1", "a.ts", "before"), dir);
    // Force a different mtime by writing with different content length.
    writeFileSync(join(dir, "a.ts"), "after-and-longer");
    const result = handleReadResult(
      readResult("c2", "a.ts", "after-and-longer"),
      dir
    );
    expect(result).toBeUndefined();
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
    expect(handleReadResult(event, dir)).toBeUndefined();
  });

  test("error results are never deduped", () => {
    writeFileSync(join(dir, "a.ts"), "content");
    const event = {
      toolCallId: "c1",
      input: { path: "a.ts" },
      content: [{ type: "text", text: "File not found" }],
      isError: true,
    };
    expect(handleReadResult(event, dir)).toBeUndefined();
  });

  test("missing files are never deduped", () => {
    const event = {
      toolCallId: "c1",
      input: { path: "does-not-exist.ts" },
      content: [{ type: "text", text: "" }],
      isError: false,
    };
    expect(handleReadResult(event, dir)).toBeUndefined();
  });

  test("the same tool result processed twice never stubs the first read", () => {
    // Double-instantiated extensions deliver the same event to two handlers
    // sharing module state; the second pass must recognize the toolCallId.
    writeFileSync(join(dir, "a.ts"), "x".repeat(300));
    const event = readResult("c1", "a.ts", "x".repeat(300));
    expect(handleReadResult(event, dir)).toBeUndefined();
    expect(handleReadResult(event, dir)).toBeUndefined();
  });

  test("stub references the earlier result rather than restating content", () => {
    expect(makeStub("src/foo.ts")).toContain("refer to that tool result");
  });
});
