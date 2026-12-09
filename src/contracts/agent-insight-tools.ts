import { z } from "zod";
import { localDateSchema } from "./index";

const paging = {
  limit: z.number().int().min(1).max(50).optional().describe("Maksimalt antall vurderinger per side."),
  cursor: z.string().min(1).max(256).optional().describe("Neste side fra et tidligere kall med samme avgrensning."),
};
const insightId = z.uuid().describe("ID for en vurdering hentet fra LifeHint.");

export const insightAgentTools = {
  list_insights: {
    label: "Leste vurderinger",
    description: "List gjeldende observasjoner, mulige sammenhenger og vurderinger med utilstrekkelige data i et valgt tidsrom.",
    schema: z.strictObject({ from: localDateSchema, to: localDateSchema, ...paging }),
    writes: false,
  },
  get_insight: {
    label: "Leste vurdering med målinger",
    description: "Hent én lagret vurdering med målinger, kilder og dekning. Behold skillet mellom observasjon og mulig sammenheng.",
    schema: z.strictObject({ insightId }),
    writes: false,
  },
  list_insight_versions: {
    label: "Leste tidligere vurderinger",
    description: "List versjoner av vurderingene for samme dato. Bruk get_insight med en versjons ID for å lese målingene bak den.",
    schema: z.strictObject({ insightId, ...paging }),
    writes: false,
  },
  get_insight_patterns: {
    label: "Leste sammenligninger",
    description: "Hent sammenligningene fra Innsikt for søvn, HRV, energi og rapportert alkoholbruk, med dekning og datoene som inngår.",
    schema: z.strictObject({ through: localDateSchema.optional().describe("Siste lokale dato. Standard er i dag.") }),
    writes: false,
  },
} as const;
