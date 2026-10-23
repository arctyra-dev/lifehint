import { describe, expect, it } from "vitest";
import { fetchForecast, fetchHistoricalWeather } from "../src/integrations/weather";
const coords = { latitude: 60, longitude: 10 }; // Synthetic test location.
const now = () => new Date("2026-10-23T10:00:00Z");
describe("weather adapters", () => {
  it("keeps forecast time points separate and reuses server cache until Expires", async () => {
    const result = await fetchForecast(coords, { now, fetch: async (_input, init) => {
      expect(new Headers(init?.headers).get("User-Agent")).toContain("LifeHint/0.1");
      return Response.json({ properties: { timeseries: [{ time: "2026-10-23T11:00:00Z", data: { instant: { details: { air_temperature: 8, cloud_area_fraction: 75, wind_speed: 2 } }, next_1_hours: { details: { precipitation_amount: 0 } } } }] } }, { headers: { Expires: "Fri, 23 Oct 2026 11:00:00 GMT", "Last-Modified": "Fri, 23 Oct 2026 09:00:00 GMT" } });
    } });
    expect(result.snapshots[0]).toMatchObject({ type: "forecast", cloudCover: 75, precipitation: 0, temperature: 8 });
    const reused = await fetchForecast(coords, { now, cached: result, fetch: async () => { throw Error("fresh cache must prevent fetch"); } });
    expect(reused.snapshots).toEqual(result.snapshots);
  });
  it("does not reuse another coordinate's cached forecast", async () => {
    const cached = await fetchForecast(coords, { now, fetch: async () => Response.json({ properties: { timeseries: [] } }, { headers: { Expires: "Fri, 23 Oct 2026 11:00:00 GMT" } }) });
    let calls = 0;
    await fetchForecast({ latitude: 61, longitude: 10 }, { now, cached, fetch: async () => { calls++; return Response.json({ properties: { timeseries: [] } }); } });
    expect(calls).toBe(1);
  });
  it("revalidates expired cache with Last-Modified and retains snapshots on 304", async () => {
    const cached = await fetchForecast(coords, { now: () => new Date("2026-10-23T08:00:00Z"), fetch: async () => Response.json({ properties: { timeseries: [] } }, { headers: { Expires: "Fri, 23 Oct 2026 09:00:00 GMT", "Last-Modified": "Fri, 23 Oct 2026 07:00:00 GMT" } }) });
    const result = await fetchForecast(coords, { now, cached, fetch: async (_input, init) => {
      expect(new Headers(init?.headers).get("If-Modified-Since")).toBe("Fri, 23 Oct 2026 07:00:00 GMT");
      return new Response(null, { status: 304, headers: { Expires: "Fri, 23 Oct 2026 11:00:00 GMT" } });
    } });
    expect(result.expires).toBe("Fri, 23 Oct 2026 11:00:00 GMT");
    expect(result.raw).toEqual(cached.raw);
  });
  it("never turns invalid negative precipitation or cloud fraction above 100 into observations", async () => {
    const result = await fetchForecast(coords, { now, fetch: async () => Response.json({ properties: { timeseries: [{ time: "2026-10-23T11:00:00Z", data: { instant: { details: { air_temperature: -8, cloud_area_fraction: 150, wind_speed: -1 } }, next_1_hours: { details: { precipitation_amount: -1 } } } }] } }) });
    expect(result.snapshots[0]).toMatchObject({ temperature: -8, cloudCover: null, precipitation: null, windSpeed: null });
  });
  it("preserves observed station and missing cloud cover with coverage", async () => {
    let sourceValidity: string | null = null;
    const result = await fetchHistoricalWeather(coords, { startAt: "2026-10-22T00:00:00Z", endAt: "2026-10-23T00:00:00Z", timeZone: "Europe/Oslo" }, "synthetic-client", { now, fetch: async (input) => {
      const url = new URL(String(input));
      if (url.pathname.includes("sources")) {
        // Frost's source validity filter takes calendar dates, unlike observation time ranges.
        sourceValidity = url.searchParams.get("validtime");
        return Response.json({ data: [{ id: "SN-SYNTHETIC", name: "Synthetic station", geometry: { coordinates: [10, 60] } }] });
      }
      expect(url.searchParams.get("referencetime")).toBe("2026-10-22T00:00:00Z/2026-10-23T00:00:00Z");
      if (url.pathname.includes("availableTimeSeries")) return Response.json({ data: [{ sourceId: "SN-SYNTHETIC:0", elementId: "air_temperature" }] });
      return Response.json({ data: [{ sourceId: "SN-SYNTHETIC:0", referenceTime: "2026-10-22T12:00:00Z", observations: [{ elementId: "air_temperature", value: 5, unit: "degC", qualityCode: 0 }] }] });
    } });
    expect(sourceValidity).toBe("2026-10-22/2026-10-23");
    expect(result.snapshots[0]).toMatchObject({ source: "frost", type: "observed", cloudCover: null, temperature: 5, coverage: 0.25 });
    expect(result.stations[0]?.id).toBe("SN-SYNTHETIC");
    expect(result.availability).toHaveLength(1);
  });
});
