import { describe, expect, test } from "bun:test";
import { renderStamp } from "./index";

describe("renderStamp", () => {
  test("always renders the full date and time — same-day included", () => {
    // The user's list can span days silently; a same-day time-only stamp is
    // indistinguishable from a note written weeks ago at the same hour.
    const line = "- [2026-12-03T14:39] fix Truong's comment";
    expect(renderStamp(line)).toBe("- [03/12 14:39] fix Truong's comment");
  });

  test("older notes render identically in format — no special cases", () => {
    const line = "- [2026-11-28T19:21] chờ tester test";
    expect(renderStamp(line)).toBe("- [28/11 19:21] chờ tester test");
  });

  test("legacy HH:MM stamps render unchanged — no date to invent", () => {
    const line = "- [19:21] old format note";
    expect(renderStamp(line)).toBe("- [19:21] old format note");
  });

  test("lines without stamps render unchanged", () => {
    const line = "- just some text";
    expect(renderStamp(line)).toBe("- just some text");
  });
});
