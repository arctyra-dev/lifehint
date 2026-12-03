import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { owner, other } = vi.hoisted(() => ({ owner: crypto.randomUUID(), other: crypto.randomUUID() }));
vi.mock("../src/server/auth", async importOriginal => ({ ...await importOriginal<object>(), requireSession: async () => ({ user: { id: owner }, profile: { userId: owner, timeZone: "Europe/Oslo", isDemo: true } }) }));
import { getDb } from "../src/server/db";
import { getDay, saveEntry, undoEntry } from "../src/server/repository";
import { handleApi } from "../src/server/api";
import { createCapture, resolveCapture, undoCapture } from "../src/server/captures";
import { entryInputSchema, type SleepingArrangement } from "../src/contracts";

const url = process.env.LIFEHINT_TEST_DATABASE_URL;
if (url) { const target = new URL(url); if (!["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) || target.port !== "55332" || target.pathname !== "/postgres") throw Error("Refusing non-LifeHint test database"); }
beforeAll(async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  for (const userId of [owner, other]) {
    await getDb()`insert into auth.users(id,aud,role,email) values(${userId},'authenticated','authenticated',${userId + '@synthetic.test'})`;
    await getDb()`insert into public.profiles(user_id,is_demo,ai_consent) values(${userId},true,true)`;
  }
});
afterAll(async () => {
  if (!url) return;
  const db = getDb();
  const jobs = await db`select message_id from private.jobs where user_id in (${owner},${other})`;
  for (const job of jobs) if (job.message_id) await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
  await db`delete from auth.users where id in (${owner},${other})`;
  await db.end();
});
const input = (date: string, expectedRevision = 0, sleepingArrangement?: SleepingArrangement | null) => entryInputSchema.parse({ date, kind: "night", note: "Syntetisk natt", expectedRevision, requestId: crypto.randomUUID(), ...(sleepingArrangement !== undefined ? { sleepingArrangement } : {}) });
async function put(body: unknown) { return handleApi(new Request("http://localhost:3018/api/day", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), ["day"]); }

describe.skipIf(!url)("night sleeping arrangement in isolated LifeHint database and API", () => {
  it("roundtrips historical night-to context, preserves legacy omissions, clears explicitly and restores undo snapshots", async () => {
    const first = await saveEntry(owner, input("2026-10-08", 0, "shared_room"), "Europe/Oslo");
    expect(first).toMatchObject({ date: "2026-10-08", kind: "night", sleepingArrangement: "shared_room", rememberedLater: true });
    expect((await getDay(owner, first.date, "night")).entry?.sleepingArrangement).toBe("shared_room");
    expect((await getDay(owner, first.date, "day")).entry).toBeNull();
    const legacy = await saveEntry(owner, input(first.date, 1), "Europe/Oslo");
    expect(legacy.sleepingArrangement).toBe("shared_room");
    const clearInput = input(first.date, 2, null);
    const cleared = await saveEntry(owner, clearInput, "Europe/Oslo");
    expect(cleared.sleepingArrangement).toBeNull();
    expect(await saveEntry(owner, clearInput, "Europe/Oslo")).toEqual(cleared);
    await expect(saveEntry(owner, input(first.date, 2, "alone"), "Europe/Oslo")).rejects.toMatchObject({ status: 409 });
    await expect(undoEntry(other, first.id, 3, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
    await undoEntry(owner, first.id, 3, crypto.randomUUID());
    expect((await getDay(owner, first.date, "night")).entry?.sleepingArrangement).toBe("shared_room");
    const [revision] = await getDb()`select snapshot,prior_snapshot from public.entry_revisions where user_id=${owner} and entry_id=${first.id} and revision=3`;
    expect(revision.snapshot.sleepingArrangement).toBeNull();
    expect(revision.prior_snapshot.sleepingArrangement).toBe("shared_room");
  });
  it("undoes a first answer back to unanswered, and database constraints reject daytime or invalid arrangements", async () => {
    const first = await saveEntry(owner, input("2026-10-07", 0, "alone"), "Europe/Oslo");
    await undoEntry(owner, first.id, 1, crypto.randomUUID());
    expect((await getDay(owner, first.date, "night")).entry?.sleepingArrangement).toBeNull();
    const db = getDb();
    await expect(db`insert into public.daily_entries(user_id,date,kind,sleeping_arrangement) values(${owner},'2026-10-07','day','alone')`).rejects.toMatchObject({ code: "23514" });
    await expect(db`update public.daily_entries set sleeping_arrangement='inferred' where user_id=${owner} and id=${first.id}`).rejects.toMatchObject({ code: "23514" });
    await db.begin(async tx => { await tx`set local role authenticated`; await tx`select set_config('request.jwt.claims',${JSON.stringify({ sub: other, role: "authenticated", aal: "aal2" })},true)`; expect(await tx`select id from public.daily_entries where id=${first.id}`).toHaveLength(0); });
  });
  it("API uses strict typed input, preserves saved context for legacy clients and rejects day claims", async () => {
    const first = input("2026-10-06", 0, "shared_bed");
    const response = await put(first); expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect((await response.json()).data.sleepingArrangement).toBe("shared_bed");
    const legacy = await put(input(first.date, 1)); expect(legacy.status).toBe(200); expect((await legacy.json()).data.sleepingArrangement).toBe("shared_bed");
    expect((await put({ ...input(first.date), kind: "day", sleepingArrangement: "alone" })).status).toBe(400);
    expect((await put({ ...input(first.date, 2), sleepingArrangement: "inferred" })).status).toBe(400);
    const clear = await put(input(first.date, 2, null)); expect(clear.status).toBe(200); expect((await clear.json()).data.sleepingArrangement).toBeNull();
  });
  it("capture acceptance preserves explicit context and capture undo restores the full prior snapshot", async () => {
    const date = "2026-10-05";
    await saveEntry(owner, input(date, 0, "shared_room"), "Europe/Oslo");
    const capture = await createCapture(owner, { text: "Syntetisk natt", date, kind: "night", mode: "draft", expectedRevision: 1, requestId: crypto.randomUUID() });
    const itemId = crypto.randomUUID();
    const item = { id: itemId, type: "energy", date, kind: "night", label: "Syntetisk søvnopplevelse", value: 4, status: "draft", clarification: null };
    const db = getDb();
    await db`update public.captures set status='needs_clarification' where user_id=${owner} and id=${capture.id}`;
    await db`insert into public.capture_items(id,user_id,capture_id,data) values(${itemId},${owner},${capture.id},${db.json(item)})`;
    await resolveCapture(owner, capture.id, [{ ...item, type: "energy", kind: "night", status: "saved" }], crypto.randomUUID());
    expect((await getDay(owner, date, "night")).entry).toMatchObject({ quality: 4, sleepingArrangement: "shared_room" });
    await undoCapture(owner, capture.id, crypto.randomUUID());
    expect((await getDay(owner, date, "night")).entry).toMatchObject({ quality: null, sleepingArrangement: "shared_room" });
  });
});
