import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { LEGACY_SLEEP_SHEET_LAYOUT, parseDuration, parsePrototypeExport, parseSleepWorkbook } from "../src/domain/imports";
describe("independently synthetic legacy imports", () => {
  it("distinguishes h.mm from fractions and decimal hours and rejects invalid minute parts", () => {
    expect(parseDuration(8.51, "hours.minutes")).toBe(31860);
    expect(parseDuration("8,05", "hours.minutes")).toBe(29100);
    expect(parseDuration(0.375, "excel-fraction")).toBe(32400);
    expect(parseDuration(8.5, "decimal-hours")).toBe(30600);
    expect(() => parseDuration(8.75, "hours.minutes")).toThrow();
  });
  it("corrects sheet event year while retaining formula/source and unknown rolling HRV", async () => {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Synthetic");
    sheet.addRow(["Dato", "Søvnlengde", "HRV natt", "HRV snitt", "Dagnotat", "Nattnotat", "Sovested", "Formel"]);
    sheet.addRow(["22.10.2024", 8.51, 47, 52, "Syntetisk dag", "Syntetisk natt", "Syntetisk sted", { formula: "1+1", result: 2 }]);
    const result = await parseSleepWorkbook(await workbook.xlsx.writeBuffer(), { sourceId: "synthetic-workbook" });
    expect(result.sleepSessions[0]).toMatchObject({ nightDate: "2026-10-22", durationSeconds: 31860 });
    expect(result.metrics.find((m) => m.code === "hrv_overnight")?.value).toBe(47);
    expect(result.metrics.some((m) => m.code === "hrv_14day")).toBe(false);
    expect(result.entries).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "day", note: "Syntetisk dag" }), expect.objectContaining({ kind: "night", note: "Syntetisk natt" })]));
    expect(result.rawRecords[0].payload).toMatchObject({ originalDate: "22.10.2024", correctedYear: 2026, cells: { H2: { formula: "1+1", result: 2 } } });
    expect(result.warnings.join(" ")).toContain("unconfirmed");
  });
  it("preserves clinical comparison operators and unknown dates without a new diagnosis", () => {
    const result = parsePrototypeExport({ labs: [{ id: "lab-synthetic", name: "Syntetisk måling", value: "<5", date: "ukjent", unit: "mg/L" }], conditions: [{ id: "condition-synthetic", name: "Syntetisk oppføring", date: null }], activities: [{ name: "Mangler kilde-ID" }] }, { sourceId: "synthetic-export" });
    expect(result.clinicalRecords[0]).toMatchObject({ id: "prototype:lab-synthetic", operator: "<", value: 5, date: null });
    expect(result.rawRecords[0].payload).toMatchObject({ date: "ukjent", value: "<5" });
    expect(result.quarantined).toHaveLength(1);
  });
  it("keeps day and night factors in their mapped contexts and never assumes a missing factor is false", async () => {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Synthetic");
    sheet.addRow(["Dato", "Alkohol", "Urolig natt", "Koffein"]); sheet.addRow(["22.10.2024", false, true]);
    const result = await parseSleepWorkbook(await workbook.xlsx.writeBuffer(), { sourceId: "synthetic-factors", factorColumns: { Alkohol: { code: "alcohol", label: "Alkohol", kind: "day" }, "Urolig natt": { code: "restless_sleep", label: "Urolig natt", kind: "night" }, Koffein: { code: "caffeine", label: "Koffein", kind: "day" } } });
    expect(result.entries.find((entry) => entry.kind === "day")?.factors).toEqual([{ code: "alcohol", label: "Alkohol", value: false }]);
    expect(result.entries.find((entry) => entry.kind === "night")?.factors).toEqual([{ code: "restless_sleep", label: "Urolig natt", value: true }]);
  });
  it("maps schema letters with independent corrected day/night dates, complete stages and explicit duration encodings", async () => {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Synthetic full schema");
    const headers: Record<string, string> = { C: "Dato", D: "Notater", E: "Faktorer", F: "Faktorer", G: "Faktorer", H: "Faktorer", I: "Faktorer", J: "Stress", K: "BPM", L: "Natt til", M: "Sted", N: "BodyBattery", O: "Sleepscore", P: "Formel", Q: "HRV snitt", R: "Sleeptime", S: "Fra", T: "Til", U: "TimeInBed", V: "Stress", W: "Deep", X: "Light", Y: "REM", Z: "Awake", AA: "Restless", AB: "BPM", AC: "BBCharged", AD: "HRV natt", AE: "Våknet", AG: "Notater" };
    for (const [letter, header] of Object.entries(headers)) sheet.getCell(`${letter}1`).value = header;
    const values: Record<string, ExcelJS.CellValue> = { C: "01.01.25", D: "Syntetisk dagtekst", E: false, F: "Syntetisk faktor", J: 27, K: 61, L: "02.01.25", M: "Syntetisk nattsted", N: 59, O: 78, P: { formula: "1+1", result: 2 }, Q: 48, R: 6.45, S: 47 / 48, T: 7 / 24, U: 0.3125, V: 16, W: 1.10, X: 4.05, Y: 1.30, Z: 0.15, AA: 9, AB: 53, AC: 43, AD: 41, AE: "Syntetisk originalfelt", AG: "Syntetisk natttekst" };
    for (const [letter, value] of Object.entries(values)) sheet.getCell(`${letter}2`).value = value;
    for (const letter of ["S", "T", "U"]) sheet.getCell(`${letter}2`).numFmt = "hh:mm";
    sheet.getCell("C3").value = "02.01.25"; sheet.getCell("L3").value = "03.01.25"; // Future template row has dates alone.
    const result = await parseSleepWorkbook(await workbook.xlsx.writeBuffer(), { sourceId: "synthetic-full", importedAt: "2026-10-23T10:00:00Z", ...LEGACY_SLEEP_SHEET_LAYOUT });
    expect(result.quarantined).toEqual([]);
    expect(result.sleepSessions).toHaveLength(1);
    expect(result.sleepSessions[0]).toMatchObject({ nightDate: "2026-01-02", durationSeconds: 24300, score: 78, deepSeconds: 4200, lightSeconds: 14700, remSeconds: 5400, awakeSeconds: 900, startAt: "2026-01-01T22:30:00.000Z", endAt: "2026-01-02T06:00:00.000Z", source: { externalId: "synthetic-full:Synthetic full schema:row:2:night" } });
    expect(result.entries).toEqual(expect.arrayContaining([expect.objectContaining({ date: "2026-01-01", kind: "day", note: "Syntetisk dagtekst", factors: expect.arrayContaining([expect.objectContaining({ value: false }), expect.objectContaining({ value: "Syntetisk faktor" })]) }), expect.objectContaining({ date: "2026-01-02", kind: "night", note: "Syntetisk natttekst", placeText: "Syntetisk nattsted" })]));
    expect(result.entries).toHaveLength(2);
    expect(result.metrics).toHaveLength(15);
    expect(result.metrics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "sheet_day_stress", value: 27, date: "2026-01-01" }),
      expect.objectContaining({ code: "sheet_day_bpm", value: 61, date: "2026-01-01" }),
      expect.objectContaining({ code: "sheet_body_battery", value: 59, date: "2026-01-02", quality: "time_unspecified" }),
      expect.objectContaining({ code: "sleep_time_in_bed", value: 27000, unit: "s", date: "2026-01-02" }),
      expect.objectContaining({ code: "sheet_night_stress", value: 16, date: "2026-01-02" }),
      expect.objectContaining({ code: "sheet_night_bpm", value: 53, date: "2026-01-02" }),
      expect.objectContaining({ code: "sheet_restless_count", value: 9, date: "2026-01-02" }),
      expect.objectContaining({ code: "sheet_body_battery_charged", value: 43, date: "2026-01-02" }),
      expect.objectContaining({ code: "hrv_overnight", value: 41, date: "2026-01-02" }),
      expect.objectContaining({ code: "sleep_deep", value: 4200, unit: "s", date: "2026-01-02" }),
      expect.objectContaining({ code: "sleep_light", value: 14700, unit: "s", date: "2026-01-02" }),
      expect.objectContaining({ code: "sleep_rem", value: 5400, unit: "s", date: "2026-01-02" }),
      expect.objectContaining({ code: "sleep_awake", value: 900, unit: "s", date: "2026-01-02" }),
    ]));
    expect(result.metrics.some((metric) => metric.code === "body_battery_morning" || metric.code === "hrv_14day" || metric.code === "hrv_7day")).toBe(false);
    expect(result.rawRecords.find((record) => record.kind === "sleep_sheet_row")).toMatchObject({ timeZone: "Europe/Paris", payload: { originalDayDate: "01.01.25", originalNightDate: "02.01.25", dayDate: "2026-01-01", nightDate: "2026-01-02", cells: { P2: { formula: "1+1", result: 2 }, Q2: 48, AE2: "Syntetisk originalfelt" } } });
    expect(result.warnings.join(" ")).toContain("unconfirmed");
    expect(result.warnings.join(" ")).toContain("Våknet");
  });
  it("keeps an ambiguous Paris autumn clock time unresolved and rejects duplicate header mapping", async () => {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Synthetic DST");
    sheet.addRow(["Dato", "Natt til", "Fra", "Til", "Stress", "Stress"]);
    sheet.addRow(["24.10.25", "25.10.25", 2.5 / 24, 3.5 / 24, 20, 10]);
    const buffer = await workbook.xlsx.writeBuffer();
    const result = await parseSleepWorkbook(buffer, { sourceId: "synthetic-dst", timeZone: "Europe/Paris", columns: { dayDate: "A", nightDate: "B", fromTime: "C", toTime: "D", dayStress: "E", nightStress: "F" } });
    expect(result.sleepSessions[0]).toMatchObject({ nightDate: "2026-10-25", startAt: null, endAt: "2026-10-25T02:30:00.000Z" });
    expect(result.warnings.join(" ")).toContain("ambiguous");
    await expect(parseSleepWorkbook(buffer, { sourceId: "synthetic-duplicate", columns: { dayStress: { header: "Stress" } } })).rejects.toThrow("Ambiguous header");
  });
  it("treats shared formulas without cached results as missing on blank future template rows", async () => {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Synthetic shared formulas");
    sheet.getCell("C1").value = "Dato"; sheet.getCell("L1").value = "Natt til";
    sheet.getCell("C2").value = "01.01.25"; sheet.getCell("L2").value = "02.01.25";
    const sharedFormula = { formula: "1/3", result: 1 / 3, shareType: "shared", ref: "U2:U3" };
    sheet.getCell("U2").value = sharedFormula; sheet.getCell("U2").numFmt = "hh:mm";
    sheet.getCell("C3").value = "02.01.25"; sheet.getCell("L3").value = "03.01.25";
    sheet.getCell("U3").value = { sharedFormula: "U2" }; sheet.getCell("U3").numFmt = "hh:mm";
    const result = await parseSleepWorkbook(await workbook.xlsx.writeBuffer(), { sourceId: "synthetic-formulas", ...LEGACY_SLEEP_SHEET_LAYOUT });
    expect(result.quarantined).toEqual([]);
    expect(result.metrics).toHaveLength(1);
    expect(result.metrics[0]).toMatchObject({ code: "sleep_time_in_bed", value: 28800, date: "2026-01-02" });
    expect(result.metrics.some((metric) => metric.date === "2026-01-03")).toBe(false);
  });
});
