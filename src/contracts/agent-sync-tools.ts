import { z } from "zod";

const provider = z.enum(["garmin", "weather"]);

export const syncAgentTools = {
  get_sync_status: {
    label: "Leste synkroniseringsstatus",
    description: "Sjekk hvor ferske Garmin- eller værdataene er, og hent køstatus og fremdrift for kilden.",
    schema: z.strictObject({ provider }),
    writes: false,
  },
  start_sync: {
    label: "Ba om synkronisering",
    description: "Legg en vanlig Garmin- eller værsynkronisering i kø når brukeren ber om det. Følg jobben med get_job eller kilden med get_sync_status.",
    schema: z.strictObject({
      provider,
      requestId: z.uuid().describe("Bruk samme ID hvis det samme kallet må prøves igjen."),
    }),
    writes: true,
  },
} as const;
