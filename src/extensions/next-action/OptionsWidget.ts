import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Component, TuiMouseEvent } from "@earendil-works/pi-tui";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export class OptionsWidget implements Component {
  private rowRanges: Array<{ readonly start: number; readonly end: number }> =
    [];
  private cachedWidth = -1;
  private cachedHighlight = -1;
  private cachedLines: readonly string[] = [];

  public constructor(
    private readonly options: readonly string[],
    private readonly highlight: () => number,
    private readonly theme: Theme,
    private readonly onSelect: (index: number) => void,
    private readonly onAccept: (index: number) => void
  ) {}

  public invalidate(): void {
    this.cachedWidth = -1;
  }

  public render(width: number): readonly string[] {
    const highlight = this.highlight();
    if (width === this.cachedWidth && highlight === this.cachedHighlight) {
      return this.cachedLines;
    }
    this.cachedWidth = width;
    this.cachedHighlight = highlight;
    this.rowRanges = [];

    const lines = this.options.map((option, index) => {
      const selected = index === highlight;
      const marker = selected ? "›" : " ";
      const label = `${marker} ${index + 1}. ${option}`;
      const button = "  [Choose]";
      const buttonWidth = visibleWidth(button);
      const labelWidth = Math.max(1, width - buttonWidth);
      const visibleLabel = truncateToWidth(label, labelWidth, "…");
      const buttonStart = visibleWidth(visibleLabel);
      this.rowRanges.push({
        start: buttonStart,
        end: buttonStart + visibleWidth(button) - 1,
      });
      return (
        (selected
          ? this.theme.bold(this.theme.fg("accent", visibleLabel))
          : this.theme.fg("text", visibleLabel)) +
        this.theme.fg("accent", button)
      );
    });
    lines.push(
      this.theme.fg("dim", "  (tap Choose · Tab/Shift+Tab then Enter)")
    );
    this.cachedLines = lines;
    return this.cachedLines;
  }

  public handleMouse(event: TuiMouseEvent) {
    if (
      event.type !== "click" ||
      event.button !== "left" ||
      event.y < 0 ||
      event.y >= this.options.length
    ) {
      return undefined;
    }
    const range = this.rowRanges[event.y];
    if (range && event.x >= range.start && event.x <= range.end) {
      this.onAccept(event.y);
    } else {
      this.onSelect(event.y);
    }
    return { handled: true };
  }
}
