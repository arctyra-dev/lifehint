import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { coordinateTimeZone, placePreview, searchPlaces } from "../src/server/place-search";
import { placeInputSchema } from "../src/contracts";

// Public geographic points and synthetic provider responses; no owner locations.
const feature = { type: "Feature", geometry: { type: "Point", coordinates: [10.75, 59.91] }, properties: { osm_type: "R", osm_id: 123456789, osm_key: "place", osm_value: "city", name: "Oslo", city: "Oslo", country: "Norge" } };
beforeEach(() => vi.stubEnv("MAPBOX_ACCESS_TOKEN", "synthetic-mapbox-token"));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("place search", () => {
  it("searches Photon without Mapbox credentials or caching and derives the time zone", async () => {
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "");
    const fetch = vi.fn(async () => Response.json({ type: "FeatureCollection", features: [feature] }));
    vi.stubGlobal("fetch", fetch);
    expect(await searchPlaces("  Oslo  ")).toEqual([{ provider: "photon", featureId: "R:123456789", address: "Oslo, Norge", latitude: 59.91, longitude: 10.75, timeZone: "Europe/Oslo" }]);
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.origin).toBe("https://photon.komoot.io");
    expect(url.pathname).toBe("/api/");
    expect(url.searchParams.has("permanent")).toBe(false);
    expect(url.searchParams.has("access_token")).toBe(false);
    expect(url.searchParams.get("q")).toBe("Oslo");
    expect(url.searchParams.get("limit")).toBe("5");
    expect(url.searchParams.getAll("layer")).toEqual(["house", "street", "locality", "district", "city", "county", "state", "country"]);
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
  it("rejects short queries before any external call", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(searchPlaces("ab")).rejects.toThrow(/minst 3/);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not expose upstream errors or secrets", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("synthetic-mapbox-token upstream secret", { status: 401 })));
    await expect(searchPlaces("Oslo")).rejects.toThrow("Stedssøket er utilgjengelig. Prøv igjen senere.");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("synthetic-mapbox-token"); }));
    await expect(searchPlaces("Oslo")).rejects.toThrow("Stedssøket er utilgjengelig. Prøv igjen senere.");
  });
  it("never falls back to Mapbox when Photon fails even with a configured token", async () => {
    const fetch = vi.fn(async () => new Response("provider failure", { status: 429 }));
    vi.stubGlobal("fetch", fetch);
    await expect(searchPlaces("Oslo")).rejects.toThrow(/utilgjengelig/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((fetch.mock.calls[0] as unknown as [URL])[0].origin).toBe("https://photon.komoot.io");
  });
  it("formats addresses without a name and distinguishes OSM object types", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ features: [{ ...feature, properties: { osm_type: "N", osm_id: 123456789, street: "Syntetisk gate", housenumber: "7", postcode: "0000", city: "Syntetisk by", country: "Norge" } }] })));
    expect(await searchPlaces("Syntetisk gate")).toMatchObject([{ featureId: "N:123456789", address: "Syntetisk gate 7, 0000 Syntetisk by, Norge" }]);
  });
  it("returns an empty list for a successful search with no matches", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ features: [] })));
    expect(await searchPlaces("Syntetisk ukjent sted")).toEqual([]);
  });
  it("accepts new Photon provenance and existing Mapbox places for editing", () => {
    for (const provider of ["photon", "mapbox"]) {
      expect(placeInputSchema.safeParse({ name: "Syntetisk sted", latitude: 59.91, longitude: 10.75, geocoding: { provider, featureId: "synthetic-id", address: "Syntetisk sted" } }).success).toBe(true);
    }
  });
  it("rejects malformed results instead of saving invalid coordinates", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ features: [{ ...feature, geometry: { type: "Point", coordinates: [10, 99] } }] })));
    await expect(searchPlaces("Oslo")).rejects.toThrow(/ugyldig svar/);
  });
  it("keeps missing Mapbox credentials limited to the optional map preview", async () => {
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", ""); const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(placePreview(59.91, 10.75)).rejects.toThrow(/ikke konfigurert/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
describe("coordinate time zones and map preview", () => {
  it("resolves zones independently of server local time and rejects invalid coordinates", () => {
    expect(coordinateTimeZone(59.91, 10.75)).toBe("Europe/Oslo");
    expect(coordinateTimeZone(40.71, -74)).toBe("America/New_York");
    expect(() => coordinateTimeZone(NaN, 10)).toThrow();
    expect(() => coordinateTimeZone(91, 10)).toThrow();
  });
  it("requires a more precise choice when the dataset reports competing time zones", () => {
    // Public city point in the dataset's overlapping Xinjiang boundaries.
    expect(() => coordinateTimeZone(43.8256, 87.6168)).toThrow(/mer presist sted/);
  });
  it("proxies only PNG with attribution enabled and private no-store headers", async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const fetch = vi.fn(async () => new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public" } }));
    vi.stubGlobal("fetch", fetch);
    const response = await placePreview(59.91, 10.75);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("Cache-Control")).not.toContain("public");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...png]);
    const [url] = fetch.mock.calls[0] as unknown as [URL];
    expect(url.searchParams.get("attribution")).toBe("true");
    expect(url.searchParams.get("logo")).toBe("true");
  });
  it("rejects non-image upstream responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("private error", { headers: { "Content-Type": "text/html" } })));
    await expect(placePreview(59.91, 10.75)).rejects.toThrow(/Kartet er utilgjengelig/);
  });
});
