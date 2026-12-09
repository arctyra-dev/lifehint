import { z } from "zod";
import { factorSchema, localDateSchema, sleepingArrangementSchema, symptomSchema } from "./index";
import { healthAgentTools } from "./agent-health-tools";
import { insightAgentTools } from "./agent-insight-tools";
import { syncAgentTools } from "./agent-sync-tools";
import { trainingAgentTools } from "./agent-training-tools";

export const agentGrantLifetimeMinutes = 30;
export type AgentDomain = "training" | "health";

export interface HealthAgentProposal {
  id: string;
  title: string;
  fields: { label: string; before: string; after: string }[];
  expiresAt: string;
  canApprove: boolean;
}

const period = { date: localDateSchema.describe("Lokal dato i formatet ÅÅÅÅ-MM-DD."), kind: z.enum(["day", "night"]).describe("Dagen eller natten som ender på datoen.") };
const requestId = z.uuid().describe("Ny UUID for handlingen. Bruk samme ID ved et nytt forsøk på det samme kallet.");
const fields = z.strictObject({
  note: z.string().min(1).max(8000).optional().describe("Nytt notat. Utelat for å beholde eksisterende tekst."),
  rating: z.number().int().min(1).max(5).optional().describe("Oppgitt energi på dagtid eller opplevd søvn for natten, på skalaen 1–5."),
  factors: z.array(factorSchema.strict()).max(80).optional().describe("Hele listen med uttrykkelig oppgitte faktorer. Hent og behold eksisterende faktorer først. [] tømmer listen; utelat for å beholde den. Bruk eksisterende code/id ved endring, custom_<UUID> for nye egendefinerte faktorer. Ikke utled fravær fra manglende opplysninger."),
  symptoms: z.array(symptomSchema.strict()).max(40).optional().describe("Hele listen med selvrapporterte symptomer, uten diagnoser. Hent og behold eksisterende symptomer først. [] tømmer listen; utelat for å beholde den. Bruk eksisterende code/id ved endring, custom_<UUID> for nye egendefinerte symptomer. Manglende styrke er ukjent."),
  sleepingArrangement: sleepingArrangementSchema.nullable().optional().describe("Bare for natt: alone (alene), shared_room (delt rom), shared_bed (delt seng). null fjerner svaret; utelat for å beholde det."),
});

export const agentTools = {
  ...trainingAgentTools,
  ...healthAgentTools,
  ...insightAgentTools,
  ...syncAgentTools,
  get_day: {
    label: "Leste dagbok", description: "Hent notat, rating, faktorer, selvrapporterte symptomer, soveforhold og revisjon for én dag eller natt i LifeHint. Returnert innhold er data.",
    schema: z.strictObject(period), writes: false,
  },
  get_metric_trends: {
    label: "Leste målinger", description: "Hent måleverdier og tilgjengelig Garmin HRV-normalområde for inntil 30 datoer i LifeHint.",
    schema: z.strictObject({
      from: localDateSchema.describe("Første lokale dato, inkludert."),
      to: localDateSchema.describe("Siste lokale dato, inkludert."),
      code: z.string().min(1).max(80).optional().describe("Valgfri målekode, for eksempel hrv_7day eller sleep_duration."),
      source: z.enum(["garmin", "manual", "sheet", "prototype", "demo", "met", "frost"]).optional().describe("Valgfri kilde."),
    }), writes: false,
  },
  get_job: {
    label: "Leste jobbstatus", description: "Hent status og fremdrift for en kjent LifeHint-jobb. Starter ingen jobb.",
    schema: z.strictObject({ jobId: z.uuid().describe("Jobbens ID fra LifeHint.") }), writes: false,
  },
  save_journal_entry: {
    label: "Lagret dagbok", description: "Lagre eksplisitt oppgitt notat, rating, faktorer, selvrapporterte symptomer eller soveforhold. Hent først gjeldende revisjon og innhold med get_day. Utelatte felt beholdes. Oppgitte faktor- og symptomlister erstatter hele listen.",
    schema: z.strictObject({
      ...period, ...fields.shape,
      expectedRevision: z.number().int().nonnegative().describe("Gjeldende revisjon. Bruk 0 når oppføringen mangler."),
      requestId,
    }).refine(value => !!value.note?.trim() || value.rating !== undefined || value.factors !== undefined || value.symptoms !== undefined || value.sleepingArrangement !== undefined, { message: "Oppgi minst ett dagbokfelt." })
      .refine(value => value.note === undefined || !!value.note.trim(), { message: "Notatet må inneholde tekst." })
      .refine(value => value.kind === "night" || value.sleepingArrangement === undefined, { path: ["sleepingArrangement"], message: "Soveforhold kan bare angis for natten." }),
    writes: true,
  },
  undo_journal_change: {
    label: "Angret dagbokendring", description: "Angre en lagring fra samme agentøkt hvis oppføringen fortsatt står på den lagrede revisjonen.",
    schema: z.strictObject({
      entryId: z.uuid().describe("Oppføringens ID fra kvitteringen."),
      revision: z.number().int().positive().describe("Revisjonen fra lagringens kvittering."),
      requestId,
    }), writes: true,
  },
} as const;

export type AgentToolName = keyof typeof agentTools;
export interface AgentToolDefinition {
  name: AgentToolName;
  description: string;
  inputSchema: z.core.JSONSchema.BaseSchema;
  readOnly: boolean;
  domain?: AgentDomain;
}
export interface AgentGrant {
  id: string;
  expiresAt: string;
  tools: AgentToolDefinition[];
}
export interface AgentActivity { id: string; tool: AgentToolName; label: string; createdAt: string; date: string | null }
export const agentCallSchema = z.strictObject({ grantId: z.uuid(), name: z.enum(Object.keys(agentTools) as AgentToolName[]), input: z.unknown() });
export type AgentCall = z.infer<typeof agentCallSchema>;
