import { z } from "zod";
import type { WeatherView } from "../contracts";
import { request, type ProviderOptions } from "./types";

const USER_AGENT = "LifeHint/0.1 https://github.com/arctyra-dev/lifehint";
const ATTRIBUTION = "Meteorologisk institutt (MET Norway), CC BY 4.0";
export interface Coordinates { latitude: number; longitude: number }
export interface WeatherSnapshot extends WeatherView { observedAt: string; stationId?: string; units: { temperature: "degC"; cloudCover: "%"; precipitation: "mm"; windSpeed: "m/s"; airPressure: "hPa" } }
export interface ForecastResult { snapshots: WeatherSnapshot[]; coordinateKey: string; expires: string | null; lastModified: string | null; fetchedAt: string; attribution: string; raw: unknown; warnings: string[] }
export interface ForecastOptions extends ProviderOptions { cached?: ForecastResult; timeZone?: string }
export interface HistoricalWindow { startAt: string; endAt: string; timeZone?: string; includePrecipitationEnd?: boolean }
export interface WeatherStation { id: string; name: string; coordinates: number[] | null }
export interface HistoricalWeatherResult { snapshots: WeatherSnapshot[]; stations: WeatherStation[]; availability: unknown[]; raw: unknown; attribution: string; warnings: string[] }
const units = { temperature: "degC", cloudCover: "%", precipitation: "mm", windSpeed: "m/s", airPressure: "hPa" } as const;
function coordinateKey(coords: Coordinates) {
  z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).parse(coords);
  return `${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}`;
}
function localDate(at: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(at));
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}-${parts.find((p) => p.type === "day")!.value}`;
}
const pressureOrNull = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
function snapshot(type: "forecast" | "observed", at: string, fetchedAt: string, timeZone: string, values: (number | null)[], stationId?: string): WeatherSnapshot {
  const temperature = values[0];
  const cloudCover = values[1] !== null && values[1] >= 0 && values[1] <= 100 ? values[1] : null;
  const precipitation = values[2] !== null && values[2] >= 0 ? values[2] : null;
  const windSpeed = values[3] !== null && values[3] >= 0 ? values[3] : null;
  const airPressure = pressureOrNull(values[4]);
  return { type, source: type === "forecast" ? "met" : "frost", placeName: "", date: localDate(at, timeZone), temperature, cloudCover, precipitation, windSpeed, airPressure, coverage: [temperature, cloudCover, precipitation, windSpeed].filter((v) => v !== null).length / 4, fetchedAt, label: type === "forecast" ? "Værvarsel fra MET" : "Målt ved værstasjon", observedAt: at, stationId, units };
}
const numberOrNull = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
const forecastSchema = z.object({ properties: z.object({ timeseries: z.array(z.object({ time: z.iso.datetime({ offset: true }), data: z.object({ instant: z.object({ details: z.record(z.string(), z.unknown()) }), next_1_hours: z.object({ details: z.record(z.string(), z.unknown()) }).optional() }) })) }) });
function upgradeForecastCache(cached: ForecastResult): ForecastResult {
  const normalized = (point: WeatherSnapshot) => point.units.airPressure === "hPa" && (point.airPressure === null || pressureOrNull(point.airPressure) !== null);
  if (cached.snapshots.every(normalized)) return cached;
  const parsed = forecastSchema.safeParse(cached.raw);
  const pressures = new Map<number, unknown>(parsed.success ? parsed.data.properties.timeseries.map(point => [Date.parse(point.time), point.data.instant.details.air_pressure_at_sea_level]) : []);
  return { ...cached, snapshots: cached.snapshots.map(point => normalized(point) ? point : { ...point, airPressure: pressureOrNull(pressures.get(Date.parse(point.observedAt))), units: { ...point.units, airPressure: "hPa" } }) };
}
/** Caller stores this cache server-side only; weather coordinates never enter browser caches. */
export async function fetchForecast(coords: Coordinates, options: ForecastOptions = {}): Promise<ForecastResult> {
  const key = coordinateKey(coords); const clock = options.now?.() ?? new Date(); const fetchedAt = clock.toISOString();
  const cached = options.cached?.coordinateKey === key ? upgradeForecastCache(options.cached) : undefined;
  if (cached?.expires && Date.parse(cached.expires) > clock.getTime()) return cached;
  const [lat, lon] = key.split(",");
  const query = new URLSearchParams({ lat, lon });
  const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: "application/json" };
  if (cached?.lastModified) headers["If-Modified-Since"] = cached.lastModified;
  const response = await request("met", `https://api.met.no/weatherapi/locationforecast/2.0/compact?${query}`, { headers }, options);
  const expires = response.headers.get("expires");
  if (response.status === 304) {
    if (!cached) throw new Error("MET returned 304 without cached response");
    return { ...cached, expires: expires ?? cached.expires, fetchedAt };
  }
  const raw: unknown = await response.json(); const parsed = forecastSchema.parse(raw);
  const snapshots = parsed.properties.timeseries.map((point) => {
    const details = point.data.instant.details;
    return snapshot("forecast", point.time, fetchedAt, options.timeZone ?? "Europe/Oslo", [numberOrNull(details.air_temperature), numberOrNull(details.cloud_area_fraction), numberOrNull(point.data.next_1_hours?.details.precipitation_amount), numberOrNull(details.wind_speed), numberOrNull(details.air_pressure_at_sea_level)]);
  });
  return { snapshots, coordinateKey: key, expires, lastModified: response.headers.get("last-modified"), fetchedAt, attribution: ATTRIBUTION, raw, warnings: response.status === 203 ? ["MET product is deprecated"] : [] };
}
const looseRecord = z.record(z.string(), z.unknown());
const dataSchema = z.object({ data: z.array(looseRecord) });
const OBS_ELEMENTS = "air_temperature,cloud_area_fraction,sum(precipitation_amount PT1H),wind_speed,air_pressure_at_sea_level";
export async function fetchHistoricalWeather(coords: Coordinates, window: HistoricalWindow, clientId: string, options: ProviderOptions = {}): Promise<HistoricalWeatherResult> {
  coordinateKey(coords);
  const start = Date.parse(window.startAt); const end = Date.parse(window.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 31 * 86400000) throw new Error("Historical weather requires a bounded window of at most 31 days");
  const headers = { "User-Agent": USER_AGENT, Authorization: `Basic ${Buffer.from(`${clientId}:`).toString("base64")}` };
  async function query(path: string, params: Record<string, string>) {
    try {
      const response = await request("frost", `https://frost.met.no/${path}/v0.jsonld?${new URLSearchParams(params)}`, { headers }, options);
      return dataSchema.parse(await response.json()).data;
    } catch (error) {
      // Frost uses 404 for a valid query with no matching observations.
      if (error instanceof Error && "status" in error && error.status === 404) return [];
      throw error;
    }
  }
  // Source validity accepts dates only; observation queries retain the precise time window.
  const sourceValidity = `${new Date(start).toISOString().slice(0, 10)}/${new Date(end).toISOString().slice(0, 10)}`;
  const stationRows = await query("sources", { geometry: `nearest(POINT(${coords.longitude.toFixed(4)} ${coords.latitude.toFixed(4)}))`, nearestmaxcount: "3", types: "SensorSystem", validtime: sourceValidity });
  const stations: WeatherStation[] = stationRows.map((row) => ({ id: z.string().parse(row.id), name: typeof row.name === "string" ? row.name : "", coordinates: row.geometry && typeof row.geometry === "object" && "coordinates" in row.geometry ? z.array(z.number()).parse(row.geometry.coordinates) : null }));
  if (!stations.length) return { snapshots: [], stations, availability: [], raw: [], attribution: ATTRIBUTION, warnings: ["Ingen nærliggende værstasjon med dekning"] };
  const sources = stations.map((station) => station.id).join(",");
  const availability = await query("observations/availableTimeSeries", { sources, elements: OBS_ELEMENTS, referencetime: `${window.startAt}/${window.endAt}` });
  const raw = await query("observations", { sources, elements: OBS_ELEMENTS, referencetime: `${window.startAt}/${window.endAt}`, timeoffsets: "default", levels: "default", qualities: "0,1,2,3,4" });
  const fetchedAt = (options.now?.() ?? new Date()).toISOString();
  const snapshots: WeatherSnapshot[] = [];
  for (const row of raw) {
    const at = z.iso.datetime({ offset: true }).parse(row.referenceTime);
    // A Frost hour ending at the window end belongs to the daily rain total.
    // Legacy callers retain their original half-open point selection.
    if (Date.parse(at) < start || Date.parse(at) > end || (!window.includePrecipitationEnd && Date.parse(at) === end)) continue;
    const observations = z.array(looseRecord).parse(row.observations);
    const value = (id: string, expectedUnit: string) => {
      const point = observations.find((observation) => observation.elementId === id && observation.unit === expectedUnit && (observation.qualityCode === undefined || (typeof observation.qualityCode === "number" && observation.qualityCode >= 0 && observation.qualityCode <= 4)));
      return numberOrNull(point?.value);
    };
    let cloud = value("cloud_area_fraction", "%");
    if (cloud === null) { const oktas = value("cloud_area_fraction", "octas"); if (oktas !== null && oktas <= 8 && oktas >= 0) cloud = oktas * 12.5; }
    snapshots.push(snapshot("observed", at, fetchedAt, window.timeZone ?? "Europe/Oslo", [value("air_temperature", "degC"), cloud, value("sum(precipitation_amount PT1H)", "mm"), value("wind_speed", "m/s"), value("air_pressure_at_sea_level", "hPa")], z.string().parse(row.sourceId)));
  }
  return { snapshots, stations, availability, raw, attribution: ATTRIBUTION, warnings: snapshots.length ? [] : ["Ingen observasjoner i valgt tidsrom"] };
}
