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
  it("maps forecast sea-level pressure in hPa without changing four-field coverage", async () => {
    const values = [1012.3, undefined, 0, -12, "1012.3", Infinity];
    const result = await fetchForecast(coords, { now, fetch: async () => Response.json({ properties: { timeseries: values.map((air_pressure_at_sea_level, index) => ({ time: `2026-10-23T${String(index + 11).padStart(2, "0")}:00:00Z`, data: { instant: { details: { air_temperature: 8, cloud_area_fraction: 75, wind_speed: 2, air_pressure_at_sea_level, air_pressure_at_station_level: 980 } }, next_1_hours: { details: { precipitation_amount: 0 } } } })) } }) });
    expect(result.snapshots.map(point => point.airPressure)).toEqual([1012.3, null, null, null, null, null]);
    expect(result.snapshots.every(point => point.coverage === 1)).toBe(true);
    expect(result.snapshots[0].units.airPressure).toBe("hPa");
  });
  it("upgrades fresh legacy server-cache pressure from raw without fetching or changing its dates and expiry", async () => {
    const cached = await fetchForecast(coords, { now, timeZone: "Pacific/Auckland", fetch: async () => Response.json({ properties: { timeseries: [1012.3, 0, undefined].map((air_pressure_at_sea_level, index) => ({ time: `2026-10-23T${String(index + 11).padStart(2, "0")}:00:00Z`, data: { instant: { details: { air_temperature: 8, air_pressure_at_sea_level } } } })) } }, { headers: { Expires: "Fri, 23 Oct 2026 11:00:00 GMT" } }) });
    const legacy = JSON.parse(JSON.stringify(cached));
    for (const point of legacy.snapshots) { delete point.airPressure; delete point.units.airPressure; }
    const result = await fetchForecast(coords, { now, cached: legacy, fetch: async () => { throw Error("fresh cache must prevent fetch"); } });
    expect(result.snapshots.map(point => point.airPressure)).toEqual([1012.3, null, null]);
    expect(result.snapshots.every(point => point.units.airPressure === "hPa")).toBe(true);
    expect(result.snapshots.map(({ date, coverage, fetchedAt }) => ({ date, coverage, fetchedAt }))).toEqual(cached.snapshots.map(({ date, coverage, fetchedAt }) => ({ date, coverage, fetchedAt })));
    expect(result.expires).toBe(cached.expires);
    expect(result.fetchedAt).toBe(cached.fetchedAt);
    expect(legacy.snapshots[0].airPressure).toBeUndefined();
  });
  it("retains upgraded pressure on 304 and treats an absent raw pressure as unknown", async () => {
    const cached = await fetchForecast(coords, { now: () => new Date("2026-10-23T08:00:00Z"), fetch: async () => Response.json({ properties: { timeseries: [{ time: "2026-10-23T11:00:00Z", data: { instant: { details: { air_temperature: 8, air_pressure_at_sea_level: 1009.5 } } } }, { time: "2026-10-23T12:00:00Z", data: { instant: { details: { air_temperature: 9 } } } }] } }, { headers: { Expires: "Fri, 23 Oct 2026 09:00:00 GMT", "Last-Modified": "Fri, 23 Oct 2026 07:00:00 GMT" } }) });
    const legacy = JSON.parse(JSON.stringify(cached));
    for (const point of legacy.snapshots) { delete point.airPressure; delete point.units.airPressure; }
    let calls = 0;
    const result = await fetchForecast(coords, { now, cached: legacy, fetch: async (_input, init) => {
      calls++;
      expect(new Headers(init?.headers).get("If-Modified-Since")).toBe(cached.lastModified);
      return new Response(null, { status: 304, headers: { Expires: "Fri, 23 Oct 2026 11:00:00 GMT" } });
    } });
    expect(calls).toBe(1);
    expect(result.snapshots.map(point => point.airPressure)).toEqual([1009.5, null]);
    expect(result.raw).toEqual(cached.raw);
    expect(result.expires).toBe("Fri, 23 Oct 2026 11:00:00 GMT");
  });
  it("requests only sea-level pressure and maps positive hPa observations without station or QNH fallback", async () => {
    const requestedElements: string[] = [];
    const pressureCases = [
      [{ elementId: "air_pressure_at_sea_level", value: 1008.5, unit: "hPa", qualityCode: 0 }],
      [{ elementId: "air_pressure_at_sea_level", value: 100850, unit: "Pa", qualityCode: 0 }],
      [{ elementId: "air_pressure_at_sea_level", value: 0, unit: "hPa", qualityCode: 0 }],
      [{ elementId: "air_pressure_at_sea_level", value: -3, unit: "hPa", qualityCode: 0 }],
      [{ elementId: "air_pressure_at_sea_level", value: "1008.5", unit: "hPa", qualityCode: 0 }],
      [{ elementId: "air_pressure_at_sea_level", value: 1008.5, unit: "hPa", qualityCode: 5 }],
      [{ elementId: "air_pressure_at_station_level", value: 980, unit: "hPa", qualityCode: 0 }, { elementId: "air_pressure_at_sea_level_qnh", value: 1010, unit: "hPa", qualityCode: 0 }],
      [],
    ];
    const result = await fetchHistoricalWeather(coords, { startAt: "2026-10-22T00:00:00Z", endAt: "2026-10-23T00:00:00Z" }, "synthetic-client", { now, fetch: async input => {
      const url = new URL(String(input));
      if (url.pathname.includes("sources")) return Response.json({ data: [{ id: "SN-SYNTHETIC", name: "Synthetic station" }] });
      requestedElements.push(url.searchParams.get("elements") ?? "");
      if (url.pathname.includes("availableTimeSeries")) return Response.json({ data: [] });
      return Response.json({ data: pressureCases.map((observations, index) => ({ sourceId: "SN-SYNTHETIC:0", referenceTime: `2026-10-22T${String(index).padStart(2, "0")}:00:00Z`, observations: [{ elementId: "air_temperature", value: 5, unit: "degC", qualityCode: 0 }, ...observations] })) });
    } });
    expect(requestedElements).toHaveLength(2);
    expect(requestedElements.every(elements => elements.split(",").includes("air_pressure_at_sea_level"))).toBe(true);
    expect(requestedElements.some(elements => elements.includes("station_level") || elements.includes("qnh"))).toBe(false);
    expect(result.snapshots.map(point => point.airPressure)).toEqual([1008.5, null, null, null, null, null, null, null]);
    expect(result.snapshots.every(point => point.coverage === 0.25)).toBe(true);
    expect(result.snapshots[0].units.airPressure).toBe("hPa");
  });
});
