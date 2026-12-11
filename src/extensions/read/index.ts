import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Paths } from "../../shared/Paths";
import { Renderer } from "../../shared/Renderer";
import { Tools } from "../../shared/Tools";
import {
  recordRead,
  registerDedupLifecycle,
  reportOnce,
  tryDedup,
} from "./dedup";
import { buildReadRange, readFile } from "./read";
import { renderTitlePath, type ReadTitleOutcome } from "./render";
import { type ReadInput, readSchema } from "./schema";

const PREVIEW_LINES = 10;

type ReadRenderState = {
  outcome?: ReadTitleOutcome;
};

export default function (pi: ExtensionAPI): void {
  Tools.register(pi, {
    name: "read",
    label: "read",
    description:
      "Read a local UTF-8 text file. " +
      "Output is plain content, prefixed `LINE:CONTENT` (no space after the colon) on line 1 and every 10th line. " +
      "Capped at 32KB per call; lines longer than 2000 chars are truncated.",
    parameters: readSchema,
    renderShell: "self",
    executionMode: "parallel",
    async execute(_id, params, signal, _onUpdate, ctx) {
      const { path, start, end } = params as ReadInput;

      if (signal?.aborted) {
        throw new Error("Read aborted before execution.");
      }

      const range = buildReadRange(start, end);
      const absolutePath = Paths.resolve(path, ctx.cwd);

      // Dedup is an optimization, not a feature — fail-open absolutely:
      // any error in this block must degrade to a plain file read, never
      // break the read path itself.
      try {
        const stub = tryDedup(absolutePath, range.start, range.end);
        if (stub !== undefined) {
          return {
            content: [{ type: "text", text: stub }],
            details: undefined,
          };
        }
      } catch (err) {
        // Fall through to the normal read — but a permanently broken dedup
        // must not be invisible; each distinct error is logged once.
        reportOnce("tryDedup", err);
      }

      const outcome = await readFile(absolutePath, range);

      try {
        recordRead(absolutePath, range.start, range.end, outcome.body.length);
      } catch (err) {
        reportOnce("recordRead", err);
      }

      const content: Array<{ type: "text"; text: string }> = [
        { type: "text", text: outcome.body },
      ];

      if (outcome.truncatedByEnd && outcome.nextStart !== undefined) {
        content.push({
          type: "text",
          text: `[read tool: showing lines ${outcome.visibleStart}-${outcome.visibleEnd} of ${outcome.totalLines}; call read again with start=${outcome.nextStart} to continue.]`,
        });
      }

      return {
        content,
        details: {
          absolutePath,
          totalLines: outcome.totalLines,
          visibleStart: outcome.visibleStart,
          visibleEnd: outcome.visibleEnd,
          truncatedByByteCap: outcome.truncatedByByteCap,
          truncatedByEnd: outcome.truncatedByEnd,
          hadBom: outcome.hadBom,
          ...(outcome.nextStart === undefined
            ? {}
            : { nextStart: outcome.nextStart }),
        },
      };
    },
    renderCall(args, theme, context) {
      const input = (args ?? {}) as Partial<ReadInput>;
      const state = context.state as ReadRenderState;
      const title = renderTitlePath(
        {
          path: input.path,
          cwd: context.cwd,
          start: input.start,
          end: input.end,
          outcome: state.outcome,
        },
        theme
      );
      return Renderer.renderToolCallTitle({
        label: "Read",
        title,
        theme,
        context,
        markerGlyph: Renderer.markerGlyphFor(
          Renderer.markerColorFor(
            Boolean(context.isPartial),
            Boolean(context.isError)
          )
        ),
        separator: " ",
        pad: false,
        useSpinner: true,
      });
    },
    renderResult(result, options, theme, context) {
      const state = context.state as ReadRenderState;

      if (!options.isPartial && state.outcome === undefined) {
        const details = result.details as ReadTitleOutcome | undefined;

        if (
          typeof details?.visibleStart === "number" &&
          typeof details.visibleEnd === "number" &&
          typeof details.totalLines === "number"
        ) {
          state.outcome = {
            visibleStart: details.visibleStart,
            visibleEnd: details.visibleEnd,
            totalLines: details.totalLines,
          };
          context.invalidate();
        }
      }

      return Renderer.renderBorderedResult({
        result,
        options,
        theme,
        context,
        previewLines: PREVIEW_LINES,
      });
    },
  });

  registerDedupLifecycle(pi);
}
