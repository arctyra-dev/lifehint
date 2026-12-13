import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { assertTestDatabase } from "../scripts/local";
import { agentTools, type AgentGrant, type AgentToolName } from "../src/contracts/agent-tools";
import { DEFAULT_FACTORS } from "../src/contracts";

const enabled = process.env.LIFEHINT_WEBMCP_PILOT === "1";
const origin = process.env.LIFEHINT_WEBMCP_TEST_ORIGIN ?? "http://localhost:3018";
const date = "2026-01-15";
const jobId = crypto.randomUUID();
const exerciseName = `Syntetisk WebMCP-øvelse ${crypto.randomUUID()}`;
const originHeader = { Origin: origin };
const toolNames = Object.keys(agentTools).sort();
const browserOptions = { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH };
test.use({ baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: "block", trace: "off",
  launchOptions: { ...browserOptions, args: ["--enable-features=WebMCP"] },
});
test.skip(!enabled, "Requires the isolated WebMCP pilot server with LIFEHINT_WEBMCP_PILOT=1.");
test.setTimeout(110_000);

let admin: ReturnType<typeof createClient>;
let db: ReturnType<typeof postgres>;
const users: { email: string; id: string }[] = [];
let exerciseId: string | undefined;

test.beforeAll(async () => {
  const web = new URL(origin);
  if (web.hostname !== "localhost" || !["3018", "55345"].includes(web.port) || web.pathname !== "/") throw new Error("Unexpected pilot test origin");
  const config = JSON.parse(readFileSync(".local/test-env.json", "utf8")) as { databaseUrl: string; apiUrl: string; serviceKey: string };
  assertTestDatabase(config.databaseUrl);
  const api = new URL(config.apiUrl);
  if (!["127.0.0.1", "localhost"].includes(api.hostname) || api.port !== "55331") throw new Error("Unexpected test Auth");
  admin = createClient(config.apiUrl, config.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  db = postgres(config.databaseUrl, { max: 1, prepare: false });
  for (const isDemo of [true, true, false]) {
    const email = `webmcp-synthetic-${crypto.randomUUID()}@lifehint.test`;
    const created = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (created.error || !created.data.user) throw new Error("Could not create synthetic fixture");
    const { id } = created.data.user;
    users.push({ email, id });
    await db`insert into public.profiles (user_id,is_demo) values (${id},${isDemo})`;
  }
  const id = users[0].id;
  await db`insert into public.daily_metrics (user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone)
    values (${id},${date},'hrv_7day',48,'ms',${db.json({ provider: "garmin", externalId: `hrv:${date}` })},'garmin',${`hrv:${date}`},'Europe/Oslo')`;
  await db`insert into public.raw_records (user_id,source_provider,external_id,data)
    values (${id},'garmin',${`hrv:${date}`},${db.json({
      kind: "hrv", localDate: date, payload: { hrvSummary: { calendarDate: date, weeklyAvg: 48, status: "BALANCED", baseline: { balancedLow: 38, balancedUpper: 56 } } },
    })})`;
  await db`insert into private.jobs (id,user_id,kind,status,progress,payload,account_generation)
    values (${jobId},${id},'sync_garmin','succeeded',100,'{}',1)`;
});
test.afterAll(async () => {
  try {
    for (const { id } of users) {
      const messages = await db`select message_id from private.jobs where user_id=${id} and message_id is not null`;
      for (const { message_id } of messages) {
        await db`select pgmq.delete('lifehint_jobs'::text,${message_id}::bigint)`;
      }
      const result = await admin.auth.admin.deleteUser(id);
      if (result.error) throw new Error("Could not remove synthetic fixture");
    }
    if (exerciseId) await db`delete from public.exercises where id=${exerciseId} and name=${exerciseName} and source='community'`;
  } finally {
    await db?.end();
  }
});

async function login(page: Page, index: number) {
  const { email } = users[index];
  const result = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (result.error) throw new Error("Could not create synthetic login code");
  expect((await page.request.post("/api/auth/verify", {
    data: { email, token: result.data.properties.email_otp }, headers: originHeader,
  })).status()).toBe(200);
}

interface TestModelContext {
  getTools(): Promise<{ name: string }[]>;
  executeTool(tool: { name: string }, input: unknown): Promise<string | object>;
}

function names(page: Page) {
  return page.evaluate(async () => {
    const context = (document as Document & { modelContext: TestModelContext }).modelContext;
    return (await context.getTools()).map(tool => tool.name).sort();
  });
}

async function execute(page: Page, name: AgentToolName, input: unknown) {
  await page.bringToFront();
  await expect.poll(() => names(page)).toContain(name);
  return page.evaluate(async ({ name, input }) => {
    const context = (document as Document & { modelContext: TestModelContext }).modelContext;
    const tool = (await context.getTools()).find(tool => tool.name === name);
    if (!tool) throw new Error("Native WebMCP tool missing");
    const result = await context.executeTool(tool, input);
    return typeof result === "string" ? JSON.parse(result) as unknown : result;
  }, { name, input });
}

test("loads journal targets and factors in batches and saves each revision independently", async ({ page, browser }) => {
  const day = { date: "2025-01-20", kind: "day" };
  const night = { ...day, kind: "night" };
  const otherDay = { ...day, date: "2025-01-21" };
  const existingNote = "Syntetisk dagnotat beholdes";
  const nightNote = "Syntetisk nattnotat";
  const factor = { code: "nap", label: "Dagshvile", value: "Syntetisk faktordetalj" };
  await login(page, 0);
  await page.goto(`/history/${day.date}`);
  await expect.poll(() => names(page)).toEqual(toolNames);

  expect(await execute(page, "list_journal_factors", { kind: "day" })).toMatchObject({
    status: "completed", data: { factors: DEFAULT_FACTORS.filter(item => item.periods.includes("day")) },
  });
  expect(await execute(page, "list_journal_factors", {})).toMatchObject({
    status: "completed", data: { factors: DEFAULT_FACTORS },
  });
  expect(await execute(page, "save_journal_entry", {
    ...day, note: existingNote, expectedRevision: 0, requestId: crypto.randomUUID(),
  })).toMatchObject({ status: "completed", data: { revision: 1 } });
  const month = Array.from({ length: 31 }, (_, index) => `2025-01-${String(index + 1).padStart(2, "0")}`)
    .flatMap(date => [{ date, kind: "night" }, { date, kind: "day" }]);
  const read = await execute(page, "get_journal_entries", { entries: month }) as {
    data: { entries: { date: string; kind: string; entry: unknown }[] };
  };
  expect(read.data.entries.map(({ date, kind }) => ({ date, kind }))).toEqual(month);
  expect(read.data.entries[38]).toMatchObject({ ...night, entry: null });
  expect(read.data.entries[39]).toMatchObject({ ...day, entry: { note: existingNote, revision: 1 } });

  const batch = { entries: [
    { ...night, expectedRevision: 0, note: nightNote, requestId: crypto.randomUUID() },
    { ...day, expectedRevision: 0, note: "Syntetisk versjonskonflikt", requestId: crypto.randomUUID() },
    { ...otherDay, expectedRevision: 0, factors: [factor], requestId: crypto.randomUUID() },
  ] };
  const saved = await execute(page, "save_journal_entries", batch) as {
    data: { entries: [{ entryId: string; revision: number }, unknown, unknown] };
  };
  expect(saved).toMatchObject({ status: "completed", data: { entries: [
    { ...night, status: "completed", revision: 1, entryId: expect.any(String) },
    { ...day, status: "error", error: { code: "REVISION_CONFLICT" } },
    { ...otherDay, status: "completed", revision: 1 },
  ] } });
  await expect(page.locator("#night").getByLabel("Kort notat", { exact: true })).toHaveValue(nightNote);
  expect(await execute(page, "save_journal_entries", batch)).toEqual(saved);
  expect(await execute(page, "get_journal_entries", { entries: [night, day, otherDay] })).toMatchObject({
    status: "completed", data: { entries: [
      { ...night, entry: { note: nightNote, source: "Registrert via WebMCP" } },
      { ...day, entry: { note: existingNote, revision: 1 } },
      { ...otherDay, entry: { factors: [factor], revision: 1 } },
    ] },
  });

  const other = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
  try {
    const otherPage = await other.newPage();
    await login(otherPage, 1);
    await otherPage.goto("/today");
    await expect.poll(() => names(otherPage)).toEqual(toolNames);
    expect(await execute(otherPage, "get_journal_entries", { entries: [night, day, otherDay] })).toMatchObject({
      data: { entries: [night, day, otherDay].map(target => ({ ...target, entry: null })) },
    });
  } finally {
    await other.close();
  }
  const { entryId, revision } = saved.data.entries[0];
  expect(await execute(page, "undo_journal_change", { entryId, revision, requestId: crypto.randomUUID() }))
    .toMatchObject({ status: "completed", data: { revision: 2 } });
  await expect(page.locator("#night").getByLabel("Kort notat", { exact: true })).toHaveValue("");
});

test("remembers approved factor mappings with account, period and revision isolation", async ({ page, browser }) => {
  const sourceLabel = `Syntetisk ekstern faktor ${crypto.randomUUID()}`;
  const normalizedLabel = sourceLabel.toLocaleUpperCase("nb-NO").replaceAll(" ", "   ");
  const missingLabel = `Syntetisk ukjent faktor ${crypto.randomUUID()}`;
  const factor = DEFAULT_FACTORS.find(item => item.code === "nap")!;
  const detail = "Syntetisk fast detalj";
  const target = { date: "2025-02-10", kind: "day" };
  await login(page, 0);
  await page.goto(`/history/${target.date}`);
  await expect.poll(() => names(page)).toEqual(toolNames);
  const input = {
    kind: "day", sourceLabel, factorCode: factor.code, detail, expectedRevision: 0, requestId: crypto.randomUUID(),
  };
  for (const approval of [{}, { approved: false }]) {
    expect(await execute(page, "remember_journal_factor_mapping", { ...input, ...approval }))
      .toMatchObject({ error: { code: "INVALID_INPUT" } });
  }
  expect(await execute(page, "resolve_journal_factor_mappings", { kind: "day", sourceLabels: [sourceLabel, missingLabel] }))
    .toEqual({ status: "completed", data: { mappings: [sourceLabel, missingLabel].map(sourceLabel => ({ sourceLabel, factor: null, revision: 0 })) } });
  const approved = { ...input, approved: true };
  const saved = await execute(page, "remember_journal_factor_mapping", approved);
  expect(saved).toMatchObject({ status: "completed", data: { sourceLabel, factor: { code: factor.code, label: factor.label, value: detail }, revision: 1 } });
  expect(await execute(page, "remember_journal_factor_mapping", approved)).toEqual(saved);
  expect(await execute(page, "remember_journal_factor_mapping", { ...approved, detail: "Syntetisk annen detalj" }))
    .toMatchObject({ error: { code: "REQUEST_ID_REUSED" } });
  expect(await execute(page, "remember_journal_factor_mapping", { ...approved, requestId: crypto.randomUUID() }))
    .toMatchObject({ error: { code: "REVISION_CONFLICT" } });
  const resolved = await execute(page, "resolve_journal_factor_mappings", { kind: "day", sourceLabels: [normalizedLabel, missingLabel, sourceLabel] }) as {
    data: { mappings: { factor: { code: string; label: string; value: string } }[] };
  };
  expect(resolved).toMatchObject({ status: "completed", data: { mappings: [
    { sourceLabel: normalizedLabel, factor: { code: factor.code, label: factor.label, value: detail }, revision: 1 },
    { sourceLabel: missingLabel, factor: null, revision: 0 },
    { sourceLabel, factor: { code: factor.code, label: factor.label, value: detail }, revision: 1 },
  ] } });
  expect(await execute(page, "save_journal_entry", {
    ...target, factors: [resolved.data.mappings[0].factor], expectedRevision: 0, requestId: crypto.randomUUID(),
  })).toMatchObject({ status: "completed", data: { revision: 1 } });
  expect(await execute(page, "get_day", target)).toMatchObject({ data: { entry: { factors: [resolved.data.mappings[0].factor] } } });
  expect(await execute(page, "resolve_journal_factor_mappings", { kind: "night", sourceLabels: [sourceLabel] }))
    .toMatchObject({ data: { mappings: [{ sourceLabel, factor: null, revision: 0 }] } });
  expect(await execute(page, "remember_journal_factor_mapping", {
    ...approved, kind: "night", detail: null, requestId: crypto.randomUUID(),
  })).toMatchObject({ status: "completed", data: { factor: { code: factor.code, label: factor.label, value: true }, revision: 1 } });
  expect(await execute(page, "remember_journal_factor_mapping", {
    ...approved, sourceLabel: normalizedLabel, detail: null, expectedRevision: 1, requestId: crypto.randomUUID(),
  })).toMatchObject({ status: "completed", data: { revision: 2, factor: { value: true } } });

  const custom = { code: `custom_${crypto.randomUUID()}`, label: "Syntetisk privat faktor", value: true };
  expect(await execute(page, "save_journal_entry", {
    date: "2025-02-11", kind: "day", factors: [custom], expectedRevision: 0, requestId: crypto.randomUUID(),
  })).toMatchObject({ status: "completed" });
  expect(await execute(page, "remember_journal_factor_mapping", {
    ...approved, sourceLabel: missingLabel, factorCode: custom.code, requestId: crypto.randomUUID(),
  })).toMatchObject({ status: "completed", data: { factor: { code: custom.code, label: custom.label, value: detail } } });
  const other = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
  try {
    const otherPage = await other.newPage();
    await login(otherPage, 1);
    await otherPage.goto("/today");
    await expect.poll(() => names(otherPage)).toEqual(toolNames);
    for (const kind of ["day", "night"]) {
      expect(await execute(otherPage, "resolve_journal_factor_mappings", { kind, sourceLabels: [sourceLabel, missingLabel] }))
        .toMatchObject({ data: { mappings: [sourceLabel, missingLabel].map(sourceLabel => ({ sourceLabel, factor: null, revision: 0 })) } });
    }
    expect(await execute(otherPage, "remember_journal_factor_mapping", {
      ...approved, factorCode: custom.code, requestId: crypto.randomUUID(),
    })).toMatchObject({ error: { code: "UNKNOWN_FACTOR" } });
    expect(await execute(otherPage, "remember_journal_factor_mapping", { ...approved, requestId: crypto.randomUUID() }))
      .toMatchObject({ status: "completed", data: { revision: 1 } });
  } finally {
    await other.close();
  }
  expect(await execute(page, "resolve_journal_factor_mappings", { kind: "day", sourceLabels: [sourceLabel] }))
    .toMatchObject({ data: { mappings: [{ revision: 2, factor: { value: true } }] } });
});

test.describe("native WebMCP", () => {
  test("registers tools in a navigator-only WebMCP browser", async ({ page }) => {
    await page.addInitScript(() => {
      const nativeContext = (document as Document & { modelContext: TestModelContext }).modelContext;
      Object.defineProperty(navigator, "modelContext", { value: nativeContext });
      Object.defineProperty(document, "modelContext", { value: undefined });
    });
    await login(page, 0);
    const connectStatuses: number[] = [];
    page.on("response", response => {
      if (new URL(response.url()).pathname === "/api/agent-tools/connect") connectStatuses.push(response.status());
    });
    await page.goto("/today");

    await expect.poll(async () => ({
      grantReady: connectStatuses.includes(200),
      names: await page.evaluate(async () => {
        const context = (navigator as Navigator & { modelContext: TestModelContext }).modelContext;
        return (await context.getTools()).map(tool => tool.name).sort();
      }),
    }), { timeout: 6000 }).toEqual({ grantReady: true, names: toolNames });
  });

  test("keeps healthy tools when one browser registration fails", async ({ page }) => {
    const rejectedTool = "create_workout";
    await page.addInitScript(({ rejectedTool }) => {
      const { modelContext } = document as Document & {
        modelContext: TestModelContext & { registerTool(tool: { name: string }, options: { signal: AbortSignal }): unknown };
      };
      Object.defineProperty(document, "modelContext", { value: {
        getTools: modelContext.getTools.bind(modelContext),
        async registerTool(tool: { name: string }, options: { signal: AbortSignal }) {
          if (tool.name === rejectedTool) throw new DOMException("Synthetic tool rejection", "NotSupportedError");
          await modelContext.registerTool(tool, options);
        },
      } });
    }, { rejectedTool });
    await login(page, 0);
    const connected = page.waitForResponse(response => new URL(response.url()).pathname === "/api/agent-tools/connect");
    await page.goto("/training");
    expect((await connected).status()).toBe(200);
    await expect.poll(() => names(page), { timeout: 6000 }).toEqual(toolNames.filter(name => name !== rejectedTool));

    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    await expect.poll(() => names(page)).toEqual([]);
  });

  test("discovers tools, reads measurements, writes and undoes a synthetic journal entry", async ({ page, browser }) => {
    test.info().annotations.push({ type: "Chromium", description: browser.version() });
    await page.goto("/login");
    expect(await names(page)).toEqual([]);
    await login(page, 0);
    await page.goto("/today");
    await expect.poll(() => names(page)).toEqual(toolNames);
    await expect(page.getByRole("button", { name: "Agenttilgang", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Fyll ut med KI", exact: true })).toHaveCount(0);
    expect(await execute(page, "get_metric_trends", { from: date, to: date, code: "hrv_7day" })).toMatchObject({
      data: { days: [{ date, kind: "day", metrics: [] }, {
        date, kind: "night", metrics: [{ value: 48, unit: "ms", source: "garmin" }],
        garminHrv: { baseline: { lower: 38, upper: 56 } },
      }] },
    });
    expect(await execute(page, "get_day", { date, kind: "day" })).toMatchObject({ data: { entry: null } });
    expect(await execute(page, "get_job", { jobId })).toMatchObject({ data: { kind: "sync_garmin", status: "succeeded", progress: 100 } });
    const change = { date, kind: "day", note: "Syntetisk pilotnotat", rating: 3, expectedRevision: 0, requestId: crypto.randomUUID() };
    const saved = await execute(page, "save_journal_entry", change) as { data: { entryId: string; revision: number } };
    expect(saved).toMatchObject({ status: "completed", data: { revision: 1 } });
    expect(await execute(page, "save_journal_entry", change)).toEqual(saved);
    expect(await execute(page, "save_journal_entry", { ...change, note: "En annen tekst" })).toMatchObject({ error: { code: "REQUEST_ID_REUSED" } });
    expect(await execute(page, "save_journal_entry", { ...change, requestId: crypto.randomUUID() })).toMatchObject({ error: { code: "REVISION_CONFLICT" } });
    expect(await execute(page, "get_day", { date, kind: "day" })).toMatchObject({ data: { entry: { note: change.note, rating: 3, revision: 1 } } });
    expect(await execute(page, "undo_journal_change", {
      entryId: saved.data.entryId, revision: saved.data.revision, requestId: crypto.randomUUID(), unexpected: true,
    })).toMatchObject({ error: { code: "INVALID_INPUT" } });
    const { entryId, revision } = saved.data;
    const undo = { entryId, revision, requestId: crypto.randomUUID() };
    const undone = await execute(page, "undo_journal_change", undo);
    expect(undone).toMatchObject({ data: { entryId, revision: 2 } });
    expect(await execute(page, "undo_journal_change", undo)).toEqual(undone);
    expect(await execute(page, "get_day", { date, kind: "day" })).toMatchObject({ data: { entry: { note: "", rating: null, revision: 2 } } });
    const night = { date, kind: "night" };
    const nightFields = {
      factors: [{ code: `custom_${crypto.randomUUID()}`, label: "Syntetisk faktor", value: true }],
      symptoms: [{ code: `custom_${crypto.randomUUID()}`, label: "Syntetisk symptom", severity: null }],
      sleepingArrangement: "shared_room",
    };
    expect(await execute(page, "save_journal_entry", {
      ...night, ...nightFields, expectedRevision: 0, requestId: crypto.randomUUID(),
    })).toMatchObject({ status: "completed", data: { revision: 1 } });
    expect(await execute(page, "save_journal_entry", {
      ...night, rating: 4, expectedRevision: 1, requestId: crypto.randomUUID(),
    })).toMatchObject({ status: "completed", data: { revision: 2 } });
    expect(await execute(page, "get_day", night)).toMatchObject({ data: { entry: { ...nightFields, rating: 4 } } });
    const cleared = await execute(page, "save_journal_entry", {
      ...night, factors: [], symptoms: [], sleepingArrangement: null, expectedRevision: 2, requestId: crypto.randomUUID(),
    }) as { data: { entryId: string; revision: number } };
    expect(await execute(page, "get_day", night)).toMatchObject({ data: { entry: { factors: [], symptoms: [], sleepingArrangement: null, rating: 4 } } });
    expect(await execute(page, "undo_journal_change", {
      entryId: cleared.data.entryId, revision: cleared.data.revision, requestId: crypto.randomUUID(),
    }))
      .toMatchObject({ status: "completed", data: { revision: 4 } });
    expect(await execute(page, "get_day", night)).toMatchObject({ data: { entry: { ...nightFields, rating: 4 } } });
    const activity = await page.request.get("/api/agent-tools/activity");
    expect((await activity.json()).data).toEqual(expect.arrayContaining([
      expect.objectContaining({ tool: "save_journal_entry", date }),
      expect.objectContaining({ tool: "undo_journal_change", date }),
    ]));
    await page.reload();
    await expect.poll(() => names(page)).toEqual(toolNames);
  });
});

test("uses training and health tools by default, with a separate session for clinical approval", async ({ page, browser }) => {
  await login(page, 1);
  await page.goto("/training");
  await expect.poll(() => names(page)).toEqual(toolNames);
  const exerciseInput = { name: exerciseName, requestId: crypto.randomUUID() };
  expect(await execute(page, "create_exercise", { ...exerciseInput, share: false })).toMatchObject({ error: { code: "INVALID_INPUT" } });
  const exercise = await execute(page, "create_exercise", { ...exerciseInput, share: true }) as { data: { exerciseId: string } };
  expect(exercise).toMatchObject({ status: "completed", data: { exerciseId: expect.any(String) } });
  exerciseId = exercise.data.exerciseId;
  expect(await execute(page, "create_exercise", { ...exerciseInput, share: true })).toEqual(exercise);
  const originalProgram = { name: "Syntetisk styrke", requestId: crypto.randomUUID() };
  const program = await execute(page, "create_training_program", originalProgram) as { data: { programId: string } };
  expect(program).toMatchObject({ status: "completed", data: { programId: expect.any(String) } });
  expect(await execute(page, "create_training_program", originalProgram)).toEqual(program);
  expect(await execute(page, "create_training_program", { ...originalProgram, name: "Annet navn" })).toMatchObject({ error: { code: "REQUEST_ID_REUSED" } });
  const workout = await execute(page, "create_workout", {
    name: "Syntetisk økt", exercises: [{ name: "Syntetisk øvelse" }], programId: program.data.programId, requestId: crypto.randomUUID(),
  }) as { data: { workoutId: string; versionId: string; revision: number } };
  expect(workout).toMatchObject({ status: "completed", data: { workoutId: expect.any(String) } });
  expect(await execute(page, "get_workout", { workoutId: workout.data.workoutId })).toMatchObject({ data: { template: { name: "Syntetisk økt" } } });
  const { workoutId, versionId, revision } = workout.data;
  const nextVersion = await execute(page, "create_workout_version", {
    workoutId, name: "Syntetisk økt", expectedRevision: revision,
    exercises: [{ name: exerciseName, sets: 3, weightKg: 10 }], requestId: crypto.randomUUID(),
  }) as { data: { versionId: string } };
  expect(await execute(page, "list_workout_versions", { workoutId })).toMatchObject({
    data: { versions: [{ id: nextVersion.data.versionId }, { id: versionId }] },
  });
  expect(await execute(page, "compare_workout_versions", { workoutId, fromVersionId: versionId, toVersionId: nextVersion.data.versionId }))
    .toMatchObject({ data: { changed: { exercises: true } } });
  const group = await execute(page, "create_lab_group", { name: "Syntetisk gruppe", requestId: crypto.randomUUID() }) as {
    data: { id: string; revision: number };
  };
  expect(await execute(page, "rename_lab_group", {
    groupId: group.data.id, expectedRevision: group.data.revision, name: "Syntetisk navneendring", requestId: crypto.randomUUID(),
  })).toMatchObject({ status: "completed", data: { name: "Syntetisk navneendring" } });
  const event = await execute(page, "save_health_event", {
    type: "illness", title: "Syntetisk hendelse", startDate: date, endDate: date, requestId: crypto.randomUUID(),
  }) as { data: { id: string } };
  expect(await execute(page, "get_health_event_metrics", { eventId: event.data.id })).toMatchObject({
    data: { eventId: event.data.id, provider: "garmin", displayedInterval: { from: date, to: date } },
  });
  expect(await execute(page, "save_health_goal", {
    name: "Syntetisk mål", goalCategory: "training", requestId: crypto.randomUUID(),
  })).toMatchObject({ status: "completed" });
  expect(await execute(page, "list_health_records", { kind: "goal" })).toMatchObject({ data: { items: [{ name: "Syntetisk mål" }] } });
  const lab = { kind: "lab", name: "Syntetisk prøve", value: 1.2, unit: "test" };
  const proposed = await execute(page, "propose_health_record_change", { requestId: crypto.randomUUID(), record: lab }) as { data: { proposalId: string } };
  expect(proposed).toMatchObject({ status: "needs_review", data: { proposalId: expect.any(String) } });
  expect(await execute(page, "list_health_records", { kind: "lab" })).toMatchObject({ data: { items: [] } });
  const approvalPath = `/api/agent-tools/health-proposals/${proposed.data.proposalId}/approve`;
  const selfApproval = await page.request.post(approvalPath, { headers: originHeader });
  expect(selfApproval.status()).toBe(403);
  expect(await selfApproval.json()).toMatchObject({ error: { code: "SEPARATE_REVIEW_REQUIRED" } });
  const review = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, colorScheme: "dark" });
  try {
    const reviewer = await review.newPage();
    await login(reviewer, 1);
    await reviewer.goto("/health#agentforslag");
    const pending = reviewer.getByRole("region", { name: "Forslag fra agenten" });
    await expect(pending.getByRole("heading", { name: "Syntetisk prøve" })).toBeVisible();
    const approved = reviewer.waitForResponse(response => response.url().endsWith(approvalPath));
    await pending.getByRole("button", { name: "Godkjenn og lagre" }).click();
    expect((await approved).status()).toBe(200);
    expect((await reviewer.request.post(approvalPath, { headers: originHeader })).status()).toBe(404);
  } finally {
    await review.close();
  }
  expect(await execute(page, "list_health_records", { kind: "lab" })).toMatchObject({ data: { items: [{ name: "Syntetisk prøve" }] } });
});

test("works with a regular account, renews access and rejects an inactive or unrelated session", async ({ page, browser, playwright }) => {
  const fallback = await playwright.chromium.launch({ ...browserOptions, args: ["--disable-features=WebMCP"] });
  try {
    const fallbackPage = await fallback.newPage({
      baseURL: origin, ignoreHTTPSErrors: true, serviceWorkers: "block",
      viewport: { width: 390, height: 844 }, colorScheme: "dark",
    });
    await login(fallbackPage, 2);
    const connectRequests: string[] = [];
    fallbackPage.on("request", request => {
      if (request.url().endsWith("/api/agent-tools/connect")) connectRequests.push(request.url());
    });
    await fallbackPage.goto("/today");
    await expect(fallbackPage.getByRole("heading", { name: "Natten til i dag" })).toBeVisible();
    expect(await fallbackPage.evaluate(() => "modelContext" in document)).toBe(false);
    expect(connectRequests).toEqual([]);
  } finally {
    await fallback.close();
  }
  await db`insert into private.webmcp_preferences (user_id,access) values (${users[2].id},'read')`;
  await login(page, 2);
  await page.goto("/today");
  await expect.poll(() => names(page)).toEqual(toolNames);
  const grant = await page.request.post("/api/agent-tools/connect", { headers: originHeader });
  expect(grant.status()).toBe(200);
  const grantId = (await grant.json() as { data: AgentGrant }).data.id;
  const call = { grantId, name: "get_day", input: { date, kind: "day" } };
  const crossOrigin = await page.request.post("/api/agent-tools/call", { headers: { Origin: "https://other.test" }, data: call });
  expect(crossOrigin.status()).toBe(403);
  for (const index of [1, 2]) {
    const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
    try {
      const otherPage = await context.newPage();
      await login(otherPage, index);
      const response = await otherPage.request.post("/api/agent-tools/call", { headers: originHeader, data: call });
      expect(response.status()).toBe(403);
    } finally {
      await context.close();
    }
  }
  await db`update private.webmcp_grants set expires_at=created_at where user_id=${users[2].id} and id=${grantId}`;
  expect((await page.request.post("/api/agent-tools/call", { headers: originHeader, data: call })).status()).toBe(403);
  const renewal = await page.request.post("/api/agent-tools/connect", { headers: originHeader });
  expect(await renewal.json()).toMatchObject({ data: { id: grantId } });
  expect((await page.request.post("/api/agent-tools/call", { headers: originHeader, data: call })).status()).toBe(200);
  expect((await page.request.post("/api/auth/logout", { headers: originHeader })).status()).toBe(200);
  expect((await page.request.post("/api/agent-tools/call", { headers: originHeader, data: call })).status()).toBe(401);
  expect((await page.request.post("/api/agent-tools/connect", { headers: originHeader })).status()).toBe(401);
  await page.goto("/login");
  expect(await names(page)).toEqual([]);
});

test("reads insight evidence and queues and tracks synthetic provider jobs", async ({ page }) => {
  const userId = users[2].id;
  const currentId = crypto.randomUUID();
  const oldId = crypto.randomUUID();
  const evidence = { code: "resting_hr", label: "Hvilepuls", value: 62, unit: "bpm", date, source: { provider: "garmin" } };
  const snapshot = {
    title: "Syntetisk observasjon", text: "Syntetisk tekst", category: "observation", coverage: 1, metrics: [evidence],
    sourceRefs: [evidence.source], inputs: ["Syntetisk rågrunnlag"], contextInputs: ["Syntetisk råkontekst"], aiGenerated: false,
  };
  await db`insert into public.insight_snapshots (id,user_id,date,data,input_version,version,superseded)
    values (${currentId},${userId},${date},${db.json(snapshot)},'synthetic-current',2,false),
      (${oldId},${userId},${date},${db.json(snapshot)},'synthetic-old',1,true)`;
  await login(page, 2);
  await page.goto("/insights");
  await expect.poll(() => names(page)).toEqual(toolNames);
  expect(await execute(page, "list_insights", { from: date, to: date, limit: 1 })).toMatchObject({
    data: { insights: [{ id: currentId, version: 2 }], nextCursor: null },
  });
  const detail = await execute(page, "get_insight", { insightId: currentId }) as { data: unknown };
  expect(detail.data).toMatchObject({ metrics: [evidence], category: "observation" });
  expect(detail.data).not.toHaveProperty("inputs");
  expect(detail.data).not.toHaveProperty("contextInputs");
  expect(await execute(page, "list_insight_versions", { insightId: currentId })).toMatchObject({
    data: { insights: [{ id: currentId }, { id: oldId }] },
  });
  expect(await execute(page, "get_insight_patterns", { through: date })).toMatchObject({ data: { through: date } });
  expect(await execute(page, "start_sync", { provider: "garmin", requestId: crypto.randomUUID() })).toMatchObject({
    error: { code: "PROVIDER_UNAVAILABLE" },
  });
  await db`insert into private.connections (user_id,provider,status,last_synced_at)
    values (${userId},'garmin','connected','2026-01-15T12:00:00Z')`;
  for (const provider of ["garmin", "weather"]) {
    const input = { provider, requestId: crypto.randomUUID() };
    const queued = await execute(page, "start_sync", input) as { data: { id: string } };
    expect(queued).toMatchObject({ status: "queued", data: { status: "queued", id: expect.any(String), progress: 0 } });
    expect(await execute(page, "start_sync", input)).toEqual(queued);
    expect(await execute(page, "start_sync", { ...input, requestId: crypto.randomUUID() })).toEqual(queued);
    expect(await execute(page, "get_job", { jobId: queued.data.id })).toMatchObject({ data: queued.data });
    expect(await execute(page, "get_sync_status", { provider })).toMatchObject({
      data: { canSync: true, provider, pendingJobs: 1, job: { id: queued.data.id },
        lastSuccessfulSyncAt: provider === "garmin" ? "2026-01-15T12:00:00.000Z" : null },
    });
  }
  expect(await execute(page, "get_job", { jobId })).toMatchObject({ error: { code: "NOT_FOUND" } });
});
