import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { OptionsWidget } from "./OptionsWidget";

function mouse(x: number, y: number): TuiMouseEvent {
  return {
    type: "click",
    button: "left",
    x,
    y,
    screenX: x,
    screenY: y,
    width: 80,
    height: 4,
    shift: false,
    alt: false,
    ctrl: false,
  };
}

const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
} as Theme;

describe("OptionsWidget", () => {
  test("renders one row per option plus mobile and keyboard guidance", () => {
    const widget = new OptionsWidget(
      ["Review PRs", "Handle #56 first", "Switch topic"],
      () => 0,
      theme,
      () => {},
      () => {}
    );
    const lines = widget.render(80);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain("1. Review PRs");
    expect(lines[1]).toContain("2. Handle #56 first");
    expect(lines[2]).toContain("3. Switch topic");
    expect(
      lines.every(
        (line) => line.includes("[Choose]") || line.includes("tap Choose")
      )
    ).toBe(true);
  });

  test("tapping an option body selects it without sending", () => {
    let selected = -1;
    const sent: number[] = [];
    const widget = new OptionsWidget(
      ["first", "second", "third"],
      () => 0,
      theme,
      (index) => (selected = index),
      (index) => sent.push(index)
    );
    widget.render(80);
    expect(widget.handleMouse(mouse(5, 1))).toEqual({ handled: true });
    expect(selected).toBe(1);
    expect(sent).toEqual([]);
  });

  test("tapping [Choose] submits that option's full text index", () => {
    const sent: number[] = [];
    const widget = new OptionsWidget(
      ["first", "Handle #56 before the other PRs", "third"],
      () => 0,
      theme,
      () => {},
      (index) => sent.push(index)
    );
    widget.render(80);
    // Label width: marker + space + "2. " + option text; button follows.
    const buttonX = "  2. Handle #56 before the other PRs".length + 1;
    expect(widget.handleMouse(mouse(buttonX, 1))).toEqual({ handled: true });
    expect(sent).toEqual([1]);
  });

  test("keeps the button visible and clickable on narrow terminals", () => {
    let sent = -1;
    const widget = new OptionsWidget(
      ["a very long option that must be truncated"],
      () => 0,
      theme,
      () => {},
      (index) => (sent = index)
    );
    const lines = widget.render(24);
    expect(lines[0]).toContain("[Choose]");
    expect(widget.handleMouse(mouse(18, 0))).toEqual({ handled: true });
    expect(sent).toBe(0);
    expect(widget.handleMouse(mouse(0, 2))).toBeUndefined();
    expect(widget.handleMouse({ ...mouse(0, 9), y: 9 })).toBeUndefined();
  });
});
