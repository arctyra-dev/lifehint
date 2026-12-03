import "server-only";
import { find } from "geo-tz/all";
import { z } from "zod";
import type { PlaceSearchResult } from "@/contracts";
import { HttpError } from "@/server/validation";

const latitudeSchema = z.number().finite().min(-90).max(90);
const longitudeSchema = z.number().finite().min(-180).max(180);
const geographicLayers = ["house", "street", "locality", "district", "city", "county", "state", "country"] as const;
const addressPart = z.string().trim().max(500).optional();
const resultsSchema = z.object({ features: z.array(z.object({
  geometry: z.object({ type: z.literal("Point"), coordinates: z.tuple([longitudeSchema, latitudeSchema]) }),
  properties: z.object({ osm_type: z.enum(["N", "W", "R"]), osm_id: z.number().int().positive().safe(), name: addressPart, street: addressPart, housenumber: addressPart, postcode: addressPart, city: addressPart, district: addressPart, county: addressPart, state: addressPart, country: addressPart }),
})).max(5) });

function token() {
  const value = process.env.MAPBOX_ACCESS_TOKEN?.trim();
  if (!value) throw new HttpError(503, "MAPBOX_UNAVAILABLE", "Kartforhåndsvisning er ikke konfigurert ennå.");
  return value;
}

export function coordinateTimeZone(latitude: number, longitude: number): string {
  if (!latitudeSchema.safeParse(latitude).success || !longitudeSchema.safeParse(longitude).success) throw new HttpError(400, "INVALID_COORDINATES", "Ugyldige koordinater.");
  const zones = find(latitude, longitude);
  if (zones.length !== 1) throw new HttpError(400, "AMBIGUOUS_TIME_ZONE", "Velg et mer presist sted for å finne riktig tidssone.");
  return zones[0];
}

async function mapboxRequest(url: URL, message: string) {
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!response.ok) throw new Error("provider unavailable");
    return response;
  } catch {
    // Never include upstream body, URL, query, coordinates or credential in errors/logs.
    throw new HttpError(503, "MAPBOX_UNAVAILABLE", message);
  }
}

export async function searchPlaces(query: string): Promise<PlaceSearchResult[]> {
  const parsed = z.string().trim().min(3).max(250).safeParse(query);
  if (!parsed.success) throw new HttpError(400, "INVALID_PLACE_QUERY", "Skriv minst 3 og høyst 250 tegn for å søke etter et sted.");
  const url = new URL("https://photon.komoot.io/api/");
  url.search = new URLSearchParams({ q: parsed.data, limit: "5" }).toString();
  for (const layer of geographicLayers) url.searchParams.append("layer", layer);
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!response.ok) throw new Error("provider unavailable");
  } catch {
    // Search must never fall back to billable Mapbox geocoding or expose the query.
    throw new HttpError(503, "PHOTON_UNAVAILABLE", "Stedssøket er utilgjengelig. Prøv igjen senere.");
  }
  let raw: unknown;
  try { raw = await response.json(); } catch { throw new HttpError(502, "INVALID_PHOTON_RESPONSE", "Stedssøket ga et ugyldig svar. Prøv igjen."); }
  const result = resultsSchema.safeParse(raw);
  if (!result.success) throw new HttpError(502, "INVALID_PHOTON_RESPONSE", "Stedssøket ga et ugyldig svar. Prøv igjen.");
  return result.data.features.map(({ properties, geometry }) => {
    const [longitude, latitude] = geometry.coordinates;
    const street = [properties.street, properties.housenumber].filter(Boolean).join(" ");
    const locality = [properties.postcode, properties.city || properties.district].filter(Boolean).join(" ");
    const parts = [properties.name, street, locality, properties.state || properties.county, properties.country].filter((part): part is string => Boolean(part));
    const address = [...new Set(parts)].join(", ");
    if (!address || address.length > 1000) throw new HttpError(502, "INVALID_PHOTON_RESPONSE", "Stedssøket ga et ugyldig svar. Prøv igjen.");
    return { provider: "photon", featureId: `${properties.osm_type}:${properties.osm_id}`, address, latitude, longitude, timeZone: coordinateTimeZone(latitude, longitude) };
  });
}

export async function placePreview(latitude: number, longitude: number): Promise<Response> {
  coordinateTimeZone(latitude, longitude);
  const url = new URL(`https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/pin-s+6759b6(${longitude},${latitude})/${longitude},${latitude},12/600x260`);
  url.search = new URLSearchParams({ access_token: token(), attribution: "true", logo: "true" }).toString();
  const message = "Kartet er utilgjengelig. Prøv igjen senere.";
  const response = await mapboxRequest(url, message);
  if (response.headers.get("Content-Type")?.split(";")[0] !== "image/png") throw new HttpError(502, "INVALID_MAPBOX_IMAGE", message);
  let bytes: ArrayBuffer;
  try { bytes = await response.arrayBuffer(); } catch { throw new HttpError(502, "INVALID_MAPBOX_IMAGE", message); }
  const signature = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 8));
  if (bytes.byteLength > 2_000_000 || signature.join() !== "137,80,78,71,13,10,26,10") throw new HttpError(502, "INVALID_MAPBOX_IMAGE", message);
  return new Response(bytes, { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
}
