import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "./env";
import { assertPrivateImportDatabase } from "./import-private";
import { getDb, type Transaction } from "../src/server/db";
import { invalidateAndScheduleInsightsTx } from "../src/server/insight-refresh";
import { garminAdditionalMetrics, garminOvernightPulse } from "../src/integrations/garmin";
import type { Metric } from "../src/contracts";
import type { RawRecord } from "../src/integrations/types";

export async function backfillGarminMeasurementsTx(tx: Transaction, ownerEmail: string, apply: boolean) {
  const [owner] = await tx`select p.user_id from public.profiles p join auth.users u on u.id=p.user_id
    where lower(u.email)=${ownerEmail} and not p.is_demo for update of p`;
  if (!owner) throw new Error("Configured local owner is missing");
  const raws = await tx`select id, external_id, imported_at, data from public.raw_records
    where user_id=${owner.user_id} and source_provider='garmin'
      and data->>'kind' in ('summary','sleep','heart_rate')`;
  const sourceRecords: RawRecord[] = raws.map(raw => ({
    kind: raw.data.kind, externalId: raw.external_id, payload: raw.data.payload, localDate: raw.data.localDate,
  }));
  const heartRates = sourceRecords.filter(raw => raw.kind === "heart_rate");
  const candidates = sourceRecords.flatMap((raw, index) => {
    const recordedAt = new Date(raws[index].imported_at).toISOString();
    const metrics: (Metric & { rawDependencies?: string[] })[] = garminAdditionalMetrics(raw, recordedAt);
    if (raw.kind === "sleep") {
      const overnightPulse = garminOvernightPulse(raw, heartRates, recordedAt);
      if (overnightPulse) metrics.push(overnightPulse);
    }
    return metrics.map(metric => ({
      raw_id: raws[index].id, code: metric.code, date: metric.date, label: metric.label,
      value: metric.value, unit: metric.unit, quality: metric.quality, dependencies: metric.rawDependencies ?? [],
    }));
  });
  const availability: Record<string, number> = {};
  for (const metric of candidates) availability[metric.code] = (availability[metric.code] ?? 0) + 1;
  if (!apply || !candidates.length) return { apply, availability, inserted: 0 };

  const inserted = await tx`with candidates as (
    select * from jsonb_to_recordset(${tx.json(candidates as never)}) as m(
      raw_id uuid,date date,code text,label text,value double precision,unit text,quality text,dependencies text[])
  ), added as (
    insert into public.daily_metrics (user_id,date,code,label,value,unit,data,source,source_provider,external_id,observed_at,local_time_zone,imported_at)
    select r.user_id,m.date,m.code,m.label,m.value,m.unit,jsonb_build_object('quality',m.quality),
      jsonb_build_object('provider','garmin','externalId',r.external_id),'garmin',r.external_id,r.observed_at,r.data->>'timeZone',r.imported_at
    from candidates m
    join public.raw_records r on r.id=m.raw_id and r.user_id=${owner.user_id} and r.source_provider='garmin'
    where nullif(r.data->>'timeZone','') is not null
    on conflict (user_id,source_provider,external_id,code) do nothing
    returning id,user_id,external_id,date,code
  ), linked as (
    insert into public.provenance (user_id,raw_record_id,target_table,target_id,data)
    select m.user_id,r.id,'daily_metrics',m.id,jsonb_build_object('provider','garmin','externalId',r.external_id)
    from added m
    join public.raw_records primary_raw on primary_raw.user_id=m.user_id and primary_raw.source_provider='garmin' and primary_raw.external_id=m.external_id
    join candidates c on c.raw_id=primary_raw.id and c.code=m.code
    join public.raw_records r on r.user_id=m.user_id and r.source_provider='garmin'
      and (r.id=primary_raw.id or r.external_id=any(c.dependencies))
  )
  select date::text as date,count(*)::int as total from added group by date`;
  await invalidateAndScheduleInsightsTx(tx, owner.user_id, inserted.map(row => String(row.date)));
  return { apply, availability, inserted: inserted.reduce((total, row) => total + Number(row.total), 0) };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !["--dry-run", "--apply"].includes(args[0])) throw new Error("Choose --dry-run or --apply");
  if (!/^project_id\s*=\s*"lifehint-local"/m.test(readFileSync(new URL("../supabase/config.toml", import.meta.url), "utf8"))) throw new Error("Unexpected LifeHint project");
  loadLocalEnv();
  assertPrivateImportDatabase(process.env.DATABASE_URL ?? "");
  const email = process.env.LIFEHINT_OWNER_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error("Missing trusted owner configuration");
  const db = getDb();
  try {
    const report = await db.begin(tx => backfillGarminMeasurementsTx(tx, email, args[0] === "--apply"));
    console.log(JSON.stringify(report));
  } finally {
    await db.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error("Garmin backfill stopped before completion. Check the local LifeHint configuration.");
    process.exitCode = 1;
  });
}
