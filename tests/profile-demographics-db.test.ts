import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const sessionState = vi.hoisted(() => ({ userId: "", denied: false }));
vi.mock("../src/server/auth", async importOriginal => ({
  ...await importOriginal<typeof import("../src/server/auth")>(),
  requireSession: async () => {
    if (sessionState.denied) throw new HttpError(401, "UNAUTHENTICATED", "Logg inn.");
    return { user: { id: sessionState.userId }, profile: { timeZone: "Europe/Oslo", mfaEnabled: false } };
  },
}));
import { HttpError } from "../src/server/validation";
import { handleApi } from "../src/server/api";
import { getDb } from "../src/server/db";
import { getUserProfile, profileView } from "../src/server/auth";
import { updateProfileWithInsights } from "../src/server/profile-jobs";

const testUrl = process.env.LIFEHINT_TEST_DATABASE_URL;
if (testUrl) { const url = new URL(testUrl); if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.port !== "55332" || url.pathname !== "/postgres") throw new Error("Refusing non-LifeHint test database"); }
const owner = crypto.randomUUID(), other = crypto.randomUUID();
function patch(input: unknown) { return handleApi(new Request("https://localhost:3018/api/profile", { method: "PATCH", headers: { "content-type": "application/json", origin: "https://localhost:3018" }, body: JSON.stringify(input) }), ["profile"]); }

describe.skipIf(!testUrl)("synthetic optional demographics persistence/API", () => {
  beforeAll(async () => { process.env.DATABASE_URL = testUrl; const db = getDb(); for (const id of [owner, other]) { await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id + "@synthetic.test"})`; await db`insert into public.profiles(user_id,is_demo,display_name) values(${id},true,'Syntetisk profil')`; } sessionState.userId = owner; });
  afterAll(async () => { const db = getDb(); const jobs = await db`select message_id from private.jobs where user_id in (${owner},${other})`; for (const job of jobs) if (job.message_id) await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`; await db`delete from auth.users where id in (${owner},${other})`; await db.end(); });

  it("starts unanswered, persists explicit facts, preserves omitted values and clears explicitly", async () => {
    expect(await getUserProfile(owner)).toMatchObject({ birthDate: null, biologicalSex: null });
    const response = await patch({ birthDate: "2000-02-29", biologicalSex: "male" });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await response.json()).data).toMatchObject({ birthDate: "2000-02-29", biologicalSex: "male" });
    expect(await getUserProfile(owner)).toMatchObject({ birthDate: "2000-02-29", biologicalSex: "male", aiConsent: false });
    await patch({ displayName: "Syntetisk endret navn", aiConsent: true });
    expect(await getUserProfile(owner)).toMatchObject({ birthDate: "2000-02-29", biologicalSex: "male", displayName: "Syntetisk endret navn", aiConsent: true });
    const [consent] = await getDb()`select granted from public.consent_events where user_id=${owner} order by created_at desc limit 1`; expect(consent.granted).toBe(true);
    await patch({ birthDate: null }); expect(await getUserProfile(owner)).toMatchObject({ birthDate: null, biologicalSex: "male" });
    await patch({ biologicalSex: null }); expect(await getUserProfile(owner)).toMatchObject({ birthDate: null, biologicalSex: null });
  });
  it("rejects impossible/future dates and arbitrary sex without changing stored facts", async () => {
    for (const input of [{ birthDate: "2001-02-29" }, { birthDate: "0000-01-01" }, { birthDate: "9999-12-31" }, { biologicalSex: "intersex" }, { biologicalSex: "unknown" }, { biologicalSex: "" }, { age: 42 }]) expect((await patch(input)).status).toBe(400);
    expect(await getUserProfile(owner)).toMatchObject({ birthDate: null, biologicalSex: null });
    const db = getDb();
    await expect(db`update public.profiles set biological_sex='arbitrary' where user_id=${owner}`).rejects.toThrow();
    await expect(db`update public.profiles set biological_sex='intersex' where user_id=${owner}`).rejects.toThrow();
    await expect(db`update public.profiles set birth_date='9999-12-31' where user_id=${owner}`).rejects.toThrow();
  });
  it('persists a nullable night default through profile API, preserves omission and never creates entries',async()=>{
    expect(await getUserProfile(owner)).toMatchObject({defaultSleepingArrangement:null});
    for(const defaultSleepingArrangement of ['alone','shared_room','shared_bed']){
      const response=await patch({defaultSleepingArrangement});expect(response.status).toBe(200);
      expect((await response.json()).data).toMatchObject({defaultSleepingArrangement});
      await patch({displayName:'Syntetisk uavhengig endring'});
      expect(await getUserProfile(owner)).toMatchObject({defaultSleepingArrangement});
    }
    expect((await patch({defaultSleepingArrangement:'invalid'})).status).toBe(400);
    expect(await getDb()`select id from public.daily_entries where user_id=${owner}`).toHaveLength(0);
    expect(await getUserProfile(other)).toMatchObject({defaultSleepingArrangement:null});
    await patch({defaultSleepingArrangement:null});expect(await getUserProfile(owner)).toMatchObject({defaultSleepingArrangement:null});
    await expect(getDb()`update public.profiles set default_sleeping_arrangement='invalid' where user_id=${owner}`).rejects.toThrow();
  });
  it("validates against the effective profile date and preserves existing timezone insight scheduling", async () => {
    const now = new Date("2026-10-25T23:30:00Z");
    await updateProfileWithInsights(owner, { timeZone: "Europe/Oslo", birthDate: "2026-10-26" }, now);
    await expect(updateProfileWithInsights(owner, { timeZone: "America/Los_Angeles", birthDate: "2026-10-26" }, now)).rejects.toMatchObject({ status: 400, code: "FUTURE_BIRTH_DATE" });
    const row = await updateProfileWithInsights(owner, { timeZone: "America/Los_Angeles", birthDate: "2000-02-29" }, now);
    expect(profileView(row)).toMatchObject({ timeZone: "America/Los_Angeles", birthDate: "2000-02-29" });
    expect(await getDb()`select id from private.jobs where user_id=${owner} and kind='insights' and payload->>'date'='2026-10-25'`).toHaveLength(1);
    expect(await getUserProfile(other)).toMatchObject({ birthDate: null, biologicalSex: null });
  });
  it("requires authentication and cannot select another profile through request fields", async () => {
    sessionState.denied = true; expect((await patch({ biologicalSex: "female" })).status).toBe(401); sessionState.denied = false;
    expect((await patch({ userId: other, biologicalSex: "female" })).status).toBe(400);
    const visible = await getDb().begin(async tx => { await tx`set local role authenticated`; await tx`select set_config('request.jwt.claims',${JSON.stringify({ sub: other, role: "authenticated", aal: "aal2" })},true)`; return tx`select birth_date,biological_sex from public.profiles where user_id=${owner}`; });
    expect(visible).toHaveLength(0);
    await expect(getDb().begin(async tx => { await tx`set local role authenticated`; return tx`update public.profiles set biological_sex='male' where user_id=${owner}`; })).rejects.toThrow();
  });
});
