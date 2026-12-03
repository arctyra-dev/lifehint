import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { z } from "zod";
import { repdbImageUrl, type Exercise } from "../src/domain/exercises";
import { loadLocalEnv } from "./env";

export interface PreparedExerciseImport {
  schemaVersion: number;
  retrievedAt: string;
  hash: string;
  metadata: Record<string, unknown>;
  records: { exercise: Omit<Exercise, "id">; raw: Record<string, unknown> }[];
}

export const REPDB_CREDIT: Exercise["credit"] = {
  label: "RepDB", url: "https://exercise-dataset.com/",
  licenseName: "RepDB Free License v1.0",
  licenseUrl: "https://github.com/RepDB/exercise-dataset/blob/main/LICENSE-DATA.md",
};
const aliases: Record<string, string[]> = {
  "bench-press": ["Benkpress"], "squat": ["Knebøy"], "deadlift": ["Markløft"],
  "lunge": ["Utfall"], "dumbbell-shoulder-press": ["Skulderpress med manualer"],
  "seated-cable-row": ["Sittende kabelroing"], "lat-pulldown": ["Nedtrekk"], "plank": ["Planke"],
};
const nullableText = z.string().max(2000).nullable().optional();
const strings = z.array(z.string().max(10000)).max(100).nullish();
const sourceRecordSchema = z.object({
  id:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,199}$/), name_en:z.string().min(1).max(160),
  description_en:z.string().max(20000).nullish(), instructions_en:strings, tips_en:strings,
  category:nullableText, equipment:nullableText, primary_muscles:strings, secondary_muscles:strings,
  body_part:nullableText, force_type:nullableText, mechanic:nullableText, difficulty:nullableText,
  goals:strings, tags:strings, met:z.number().finite().nonnegative().nullable().optional(),
  variation_group:nullableText, is_unilateral:z.boolean().nullish(), is_bodyweight:z.boolean().nullish(),
  images:z.object({flat:z.object({start:z.string().optional(),peak:z.string().optional(),main:z.string().optional()}).strict().optional()}).strict().nullish(),
}).passthrough();

export function prepareRepdbImport(raw: unknown, retrievedAt = new Date()): PreparedExerciseImport {
  const input = z.object({schema_version:z.literal(3),exercises:z.array(sourceRecordSchema).min(1).max(10000)}).passthrough().parse(raw);
  const ids = new Set<string>();
  const records = input.exercises.map(record => {
    if (ids.has(record.id)) throw new Error("Duplicate RepDB source ID.");
    ids.add(record.id);
    const exercise: Omit<Exercise,"id"> = {
      name:record.name_en, aliases:aliases[record.id] ?? [], language:"en", description:record.description_en ?? "",
      instructions:record.instructions_en ?? [],tips:record.tips_en ?? [],category:record.category ?? null,equipment:record.equipment ?? null,
      primaryMuscles:record.primary_muscles ?? [],secondaryMuscles:record.secondary_muscles ?? [],bodyPart:record.body_part ?? null,
      forceType:record.force_type ?? null,mechanic:record.mechanic ?? null,difficulty:record.difficulty ?? null,
      goals:record.goals ?? [],tags:record.tags ?? [],met:record.met ?? null,variationGroup:record.variation_group ?? null,
      isUnilateral:record.is_unilateral ?? null,isBodyweight:record.is_bodyweight ?? null,
      media:(["start","peak","main"] as const).flatMap(position => {
        const value=record.images?.flat?.[position]; return value ? [{url:repdbImageUrl(value),position}] : [];
      }),source:"repdb",sourceId:record.id,credit:REPDB_CREDIT,
    };
    return {exercise,raw:record};
  });
  const metadata=Object.fromEntries(Object.entries(input).filter(([key])=>key!=="exercises"));
  return {schemaVersion:input.schema_version,retrievedAt:retrievedAt.toISOString(),hash:createHash("sha256").update(JSON.stringify(raw)).digest("hex"),metadata,records};
}
export function assertExerciseImportTarget(options: {root:string;inputPath:string;databaseUrl:string;projectId:string}): void {
  const inside=relative(resolve(options.root,".local"),resolve(options.inputPath));
  const url=new URL(options.databaseUrl);
  if(options.projectId!=="lifehint-local" || !inside || isAbsolute(inside) || inside===".." || inside.startsWith(`..${sep}`)
    || !["postgres:","postgresql:"].includes(url.protocol) || !["localhost","127.0.0.1","[::1]"].includes(url.hostname)
    || !["55322","55332"].includes(url.port) || url.pathname!=="/postgres" || url.username!=="postgres" || url.search || url.hash) {
    throw new Error("Exercise import requires ignored .local input and the LifeHint loopback database.");
  }
}

/** All validation is completed before the first write; dry run is the default. */
export async function importRepdbSnapshot(db: postgres.Sql, prepared: PreparedExerciseImport, options: {apply?:boolean} = {}) {
  if(!options.apply) return {applied:false,count:prepared.records.length,skippedCount:0,skippedSourceIds:[] as string[]};
  const normalized=(name:string)=>name.normalize("NFKC").toLocaleLowerCase("nb").replace(/\s+/g," ").trim();
  const records=[...prepared.records].sort((left,right)=>{
    const leftKey=`${normalized(left.exercise.name)}\0${left.exercise.sourceId}`;
    const rightKey=`${normalized(right.exercise.name)}\0${right.exercise.sourceId}`;
    return leftKey<rightKey?-1:leftKey>rightKey?1:0;
  });
  let count=0;
  const skippedSourceIds:string[]=[];
  await db.begin(async tx => {
    // Serializing operator imports also prevents source-row update cycles when
    // two snapshots rename the same IDs. Creators only need the shared name lock.
    await tx`select pg_advisory_xact_lock(hashtextextended('exercise:repdb-import',0))`;
    for(const record of records) {
      const {name,source,sourceId,...definition}=record.exercise;
      if(source!=="repdb" || !sourceId)throw new Error("Invalid prepared RepDB source identity.");
      const key=normalized(name);
      await tx`select pg_advisory_xact_lock(hashtextextended(${`exercise:community:${key}`},0))`;
      const [collision]=await tx`select id from public.exercises where normalized_name=${key} and (source<>${source} or source_id is distinct from ${sourceId}) limit 1`;
      if(collision){
        // Keep both the existing definition and provenance unchanged. The ignored
        // original snapshot remains the review source for this skipped record.
        skippedSourceIds.push(sourceId);
        continue;
      }
      const [row]=await tx`insert into public.exercises(name,normalized_name,source,source_id,definition)
        values(${name},${key},${source},${sourceId},${tx.json(definition)})
        on conflict(source,source_id) where source_id is not null do update set name=excluded.name,normalized_name=excluded.normalized_name,definition=excluded.definition,updated_at=clock_timestamp() returning id`;
      await tx`insert into private.exercise_sources(exercise_id,schema_version,snapshot_hash,retrieved_at,raw_record,source_metadata,license)
        values(${row.id},${prepared.schemaVersion},${prepared.hash},${prepared.retrievedAt},${tx.json(record.raw as postgres.JSONValue)},${tx.json(prepared.metadata as postgres.JSONValue)},${tx.json(REPDB_CREDIT)})
        on conflict(exercise_id) do update set schema_version=excluded.schema_version,snapshot_hash=excluded.snapshot_hash,retrieved_at=excluded.retrieved_at,raw_record=excluded.raw_record,source_metadata=excluded.source_metadata,license=excluded.license,imported_at=clock_timestamp()`;
      count++;
    }
  });
  return {applied:true,count,skippedCount:skippedSourceIds.length,skippedSourceIds};
}

async function main() {
  const args=process.argv.slice(2),paths:string[]=[];
  let apply=false,retrievedAt=new Date();
  for(let index=0;index<args.length;index++){
    const arg=args[index];
    if(arg==="--apply"&&!apply)apply=true;
    else if(arg==="--retrieved-at")retrievedAt=new Date(z.string().datetime().parse(args[++index]));
    else if(arg.startsWith("--"))throw new Error("Unsupported import option.");
    else paths.push(arg);
  }
  if(paths.length!==1)throw new Error("Usage: pnpm exec tsx scripts/import-exercises.ts .local/path/exercises.json [--apply] [--retrieved-at ISO]");
  const root=realpathSync(resolve(fileURLToPath(new URL("..",import.meta.url)))),inputPath=realpathSync(resolve(paths[0]));
  loadLocalEnv(root);
  const config=readFileSync(resolve(root,"supabase/config.toml"),"utf8");
  const projectId=/^project_id\s*=\s*"([^"]+)"/m.exec(config)?.[1] ?? "";
  const databaseUrl=process.env.DATABASE_URL ?? "";
  assertExerciseImportTarget({root,inputPath,databaseUrl,projectId});
  execFileSync("git",["check-ignore","--quiet","--",inputPath],{cwd:root,stdio:"ignore",windowsHide:true});
  const bytes=readFileSync(inputPath);
  const prepared=prepareRepdbImport(JSON.parse(bytes.toString("utf8")),retrievedAt);
  prepared.hash=createHash("sha256").update(bytes).digest("hex");
  if(!apply) { console.log(`Dry run: ${prepared.records.length} RepDB definitions validated. No writes. Use --apply to import.`); return; }
  const db=postgres(databaseUrl,{max:1,prepare:false});
  try { const result=await importRepdbSnapshot(db,prepared,{apply:true}); console.log(`Imported ${result.count} RepDB definitions; skipped ${result.skippedCount} exact-name conflicts for review. Source metadata retained privately; original snapshot remains in ignored .local.`); }
  finally { await db.end(); }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(()=>{console.error("Exercise import failed. Check the private input, schema, media paths and LifeHint local database. No source content was logged.");process.exitCode=1;});
