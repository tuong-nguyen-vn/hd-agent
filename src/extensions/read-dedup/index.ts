import { appendFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ReadDedup } from "../../shared/ReadDedup";

const STATS_PATH = `${process.env.HOME}/.pi/read-dedup-stats.jsonl`;

// Below this size the stub (~230 chars) saves too little to be worth the
// reference indirection — and for the smallest files it would actually cost
// more than the content it replaces. The gate is deliberately coarse: exact
// savings do not matter, only that a hit is never a net loss.
export const MIN_STUBBABLE_BYTES = 1024;

function statFile(
  path: string,
  cwd: string
): { mtimeMs: number; size: number; absolute: string } | undefined {
  try {
    const absolute = resolve(cwd, path);
    const stat = statSync(absolute);
    if (!stat.isFile()) {
      return undefined;
    }
    return { mtimeMs: stat.mtimeMs, size: stat.size, absolute };
  } catch {
    return undefined;
  }
}

export function makeStub(path: string): string {
  // The escape hatch is deliberate: re-reading is the model's memory-refresh
  // mechanism in long sessions, and a stubbed read must never be a dead end.
  // Because the cache key includes the window, any explicit offset bypasses
  // dedup naturally — the stub says so, turning a soft block into an
  // informed choice.
  return (
    `[unchanged] ${path} has not changed since your earlier identical read ` +
    `in this session — refer to that tool result instead of re-reading. ` +
    `If you no longer have that content available, read again with an ` +
    `explicit offset to force a fresh read.`
  );
}

type ReadInput = {
  path?: unknown;
  offset?: unknown;
  limit?: unknown;
};

function parseReadInput(input: Record<string, unknown>):
  | {
      path: string;
      offset: number | undefined;
      limit: number | undefined;
    }
  | undefined {
  if (typeof input.path !== "string") {
    return undefined;
  }
  return {
    path: input.path,
    offset: typeof input.offset === "number" ? input.offset : undefined,
    limit: typeof input.limit === "number" ? input.limit : undefined,
  };
}

export function processReadResult(
  event: {
    toolCallId: string;
    input: Record<string, unknown>;
    content: { type: string; text?: string }[];
    isError: boolean;
  },
  cwd: string
): { content: { type: "text"; text: string }[] } | undefined {
  const input = parseReadInput(event.input);
  if (!input) {
    return undefined;
  }
  if (event.isError) {
    return undefined;
  }
  // Only dedup plain text results — image reads must keep their image block.
  if (event.content.length !== 1 || event.content[0]?.type !== "text") {
    return undefined;
  }

  const stat = statFile(input.path, cwd);
  if (!stat) {
    return undefined;
  }

  const verdict = ReadDedup.classify({
    key: ReadDedup.key(stat.absolute, input.offset, input.limit),
    toolCallId: event.toolCallId,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
  });
  if (verdict !== "hit") {
    return undefined;
  }

  // Fail toward the full read, never toward the stub: the stub is only worth
  // serving when it replaces meaningfully more bytes than it costs.
  const original = event.content[0].text ?? "";
  if (original.length < MIN_STUBBABLE_BYTES) {
    return undefined;
  }
  const stub = makeStub(input.path);
  ReadDedup.recordHit(original.length - stub.length);
  return { content: [{ type: "text", text: stub }] };
}

/**
 * Dedup repeated identical reads. Journals measure ~10% of read calls and
 * ~13% of read output bytes as exact repeats (path + offset + limit) of an
 * unchanged file — mostly pathological full-file re-reads after compaction
 * or in loops. The disk read still runs (disk IO is cheap; tokens decide
 * how fast every later turn runs), but the model receives a one-line stub
 * instead of the bytes it already has.
 *
 * Entries are cleared on compaction, tree navigation, and session switches,
 * because the earlier result the stub refers to must still be in context.
 */
export default function (pi: ExtensionAPI): void {
  pi.on("tool_result", (event, ctx) => {
    if (event.toolName === "write" || event.toolName === "edit") {
      const input = event.input as ReadInput;
      if (typeof input.path === "string") {
        const stat = statFile(input.path, ctx.cwd ?? process.cwd());
        if (stat) {
          ReadDedup.invalidatePath(stat.absolute);
        }
      }
      return undefined;
    }
    if (event.toolName !== "read") {
      return undefined;
    }
    return processReadResult(
      {
        toolCallId: event.toolCallId,
        input: event.input as Record<string, unknown>,
        content: event.content,
        isError: event.isError,
      },
      ctx.cwd ?? process.cwd()
    );
  });

  // The stub refers to an earlier result; if that result leaves the context,
  // the reference dangles. Compaction, tree navigation, and session switches
  // all relocate the context, so the safest correct move is a full clear.
  pi.on("session_compact", () => ReadDedup.clear());
  pi.on("session_tree", () => ReadDedup.clear());
  pi.on("session_before_switch", () => ReadDedup.clear());

  pi.on("session_shutdown", () => {
    const stats = ReadDedup.drainStats();
    ReadDedup.clear();
    if (stats.reads === 0) {
      return;
    }
    try {
      mkdirSync(dirname(STATS_PATH), { recursive: true });
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        reads: stats.reads,
        hits: stats.hits,
        bytesSaved: stats.bytesSaved,
      });
      appendFileSync(STATS_PATH, line + "\n");
    } catch {
      // Measurement must never break the session.
    }
  });
}
