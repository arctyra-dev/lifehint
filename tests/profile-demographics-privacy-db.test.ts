import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getDb } from "../src/server/db";
import { completeJob, enqueueJob, type ClaimedJob } from "../src/server/queue";
import { handleJob } from "../src/worker/handlers";

const testUrl = process.env.LIFEHINT_TEST_DATABASE_URL;
if (testUrl) { const url = new URL(testUrl); if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.port !== "55332" || url.pathname !== "/postgres") throw new Error("Refusing non-LifeHint test database"); }
const owner = crypto.randomUUID();
async function claim(kind: "capture" | "insights", payload: Record<string, unknown>): Promise<ClaimedJob> {
  const job = await enqueueJob(owner, kind, payload);
  return await getDb().begin(async tx => {
    const leaseToken = crypto.randomUUID();
    const [row] = await tx`update private.jobs set status='running',attempts=attempts+1,lease_token=${leaseToken},lease_until=now()+interval '180 seconds' where user_id=${owner} and id=${job.id} and status='queued' returning *`;
    await tx`select pgmq.set_vt('lifehint_jobs'::text,${row.message_id}::bigint,180)`;
    return { id: row.id, userId: owner, kind: row.kind, payload: row.payload, accountGeneration: row.account_generation, connectionGeneration: row.connection_generation, provider: row.provider, leaseToken, messageId: Number(row.message_id), attempts: row.attempts };
  }) as ClaimedJob;
}
describe.skipIf(!testUrl)("synthetic demographic provider privacy", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl; const db = getDb();
    await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner + "@synthetic.test"})`;
    // Non-demo is needed to exercise provider dispatch. Every value remains synthetic;
    // fetch is replaced below before dispatch, so no external request can occur.
    await db`insert into public.profiles(user_id,is_demo,ai_consent,birth_date,biological_sex,default_sleeping_arrangement) values(${owner},false,true,'2000-02-29','male','shared_room')`;
  });
  afterAll(async () => {
    vi.unstubAllGlobals(); vi.unstubAllEnvs(); const db = getDb();
    const jobs = await db`select message_id from private.jobs where user_id=${owner}`;
    for (const job of jobs) if (job.message_id) await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
    await db`delete from auth.users where id=${owner}`; await db.end();
  });
  it("does not add birth date or biological sex to extraction or explanation requests", async () => {
    vi.stubEnv("OPENAI_API_KEY", "synthetic-local-test-key");
    const sent: { name: string; input: unknown }[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { input: string; text: { format: { name: string } } };
      sent.push({ name: body.text.format.name, input: JSON.parse(body.input) });
      return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(body.text.format.name === "journal_capture" ? { items: [] } : { text: "Ikke nok data.", sourceIds: [] }) }] }] });
    });
    const db = getDb();
    const [capture] = await db`insert into public.captures(user_id,date,kind,request_id,transcript) values(${owner},'2026-10-03','day',${crypto.randomUUID()},'Syntetisk journaltekst') returning id`;
    const captureJob = await claim("capture", { captureId: capture.id }); await handleJob(captureJob, new AbortController().signal); await completeJob(captureJob);
    await db`insert into public.daily_entries(user_id,date,kind,energy) values(${owner},'2026-10-03','day',3)`;
    const insightJob = await claim("insights", { date: "2026-10-03" }); await handleJob(insightJob, new AbortController().signal); await completeJob(insightJob);
    expect(sent.map(item => item.name)).toEqual(["journal_capture", "insight_explanation"]);
    const serialized = JSON.stringify(sent);
    for (const fact of ["2000-02-29", "male", "birthDate", "birth_date", "biologicalSex", "biological_sex",'defaultSleepingArrangement','default_sleeping_arrangement','shared_room']) expect(serialized).not.toContain(fact);
    expect(sent[0].input).toMatchObject({ text: "Syntetisk journaltekst", context: { selectedDate: "2026-10-03", kind: "day", timeZone: "Europe/Oslo" } });
  });
});
