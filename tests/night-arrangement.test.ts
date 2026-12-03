import { describe, expect, it } from "vitest";
import { entryInputSchema } from "../src/contracts";
import { mergeJournalSuggestion, type JournalFields } from "../src/domain/journal-draft";
import { AutosaveQueue, type SaveAttempt } from "../src/domain/autosave-queue";

const input = { date: "2026-10-20", kind: "night", requestId: crypto.randomUUID() };
describe("explicit per-night sleeping arrangement", () => {
  it("accepts only typed night values, preserves omission and accepts explicit unanswered", () => {
    for (const sleepingArrangement of ["alone", "shared_room", "shared_bed", null]) {
      expect(entryInputSchema.parse({ ...input, sleepingArrangement })).toHaveProperty("sleepingArrangement", sleepingArrangement);
    }
    expect(entryInputSchema.parse(input)).not.toHaveProperty("sleepingArrangement");
    expect(entryInputSchema.safeParse({ ...input, sleepingArrangement: "inferred" }).success).toBe(false);
    expect(entryInputSchema.safeParse({ ...input, kind: "day", sleepingArrangement: "alone" }).success).toBe(false);
    expect(entryInputSchema.safeParse({ ...input, kind: "day", sleepingArrangement: null }).success).toBe(true);
  });
  it("keeps manually changed sleeping context when merging an unrelated AI suggestion", () => {
    const submitted = { energy: null, quality: null, note: "", factors: [], symptoms: [], placeId: null, sleepingArrangement: "alone" } as JournalFields;
    const current = { ...submitted, sleepingArrangement: "shared_room" } as JournalFields;
    const result = mergeJournalSuggestion(current, submitted, { id: crypto.randomUUID(), date: input.date, kind: "night", type: "energy", label: "Syntetisk", value: 4, status: "draft", clarification: null });
    expect(result.conflict).toBe(false);
    expect(result.draft).toMatchObject({ quality: 4, sleepingArrangement: "shared_room" });
  });
  it("serializes explicit clearing behind a lost response without losing another field's newer edit", async () => {
    type Fields = { sleepingArrangement: "alone" | "shared_room" | null; quality: number | null };
    const attempts: SaveAttempt<Fields>[] = [];
    let reject: (error: Error) => void = () => {};
    const tick = () => new Promise<void>(resolve => queueMicrotask(resolve));
    const queue = new AutosaveQueue<Fields, null>({ value: { sleepingArrangement: null, quality: null }, revision: 0 }, {
      send: async attempt => {
        attempts.push(attempt);
        if (attempts.length === 1) await new Promise<never>((_, fail) => { reject = fail; });
        return { value: attempt.value, revision: attempt.revision + 1, receipt: null };
      },
    });
    await tick(); expect(attempts).toHaveLength(0);
    queue.enqueue({ sleepingArrangement: "shared_room" }); await tick();
    queue.enqueue({ quality: 4 }); reject(Error("Synthetic lost reply")); await tick();
    queue.enqueue({ sleepingArrangement: null }); await tick(); expect(attempts).toHaveLength(1);
    queue.retry(); await tick(); await tick(); await tick();
    expect(attempts[1]).toEqual(attempts[0]);
    expect(attempts[2]).toMatchObject({ revision: 1, value: { sleepingArrangement: null, quality: 4 } });
    await tick(); expect(queue.state.hasWork).toBe(false); queue.dispose();
  });
});
