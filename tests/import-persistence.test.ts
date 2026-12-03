import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import ExcelJS from "exceljs";
vi.mock("server-only", () => ({}));
import { assertPrivateImportDatabase, preparePrivateImports, persistPrivateImports } from "../scripts/import-private";
import { saveHealthRecordTx } from "../src/server/health-records";
import { updateHealthEventWithInsightsTx } from "../src/server/event-jobs";
import { eventView } from "../src/server/repository";

// All fixtures in this file are independent synthetic data, never private source rows.
const wrapped = { boundary: "synthetic-boundary", warning: "synthetic-export", rows: [{ export: {
  profile: [{ id: "synthetic-profile", name: "Syntetisk profil", weight_kg: 70 }],
  profile_goals: [{ id: "synthetic-goal", tag: "Syntetisk mål", note: "synthetic" }],
  profile_sports: [{ id: "synthetic-sport", sport: "Syntetisk idrett" }],
  profile_workout_availability: [{ id: "synthetic-availability", target_sessions_walks: 2 }],
  health_details: [{ id: "synthetic-condition", detail_type: "condition", name: "Syntetisk importert tilstand", started_on: null }],
  injuries_limitations: [{ id: "synthetic-injury", condition: "Syntetisk skade", onset_date: null }],
  nutrition_preferences: [{ id: "synthetic-preference", item: "Syntetisk preferanse", preference: "synthetic" }],
  nutrition_targets_daily: [],
  activities: [{ id: "synthetic-activity", strava_id: "synthetic-source-id", type: "walking", start_date_local: "2026-01-02T08:00:00+01:00", elapsed_time_sec: 1200, distance_m: 1500, average_heartrate: 100 }],
  "4_week_program": [{ id: "synthetic-program", exercise_name: "Syntetisk øvelse", week: 1 }],
  illness_episode: [{ id: "synthetic-illness", illness_type: "Syntetisk importert hendelse", onset_date: "2026-01-01", recovery_date: "2026-01-03" }],
  illness_symptom: [{ illness_id: "synthetic-illness", symptom_id: "synthetic-symptom", start_date: "2026-01-01", severity: 2 }],
  symptom: [{ id: "synthetic-symptom", name: "Syntetisk symptom" }],
} }] };
const sheetBuffers = new Map<number, Promise<ExcelJS.Buffer>>();
async function plan(overnightHrv = 42, prototypeInput: unknown = wrapped, importedAt = "2026-10-23T10:00:00Z") {
  if (!sheetBuffers.has(overnightHrv)) {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Synthetic");
    workbook.created = new Date("2026-01-01T00:00:00Z"); workbook.modified = new Date("2026-01-01T00:00:00Z");
    sheet.getCell("C1").value = "Dato"; sheet.getCell("L1").value = "Natt til";
    for (const [cell, value] of Object.entries({ C2: "01.01.25", D2: "Syntetisk dagnotat", L2: "02.01.25", AG2: "Syntetisk nattnotat", R2: 7.30, AD2: overnightHrv })) sheet.getCell(cell).value = value;
    sheetBuffers.set(overnightHrv, workbook.xlsx.writeBuffer());
  }
  // Replay the identical bytes; regenerating a ZIP changes container timestamps independently of health facts.
  return preparePrivateImports({ sheetBuffer: await sheetBuffers.get(overnightHrv)!, prototypeInput, importedAt });
}
describe("private import preparation and safety", () => {
  it("refuses remote/wrong project database endpoints before any connection", () => {
    expect(() => assertPrivateImportDatabase("postgresql://postgres:synthetic@127.0.0.1:55322/postgres")).not.toThrow();
    for (const url of ["postgresql://postgres:synthetic@example.test:55322/postgres", "postgresql://postgres:synthetic@127.0.0.1:54322/postgres", "postgresql://postgres:synthetic@127.0.0.1:55322/other"]) expect(() => assertPrivateImportDatabase(url)).toThrow();
    expect(() => assertPrivateImportDatabase("postgresql://postgres:synthetic@localhost:55332/postgres", "test")).not.toThrow();
  });
  it("unwraps all collections, preserves source inputs and only normalizes known activity time/units", async () => {
    const prepared = await plan(); const prototype = prepared.batches.find((batch) => batch.provider === "prototype")!;
    expect(prototype.result.activities[0]).toMatchObject({ startAt: "2026-01-02T07:00:00.000Z", durationSeconds: 1200, distanceMeters: 1500 });
    expect(prototype.result.clinicalRecords.map((record) => record.kind)).toEqual(expect.arrayContaining(["condition", "goal", "preference", "archive"]));
    expect(prototype.result.rawRecords.some((record) => record.kind === "prototype_export_envelope")).toBe(true);
    expect(prototype.result.rawRecords.filter((record) => record.kind === "prototype_entity")).toHaveLength(12);
    expect(prototype.result.metrics).toEqual([]); // Profile weight has no observed date.
    expect(prototype.result.quarantined).toEqual([]);
    expect(prototype.healthEvents).toHaveLength(1);
    const sheet = prepared.batches.find((batch) => batch.provider === "sheet")!;
    expect(sheet.result.rawRecords.some((record) => record.kind === "sleep_workbook_archive")).toBe(true);
    expect(sheet.rowReconciliation).toEqual(expect.arrayContaining([expect.objectContaining({ row: 2, status: "normalized", archivedInOriginalWorkbook: true })]));
    expect(sheet.result.entries.map((entry) => [entry.kind, entry.date])).toEqual([["day", "2026-01-01"], ["night", "2026-01-02"]]);
    expect((await plan()).batches.map((batch) => batch.requestId)).toEqual(prepared.batches.map((batch) => batch.requestId));
  });
});

const testUrl = process.env.LIFEHINT_TEST_DATABASE_URL;
if (testUrl) assertPrivateImportDatabase(testUrl, "test");
const db = testUrl ? postgres(testUrl, { prepare: false, max: 1 }) : null;
const ownerId = crypto.randomUUID(); const otherId = crypto.randomUUID(); const episodeOwnerId = crypto.randomUUID(); const replayOwnerId=crypto.randomUUID();
beforeAll(async () => {
  if (!db) return;
  await db`insert into auth.users(id,aud,role,email) values(${ownerId},'authenticated','authenticated',${`${ownerId}@synthetic.test`}),(${otherId},'authenticated','authenticated',${`${otherId}@synthetic.test`}),(${episodeOwnerId},'authenticated','authenticated',${`${episodeOwnerId}@synthetic.test`}),(${replayOwnerId},'authenticated','authenticated',${`${replayOwnerId}@synthetic.test`})`;
  await db`insert into public.profiles(user_id,is_demo,display_name) values(${ownerId},false,'import-persistence-synthetic'),(${otherId},false,'import-persistence-synthetic'),(${episodeOwnerId},false,'import-persistence-synthetic'),(${replayOwnerId},false,'import-persistence-synthetic')`;
});
afterAll(async () => { if (db) { try { const jobs = await db`select message_id from private.jobs where user_id in (${ownerId},${otherId},${episodeOwnerId},${replayOwnerId})`; for (const job of jobs) if (job.message_id) await db`select pgmq.delete('lifehint_jobs',${job.message_id}::bigint)`; await db`delete from auth.users where id in (${ownerId},${otherId},${episodeOwnerId},${replayOwnerId})`; } finally { await db.end(); } } });
describe.skipIf(!db)("private import persistence on isolated test database", () => {
  it('does not recreate retired clinical source rows or their direct raw copies',async()=>{
    const id=crypto.randomUUID();await db!`insert into auth.users(id,email) values(${id},${id+'@synthetic.test'})`;await db!`insert into public.profiles(user_id,is_demo) values(${id},false)`;
    try{
      const prepared=await plan(),retired=prepared.batches[1].result.clinicalRecords.find(record=>record.kind==='archive')!;
      await db!`insert into private.clinical_source_retirements(user_id,source_provider,external_id) values(${id},'prototype',${retired.source.externalId!})`;
      await persistPrivateImports(db!,id,prepared);
      expect(await db!`select id from public.clinical_records where user_id=${id} and external_id=${retired.source.externalId!}`).toHaveLength(0);
      expect(await db!`select id from public.raw_records where user_id=${id} and source_provider='prototype' and external_id=${retired.source.externalId!}`).toHaveLength(0);
      const [envelope]=await db!`select data from public.raw_records where user_id=${id} and data->>'kind'='prototype_export_envelope'`;
      expect(envelope.data.payload.rows[0].export.profile).toEqual([]);
      expect(envelope.data.payload.rows[0].export.health_details).toEqual(wrapped.rows[0].export.health_details);
      expect((await db!`select id from public.clinical_records where user_id=${id} and kind='condition'`).length).toBeGreaterThan(0);
    }finally{await db!`delete from auth.users where id=${id}`;}
  });
  it('keeps shared retired illness raw evidence and accepts a changed event source without recreating its clinical copy',async()=>{
    const id=crypto.randomUUID();await db!`insert into auth.users(id,email) values(${id},${id+'@synthetic.test'})`;await db!`insert into public.profiles(user_id,is_demo) values(${id},false)`;
    try{
      const episode={id:'synthetic-retired-episode',illness_type:'Syntetisk beholdt hendelse',onset_date:'2026-02-01',notes:'Syntetisk opprinnelig'};
      const wrap=(row:typeof episode)=>({rows:[{export:{illness_episode:[row]}}]});
      const initial=await plan(42,wrap(episode));await persistPrivateImports(db!,id,initial);
      const external=initial.batches[1].healthEvents[0].source.externalId!;
      await db!`insert into private.clinical_source_retirements(user_id,source_provider,external_id) values(${id},'prototype',${external})`;
      await db!`delete from public.clinical_records where user_id=${id} and external_id=${external}`;
      const changed=await plan(42,wrap({...episode,notes:'Syntetisk oppdatert hendelse'}));
      await persistPrivateImports(db!,id,changed);
      expect(await db!`select id from public.clinical_records where user_id=${id} and external_id=${external}`).toHaveLength(0);
      const [event]=await db!`select notes from public.health_events where user_id=${id} and source->>'externalId'=${external}`;
      expect(event.notes).toBe('Syntetisk oppdatert hendelse');
      const [raw]=await db!`select data from public.raw_records where user_id=${id} and external_id=${external}`;
      expect(raw.data.payload.original.notes).toBe(event.notes);
      const [envelope]=await db!`select data from public.raw_records where user_id=${id} and data->>'kind'='prototype_export_envelope'`;
      expect(envelope.data.payload.rows[0].export.illness_episode[0].notes).toBe(event.notes);
    }finally{await db!`delete from auth.users where id=${id}`;}
  });
  it('preserves manually edited imported events on unchanged and changed source replay',async()=>{
    const episode={id:'synthetic-manual-event-replay',illness_type:'Syntetisk kildehendelse',onset_date:'2026-02-01',recovery_date:'2026-02-03',notes:'Original syntetisk kildetekst'};
    const wrap=(value:typeof episode)=>({rows:[{export:{illness_episode:[value]}}]});
    const first=await plan(42,wrap(episode));await persistPrivateImports(db!,replayOwnerId,first);
    const externalId=first.batches[1].healthEvents[0].source.externalId!;
    const [original]=await db!`select * from public.health_events where user_id=${replayOwnerId} and source->>'externalId'=${externalId}`;
    const before=eventView(original);
    await db!.begin(tx=>updateHealthEventWithInsightsTx(tx,replayOwnerId,before.id,{type:before.type,title:before.title,startDate:before.startDate,endDate:before.endDate,notes:'Manuelt rettet syntetisk beskrivelse',symptoms:[{code:'synthetic-added',label:'Syntetisk tilføyd symptom'}],factors:before.factors??[],actions:before.actions??[],expectedRevision:1,requestId:crypto.randomUUID()}));
    const [edited]=await db!`select * from public.health_events where user_id=${replayOwnerId} and id=${before.id}`;
    const retry=structuredClone(first);for(const batch of retry.batches)batch.requestId=crypto.randomUUID();await persistPrivateImports(db!,replayOwnerId,retry);
    const [identical]=await db!`select * from public.health_events where user_id=${replayOwnerId} and id=${before.id}`;
    expect(identical.notes).toBe(edited.notes);expect(identical.symptoms).toEqual(edited.symptoms);expect(identical.revision).toBe(edited.revision);expect(identical.import_conflict).toBeNull();
    const changed=await plan(42,wrap({...episode,notes:'Ny syntetisk kildetekst'}));await persistPrivateImports(db!,replayOwnerId,changed);
    const [conflicted]=await db!`select * from public.health_events where user_id=${replayOwnerId} and id=${before.id}`;
    expect(conflicted.notes).toBe(edited.notes);expect(conflicted.symptoms).toEqual(edited.symptoms);expect(conflicted.source).toEqual(edited.source);
    expect(conflicted.import_conflict).toMatchObject({notes:'Ny syntetisk kildetekst'});
    const again=structuredClone(changed);for(const batch of again.batches)batch.requestId=crypto.randomUUID();await persistPrivateImports(db!,replayOwnerId,again);
    const [replayed]=await db!`select revision,import_conflict from public.health_events where user_id=${replayOwnerId} and id=${before.id}`;expect(replayed).toEqual({revision:conflicted.revision,import_conflict:conflicted.import_conflict});
    const [audit]=await db!`select before_record from public.source_revisions where user_id=${replayOwnerId} and record_table='health_events' and record_id=${before.id} order by known_at,id limit 1`;expect(audit.before_record.notes).toBe(episode.notes);
  });
  it("retains a manual clinical correction and queues changed import content for review", async () => {
    const ownerId=replayOwnerId;
    const wrap=(name:string)=>({rows:[{export:{health_details:[{id:"synthetic-clinical-replay",detail_type:"condition",name}]}}]});
    const first=await plan(42,wrap("Syntetisk opprinnelig"));await persistPrivateImports(db!,ownerId,first);
    const externalId=first.batches[1].result.clinicalRecords[0].source.externalId!;
    const [old]=await db!`select * from public.clinical_records where user_id=${ownerId} and external_id=${externalId}`;
    await db!.begin(tx=>saveHealthRecordTx(tx,ownerId,{kind:"condition",name:"Syntetisk manuell rettelse",notes:"Bevar"},old.id,old.revision));
    const unchangedSource=structuredClone(first);for(const batch of unchangedSource.batches)batch.requestId=crypto.randomUUID();await persistPrivateImports(db!,ownerId,unchangedSource);
    const [untouched]=await db!`select needs_review,import_conflict,revision from public.clinical_records where user_id=${ownerId} and id=${old.id}`;
    expect(untouched).toMatchObject({needs_review:false,import_conflict:null,revision:2});
    const changed=await plan(42,wrap("Syntetisk endret import"));await persistPrivateImports(db!,ownerId,changed);
    const [saved]=await db!`select id,revision,data,source_provider,external_id,needs_review,import_conflict from public.clinical_records where user_id=${ownerId} and id=${old.id}`;
    expect(saved).toMatchObject({id:old.id,data:{name:"Syntetisk manuell rettelse",notes:"Bevar",details:{original:{name:"Syntetisk opprinnelig"}}},source_provider:"prototype",external_id:externalId,needs_review:true,import_conflict:{data:{name:"Syntetisk endret import"}}});
    const replay=structuredClone(changed);for(const batch of replay.batches)batch.requestId=crypto.randomUUID();await persistPrivateImports(db!,ownerId,replay);
    expect((await db!`select revision from public.clinical_records where user_id=${ownerId} and id=${old.id}`)[0].revision).toBe(saved.revision);
  });
  it("persists sources/provenance and receipts once without replacing manual entries or leaking owners", async () => {
    const prepared = await plan();
    await db!`insert into public.daily_entries(user_id,date,kind,note) values(${ownerId},'2026-01-01','day','Syntetisk manuelt notat')`;
    await persistPrivateImports(db!, ownerId, prepared);
    const before = await db!`select id,known_at from public.raw_records where user_id=${ownerId} order by id`;
    await persistPrivateImports(db!, ownerId, prepared);
    expect(await db!`select id,known_at from public.raw_records where user_id=${ownerId} order by id`).toEqual(before);
    const [manual] = await db!`select note,source from public.daily_entries where user_id=${ownerId} and date='2026-01-01' and kind='day'`;
    expect(manual).toMatchObject({ note: "Syntetisk manuelt notat", source: { provider: "manual" } });
    expect(await db!`select id from public.import_runs where user_id=${ownerId} and status='succeeded'`).toHaveLength(2);
    expect(await db!`select request_id from private.request_receipts where user_id=${ownerId} and operation='private_import'`).toHaveLength(2);
    expect((await db!`select id from public.provenance where user_id=${ownerId}`).length).toBeGreaterThan(0);
    expect(await db!`select id from public.raw_records where user_id=${otherId}`).toHaveLength(0);
    const [night] = await db!`select source,note from public.daily_entries where user_id=${ownerId} and date='2026-01-02' and kind='night'`;
    expect(night.source.provider).toBe("sheet");
    expect(night.note).toBe("Syntetisk nattnotat");
    expect(await db!`select id from public.entry_revisions where user_id=${ownerId} and snapshot->'source'->>'provider'='sheet'`).toHaveLength(1);
  });
  it("revises only the matching import source while preserving Garmin, journal revisions and unchanged known-at", async () => {
    const initial = await plan(); const metric = initial.batches[0].result.metrics.find((value) => value.code === "hrv_overnight")!;
    await db!`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone) values(${ownerId},${metric.date},${metric.code},999,'ms','{"provider":"garmin"}','garmin',${metric.source.externalId!},'Europe/Paris')`;
    const [before] = await db!`select id,known_at from public.daily_metrics where user_id=${ownerId} and source_provider='sheet' and code='hrv_overnight'`;
    const revised = await plan(43); await persistPrivateImports(db!, ownerId, revised);
    const rows = await db!`select source_provider,value from public.daily_metrics where user_id=${ownerId} and code='hrv_overnight' order by source_provider`;
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ source_provider: "garmin", value: 999 }), expect.objectContaining({ source_provider: "sheet", value: 43 })]));
    const [changed] = await db!`select known_at from public.daily_metrics where user_id=${ownerId} and id=${before.id}`;
    expect(changed.known_at).not.toEqual(before.known_at);
    expect(await db!`select id from public.source_revisions where user_id=${ownerId} and record_table='daily_metrics' and record_id=${before.id}`).toHaveLength(1);
    const replay = structuredClone(revised); replay.importedAt = "2026-10-23T11:00:00Z"; for (const batch of replay.batches) batch.requestId = crypto.randomUUID();
    await persistPrivateImports(db!, ownerId, replay);
    const [same] = await db!`select known_at from public.daily_metrics where user_id=${ownerId} and id=${before.id}`;
    expect(same.known_at).toEqual(changed.known_at);
    expect(await db!`select id from public.entry_revisions where user_id=${ownerId}`).toHaveLength(1);
  });
  it("closes revised source episodes with audit/knowledge metadata and leaves manual/other owners untouched", async () => {
    const episode = { id: "synthetic-revisable-episode", illness_type: "Syntetisk opprinnelig tittel", onset_date: "2026-01-01", recovery_date: null as string | null, notes: "Syntetisk originalnotat" };
    const wrapEpisode = (value: typeof episode) => ({ rows: [{ export: { illness_episode: [value] } }] });
    const first = await plan(42, wrapEpisode(episode)); const externalId = first.batches[1].healthEvents[0].source.externalId!;
    await db!`insert into public.health_events(user_id,type,title,start_date,notes,source) values(${episodeOwnerId},'illness','Syntetisk manuell hendelse','2026-01-01','Behold manuelt',${db!.json({ provider: "manual", externalId })}),(${otherId},'illness','Syntetisk annen eier','2026-01-01','Behold annen eier',${db!.json({ provider: "prototype", externalId })})`;
    await persistPrivateImports(db!, episodeOwnerId, first);
    const [open] = await db!`select id,end_date,source from public.health_events where user_id=${episodeOwnerId} and source->>'provider'='prototype'`;
    expect(open.end_date).toBeNull(); expect(open.source.importedAt).toBe("2026-10-23T10:00:00.000Z");
    await db!`insert into public.insight_snapshots(user_id,date,data,input_version) values(${episodeOwnerId},'2026-06-01','{"synthetic":true}','synthetic-before-recovery')`;
    const revisedEpisode = { ...episode, illness_type: "Syntetisk revidert tittel", onset_date: "2026-01-02", recovery_date: "2026-01-03", notes: "Syntetisk revidert notat" };
    const revised = await plan(42, wrapEpisode(revisedEpisode), "2026-10-23T11:00:00Z");
    await persistPrivateImports(db!, episodeOwnerId, revised);
    const [closed] = await db!`select id,title,start_date::text,end_date::text,notes,source from public.health_events where user_id=${episodeOwnerId} and source->>'provider'='prototype'`;
    expect(closed).toMatchObject({ id: open.id, title: "Syntetisk revidert tittel", start_date: "2026-01-02", end_date: "2026-01-03", notes: "Syntetisk revidert notat", source: { provider: "prototype", externalId, importedAt: open.source.importedAt } });
    expect(closed.source.knownAt).not.toBe(open.source.knownAt);
    const [snapshot] = await db!`select superseded from public.insight_snapshots where user_id=${episodeOwnerId} and input_version='synthetic-before-recovery'`; expect(snapshot.superseded).toBe(true);
    const jobsBeforeReplay = await db!`select id,message_id from private.jobs where user_id=${episodeOwnerId} and kind='insights' and payload->>'date'='2026-06-01' and status in ('queued','running')`; expect(jobsBeforeReplay).toHaveLength(1);
    expect(await db!`select id from public.health_events where user_id=${episodeOwnerId} and id=${closed.id} and start_date<='2026-06-01' and (end_date is null or end_date>='2026-06-01')`).toHaveLength(0);
    const revisions = await db!`select before_record->'data'->'payload'->'original' as before_source,after_record->'data'->'payload'->'original' as after_source from public.source_revisions where user_id=${episodeOwnerId} and record_table='raw_records' and after_record->>'external_id'=${externalId}`;
    expect(revisions).toHaveLength(1); expect(revisions[0]).toMatchObject({ before_source: { recovery_date: null }, after_source: { recovery_date: "2026-01-03" } });
    for (const job of jobsBeforeReplay) { if (job.message_id) await db!`select pgmq.delete('lifehint_jobs',${job.message_id}::bigint)`; await db!`update private.jobs set status='succeeded',message_id=null where user_id=${episodeOwnerId} and id=${job.id}`; }
    const replay = structuredClone(revised); replay.importedAt = "2026-10-23T12:00:00Z"; for (const batch of replay.batches) batch.requestId = crypto.randomUUID();
    await persistPrivateImports(db!, episodeOwnerId, replay);
    const [unchanged] = await db!`select source from public.health_events where user_id=${episodeOwnerId} and id=${closed.id}`; expect(unchanged.source).toEqual(closed.source);
    expect(await db!`select id from private.jobs where user_id=${episodeOwnerId} and kind='insights' and payload->>'date'='2026-06-01' and status in ('queued','running')`).toHaveLength(0);
    const [manual] = await db!`select notes from public.health_events where user_id=${episodeOwnerId} and source->>'provider'='manual'`; expect(manual.notes).toBe("Behold manuelt");
    const [other] = await db!`select notes,end_date from public.health_events where user_id=${otherId} and source->>'externalId'=${externalId}`; expect(other).toMatchObject({ notes: "Behold annen eier", end_date: null });
  });
});
