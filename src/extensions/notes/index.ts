import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { NotesLine } from "../../shared/NotesLine";

// Per-session scratch notes: reminders the user writes for themselves, not
// for the model. Notes never enter session context — they live in a plain
// text file keyed by session, surface in a widget panel, with no
// bridge into the conversation at all — labels and reminders are for the
// human looking at this window, not input for the model.

function notesDir(): string {
  return join(process.env.HOME ?? "~", ".pi", "notes");
}

function notesFile(sessionId: string): string {
  return join(notesDir(), `${sessionId}.md`);
}

async function readNotes(sessionId: string): Promise<string[]> {
  try {
    const file = Bun.file(notesFile(sessionId));
    if (!(await file.exists())) {
      return [];
    }
    const text = await file.text();
    return text.split("\n").filter((line) => line.trim().length > 0);
  } catch {
    return [];
  }
}

async function writeNotes(sessionId: string, notes: string[]): Promise<void> {
  try {
    mkdirSync(notesDir(), { recursive: true });
    await Bun.write(notesFile(sessionId), `${notes.join("\n")}\n`);
  } catch {
    // Notes are a convenience — a failed write must not break the session.
  }
}

function stamp(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export default function notes(pi: ExtensionAPI): void {
  let sessionId = "";
  let notes: string[] = [];
  let panelShown = false;
  let lastCtx: ExtensionContext | undefined;

  function sync(): void {
    NotesLine.setCount(notes.length);
  }

  function renderPanel(ctx: ExtensionContext): void {
    if (!ctx.hasUI) {
      return;
    }
    if (!panelShown || notes.length === 0) {
      ctx.ui.setWidget("notes-panel", undefined);
      return;
    }
    const theme = ctx.ui.theme;
    ctx.ui.setWidget("notes-panel", [
      theme.fg(
        "dim",
        "── notes · for yourself, not the agent · click ✎ in the footer to hide ──"
      ),
      ...notes.map((line) => theme.fg("text", ` ${line}`)),
    ]);
  }

  async function togglePanel(ctx: ExtensionContext): Promise<void> {
    if (notes.length === 0) {
      if (ctx.hasUI) {
        ctx.ui.notify(
          "No notes yet for this session. Add one with /note add <text>",
          "info"
        );
      }
      return;
    }
    panelShown = !panelShown;
    renderPanel(ctx);
  }

  pi.on("session_start", async (_event, ctx) => {
    lastCtx = ctx;
    sessionId = ctx.sessionManager.getSessionId() ?? "scratch";
    notes = await readNotes(sessionId);
    panelShown = notes.length > 0;
    sync();
    // Returning to a session with notes is exactly when they matter: the
    // panel opens on its own so the reminders are impossible to miss.
    if (ctx.hasUI) {
      NotesLine.setOnToggle(() => {
        void togglePanel(ctx);
      });
      renderPanel(ctx);
    }
  });

  // Typing anything means the user is back at work — the panel has either
  // been read or consciously ignored.
  pi.on("input", (_event, ctx) => {
    if (panelShown) {
      panelShown = false;
      renderPanel(ctx);
    }
    return { action: "continue" };
  });

  pi.registerCommand("note", {
    description:
      "Scratch notes for yourself — never part of the conversation: /note [add <text>|clear]",
    handler: async (args: string, ctx: ExtensionContext) => {
      lastCtx = ctx;
      const trimmed = args.trim();

      if (trimmed === "") {
        await togglePanel(ctx);
        return;
      }

      if (trimmed === "clear") {
        notes = [];
        await writeNotes(sessionId, notes);
        panelShown = false;
        sync();
        renderPanel(ctx);
        if (ctx.hasUI) {
          ctx.ui.notify("Notes cleared.", "info");
        }
        return;
      }

      const addMatch = /^add\s+(.+)$/s.exec(trimmed);
      if (addMatch) {
        const text = addMatch[1]!.trim().replace(/\n+/g, " ");
        if (!text) {
          if (ctx.hasUI) {
            ctx.ui.notify("Usage: /note add <text>", "info");
          }
          return;
        }
        notes.push(`- [${stamp()}] ${text}`);
        await writeNotes(sessionId, notes);
        sync();
        renderPanel(ctx);
        return;
      }

      if (ctx.hasUI) {
        ctx.ui.notify(
          "Usage: /note [add <text>|clear] — bare /note toggles the panel",
          "info"
        );
      }
    },
  });
}
