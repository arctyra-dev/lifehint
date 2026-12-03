import { describe, expect, it } from "vitest";
import { exerciseCreateSchema, exerciseQuerySchema, repdbImageUrl } from "../src/domain/exercises";
import { prepareRepdbImport, assertExerciseImportTarget } from "../scripts/import-exercises";

// Entirely synthetic fixture, independent of the vendor snapshot and private records.
const synthetic = () => ({ schema_version: 3, exercises: [{
  id: "synthetic-copper-turn", name_en: "Synthetic copper turn", description_en: "<b>Plain text</b>",
  primary_muscles: ["synthetic primary"], secondary_muscles: ["synthetic secondary"],
  instructions_en: ["Turn the synthetic handle."], tips_en: ["Hold still."],
  category: "synthetic category", equipment: "synthetic prop", body_part: "synthetic part",
  force_type: "synthetic force", mechanic: "synthetic mechanic", difficulty: "synthetic difficulty",
  goals: ["synthetic goal"], tags: ["vendor label"], met: 4.25, variation_group: "synthetic family",
  is_unilateral: false, is_bodyweight: true,
  images: { flat: { start: "images/flat/synthetic-copper-turn-start.webp", peak: "images/flat/synthetic-copper-turn-peak.webp" } },
}] });

describe("shared exercise contracts and operator validation", () => {
  it("requires sharing consent and rejects provider metadata injection", () => {
    const input = {name:" Syntetisk øvelse ", requestId:crypto.randomUUID(), share:true};
    expect(exerciseCreateSchema.parse(input)).toMatchObject({name:"Syntetisk øvelse",aliases:[],description:""});
    for (const patch of [{share:false},{share:undefined},{source:"repdb"},{media:[]},{name:"x".repeat(161)}]) {
      expect(exerciseCreateSchema.safeParse({...input,...patch}).success).toBe(false);
    }
  });
  it("bounds search pages and rejects invalid offsets and empty limits", () => {
    expect(exerciseQuerySchema.parse({})).toMatchObject({limit:20,offset:0});
    for (const query of [{limit:51},{limit:0},{offset:-1},{limit:""}]) expect(exerciseQuerySchema.safeParse(query).success).toBe(false);
  });
  it("accepts only exact provider image paths with no redirect or traversal surface", () => {
    expect(repdbImageUrl("images/flat/synthetic-copper-turn-main.webp")).toBe("https://exercise-dataset.com/images/flat/synthetic-copper-turn-main.webp");
    for (const url of ["javascript:alert(1)","http://exercise-dataset.com/images/flat/a.webp","https://exercise-dataset.com.evil.test/images/flat/a.webp","https://exercise-dataset.com/images/flat/../a.webp","https://exercise-dataset.com/images/flat/a.webp?q=1","images/flat/%2e%2e/a.webp","//evil.test/a.webp"]) expect(()=>repdbImageUrl(url)).toThrow();
  });
  it("preserves all annotations, raw content, schema and licence while keeping unknowns null", () => {
    const raw=synthetic(), prepared=prepareRepdbImport(raw, new Date("2026-10-25T12:00:00Z"));
    expect(prepared.records[0].exercise).toMatchObject({name:"Synthetic copper turn",language:"en",description:"<b>Plain text</b>",category:"synthetic category",equipment:"synthetic prop",primaryMuscles:["synthetic primary"],secondaryMuscles:["synthetic secondary"],bodyPart:"synthetic part",forceType:"synthetic force",mechanic:"synthetic mechanic",difficulty:"synthetic difficulty",goals:["synthetic goal"],tags:["vendor label"],met:4.25,variationGroup:"synthetic family",isUnilateral:false,isBodyweight:true,media:[{position:"start"},{position:"peak"}]});
    expect(prepared.records[0].raw).toEqual(raw.exercises[0]);
    expect(prepared).toMatchObject({schemaVersion:3,retrievedAt:"2026-10-25T12:00:00.000Z"});
    expect(prepared.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(prepared.records[0].exercise.credit.licenseUrl).toContain("LICENSE-DATA.md");
    const missing=prepareRepdbImport({schema_version:3,exercises:[{id:"synthetic-empty",name_en:"Synthetic empty"}]}).records[0].exercise;
    expect(missing).toMatchObject({category:null,equipment:null,bodyPart:null,met:null,isUnilateral:null,isBodyweight:null,media:[],instructions:[],tips:[]});
  });
  it("rejects duplicate source IDs, invalid schemas and untrusted media before any write", () => {
    const raw=synthetic();
    expect(()=>prepareRepdbImport({...raw,exercises:[raw.exercises[0],raw.exercises[0]]})).toThrow();
    expect(()=>prepareRepdbImport({...raw,schema_version:999})).toThrow();
    expect(()=>prepareRepdbImport({...raw,exercises:[{...raw.exercises[0],images:{flat:{main:"https://evil.test/x.webp"}}}]})).toThrow();
  });
  it("guards the named LifeHint project, private input location and local database ports", () => {
    const options={root:process.cwd(),inputPath:process.cwd()+"/.local/exercise-library/synthetic.json",databaseUrl:"postgresql://postgres:postgres@127.0.0.1:55332/postgres",projectId:"lifehint-local"};
    expect(()=>assertExerciseImportTarget(options)).not.toThrow();
    for(const patch of [{inputPath:process.cwd()+"/public/exercises.json"},{inputPath:process.cwd()+"/.local/../../escape.json"},{inputPath:"C:/outside/.local/exercises.json"},{databaseUrl:"postgresql://postgres:postgres@remote.test:55332/postgres"},{databaseUrl:"postgresql://postgres:postgres@127.0.0.1:5432/postgres"},{databaseUrl:"postgresql://postgres:postgres@127.0.0.1:55332/postgres?host=remote.test"},{projectId:"voysa"}]) expect(()=>assertExerciseImportTarget({...options,...patch})).toThrow();
  });
});
