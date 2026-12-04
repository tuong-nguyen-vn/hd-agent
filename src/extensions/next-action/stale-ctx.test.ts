import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { NextActionLine } from "../../shared/NextActionLine";
import nextAction from "./index";

const DEBUG_LOG = `${process.env.HOME}/.pi/next-action-errors.jsonl`;

function readLog(): { where: string; error: string }[] {
  try {
    return readFileSync(DEBUG_LOG, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

type Handler = (event: unknown, ctx: ExtensionContext) => unknown;

function fakePi() {
  const handlers = new Map<string, Handler[]>();
  return {
    handlers,
    pi: {
      on(event: string, handler: Handler) {
        const list = handlers.get(event) ?? [];
        list.push(handler);
        handlers.set(event, list);
        return () => {};
      },
      registerShortcut() {},
      registerCommand() {},
      sendUserMessage() {
        throw new Error("sendUserMessage unavailable in test");
      },
      events: { on() {}, emit() {} },
    },
  };
}

function freshCtx(): ExtensionContext {
  return {
    hasUI: true,
    sessionManager: { getEntries: () => [] },
    ui: {
      setWidget() {},
      setEditorText() {},
      notify() {},
    },
  } as unknown as ExtensionContext;
}

function staleCtx(): ExtensionContext {
  // Mirrors pi's assertActive behavior: EVERY access throws once the
  // extension runtime has been replaced.
  const bomb = (): never => {
    throw new Error("This extension ctx is stale after session replacement");
  };
  return new Proxy(
    {},
    {
      get: bomb,
    }
  ) as ExtensionContext;
}

afterEach(() => {
  NextActionLine.resetForTests();
  rmSync(DEBUG_LOG, { force: true });
});

describe("stale ctx handling", () => {
  test("accepting an option after the ctx went stale does not throw", () => {
    // Regression test for the production crash: user pressed Enter on a
    // next-action option after /reload, the captured ctx was stale, and
    // merely reading `.hasUI` threw inside terminal input handling, killing
    // the process with an uncaughtException.
    const { handlers, pi } = fakePi();
    nextAction(pi as never);

    const sessionStart = handlers.get("session_start")?.[0];
    expect(sessionStart).toBeDefined();

    // First contribution with a live ctx.
    sessionStart?.({}, freshCtx());
    // The session is then replaced: any new event arrives with a ctx that
    // is already stale (the worst ordering — the fresh binding never lands).
    sessionStart?.({}, staleCtx());

    NextActionLine.offer(["first option", "second option"], "choice?");
    // Trigger the send path exactly as AmpEditor's Enter handling does.
    // sendUserMessage throws in the fake, forcing the ctx fallback —
    // which must treat the stale throw as "context is dead", not crash.
    expect(() => NextActionLine.accept(0)).not.toThrow();
  });

  test("clearing the ui with a stale ctx does not throw", () => {
    const { handlers, pi } = fakePi();
    nextAction(pi as never);
    const sessionStart = handlers.get("session_start")?.[0];
    sessionStart?.({}, freshCtx());
    sessionStart?.({}, staleCtx());

    NextActionLine.offer(["first option"], "choice?");
    expect(() => NextActionLine.clear()).not.toThrow();
  });

  test("sendUserMessage failure is reported exactly once per distinct error", () => {
    const { handlers, pi } = fakePi();
    nextAction(pi as never);
    const sessionStart = handlers.get("session_start")?.[0];
    sessionStart?.({}, freshCtx());

    NextActionLine.offer(["first option"], "choice?");
    // Two accepts — the same failure must produce exactly one log line.
    NextActionLine.accept(0);
    NextActionLine.offer(["first option"], "choice?");
    NextActionLine.accept(0);

    const entries = readLog().filter((e) => e.where === "sendUserMessage");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.error).toContain("unavailable in test");
  });

  test("an error merely containing the word stale is still reported", () => {
    // Regression for the verifier's finding: classification must match pi's
    // exact stale-ctx signature, not any message containing the word —
    // otherwise a real defect mentioning "stale" would be silently dropped.
    const { handlers, pi } = fakePi();
    nextAction(pi as never);
    const sessionStart = handlers.get("session_start")?.[0];
    const live = freshCtx();
    (live.ui as { setEditorText: (t: string) => void }).setEditorText = () => {
      throw new Error("editor shows stale data");
    };
    sessionStart?.({}, live);

    NextActionLine.offer(["first option"], "choice?");
    expect(() => NextActionLine.accept(0)).not.toThrow();
    const entries = readLog().filter((e) => e.where === "setEditorText");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.error).toContain("stale data");
  });

  test("staleness invariants are never reported", () => {
    // Stale ctx is a pi platform invariant, not a bug — logging it would
    // be noise. Only unexpected exceptions belong in the debug log.
    const { handlers, pi } = fakePi();
    nextAction(pi as never);
    const sessionStart = handlers.get("session_start")?.[0];
    sessionStart?.({}, staleCtx());

    NextActionLine.offer(["first option"], "choice?");
    expect(() => NextActionLine.accept(0)).not.toThrow();
    const entries = readLog().filter((e) => e.error.includes("stale"));
    expect(entries).toHaveLength(0);
  });

  test("a fresh ctx recovers after staleness", () => {
    const { handlers, pi } = fakePi();
    nextAction(pi as never);
    const sessionStart = handlers.get("session_start")?.[0];
    sessionStart?.({}, staleCtx());
    // A later event delivers a fresh ctx (the normal recovery path).
    const live = freshCtx();
    let editorText: string | undefined;
    (live.ui as { setEditorText: (t: string) => void }).setEditorText = (t) => {
      editorText = t;
    };
    sessionStart?.({}, live);

    NextActionLine.offer(["first option"], "choice?");
    expect(() => NextActionLine.accept(0)).not.toThrow();
    // The fallback used the fresh ctx and put the text into the editor.
    expect(editorText).toBe("first option");
  });
});
