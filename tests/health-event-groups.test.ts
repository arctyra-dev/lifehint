import { describe, expect, it } from "vitest";
import type { HealthEvent } from "../src/contracts";
import { groupHealthEvents } from "../src/domain/health-event-groups";

const event = (id: string, startDate: string): HealthEvent => ({ id, startDate, type: "other", title: `Synthetic ${id}`, notes: "", endDate: null, source: { provider: "demo" } });

describe("event start-date grouping", () => {
  it("keeps the latest event separate and groups the rest by current month or older year", () => {
    const events = [event("old", "2024-12-01"), event("may", "2026-05-01"), event("latest", "2026-12-01"), event("dec", "2026-12-01"), event("past", "2025-12-31")];
    const result = groupHealthEvents(events, "2026-12-05");
    expect(result.latest?.id).toBe("latest");
    expect(result.groups.map(group => [group.key, group.label, group.events.map(item => item.id)])).toEqual([
      ["2026-12", "Desember", ["dec"]], ["2026-05", "Mai", ["may"]], ["2025", "2025", ["past"]], ["2024", "2024", ["old"]],
    ]);
    expect(events.map(item => item.id)).toEqual(["old", "may", "latest", "dec", "past"]);
  });
  it("uses the supplied profile-local year at the year boundary", () => {
    const events = [event("latest", "2027-01-01"), event("dec", "2026-12-31"), event("nov", "2026-11-01")];
    expect(groupHealthEvents(events, "2027-01-01").groups.map(group => [group.key, group.events.length])).toEqual([["2026", 2]]);
    expect(groupHealthEvents([], "2027-01-01")).toEqual({ latest: null, groups: [] });
  });
  it("keeps the latest selection stable when same-date records arrive in a different order", () => {
    const first = event("a", "2026-12-01"), second = event("b", "2026-12-01");
    expect(groupHealthEvents([first, second], "2026-12-05").latest?.id).toBe("b");
    expect(groupHealthEvents([second, first], "2026-12-05").latest?.id).toBe("b");
  });
});
