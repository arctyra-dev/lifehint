import { describe, expect, it } from "vitest";
import { calendarDate, isValidLocalDate, localDate, shiftDate } from "../src/hooks/use-resource";

describe("UI dates preserve the user's selected calendar day", () => {
  it("uses the profile zone rather than the browser or UTC date", () => {
    const instant = new Date("2026-10-23T22:30:00Z");
    expect(localDate("Europe/Oslo", instant)).toBe("2026-10-24");
    expect(localDate("America/New_York", instant)).toBe("2026-10-23");
  });
  it("moves across DST without skipping or repeating a day", () => {
    expect(shiftDate("2026-03-29", -1)).toBe("2026-03-28");
    expect(shiftDate("2026-10-25", 1)).toBe("2026-10-26");
    expect(shiftDate("2026-01-01", -1)).toBe("2025-12-31");
  });
  it("rejects rollover dates from URL query parameters", () => {
    expect(isValidLocalDate("2026-02-30")).toBe(false);
    expect(isValidLocalDate("2026-99-01")).toBe(false);
    expect(isValidLocalDate("2026-2-01")).toBe(false);
    expect(isValidLocalDate("2024-02-29")).toBe(true);
  });
  it("serializes calendar selections without timezone conversion", () => {
    expect(calendarDate(new Date(2026, 9, 23, 12))).toBe("2026-10-23");
  });
});
