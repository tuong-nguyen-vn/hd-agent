import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// The Responses API rejects call_id values over 64 characters with a hard
// 400 (`string_above_max_length`). swe-2.1 behind hdwebsoft-proxy emits ids
// shaped `call-<uuid>#<32 hex>` (74 chars), and pi replays transcript ids
// verbatim — so any turn whose input happens to include one of those tool
// calls hard-fails, then "recovers" on later turns only because retry
// recovery or indexing shifts which items land in the payload.
//
// The rewrite is deterministic (sha1 of the original id), applied to the
// outgoing copy in the context event only — session storage keeps the
// original ids untouched. Deterministic hashing doubles as cache hygiene:
// the same original id always maps to the same rewritten id, so the prompt
// prefix stays byte-stable across requests.
const MAX_CALL_ID_LENGTH = 64;
const REWRITTEN_PREFIX = "call_";
const HASH_HEX_LENGTH = 24;

function shortHash(value: string): string {
  return new Bun.CryptoHasher("sha1")
    .update(value)
    .digest("hex")
    .slice(0, HASH_HEX_LENGTH);
}

function rewriteId(id: string): string {
  return `${REWRITTEN_PREFIX}${shortHash(id)}`;
}

type ToolCallBlock = {
  type: string;
  id?: string;
};

type MessageLike = {
  role?: string;
  toolCallId?: string;
  content?: unknown;
};

function shortenLongToolCallIds(messages: MessageLike[]): boolean {
  // Single pass, no mapping table: the hash is a pure function of the
  // original id, so assistant toolCall blocks and their toolResult twins
  // converge on the same rewritten id independently.
  let touched = false;
  for (const message of messages) {
    if (
      message.role === "toolResult" &&
      typeof message.toolCallId === "string" &&
      message.toolCallId.length > MAX_CALL_ID_LENGTH
    ) {
      message.toolCallId = rewriteId(message.toolCallId);
      touched = true;
    }
    if (!Array.isArray(message.content)) {
      continue;
    }
    for (const block of message.content as ToolCallBlock[]) {
      if (
        block?.type === "toolCall" &&
        typeof block.id === "string" &&
        block.id.length > MAX_CALL_ID_LENGTH
      ) {
        block.id = rewriteId(block.id);
        touched = true;
      }
    }
  }
  return touched;
}

export default function (pi: ExtensionAPI): void {
  pi.on("context", async (event) => {
    shortenLongToolCallIds(event.messages as MessageLike[]);
  });
}
