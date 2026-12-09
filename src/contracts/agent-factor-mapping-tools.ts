import { z } from "zod";
import { factorSchema } from "./index";

export function journalFactorSourceKey(label: string) {
  return label.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("nb-NO");
}

const kind = z.enum(["day", "night"]).describe("Dag eller natt. Koblingene lagres separat for hver periode.");
const sourceLabel = z.string().trim().min(1).max(120)
  .refine(label => {
    const key = journalFactorSourceKey(label);
    return key.length > 0 && key.length <= 512 && !key.includes("\0");
  });

export const factorMappingAgentTools = {
  resolve_journal_factor_mappings: {
    label: "Slo opp godkjente faktorkoblinger",
    description: "Slå opp brukerens tidligere godkjente koblinger før du importerer dagbokfaktorer. Bruk factor fra treffet, inkludert eventuell lagret detalj i value. Koblinger som mangler, har factor null og revision 0. Be om brukerens godkjenning før du lagrer en ny eller endret kobling.",
    schema: z.strictObject({ kind, sourceLabels: z.array(sourceLabel).min(1).max(80) }),
    writes: false,
  },
  remember_journal_factor_mapping: {
    label: "Lagret godkjent faktorkobling",
    description: "Lagre eller oppdater én kobling mellom et uttrykk fra en ekstern kilde og en eksisterende LifeHint-faktor. Bruk bare verktøyet når brukeren uttrykkelig har godkjent denne koblingen, inkludert eventuell detalj. Utelat detail eller bruk null for en kobling uten fast detalj. Selve dagboken endres ikke.",
    schema: z.strictObject({
      kind,
      sourceLabel: sourceLabel.describe("Uttrykket slik det er skrevet i kilden."),
      factorCode: factorSchema.shape.code.refine(code => !code.includes("\0")).describe("Koden til en eksisterende LifeHint-faktor."),
      detail: z.string().trim().min(1).max(500).refine(value => !value.includes("\0")).nullable().optional(),
      approved: z.literal(true).describe("Brukeren har uttrykkelig godkjent akkurat denne koblingen."),
      expectedRevision: z.number().int().nonnegative().max(2_147_483_646).describe("Revisjonen fra oppslaget. Bruk 0 for en ny kobling."),
      requestId: z.uuid().describe("UUID for handlingen. Bruk samme ID ved gjenforsøk på samme kall."),
    }),
    writes: true,
  },
} as const;
