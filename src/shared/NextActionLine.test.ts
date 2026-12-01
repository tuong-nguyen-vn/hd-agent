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

  test("set resets the highlight to the first option", () => {
    NextActionLine.offer(["a", "b", "c"], "q");
    NextActionLine.cycle(1);
    NextActionLine.offer(["a", "b"], "q");
    expect(NextActionLine.index()).toBe(0);
  });

  test("accept dispatches the highlighted index", () => {
    let accepted = -1;
    NextActionLine.setOnAccept((i) => {
      accepted = i;
    });
    NextActionLine.offer(["a", "b", "c"], "q");
    NextActionLine.cycle(1);
    NextActionLine.accept();
    expect(accepted).toBe(1);
  });

  test("accept is a no-op when inactive", () => {
    let calls = 0;
    NextActionLine.setOnAccept(() => {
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
  });

  test("repaint trigger fires on cycle and set", () => {
    let repaints = 0;
    NextActionLine.setRenderTrigger(() => {
      repaints++;
    });
    NextActionLine.offer(["a", "b"], "q");
    NextActionLine.cycle(1);
    expect(repaints).toBe(2);
  });
});
