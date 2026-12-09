import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getDb, type Transaction } from "../src/server/db";
import { garminWeightKilograms } from "../src/integrations/garmin";
import { utcTimestamp } from "../src/integrations/types";
import { invalidateAndScheduleInsightsTx } from "../src/server/insight-refresh";
import { loadLocalEnv } from "./env";
import { assertPrivateImportDatabase } from "./import-private";

export async function backfillGarminWeightTx(tx: Transaction, ownerEmail: string, apply: boolean) {
  const [owner] = await tx`select p.user_id from public.profiles p join auth.users u on u.id=p.user_id
    where lower(u.email)=${ownerEmail} and not p.is_demo for update of p`;
  if (!owner) throw new Error("Configured local owner is missing");
  const stored = await tx`select m.id, m.date::text, m.value, m.external_id, m.observed_at, r.data
    from public.daily_metrics m
    join public.raw_records r on r.user_id=m.user_id and r.source_provider=m.source_provider
      and r.external_id=m.external_id and r.observed_at=m.observed_at
    where m.user_id=${owner.user_id} and m.source_provider='garmin' and m.source->>'provider'='garmin'
      and m.code='weight' and m.unit='kg' and m.value >= 1000
      and r.data->>'kind'='weight_measurement' and r.data->>'localDate'=m.date::text
      and exists (select 1 from public.provenance p where p.user_id=m.user_id
        and p.target_table='daily_metrics' and p.target_id=m.id and p.raw_record_id=r.id)
    for update of m, r`;
  const candidates = stored.flatMap(row => {
    const payload = row.data.payload;
    const at = utcTimestamp(payload?.timestampGMT);
    const observedAt = row.observed_at instanceof Date ? row.observed_at.toISOString() : utcTimestamp(row.observed_at);
    const value = garminWeightKilograms(payload?.weight);
    if (value === null || value === row.value || row.value !== payload?.weight || row.date !== payload?.calendarDate
      || !at || row.external_id !== `weight:${at}` || observedAt !== at) return [];
    return [{ id: row.id, previous: row.value, value }];
  });
  if (!apply || !candidates.length) return { apply, matched: candidates.length, corrected: 0 };

  // The source revision trigger records the old value and sets known_at for the
  // correction while keeping the original measurement and import timestamps.
  const changed = await tx`update public.daily_metrics m
    set value=c.value, updated_at=now()
    from jsonb_to_recordset(${tx.json(candidates as never)}) as c(id uuid, previous double precision, value double precision)
    where m.user_id=${owner.user_id} and m.id=c.id and m.value=c.previous
    returning m.date::text`;
  await invalidateAndScheduleInsightsTx(tx, owner.user_id, changed.map(row => String(row.date)));
  return { apply, matched: candidates.length, corrected: changed.length };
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
    const report = await db.begin(tx => backfillGarminWeightTx(tx, email, args[0] === "--apply"));
    console.log(JSON.stringify(report));
  } finally {
    await db.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error("Garmin weight backfill stopped before completion. Check the local LifeHint configuration.");
    process.exitCode = 1;
  });
}
