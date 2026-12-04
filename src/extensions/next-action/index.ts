import { appendFileSync } from "node:fs";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { NextActionLine } from "../../shared/NextActionLine";
import { OptionsWidget } from "./OptionsWidget";
import { isChoicePoint } from "./choicepoint";
import { generateOptions } from "./options";

// Next-action quick choices. When the agent's final message reads as a
// decision point — a question, a proposal awaiting confirmation — generate
// 2-4 short reply options with a cheap-model chain and show them as a
// keyboard-accessible bar: ctrl+1..4 submits the reply immediately.
//
// Cost discipline: the choice-point test is mechanical (free); the LLM call
// only happens when it passes, which for typical coding sessions is a
// minority of turns. Options generation caps output at ~120 tokens.
const MAX_OPTIONS = 4;
const DEBUG_LOG = `${process.env.HOME}/.pi/next-action-errors.jsonl`;

export default function nextAction(pi: ExtensionAPI): void {
  // Note: pi may instantiate this extension twice (package entry plus
  // project-local scan in dev setups), so no per-instance mutable state
  // lives here — options, the offered-for fingerprint, and the highlight
  // all live in the NextActionLine bridge, the only shared memory.
  let generating = false;
  let enabled = true;
  let lastCtx: ExtensionContext | undefined;
  // Settled-runs already offered for, keyed by the tail of the transcript:
  // the same final message must not generate twice (e.g. after /reload).

  function clear(ctx: ExtensionContext): void {
    if (NextActionLine.active()) {
      NextActionLine.clear();
      if (ctx.hasUI) {
        ctx.ui.setWidget("next-action", undefined);
      }
    }
  }

  function render(ctx: ExtensionContext): void {
    if (!ctx.hasUI) {
      return;
    }
    if (!NextActionLine.active()) {
      ctx.ui.setWidget("next-action", undefined);
      return;
    }
    // Each option gets its own row and explicit [Use] hit target. This
    // replaces the dense horizontal line, which is difficult to tap on
    // mobile-sized terminals. Keyboard users keep Tab/Shift+Tab + Enter.
    const options = [...NextActionLine.options()];
    ctx.ui.setWidget(
      "next-action",
      (_tui, widgetTheme) =>
        new OptionsWidget(
          options,
          () => NextActionLine.index(),
          widgetTheme,
          (index) => NextActionLine.select(index),
          (index) => NextActionLine.accept(index)
        )
    );
  }

  async function offer(ctx: ExtensionContext): Promise<void> {
    if (!ctx.hasUI || generating || !enabled) {
      return;
    }
    lastCtx = ctx;
    const entries = ctx.sessionManager.getEntries();
    // Find the last assistant text — the message the user is responding to.
    let finalText = "";
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i] as {
        type: string;
        message?: {
          role: string;
          content?: ReadonlyArray<{ type: string; text?: string }>;
        };
      };
      if (entry.type === "message" && entry.message?.role === "assistant") {
        finalText = (entry.message.content ?? [])
          .filter((part) => part.type === "text")
          .map((part) => part.text ?? "")
          .join("\n")
          .trim();
        break;
      }
    }

    if (!finalText || !isChoicePoint(finalText)) {
      return;
    }
    // Fingerprint lives in the bridge too: two instances must not both
    // generate for the same choicepoint.
    if (NextActionLine.offeredFor() === finalText) {
      return;
    }

    generating = true;
    try {
      const generated = await generateOptions(finalText, ctx);
      // A race between the two instances is harmless here: both generate
      // the same options for the same choicepoint, and the second offer()
      // simply rewrites identical bridge state.
      if (generated.length > 0) {
        NextActionLine.offer(generated.slice(0, MAX_OPTIONS), finalText);
        render(ctx);
      }
    } catch {
      // Options are a convenience — never surface generation failures.
    } finally {
      generating = false;
    }
  }

  pi.on("agent_settled", (_event, ctx) => {
    contributeCapabilities(ctx);
    void offer(ctx);
  });

  // Any user input means they're replying their own way — stale options
  // would answer the wrong question.
  pi.on("input", (_event, ctx) => {
    contributeCapabilities(ctx);
    clear(ctx);
    return { action: "continue" };
  });

  pi.on("session_start", (_event, ctx) => {
    contributeCapabilities(ctx);
    clear(ctx);
  });

  // Pi probe-instantiates extensions during loading with an unbound
  // runtime, then instantiates them again for real. Only the live instance
  // ever receives events, so capabilities are contributed from inside event
  // handlers — the probe instance's pi object would throw "runtime not
  // initialized" deep inside terminal input handling and crash the TUI.
  // A captured ctx becomes stale after session replacement or /reload,
  // and pi guards EVERY access — even reading `.hasUI` — with assertActive,
  // which throws. These closures fire from inside terminal input handling,
  // where a throw propagates uncaught and kills the process, so staleness
  // can only be handled one way: treat the throw as the signal that the
  // context is dead and do nothing.
  function liveCtx(): ExtensionContext | undefined {
    try {
      if (lastCtx?.hasUI) {
        return lastCtx;
      }
    } catch {
      lastCtx = undefined;
    }
    return undefined;
  }

  // A stale ctx is a pi invariant, not a bug — silence is correct there.
  // Anything else reaching these catches is unexpected and must not die
  // silently, but reporting must never throw either (this is input-path
  // code), so each distinct error is appended to the debug log exactly
  // once per process.
  const reported = new Set<string>();
  function reportOnce(where: string, err: unknown): void {
    const key = `${where}:${err instanceof Error ? err.message : String(err)}`;
    if (reported.has(key)) {
      return;
    }
    reported.add(key);
    try {
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        where,
        error: err instanceof Error ? err.message : String(err),
      });
      appendFileSync(DEBUG_LOG, line + "\n");
    } catch {
      // Reporting must never break the input path either.
    }
  }

  // Match pi's exact stale-ctx signature prefix (runner.js invalidate()):
  // a substring match on "stale" would also swallow unrelated errors that
  // merely contain the word.
  function isStaleError(err: unknown): boolean {
    return (
      err instanceof Error &&
      err.message.startsWith("This extension ctx is stale")
    );
  }

  function contributeCapabilities(ctx: ExtensionContext): void {
    lastCtx = ctx;
    NextActionLine.setRenderTrigger(() => {
      const ctx = liveCtx();
      if (ctx) {
        try {
          render(ctx);
        } catch (err) {
          if (!isStaleError(err)) {
            reportOnce("render", err);
          }
        }
      }
    });
    // pi's extension-facing sendUserMessage returns void (loader.js does not
    // forward the runtime promise), so there is nothing to await here.
    // The try/catch is not paranoia: a throw inside terminal input handling
    // propagates uncaught and kills the process.
    NextActionLine.setOnSend((text) => {
      let sendFailed = false;
      try {
        void pi.sendUserMessage(text);
      } catch (err) {
        sendFailed = true;
        // sendUserMessage failing is not a staleness invariant — it means
        // the message did not go out. Always worth one report.
        reportOnce("sendUserMessage", err);
      }
      if (!sendFailed) {
        return;
      }
      const ctx = liveCtx();
      if (ctx) {
        try {
          ctx.ui.setEditorText(text);
        } catch (err) {
          if (!isStaleError(err)) {
            reportOnce("setEditorText", err);
          }
        }
      }
    });
    NextActionLine.setOnClearUi(() => {
      const ctx = liveCtx();
      if (ctx) {
        try {
          ctx.ui.setWidget("next-action", undefined);
        } catch (err) {
          if (!isStaleError(err)) {
            reportOnce("clearWidget", err);
          }
        }
      }
    });
  }

  for (let i = 0; i < MAX_OPTIONS; i++) {
    const index = i;
    pi.registerShortcut(`ctrl+${index + 1}` as never, {
      description: `Submit next-action option ${index + 1}`,
      handler: async (ctx) => {
        const chosen = NextActionLine.options()[index];
        if (!chosen) {
          return;
        }
        clear(ctx);
        await pi.sendUserMessage(chosen);
      },
    });
  }

  pi.registerCommand("next-action", {
    description:
      "Show or toggle next-action quick choices: /next-action [on|off]",
    handler: async (args, ctx) => {
      const toggle = args.trim().split(/\s+/)[0] ?? "";
      if (toggle === "on") {
        enabled = true;
      } else if (toggle === "off") {
        enabled = false;
        clear(ctx);
      }
      const message = `next-action: ${enabled ? "on" : "off"} — options appear when the agent ends with a question or proposal; ctrl+1..4 answers`;
      if (ctx.hasUI) {
        ctx.ui.notify(message, "info");
      } else {
        console.log(message);
      }
    },
  });
}
