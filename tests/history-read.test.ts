import { describe, expect, it } from "vitest";
import { readHistoryRange } from "../src/domain/history-read";

describe("history range reads", () => {
  it("reads day and night with bounded concurrency and returns date order", async () => {
    let active = 0;
    let maximum = 0;
    const calls: string[] = [];
    const result = await readHistoryRange("2026-10-24", 2, async (date, kind) => {
      active++;
      maximum = Math.max(maximum, active);
      calls.push(`${date}:${kind}`);
      await new Promise(resolve => setTimeout(resolve, kind === "day" ? 8 : 1));
      active--;
      return `${date}:${kind}`;
    });
    expect(result).toEqual([
      "2026-10-24:day", "2026-10-24:night", "2026-10-25:day",
      "2026-10-25:night", "2026-10-26:day", "2026-10-26:night",
    ]);
    expect(calls).toHaveLength(6);
    expect(maximum).toBeGreaterThan(1);
    expect(maximum).toBeLessThanOrEqual(4);
  });

  it("propagates a failed read without returning a partial history", async () => {
    await expect(readHistoryRange("2026-10-24", 1, async (_, kind) => {
      if (kind === "night") throw new Error("synthetic read failure");
      return "ok";
    })).rejects.toThrow("synthetic read failure");
  });

  it("stops scheduling additional days when a history request is aborted", async () => {
    const controller = new AbortController();
    let calls = 0;
    await expect(readHistoryRange("2026-10-24", 30, async () => {
      calls++;
      await Promise.resolve();
      controller.abort();
      return "ok";
    }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toBeLessThanOrEqual(4);
  });

  it("does not read any days if the request was already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    await expect(readHistoryRange("2026-10-24", 1, async () => { calls++; }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toBe(0);
  });
});
