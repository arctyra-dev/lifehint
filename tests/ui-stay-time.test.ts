import { describe, expect, it } from "vitest";
import { getStayTimeOptions, resolveStayTime } from "../src/lib/stay-time";

describe("place-local stay times", () => {
  it("uses New York wall time independently of an Oslo browser time zone", () => {
    const previous = process.env.TZ;
    process.env.TZ = "Europe/Oslo";
    try {
      expect(resolveStayTime("2026-10-20T09:00", "America/New_York")).toBe("2026-10-20T13:00:00.000Z");
      expect(resolveStayTime("2026-10-20T17:30", "America/New_York")).toBe("2026-10-20T21:30:00.000Z");
      expect(resolveStayTime("2026-07-20T09:00", "Asia/Kathmandu")).toBe("2026-07-20T03:15:00.000Z");
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
  it("rejects a nonexistent spring clock time rather than moving it forward", () => {
    expect(getStayTimeOptions("2026-03-08T02:30", "America/New_York")).toEqual([]);
    expect(() => resolveStayTime("2026-03-08T02:30", "America/New_York")).toThrow(/finnes ikke/);
  });
  it("requires an explicit occurrence for the repeated autumn clock time", () => {
    const options = getStayTimeOptions("2026-11-01T01:30", "America/New_York");
    expect(options).toEqual([
      { instant: "2026-11-01T05:30:00.000Z", offset: "UTC−04:00" },
      { instant: "2026-11-01T06:30:00.000Z", offset: "UTC−05:00" },
    ]);
    expect(() => resolveStayTime("2026-11-01T01:30", "America/New_York")).toThrow(/to ganger/);
    expect(resolveStayTime("2026-11-01T01:30", "America/New_York", options[1].instant)).toBe(options[1].instant);
    expect(() => resolveStayTime("2026-11-01T01:30", "America/New_York", "2026-11-01T07:30:00.000Z")).toThrow();
  });
  it("does not normalize invalid dates or unknown time zones", () => {
    expect(() => resolveStayTime("2026-02-30T09:00", "Europe/Oslo")).toThrow();
    expect(() => resolveStayTime("2026-10-20T09:00", "Unknown/Zone")).toThrow();
  });
  it("preserves distinct occurrences when an end wall time precedes its start in the repeated hour", () => {
    const start = resolveStayTime("2026-11-01T01:45", "America/New_York", "2026-11-01T05:45:00.000Z");
    const end = resolveStayTime("2026-11-01T01:30", "America/New_York", "2026-11-01T06:30:00.000Z");
    expect(Date.parse(end) - Date.parse(start)).toBe(45 * 60 * 1000);
  });
});
