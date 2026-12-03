import ExcelJS from "exceljs";
import { z } from "zod";
import type { Activity, ClinicalRecord, EntryKind, FactorLog, Metric, SleepSession, SourceRef } from "../contracts";
import { nonnegative, utcTimestamp, validDate, type RawRecord } from "../integrations/types";

export type DurationEncoding = "hours.minutes" | "excel-fraction" | "decimal-hours";
export interface ImportOptions { sourceId: string; importedAt?: string; timeZone?: string }
export interface ImportEntryCandidate { externalId: string; date: string; kind: EntryKind; note: string; factors: FactorLog[]; placeText: string | null; source: SourceRef }
export interface QuarantinedImport { sourceId: string; reason: string; raw: unknown }
export interface LegacyImportResult { metrics: Metric[]; sleepSessions: SleepSession[]; entries: ImportEntryCandidate[]; activities: Activity[]; clinicalRecords: ClinicalRecord[]; rawRecords: RawRecord[]; warnings: string[]; quarantined: QuarantinedImport[] }
/** Strings resolve a unique header first, otherwise an Excel letter. Objects disambiguate explicitly. */
export type SheetColumnReference = string | { letter: string } | { header: string };
export interface SleepColumns {
  date: SheetColumnReference; dayDate?: SheetColumnReference; nightDate?: SheetColumnReference;
  duration: SheetColumnReference; overnightHrv: SheetColumnReference; rollingHrv: SheetColumnReference;
  dayNote: SheetColumnReference; nightNote: SheetColumnReference; nightPlace: SheetColumnReference; dayPlace: SheetColumnReference;
  dayStress?: SheetColumnReference; dayBpm?: SheetColumnReference; bodyBattery?: SheetColumnReference; sleepScore?: SheetColumnReference;
  fromTime?: SheetColumnReference; toTime?: SheetColumnReference; timeInBed?: SheetColumnReference; nightStress?: SheetColumnReference;
  deep?: SheetColumnReference; light?: SheetColumnReference; rem?: SheetColumnReference; awake?: SheetColumnReference;
  restlessCount?: SheetColumnReference; nightBpm?: SheetColumnReference; bodyBatteryCharged?: SheetColumnReference; originalWoke?: SheetColumnReference;
}
export interface SheetFactorColumn { code: string; label: string; kind: EntryKind; unit?: string }
export interface SleepWorkbookOptions extends ImportOptions { sheetName?: string; headerRow?: number; durationEncoding?: DurationEncoding; columns?: Partial<SleepColumns>; factorColumns?: Record<string, SheetFactorColumn> }
const defaults: SleepColumns = { date: "Dato", duration: "Søvnlengde", overnightHrv: "HRV natt", rollingHrv: "HRV snitt", dayNote: "Dagnotat", nightNote: "Nattnotat", nightPlace: "Sovested", dayPlace: "Dagsted" };
/** Schema only, supplied by the coordinator; no private workbook values are embedded. */
export const LEGACY_SLEEP_SHEET_LAYOUT = {
  timeZone: "Europe/Paris",
  columns: { date: "C", dayDate: "C", dayNote: "D", dayStress: "J", dayBpm: "K", nightDate: "L", nightPlace: "M", bodyBattery: "N", sleepScore: "O", rollingHrv: "Q", duration: "R", fromTime: "S", toTime: "T", timeInBed: "U", nightStress: "V", deep: "W", light: "X", rem: "Y", awake: "Z", restlessCount: "AA", nightBpm: "AB", bodyBatteryCharged: "AC", overnightHrv: "AD", originalWoke: "AE", nightNote: "AG" },
  factorColumns: Object.fromEntries(["E", "F", "G", "H", "I"].map((letter) => [letter, { code: `sheet_factor_${letter.toLowerCase()}`, label: `Faktor fra kolonne ${letter}`, kind: "day" as const }])),
} satisfies Pick<SleepWorkbookOptions, "columns" | "factorColumns" | "timeZone">;
function empty(): LegacyImportResult { return { metrics: [], sleepSessions: [], entries: [], activities: [], clinicalRecords: [], rawRecords: [], warnings: [], quarantined: [] }; }
function ref(provider: "sheet" | "prototype", externalId: string, options: ImportOptions): SourceRef { return { provider, externalId, importedAt: options.importedAt, knownAt: options.importedAt }; }
/** Column encoding is explicit; magnitude is never used to infer Excel fractions. */
export function parseDuration(input: string | number, encoding: DurationEncoding): number {
  const text = String(input).trim().replace(",", ".");
  if (encoding === "hours.minutes") {
    const match = /^(\d{1,2})(?:[.:](\d{1,2}))?$/.exec(text);
    if (!match) throw new Error("Invalid hours.minutes duration");
    const minutes = Number((match[2] ?? "0").padEnd(2, "0"));
    const hours = Number(match[1]);
    if (minutes >= 60 || hours > 24 || (hours === 24 && minutes !== 0)) throw new Error("Invalid duration minutes");
    return hours * 3600 + minutes * 60;
  }
  if (!/^\d+(?:\.\d+)?$/.test(text)) throw new Error("Invalid numeric duration");
  const value = Number(text);
  if (encoding === "excel-fraction" && value > 1) throw new Error("Excel time fraction must be at most one day");
  if (encoding === "decimal-hours" && value > 24) throw new Error("Duration exceeds one day");
  return Math.round(value * (encoding === "excel-fraction" ? 86400 : 3600));
}
function resolvedCell(value: ExcelJS.CellValue): unknown {
  if (value && typeof value === "object") {
    if ("formula" in value || "sharedFormula" in value) return value.result ?? null;
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("text" in value) return value.text;
  }
  return value;
}
function correctedDate(value: unknown): { date: string; originalDate: unknown } {
  let month: string; let day: string;
  if (value instanceof Date) { month = String(value.getUTCMonth() + 1).padStart(2, "0"); day = String(value.getUTCDate()).padStart(2, "0"); }
  else if (typeof value === "string") {
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value.trim());
    const norwegian = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?$/.exec(value.trim());
    if (iso) { month = iso[2]; day = iso[3]; }
    else if (norwegian) { month = norwegian[2].padStart(2, "0"); day = norwegian[1].padStart(2, "0"); }
    else throw new Error("Unknown sheet date");
  } else throw new Error("Unsupported sheet date representation");
  return { date: validDate(`2026-${month}-${day}`), originalDate: value instanceof Date ? value.toISOString() : value };
}
const present = (value: unknown) => value !== null && value !== undefined && (typeof value !== "string" || value.trim() !== "");
function numericCell(value: unknown): number | null {
  if (typeof value === "number") return nonnegative(value);
  return typeof value === "string" && /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? nonnegative(Number(value.trim().replace(",", "."))) : null;
}
function columnIndex(reference: SheetColumnReference | undefined, headers: Map<string, number[]>, sheet: ExcelJS.Worksheet): number | null {
  if (!reference) return null;
  const header = typeof reference === "object" && "header" in reference ? reference.header : typeof reference === "string" ? reference : null;
  if (header && headers.has(header)) {
    const matches = headers.get(header)!;
    if (matches.length !== 1) throw new Error(`Ambiguous header ${header}; use an explicit Excel letter`);
    return matches[0];
  }
  const letter = typeof reference === "object" && "letter" in reference ? reference.letter : typeof reference === "string" ? reference : null;
  if (!letter || !/^[A-Z]{1,3}$/.test(letter)) return null;
  return sheet.getColumn(letter).number;
}
function localSleepTimestamp(date: string, seconds: number, timeZone: string): string | null {
  // Candidate offsets around this date handle DST changes. Ambiguous/nonexistent local times stay unresolved.
  if (seconds < 0 || seconds >= 86400) return null;
  const target = Date.parse(`${date}T00:00:00Z`) + seconds * 1000;
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const partsAsUtc = (stamp: number) => {
    const parts = formatter.formatToParts(new Date(stamp));
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)!.value;
    return Date.parse(`${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}Z`);
  };
  const offsets = new Set([-86400000, 0, 86400000].map((shift) => partsAsUtc(target + shift) - target - shift));
  const matches = [...offsets].map((offset) => target - offset).filter((candidate) => partsAsUtc(candidate) === target);
  return matches.length === 1 ? new Date(matches[0]).toISOString() : null;
}
/** A dry-run parser. All original cells and formula/results remain in source payload. */
export async function parseSleepWorkbook(buffer: ExcelJS.Buffer | Buffer | Uint8Array | ArrayBuffer, options: SleepWorkbookOptions): Promise<LegacyImportResult> {
  if (!options.sourceId.trim()) throw new Error("Stable workbook source ID required");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as ExcelJS.Buffer);
  const sheet = options.sheetName ? workbook.getWorksheet(options.sheetName) : workbook.worksheets[0];
  if (!sheet) throw new Error("Requested worksheet does not exist");
  const result = empty(); const columns: SleepColumns = { ...defaults, ...options.columns }; const timeZone = options.timeZone ?? "Europe/Paris";
  new Intl.DateTimeFormat("nb", { timeZone });
  const headerRow = options.headerRow ?? 1; const headers = new Map<string, number[]>();
  sheet.getRow(headerRow).eachCell((cell, index) => { const name = String(resolvedCell(cell.value) ?? "").trim(); headers.set(name, [...headers.get(name) ?? [], index]); });
  const indexes = new Map<keyof SleepColumns, number | null>(Object.entries(columns).map(([key, reference]) => [key as keyof SleepColumns, columnIndex(reference, headers, sheet)]));
  indexes.set("dayDate", columnIndex(columns.dayDate ?? columns.date, headers, sheet));
  if (!indexes.get("dayDate")) throw new Error("Date column is missing; supply explicit column mapping");
  const factorIndexes = Object.entries(options.factorColumns ?? {}).map(([reference, mapping]) => ({ at: columnIndex(reference, headers, sheet), mapping }));
  if (columns.nightDate && !indexes.get("nightDate")) throw new Error("Mapped night-to date column is missing");
  const durationInput = (raw: unknown, encoding: DurationEncoding): string | number => {
    if (raw instanceof Date && encoding === "excel-fraction") {
      // ExcelJS converts time-formatted fractions into epoch Date objects during load.
      const epoch = Date.parse(workbook.properties.date1904 ? "1904-01-01T00:00:00Z" : "1899-12-30T00:00:00Z");
      const serial = (raw.getTime() - epoch) / 86400000;
      if (serial < 0 || serial > 1) throw new Error("Time cell contains a calendar date rather than a fraction");
      return serial;
    }
    if (typeof raw !== "number" && typeof raw !== "string") throw new Error("Invalid duration type");
    return raw;
  };
  sheet.eachRow((row, index) => {
    if (index <= headerRow) return;
    const externalId = `${options.sourceId}:${sheet.name}:row:${index}`;
    const cells: Record<string, unknown> = {};
    const cellFormats: Record<string, string> = {};
    row.eachCell({ includeEmpty: false }, (cell) => { cells[cell.address] = cell.value instanceof Date ? cell.value.toISOString() : cell.value; if (cell.numFmt) cellFormats[cell.address] = cell.numFmt; });
    const cell = (key: keyof SleepColumns): unknown => { const at = indexes.get(key); return at ? resolvedCell(row.getCell(at).value) : null; };
    const dates = new Set([indexes.get("date"), indexes.get("dayDate"), indexes.get("nightDate")]);
    let hasNonDateData = false; row.eachCell((value, at) => { if (!dates.has(at) && present(resolvedCell(value.value))) hasNonDateData = true; });
    if (!hasNonDateData) return; // Printed template dates do not constitute logged health data.
    const parseDate = (kind: EntryKind) => {
      try { return correctedDate(cell(kind === "day" ? "dayDate" : "nightDate")); }
      catch { result.quarantined.push({ sourceId: `${externalId}:${kind}`, reason: `Unknown or invalid ${kind} event date`, raw: cells }); return null; }
    };
    const day = parseDate("day");
    // Legacy single-date configurations retain their explicit single-date convention. A mapped night date never falls back.
    const night = indexes.get("nightDate") ? parseDate("night") : columns.nightDate ? null : day;
    result.rawRecords.push({ kind: "sleep_sheet_row", externalId, localDate: day?.date ?? night?.date, timeZone, payload: { originalDate: day?.originalDate, originalDayDate: day?.originalDate, originalNightDate: night?.originalDate, dayDate: day?.date, nightDate: night?.date, correctedYear: 2026, correction: "Day and night event years independently corrected to 2026 by owner", columns, cells, cellFormats } });
    const contextSource = (kind: EntryKind) => ref("sheet", `${externalId}:${kind}`, options);
    for (const [kind, parsed] of [["day", day], ["night", night]] as const) {
      if (parsed) result.rawRecords.push({ kind: `sleep_sheet_${kind}`, externalId: `${externalId}:${kind}`, localDate: parsed.date, timeZone, payload: { rowExternalId: externalId, originalDate: parsed.originalDate, correctedDate: parsed.date, kind, cells } });
    }
    const metric = (key: keyof SleepColumns, code: string, label: string, unit: string, kind: EntryKind, quality?: string, maximum?: number) => {
      const date = kind === "day" ? day?.date : night?.date; const raw = cell(key);
      if (!date || !present(raw)) return;
      let value = numericCell(raw); if (maximum !== undefined && value !== null && value > maximum) value = null;
      const at = indexes.get(key);
      result.metrics.push({ code, label, value, unit, date, source: { ...contextSource(kind), label: at ? row.getCell(at).address : undefined }, quality: value === null ? "unparsed" : quality ?? "imported" });
    };
    const duration = (key: keyof SleepColumns, encoding: DurationEncoding, code: string, label: string): number | null => {
      const raw = cell(key); if (!present(raw) || !night) return null;
      let value: number | null = null;
      try { value = parseDuration(durationInput(raw, encoding), encoding); }
      catch { result.quarantined.push({ sourceId: `${externalId}:${key}`, reason: `Invalid ${encoding} value; original retained`, raw }); }
      result.metrics.push({ code, label, value, unit: "s", date: night.date, source: contextSource("night"), quality: value === null ? "unparsed" : "imported" });
      return value;
    };
    metric("dayStress", "sheet_day_stress", "Stress på dag fra ark", "score", "day", undefined, 100);
    metric("dayBpm", "sheet_day_bpm", "BPM på dag fra ark", "bpm", "day");
    metric("bodyBattery", "sheet_body_battery", "Body Battery fra ark, tidspunkt ukjent", "score", "night", "time_unspecified", 100);
    metric("sleepScore", "sleep_score", "Søvnscore", "score", "night", undefined, 100);
    metric("nightStress", "sheet_night_stress", "Stress på natt fra ark", "score", "night", undefined, 100);
    metric("nightBpm", "sheet_night_bpm", "BPM på natt fra ark", "bpm", "night");
    metric("restlessCount", "sheet_restless_count", "Restless fra ark", "count", "night");
    metric("bodyBatteryCharged", "sheet_body_battery_charged", "Body Battery ladet fra ark", "score", "night", undefined, 100);
    metric("overnightHrv", "hrv_overnight", "HRV gjennom natten", "ms", "night");
    const durationSeconds = duration("duration", options.durationEncoding ?? "hours.minutes", "sleep_duration", "Søvnlengde");
    const deepSeconds = duration("deep", "hours.minutes", "sleep_deep", "Dyp søvn");
    const lightSeconds = duration("light", "hours.minutes", "sleep_light", "Lett søvn");
    const remSeconds = duration("rem", "hours.minutes", "sleep_rem", "REM-søvn");
    const awakeSeconds = duration("awake", "hours.minutes", "sleep_awake", "Våken under søvnvindu");
    duration("timeInBed", "excel-fraction", "sleep_time_in_bed", "Tid i seng");
    const clockSeconds = (key: "fromTime" | "toTime") => {
      const raw = cell(key); if (!present(raw) || !night) return null;
      try { const value = parseDuration(durationInput(raw, "excel-fraction"), "excel-fraction"); return value === 86400 ? 0 : value; }
      catch { result.quarantined.push({ sourceId: `${externalId}:${key}`, reason: "Invalid Excel time fraction; original retained", raw }); return null; }
    };
    const from = clockSeconds("fromTime"); const to = clockSeconds("toTime");
    let startAt: string | null = null; let endAt: string | null = null;
    if (night && from !== null && to !== null) {
      const startDate = from > to ? new Date(Date.parse(`${night.date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : night.date;
      startAt = localSleepTimestamp(startDate, from, timeZone); endAt = localSleepTimestamp(night.date, to, timeZone);
      if (!startAt || !endAt) result.warnings.push(`${externalId}: ambiguous/nonexistent local sleep time; original Excel fractions retained`);
    }
    if (night && ["duration", "sleepScore", "deep", "light", "rem", "awake", "fromTime", "toTime"].some((key) => present(cell(key as keyof SleepColumns)))) {
      const score = numericCell(cell("sleepScore"));
      result.sleepSessions.push({ id: `sheet:${externalId}:night`, nightDate: night.date, startAt, endAt, durationSeconds, score: score !== null && score <= 100 ? score : null, deepSeconds, lightSeconds, remSeconds, awakeSeconds, source: contextSource("night") });
    }
    if (present(cell("rollingHrv"))) result.warnings.push(`${externalId}: HRV average reference period unconfirmed; retained only as source field`);
    if (present(cell("originalWoke"))) result.warnings.push(`${externalId}: original Våknet meaning unconfirmed; retained only as source field, not assumed morning wake`);
    for (const kind of ["day", "night"] as const) {
      const date = kind === "day" ? day?.date : night?.date; if (!date) continue;
      const note = cell(kind === "day" ? "dayNote" : "nightNote"); const place = cell(kind === "day" ? "dayPlace" : "nightPlace");
      const factors: FactorLog[] = [];
      for (const { at, mapping } of factorIndexes) {
        if (mapping.kind !== kind || !at) continue;
        const value = resolvedCell(row.getCell(at).value);
        if (typeof value === "boolean" || typeof value === "number" || (typeof value === "string" && value.trim())) factors.push({ code: mapping.code, label: mapping.label, value, ...(mapping.unit ? { unit: mapping.unit } : {}) });
      }
      if (present(note) || present(place) || factors.length) result.entries.push({ externalId: `${externalId}:${kind}`, date, kind, note: note === null || note === undefined ? "" : String(note), factors, placeText: present(place) ? String(place) : null, source: contextSource(kind) });
    }
  });
  return result;
}
const rowSchema = z.record(z.string(), z.unknown());
const collections: Record<string, string> = { labs: "lab", labResults: "lab", conditions: "condition", regimens: "regimen", medications: "regimen", goals: "goal", preferences: "preference", injuries: "injury", symptoms: "symptom", profile: "profile", archive: "archive", training: "training" };
function prototypeDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  try { return validDate(value); } catch { return null; }
}
/** Supported object-of-collections export shape; unknown schema is quarantined, never inferred. */
export function parsePrototypeExport(input: unknown, options: ImportOptions): LegacyImportResult {
  if (!options.sourceId.trim()) throw new Error("Stable prototype source ID required");
  const root = rowSchema.parse(input); const result = empty();
  for (const [collection, items] of Object.entries(root)) {
    if (!Array.isArray(items)) { result.quarantined.push({ sourceId: `${options.sourceId}:${collection}`, reason: "Expected an entity array; explicit mapping required", raw: items }); continue; }
    for (const raw of items) {
      const parsed = rowSchema.safeParse(raw);
      if (!parsed.success) { result.quarantined.push({ sourceId: `${options.sourceId}:${collection}`, reason: "Invalid entity", raw }); continue; }
      const row = parsed.data;
      if ((typeof row.id !== "string" && typeof row.id !== "number") || String(row.id).trim() === "") { result.quarantined.push({ sourceId: `${options.sourceId}:${collection}`, reason: "Missing stable source entity ID", raw }); continue; }
      const externalId = `${options.sourceId}:${collection}:${String(row.id)}`; const source = ref("prototype", externalId, options);
      result.rawRecords.push({ kind: collection, externalId, payload: row, localDate: prototypeDate(row.date) ?? undefined, timeZone: options.timeZone });
      if (collection === "activities") {
        const startAt = typeof row.startAt === "string" && /(Z|[+-]\d{2}:?\d{2})$/.test(row.startAt) ? utcTimestamp(row.startAt) : null;
        const duration = nonnegative(row.durationSeconds);
        if (!startAt || duration === null) { result.quarantined.push({ sourceId: externalId, reason: "Activity needs absolute start time and seconds duration", raw }); continue; }
        result.activities.push({ id: `prototype:${String(row.id)}`, name: typeof row.name === "string" ? row.name : "Aktivitet", type: typeof row.type === "string" ? row.type : "unknown", startAt, durationSeconds: duration, distanceMeters: nonnegative(row.distanceMeters), source });
        continue;
      }
      const kind = collections[collection];
      if (!kind) { result.quarantined.push({ sourceId: externalId, reason: "Unknown entity collection; explicit mapping required", raw }); continue; }
      let value: string | number | null = typeof row.value === "string" || typeof row.value === "number" ? row.value : null;
      let operator = typeof row.operator === "string" ? row.operator : null;
      if (typeof value === "string") { const match = /^(<=|>=|<|>|≤|≥)\s*(\d+(?:[.,]\d+)?)$/.exec(value.trim()); if (match) { operator = match[1]; value = Number(match[2].replace(",", ".")); } }
      result.clinicalRecords.push({ id: `prototype:${String(row.id)}`, kind, name: typeof row.name === "string" ? row.name : typeof row.title === "string" ? row.title : collection, value, unit: typeof row.unit === "string" ? row.unit : null, operator, date: prototypeDate(row.date), notes: typeof row.notes === "string" ? row.notes : "", source, details: { original: row, dateUnconfirmed: row.date !== null && row.date !== undefined && prototypeDate(row.date) === null } });
    }
  }
  return result;
}
