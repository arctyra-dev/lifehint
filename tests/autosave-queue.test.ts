import { describe, expect, it } from "vitest";
import { AutosaveQueue, type SaveAttempt } from "../src/domain/autosave-queue";

type Draft = { note: string; rating: number | null; factors: string[] };
const initial: Draft = { note: "", rating: null, factors: [] };
const tick = () => new Promise<void>(resolve => queueMicrotask(resolve));
function fixture(paused = false) {
  const attempts: SaveAttempt<Draft>[] = [];
  const replies: { resolve: (value: { value: Draft; revision: number; receipt: string }) => void; reject: (error: Error) => void }[] = [];
  const saved: string[] = [];
  const queue = new AutosaveQueue<Draft, string>({ value: initial, revision: 0 }, {
    paused,
    send: attempt => { attempts.push(attempt); return new Promise((resolve, reject) => replies.push({ resolve, reject })); },
    onSaved: result => saved.push(result.receipt),
  });
  const reply = (index: number) => replies[index].resolve({ value: attempts[index].value, revision: attempts[index].revision + 1, receipt: `receipt-${index}` });
  return { queue, attempts, replies, reply, saved };
}

describe("serialized, memory-only journal autosave", () => {
  it("serializes overlapping field intents against the last confirmed revision", async () => {
    const { queue, attempts, reply } = fixture();
    queue.enqueue({ rating: 3 }); await tick();
    queue.enqueue({ factors: ["synthetic-factor"] }); queue.enqueue({ note: "Synthetic blurred note" });
    expect(attempts).toHaveLength(1);
    expect(attempts[0].value).toEqual({ ...initial, rating: 3 });
    reply(0); await tick(); await tick();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toMatchObject({ revision: 1, value: { rating: 3, factors: ["synthetic-factor"], note: "Synthetic blurred note" } });
    reply(1); await tick(); expect(queue.state).toMatchObject({ busy: false, failed: false, hasWork: false });
  });

  it("retries an uncertain request with its exact identity before sending later changes", async () => {
    const { queue, attempts, replies, reply } = fixture();
    queue.enqueue({ rating: 2 }); await tick();
    queue.enqueue({ rating: 4 }); replies[0].reject(new Error("Synthetic lost response")); await tick();
    expect(queue.state).toMatchObject({ busy: false, failed: true, hasWork: true });
    queue.enqueue({ note: "Synthetic next note" }); await tick(); expect(attempts).toHaveLength(1);
    queue.retry(); await tick();
    expect(attempts[1]).toEqual(attempts[0]); reply(1); await tick(); await tick();
    expect(attempts[2]).toMatchObject({ revision: 1, value: { rating: 4, note: "Synthetic next note", factors: [] } });
    reply(2); await tick(); expect(queue.state.hasWork).toBe(false);
  });

  it("does not create an entry until an explicit intent and waits for ambiguous context", async () => {
    const { queue, attempts, reply } = fixture(true); await tick(); expect(attempts).toEqual([]);
    queue.enqueue({ factors: ["synthetic-factor"] }); await tick(); expect(attempts).toEqual([]);
    queue.setPaused(false); await tick(); expect(attempts).toHaveLength(1);
    reply(0); await tick(); expect(queue.state.hasWork).toBe(false);
  });

  it("separates night/day queues and drops queued work only after explicit disposal", async () => {
    const night = fixture(); const day = fixture();
    night.queue.enqueue({ rating: 5 }); day.queue.enqueue({ note: "Synthetic day" }); await tick();
    night.queue.enqueue({ note: "Synthetic discarded after navigation confirmation" }); night.queue.dispose();
    night.reply(0); day.reply(0); await tick(); await tick();
    expect(night.attempts).toHaveLength(1); expect(night.saved).toEqual([]);
    expect(day.saved).toEqual(["receipt-0"]);
  });

  it("resets a failed queue only after the caller explicitly adopts a reviewed version", async () => {
    const { queue, attempts, replies, reply } = fixture();
    queue.enqueue({ note: "Synthetic local conflict" }); await tick(); replies[0].reject(new Error("Synthetic revision conflict")); await tick();
    queue.reset({ value: { ...initial, note: "Synthetic reviewed version" }, revision: 7 });
    queue.enqueue({ rating: 1 }); await tick();
    expect(attempts[1]).toMatchObject({ revision: 7, value: { note: "Synthetic reviewed version", rating: 1 } });
    reply(1); await tick(); expect(queue.state.failed).toBe(false);
  });

  it("delivers an in-flight receipt when a retained page becomes active again", async () => {
    const { queue, attempts, reply, saved } = fixture();
    queue.enqueue({ rating: 3 }); await tick(); queue.dispose();
    reply(0); await tick(); expect(saved).toEqual([]);
    queue.activate(); expect(saved).toEqual(["receipt-0"]);
    expect(queue.state).toMatchObject({ busy: false, hasWork: false });
    queue.enqueue({ note: "Synthetic edit after returning" }); await tick();
    expect(attempts[1]).toMatchObject({ revision: 1, value: { rating: 3, note: "Synthetic edit after returning" } });
    reply(1); await tick();
  });
});
