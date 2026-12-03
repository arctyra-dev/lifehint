import { afterEach, expect, it, vi } from "vitest";
import { api } from "../src/lib/api-client";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it("times out a stalled read once with an actionable message", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn((_url, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason))));
  vi.stubGlobal("fetch", fetcher);
  const result = api("history").catch(error => error);
  await vi.advanceTimersByTimeAsync(30000);
  expect(await result).toMatchObject({ code: "READ_TIMEOUT", message: "Det tok for lang tid å hente opplysningene. Prøv igjen." });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("does not add a read deadline or retry to a save", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { saved: true } }) });
  vi.stubGlobal("fetch", fetcher);
  expect(await api("day", { method: "PUT", body: "{}" })).toEqual({ saved: true });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][1].signal).toBeUndefined();
});
