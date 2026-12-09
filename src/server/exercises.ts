import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { exerciseCreateSchema, exerciseQuerySchema, repdbImageUrl, type Exercise, type ExerciseCreateInput, type ExercisePage, type ExerciseQuery } from "../domain/exercises";
import { withUser, type Transaction } from "./db";
import { HttpError } from "./validation";

const strings=z.array(z.string());
const nullableText=z.string().nullable();
// Strip unrecognized database fields: raw metadata can never leak by spreading a row.
const projectionSchema=z.object({
  id:z.string().uuid(),name:z.string(),aliases:strings,language:z.enum(["en","nb"]),description:z.string(),instructions:strings,tips:strings,
  category:nullableText,equipment:nullableText,primaryMuscles:strings,secondaryMuscles:strings,bodyPart:nullableText,forceType:nullableText,
  mechanic:nullableText,difficulty:nullableText,goals:strings,tags:strings,met:z.number().nullable(),variationGroup:nullableText,
  isUnilateral:z.boolean().nullable(),isBodyweight:z.boolean().nullable(),
  media:z.array(z.object({url:z.string().transform(repdbImageUrl),position:z.enum(["start","peak","main"])})),
  source:z.enum(["repdb","community"]),sourceId:z.string().nullable(),
  credit:z.object({label:z.string(),url:z.string(),licenseName:z.string(),licenseUrl:z.string()}),
});
const project=(row:Record<string,unknown>):Exercise=>projectionSchema.parse({
  ...(row.definition as Record<string,unknown>),id:row.id,name:row.name,source:row.source,sourceId:row.source_id,
});
const normalized=(name:string)=>name.normalize("NFKC").toLocaleLowerCase("nb").replace(/\s+/g," ").trim();
const fingerprint=(input:unknown)=>createHash("sha256").update(JSON.stringify(input)).digest("hex");
async function findExercise(tx:Transaction,id:string):Promise<Exercise>{
  const [row]=await tx`select id,name,source,source_id,definition from public.exercises where id=${id}`;
  if(!row)throw new HttpError(404,"EXERCISE_NOT_FOUND","Øvelsen finnes ikke.");
  return project(row);
}

export async function listExercises(userId:string,query:ExerciseQuery = {}):Promise<ExercisePage>{
  const input=exerciseQuerySchema.parse(query);
  return withUser(userId,async tx=>{
    // strpos uses literal search text, so '%' and '_' are never wildcard selectors.
    const term=input.q.toLocaleLowerCase("nb");
    const filter=tx`where (${term}='' or strpos(lower(name),${term})>0 or exists(select 1 from jsonb_array_elements_text(definition->'aliases') alias where strpos(lower(alias),${term})>0))
      ${input.category?tx`and definition->>'category'=${input.category}`:tx``}
      ${input.equipment?tx`and definition->>'equipment'=${input.equipment}`:tx``}
      ${input.muscle?tx`and (definition->'primaryMuscles' @> ${tx.json([input.muscle])}::jsonb or definition->'secondaryMuscles' @> ${tx.json([input.muscle])}::jsonb)`:tx``}`;
    const [count]=await tx`select count(*) as total from public.exercises ${filter}`;
    const rows=await tx`select id,name,source,source_id,definition from public.exercises ${filter} order by name,id limit ${input.limit} offset ${input.offset}`;
    const facets=await tx`select 'categories' as kind,definition->>'category' as value from public.exercises where definition->>'category' is not null
      union select 'equipment',definition->>'equipment' from public.exercises where definition->>'equipment' is not null
      union select 'muscles',jsonb_array_elements_text((definition->'primaryMuscles') || (definition->'secondaryMuscles')) from public.exercises order by kind,value`;
    const filters:ExercisePage["filters"]={categories:[],equipment:[],muscles:[]};
    for(const facet of facets)filters[facet.kind as keyof typeof filters].push(String(facet.value));
    const total=Number(count.total);
    return {exercises:rows.map(project),total,nextOffset:input.offset+rows.length<total?input.offset+rows.length:null,filters};
  });
}
export async function getExercise(userId:string,id:string):Promise<Exercise>{
  return withUser(userId,tx=>findExercise(tx,z.string().uuid().parse(id)));
}
export async function createExercise(userId:string,raw:ExerciseCreateInput):Promise<Exercise>{
  return withUser(userId,tx=>createExerciseTx(tx,userId,raw));
}
export async function createExerciseTx(tx:Transaction,userId:string,raw:ExerciseCreateInput):Promise<Exercise>{
  const input=exerciseCreateSchema.parse(raw);
    const [owner]=await tx`select user_id from public.profiles where user_id=${userId} for update`;
    if(!owner)throw new HttpError(404,"NOT_FOUND","Kontoen finnes ikke.");
    const [receipt]=await tx`select operation,result from private.request_receipts where user_id=${userId} and request_id=${input.requestId}`;
    if(receipt){
      if(receipt.operation!=="exercise:create" || receipt.result.fingerprint!==fingerprint(input)) throw new HttpError(409,"REQUEST_CONFLICT","Forespørselen er allerede brukt til en annen øvelse.");
      return findExercise(tx,receipt.result.exerciseId);
    }
    const key=normalized(input.name);
    // A global name lock joins separate owners without recording a public author.
    await tx`select pg_advisory_xact_lock(hashtextextended(${`exercise:community:${key}`},0))`;
    const [existing]=await tx`select id from public.exercises where normalized_name=${key} order by case when source='repdb' then 0 else 1 end,id limit 1`;
    let exercise:Exercise;
    if(existing)exercise=await findExercise(tx,existing.id);
    else{
      const definition={aliases:[...new Set(input.aliases)],language:"nb",description:input.description,instructions:[],tips:[],category:input.category ?? null,equipment:input.equipment ?? null,
        primaryMuscles:[],secondaryMuscles:[],bodyPart:null,forceType:null,mechanic:null,difficulty:null,goals:[],tags:[],met:null,variationGroup:null,
        isUnilateral:null,isBodyweight:null,media:[],credit:{label:"LifeHint-fellesskapet",url:"/training/exercises",licenseName:"Delt i LifeHint",licenseUrl:"/training/exercises"}};
      const [row]=await tx`insert into public.exercises(name,normalized_name,source,definition) values(${input.name},${key},'community',${tx.json(definition)}) returning id,name,source,source_id,definition`;
      exercise=project(row);
    }
    await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${input.requestId},'exercise:create',${tx.json({exerciseId:exercise.id,fingerprint:fingerprint(input),share:true})})`;
    return exercise;
}
