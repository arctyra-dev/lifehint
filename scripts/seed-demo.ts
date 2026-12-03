import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "./env";
import { assertTestDatabase } from "./local";

export async function seedDemo(test = false) {
  if (!test) loadLocalEnv();
  const testEnv = test ? JSON.parse(readFileSync(".local/test-env.json", "utf8")) as { databaseUrl: string; apiUrl: string; serviceKey: string } : null;
  const databaseUrl = testEnv?.databaseUrl ?? process.env.DATABASE_URL;
  const apiUrl = testEnv?.apiUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = testEnv?.serviceKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!databaseUrl || !apiUrl || !serviceKey) throw new Error("Run local setup first; local credentials are missing.");
  const dbAddress = new URL(databaseUrl);
  if (test) assertTestDatabase(databaseUrl);
  else if (!["127.0.0.1", "localhost"].includes(dbAddress.hostname) || dbAddress.port !== "55322") throw new Error("Demo seed is restricted to LifeHint's local database.");
  const apiAddress = new URL(apiUrl);
  if (!["127.0.0.1", "localhost"].includes(apiAddress.hostname) || apiAddress.port !== (test ? "55331" : "55321")) throw new Error("Demo auth must use LifeHint's matching local API.");
  const db = postgres(databaseUrl, { max: 2, prepare: false });
  const admin = createClient(apiUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const dateAt = (offset: number) => new Date(Date.parse(`${today}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
  const users: { id: string; email: string }[] = [];
  try {
    const list = await admin.auth.admin.listUsers({ perPage: 1000 });
    if (list.error) throw new Error("Could not inspect local demo identities.");
    for (const [index, email] of ["demo@lifehint.test", "other@lifehint.test"].entries()) {
      let user = list.data.users.find(value => value.email === email);
      if (!user) {
        const created = await admin.auth.admin.createUser({ email, email_confirm: true });
        if (created.error || !created.data.user) throw new Error("Could not create the local synthetic demo identity.");
        user = created.data.user;
      }
      const id = user.id;
      const [existing] = await db`select is_demo from public.profiles where user_id=${id}`;
      if (existing && !existing.is_demo) throw new Error("Refusing to seed over a non-demo profile.");
      await db`insert into public.profiles(user_id,display_name,time_zone,is_demo,ai_consent,auto_log) values(${id},${index === 0 ? "Alex" : "Testbruker"},'Europe/Oslo',true,true,true) on conflict(user_id) do nothing`;
      users.push({ id, email });
      const [oldPlace] = await db`select id from public.places where user_id=${id} and name='Eksempelsted i Oslo' limit 1`;
      const [place] = oldPlace ? [oldPlace] : await db`insert into public.places(user_id,name,latitude,longitude,time_zone,favorite) values(${id},'Eksempelsted i Oslo',59.9139,10.7522,'Europe/Oslo',true) returning id`;
      const placeData = { name: "Eksempelsted i Oslo", latitude: 59.9139, longitude: 10.7522, timeZone: "Europe/Oslo" };
      const [version] = await db`insert into public.place_versions(user_id,place_id,version,data) values(${id},${place.id},1,${db.json(placeData)}) on conflict(user_id,place_id,version) do update set version=excluded.version returning id`;
      // This explicit synthetic stay makes demo weather meaningful without guessing real locations.
      await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) select ${id},${place.id},${version.id},${`${dateAt(-89)}T00:00:00Z`},${`${dateAt(1)}T00:00:00Z`},'both',true where not exists(select 1 from public.stays where user_id=${id} and place_version_id=${version.id} and confirmed)`;
      for (let offset = -89; offset <= 0; offset++) {
        const date = dateAt(offset); const wave = Math.sin((offset + index * 5) / 6); const disturbance = offset > -5 ? 1 : 0;
        const duration = Math.round((7.65 + wave * 0.35 - disturbance * 0.65) * 3600);
        const source = { provider: "demo", externalId: `synthetic:${date}`, importedAt: now.toISOString(), knownAt: now.toISOString(), label: "Syntetiske demodata" };
        const values: [string, string, number, string][] = [
          ["sleep_duration", "Søvnlengde", duration, "s"], ["sleep_score", "Søvnscore", Math.round(82 + wave * 5 - disturbance * 11), "score"],
          ["hrv_overnight", "HRV gjennom natten", Math.round(51 + wave * 4 - disturbance * 6), "ms"], ["resting_hr", "Hvilepuls", Math.round(56 - wave * 2 + disturbance * 3), "bpm"],
          ["body_battery_wake", "Body Battery ved oppvåkning", Math.round(79 + wave * 8 - disturbance * 12), "score"], ["stress_daily", "Daglig stress", Math.round(25 + wave * 4 + disturbance * 5), "score"],
          ["steps", "Skritt", Math.round(7800 + wave * 1900), "steps"]
        ];
        for (const [code, label, value, unit] of values) await db`insert into public.daily_metrics(user_id,date,code,value,unit,label,data,source,source_provider,external_id,observed_at,local_time_zone) values(${id},${date},${code},${value},${unit},${label},'{}',${db.json(source)},'demo',${`synthetic:${date}`},${`${date}T06:00:00Z`},'Europe/Oslo') on conflict(user_id,source_provider,external_id,code) do nothing`;
        const startAt = `${dateAt(offset - 1)}T21:45:00Z`; const endAt = new Date(Date.parse(startAt) + duration * 1000).toISOString();
        const sleepData = { deepSeconds: Math.round(duration * 0.17), lightSeconds: Math.round(duration * 0.58), remSeconds: Math.round(duration * 0.25), awakeSeconds: 840 };
        await db`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,duration_seconds,score,data,source,source_provider,external_id,local_time_zone) values(${id},${date},${startAt},${endAt},${duration},${values[1][2]},${db.json(sleepData)},${db.json(source)},'demo',${`synthetic-sleep:${date}`},'Europe/Oslo') on conflict(user_id,source_provider,external_id) do nothing`;
        if (offset % 3 === 0) await db`insert into public.activities(user_id,start_at,name,type,duration_seconds,distance_meters,data,source,source_provider,external_id,local_time_zone) values(${id},${`${date}T15:30:00Z`},'Rolig tur','walking',2700,4200,${db.json({ averageHeartRate: 104 })},${db.json(source)},'demo',${`synthetic-walk:${date}`},'Europe/Oslo') on conflict(user_id,source_provider,external_id) do nothing`;
        if (offset < 0 && offset % 11 !== 0) await db`insert into public.daily_entries(user_id,date,kind,energy,note,factors,symptoms,place_id,source) values(${id},${date},'day',${Math.max(1, Math.min(5, Math.round(4 + wave * 0.6 - disturbance)))},${offset % 7 === 0 ? "En rolig dag med litt tid ute. Syntetisk eksempel." : ""},${db.json(offset % 5 === 0 ? [{ code: "exercise", label: "Trening", value: true }] : [])},'[]',${place.id},${db.json(source)}) on conflict(user_id,date,kind) do nothing`;
      }
      const weather = { type: "forecast", source: "met", placeName: "Eksempelsted i Oslo", date: today, temperature: 8, cloudCover: 77, precipitation: 0.8, windSpeed: 3.2, coverage: 1, fetchedAt: now.toISOString(), label: "Syntetisk vær i demomodus" };
      await db`insert into public.weather_snapshots(user_id,date,place_version_id,data,input_version) select ${id},${today},${version.id},${db.json(weather)},'demo-v1' where not exists(select 1 from public.weather_snapshots where user_id=${id} and date=${today})`;
      const eventSource = { provider: "demo", label: "Syntetisk eksempel" };
      await db`insert into public.health_events(user_id,type,title,start_date,end_date,notes,source) select ${id},'other','En travel uke',${dateAt(-10)},${dateAt(-7)},'Syntetisk eksempel på en hendelse i tidslinjen.',${db.json(eventSource)} where not exists(select 1 from public.health_events where user_id=${id} and title='En travel uke')`;
      await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${id},'goal',${db.json({ name: "Jevnere søvnvaner", notes: "Syntetisk eksempel på et personlig mål.", source: eventSource })},'demo','synthetic-goal') on conflict(user_id,source_provider,external_id) do nothing`;
    }
    mkdirSync(".local", { recursive: true });
    writeFileSync(test ? ".local/test-demo-users.json" : ".local/demo-users.json", JSON.stringify({ users, generatedAt: now.toISOString(), today }), { mode: 0o600 });
    console.log(`Synthetic demo data ready for ${users.length} isolated users. Sign in with demo@lifehint.test via the local email inbox.`);
  } finally { await db.end(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) seedDemo(process.argv.includes("--test")).catch(() => { console.error("Demo seed failed. Verify the matching local stack and migrations; no private input was modified."); process.exitCode = 1; });
