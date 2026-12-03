import { afterEach, describe, expect, test } from "bun:test";
import { NextActionLine } from "./NextActionLine";

describe("NextActionLine", () => {
  afterEach(() => {
    NextActionLine.resetForTests();
  });

  test("inactive until options are offered", () => {
    expect(NextActionLine.active()).toBe(false);
    NextActionLine.offer(["a", "b", "c"], "q");
    expect(NextActionLine.active()).toBe(true);
    expect(NextActionLine.index()).toBe(0);
  });

  test("cycle wraps forward and backward", () => {
    NextActionLine.offer(["a", "b", "c"], "q");
    NextActionLine.cycle(1);
    expect(NextActionLine.index()).toBe(1);
    NextActionLine.cycle(1);
    expect(NextActionLine.index()).toBe(2);
    NextActionLine.cycle(1);
    expect(NextActionLine.index()).toBe(0);
    NextActionLine.cycle(-1);
    expect(NextActionLine.index()).toBe(2);
  });

  test("offer resets the highlight to the first option", () => {
    NextActionLine.offer(["a", "b", "c"], "q");
    NextActionLine.cycle(1);
    NextActionLine.offer(["x", "y"], "q2");
    expect(NextActionLine.index()).toBe(0);
  });

  test("accept sends the highlighted option and clears state", () => {
    const sent: string[] = [];
    let cleared = 0;
    NextActionLine.setOnSend((text) => {
      sent.push(text);
    });
    NextActionLine.setOnClearUi(() => {
      cleared++;
    });
    NextActionLine.offer(["a", "b", "c"], "q");
    NextActionLine.cycle(1);
    NextActionLine.accept();
    expect(sent).toEqual(["b"]);
    expect(cleared).toBe(1);
    expect(NextActionLine.active()).toBe(false);
  });

  test("accept by explicit index sends the full selected option", () => {
    const sent: string[] = [];
    NextActionLine.setOnSend((text) => sent.push(text));
    NextActionLine.offer(
      ["Review #57 and #58", "Handle #56 first", "Switch topics"],
      "question"
    );

    NextActionLine.accept(1);

    expect(sent).toEqual(["Handle #56 first"]);
    expect(NextActionLine.active()).toBe(false);
  });

  test("select updates the keyboard highlight without sending", () => {
    const sent: string[] = [];
    NextActionLine.setOnSend((text) => sent.push(text));
    NextActionLine.offer(["a", "b", "c"], "q");

    NextActionLine.select(2);

    expect(NextActionLine.index()).toBe(2);
    expect(sent).toEqual([]);
  });

  test("select ignores out-of-range indexes", () => {
    NextActionLine.offer(["a", "b"], "q");
    NextActionLine.select(9);
    expect(NextActionLine.index()).toBe(0);
  });

  test("accept is a no-op when inactive", () => {
    let calls = 0;
    NextActionLine.setOnSend(() => {
      calls++;
    });
    NextActionLine.accept();
    expect(calls).toBe(0);
  });

  test("clear deactivates and resets", () => {
    NextActionLine.offer(["a", "b", "c"], "q");
    NextActionLine.cycle(1);
    NextActionLine.clear();
    expect(NextActionLine.active()).toBe(false);
    expect(NextActionLine.index()).toBe(0);
    expect(NextActionLine.offeredFor()).toBe("");
  });

  test("repaint trigger fires on cycle and offer", () => {
    let repaints = 0;
    NextActionLine.setRenderTrigger(() => {
      repaints++;
    });
    NextActionLine.offer(["a", "b"], "q");
    NextActionLine.cycle(1);
    expect(repaints).toBe(2);
  });
});
