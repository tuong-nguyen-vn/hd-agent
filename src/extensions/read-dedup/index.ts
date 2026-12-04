import { readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ReadDedup } from "../../shared/ReadDedup";

const STATS_PATH = `${process.env.HOME}/.pi/read-dedup-stats.jsonl`;

function statFile(
  path: string,
  cwd: string
): { mtimeMs: number; size: number } | undefined {
  try {
    const stat = statSync(resolve(cwd, path));
    if (!stat.isFile()) {
      return undefined;
    }
    return { mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return undefined;
  }
}

/**
 * Dedup repeated identical reads. Journals measure ~10% of read calls and
 * ~13% of read output bytes as exact repeats (path + offset + limit) of an
 * unchanged file — mostly pathological full-file re-reads after compaction
 * or in loops. The disk read still runs (disk IO is cheap; tokens are not),
 * but the model receives a one-line stub instead of the bytes it already has.
 *
 * Entries are cleared on compaction, tree navigation, and session switches,
 * because the earlier result the stub refers to must still be in context.
 */
export function makeStub(path: string): string {
  return (
    `[unchanged] ${path} has not changed since your earlier identical read ` +
    `in this session — refer to that tool result instead of re-reading.`
  );
}

export function handleReadResult(
  event: {
    toolCallId: string;
    input: Record<string, unknown>;
    content: { type: string; text?: string }[];
    isError: boolean;
  },
  cwd: string
): { content: { type: "text"; text: string }[] } | undefined {
  if (event.isError) {
    return undefined;
  }
  // Only dedup plain text results — image reads must keep their image block.
  if (event.content.length !== 1 || event.content[0]?.type !== "text") {
    return undefined;
  }

  const input = event.input;
  if (typeof input.path !== "string") {
    return undefined;
  }
  const offset = typeof input.offset === "number" ? input.offset : undefined;
  const limit = typeof input.limit === "number" ? input.limit : undefined;

  const stat = statFile(input.path, cwd);
  if (!stat) {
    return undefined;
  }

  const verdict = ReadDedup.classify({
    key: ReadDedup.key(input.path, offset, limit),
    toolCallId: event.toolCallId,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
  });
  if (verdict !== "hit") {
    return undefined;
  }

  const original = event.content[0].text ?? "";
  const stub = makeStub(input.path);
  ReadDedup.recordHit(original.length - stub.length);
  return { content: [{ type: "text", text: stub }] };
}

export default function (pi: ExtensionAPI): void {
  pi.on("tool_result", (event, ctx) => {
    if (event.toolName === "write" || event.toolName === "edit") {
      const path = (event.input as { path?: unknown }).path;
      if (typeof path === "string") {
        ReadDedup.invalidatePath(path);
      }
      return undefined;
    }
    if (event.toolName !== "read") {
      return undefined;
    }
    return handleReadResult(event, ctx.cwd ?? process.cwd());
  });

  // The stub refers to an earlier result; if that result leaves the context,
  // the reference dangles. Compaction, tree navigation, and session switches
  // all relocate the context, so the safest correct move is a full clear.
  pi.on("session_compact", () => ReadDedup.clear());
  pi.on("session_tree", () => ReadDedup.clear());
  pi.on("session_before_switch", () => ReadDedup.clear());

  pi.on("session_shutdown", () => {
    const stats = ReadDedup.stats();
    ReadDedup.clear();
    if (stats.reads === 0) {
      return;
    }
    try {
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        reads: stats.reads,
        hits: stats.hits,
        bytesSaved: stats.bytesSaved,
      });
      let existing = "";
      try {
        existing = readFileSync(STATS_PATH, "utf8");
      } catch {
        // First write.
      }
      writeFileSync(STATS_PATH, existing + line + "\n");
    } catch {
      // Measurement must never break the session.
    }
  });
}
