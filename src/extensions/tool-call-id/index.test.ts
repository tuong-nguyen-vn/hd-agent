import { describe, expect, test } from "bun:test";

// Reproduce the extension's pure logic inline for direct unit testing
// (the module default-export wires into pi, so we test through a minimal
// harness that invokes the same event handler shape).
const MAX_CALL_ID_LENGTH = 64;

async function loadHandler(): Promise<
  (messages: Array<Record<string, unknown>>) => Promise<void>
> {
  const mod = await import("./index");
  let handler:
    | ((event: { messages: Array<Record<string, unknown>> }) => Promise<void>)
    | undefined;
  const pi = {
    on(event: string, fn: never) {
      if (event === "context") {
        handler = fn;
      }
    },
  };
  mod.default(pi as never);
  if (!handler) {
    throw new Error("context handler not registered");
  }
  return async (messages) => handler?.({ messages });
}

const LONG_ID =
  "call-84d800f9-4430-432c-a7bd-0a00bd968591#2e9c40a59b4549cd886b191b7d4049fd";

describe("tool-call-id shortening", () => {
  test("rewrites long ids in assistant toolCall blocks and matching toolResults", async () => {
    const apply = await loadHandler();
    expect(LONG_ID.length).toBe(74);
    const messages: Array<Record<string, unknown>> = [
      {
        role: "assistant",
        content: [
          { type: "toolCall", id: LONG_ID, name: "read", arguments: {} },
        ],
      },
      { role: "toolResult", toolCallId: LONG_ID, content: [] },
    ];
    await apply(messages);
    const assistant = messages[0] as { content: Array<{ id: string }> };
    const result = messages[1] as { toolCallId: string };
    const rewritten = assistant.content[0]!.id;
    expect(rewritten.length).toBeLessThanOrEqual(MAX_CALL_ID_LENGTH);
    expect(rewritten).toStartWith("call_");
    expect(result.toolCallId).toBe(rewritten);
    expect(rewritten).not.toBe(LONG_ID);
  });

  test("is deterministic — same original id always maps to the same rewrite", async () => {
    const apply = await loadHandler();
    const make = () =>
      [
        {
          role: "assistant",
          content: [
            { type: "toolCall", id: LONG_ID, name: "read", arguments: {} },
          ],
        },
      ] as Array<Record<string, unknown>>;
    const a = make();
    const b = make();
    await apply(a);
    await apply(b);
    expect((a[0] as { content: Array<{ id: string }> }).content[0]!.id).toBe(
      (b[0] as { content: Array<{ id: string }> }).content[0]!.id
    );
  });

  test("distinct long ids map to distinct rewrites", async () => {
    const apply = await loadHandler();
    const other = LONG_ID.replace("84d800f9", "00000000");
    const messages: Array<Record<string, unknown>> = [
      {
        role: "assistant",
        content: [
          { type: "toolCall", id: LONG_ID, name: "read", arguments: {} },
          { type: "toolCall", id: other, name: "bash", arguments: {} },
        ],
      },
    ];
    await apply(messages);
    const content = (messages[0] as { content: Array<{ id: string }> }).content;
    expect(content[0]!.id).not.toBe(content[1]!.id);
  });

  test("leaves short ids untouched", async () => {
    const apply = await loadHandler();
    const shortId = "call_abc123";
    const messages: Array<Record<string, unknown>> = [
      {
        role: "assistant",
        content: [
          { type: "toolCall", id: shortId, name: "read", arguments: {} },
        ],
      },
      { role: "toolResult", toolCallId: shortId, content: [] },
    ];
    await apply(messages);
    expect(
      (messages[0] as { content: Array<{ id: string }> }).content[0]!.id
    ).toBe(shortId);
    expect((messages[1] as { toolCallId: string }).toolCallId).toBe(shortId);
  });

  test("ignores non-toolCall content and messages without content arrays", async () => {
    const apply = await loadHandler();
    const messages: Array<Record<string, unknown>> = [
      { role: "user", content: [{ type: "text", text: "hi" }] },
      { role: "assistant", content: [{ type: "thinking", thinking: "x" }] },
      { role: "user" },
    ];
    await apply(messages);
    expect((messages[0] as { content: unknown[] }).content[0]).toEqual({
      type: "text",
      text: "hi",
    });
  });
});
