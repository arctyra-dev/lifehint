import { expect, test, type Page } from "@playwright/test";
import type { DayView, DayContextView } from "../src/contracts";

const date = "2026-10-20";
const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk dagsvisning", timeZone: "Europe/Oslo", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
const metrics = [
  { code: "hrv_overnight", label: "HRV gjennom natten", value: 42, unit: "ms", date, source: { provider: "demo" as const } },
  { code: "hrv", label: "Rullerende HRV fra ark", value: 99, unit: "ms", date, source: { provider: "sheet" as const } },
  { code: "resting_hr", label: "Hvilepuls", value: 55, unit: "bpm", date, source: { provider: "demo" as const } },
  { code: "body_battery_morning", label: "Body Battery ved oppvåkning", value: 70, unit: "score", date, source: { provider: "demo" as const } },
  { code: "stress", label: "Stress", value: 19, unit: "score", date, source: { provider: "demo" as const } },
  { code: "heart_rate_daily_average", label: "Gjennomsnittspuls", value: 73, unit: "bpm", date, source: { provider: "demo" as const }, quality: "calculated" },
  { code: "stress_overnight", label: "Stress under søvn", value: 8, unit: "score", date, source: { provider: "demo" as const } },
  { code: "heart_rate_overnight_average", label: "Snittpuls gjennom natten", value: 52, unit: "bpm", date, source: { provider: "demo" as const } },
  { code: "sleep_restlessness_score", label: "Uro i søvnen", value: 90, unit: "score", date, source: { provider: "demo" as const } },
  { code: "body_battery_overnight_charged", label: "Body Battery ladet i søvn", value: 35, unit: "score", date, source: { provider: "demo" as const } },
  { code: "hrv_7day", label: "HRV sju dagers snitt", value: 49, unit: "ms", date, source: { provider: "garmin" as const } },
];
async function setup(page: Page) {
  await page.clock.setFixedTime(new Date("2026-10-20T12:00:00Z"));
  const calls: string[] = [];
  const sleep = { id: "synthetic-sleep", nightDate: date, startAt: "2026-10-19T20:44:00Z", endAt: "2026-10-20T05:19:00Z", timeZone: "Europe/Oslo", durationSeconds: 30000, score: 83, deepSeconds: 5100, lightSeconds: 17500, remSeconds: 7400, awakeSeconds: 60, source: { provider: "demo" as const } };
  const periods: DayView[] = (["night", "day"] as const).map(kind => ({ date, kind, entry: null, metrics, sleep: kind === "night" ? sleep : null, activities: [], weather: null, events: [],
    ...(kind === "day" ? { garminHrv: { status: "UNBALANCED", baseline: { lower: 34, upper: 47 } } as const } : {}),
  }));
  const context: DayContextView = { metrics, insight: { id: "synthetic-observation", date, title: "Syntetisk dagsobservasjon", text: "Samme lagrede observasjon i begge innganger.", category: "observation", metrics: [], sourceRefs: [{ provider: "demo" }], coverage: 1, generatedAt: "2026-10-20T10:00:00Z", version: 1, superseded: false, aiGenerated: false }, connections: [] };
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url()), endpoint = url.pathname.slice(5); calls.push(endpoint + url.search);
    const data = endpoint === "session" ? { user: { id: profile.userId }, profile, capabilities: {} }
      : endpoint === "day-context" ? context
        : endpoint === "day" ? { ...periods.find(period => period.kind === url.searchParams.get("kind")), date: url.searchParams.get("date"), metrics: url.searchParams.get("date") === date ? metrics : metrics.map(metric => ({ ...metric, date: url.searchParams.get("date"), value: metric.code === "stress" ? 27 : metric.value })) }
          : endpoint === "history" ? { days: periods }
            : endpoint === "places" ? { places: [], stays: [] } : {};
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
  return calls;
}

for (const width of [390, 1440]) test(`today and diary place Garmin readings in the right period at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const calls = await setup(page);
  for (const path of ["/today", `/history/${date}?from=2026-10-01&to=${date}&source=demo`]) {
    calls.length = 0; await page.goto(path);
    const overview = page.getByRole("region", { name: "Dagsobservasjon", exact: true });
    await expect(overview).toBeVisible();
    await expect(overview).not.toContainText("HRV gjennom natten");
    const night = page.locator("#night"); await expect(night.getByLabel("Kort notat")).toBeVisible();
    for (const [label, value] of [
      ["HRV gjennom natten", "42 ms"], ["Hvilepuls", "55 slag/min"], ["Body Battery ved oppvåkning", "70 poeng"],
      ["Stress gjennom natten", "8 poeng"],
      ["Snittpuls gjennom natten", "52 slag/min"], ["Uro i søvnen", "90 poeng"], ["Body Battery ladet i søvn", "35 poeng"],
    ]) await expect(night.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd")).toContainText(value);
    await expect(night).not.toContainText("99");
    const sleepPeriod = night.locator('[aria-label="Søvnperioden"]');
    for (const value of ["Søvnlengde", "8 t 20 min", "Søvnscore", "83", "Søvnstart", "22:44", "Oppvåkning", "07:19"]) {
      await expect(sleepPeriod).toContainText(value);
    }
    const stages = night.locator("figure").filter({ hasText: "Søvnfaser" });
    await expect(stages.locator("[data-slot=chart]")).toBeVisible();
    for (const phase of ["Dyp søvn", "Lett søvn", "REM", "Våken"]) await expect(stages).toContainText(phase);
    const day = page.locator("#day");
    for (const [label, value] of [["Gjennomsnittlig stress", "19 poeng"], ["Gjennomsnittspuls", "73 slag/min"]]) {
      await expect(day.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd")).toContainText(value);
    }
    await expect(day).not.toContainText("HRV-snitt for dagen");
    const rolling = day.getByRole("region", { name: "HRV-snitt siste 7 netter" });
    await expect(rolling).toContainText("49 ms");
    await expect(rolling).toContainText("Garmin · Ubalansert");
    await expect(rolling).toContainText("Personlig normalområde");
    await expect(rolling).toContainText("Over normalområdet");
    for (const [label, value] of [["Body Battery ved oppvåkning", "70"], ["Body Battery ladet i søvn", "35"]]) {
      const meter = night.getByRole("meter", { name: label });
      await expect(meter).toHaveAttribute("min", "0");
      await expect(meter).toHaveAttribute("max", "100");
      await expect(meter).toHaveAttribute("value", value);
    }
    await expect(night.locator("dl").getByText("Syntetisk demo", { exact: true })).toHaveCount(0);
    await expect(day.getByText("Beregnet", { exact: true })).toHaveCount(0);
    for (const id of ["night", "day"]) {
      await expect(page.locator(`#${id}`)).toBeVisible();
      expect(await overview.evaluate((node, periodId) => Boolean(node.compareDocumentPosition(document.getElementById(periodId)!) & Node.DOCUMENT_POSITION_PRECEDING), id)).toBe(true);
    }
    const observation = overview.getByRole("article", { name: "Syntetisk dagsobservasjon", exact: true });
    await expect(observation.getByRole("heading", { name: "Syntetisk dagsobservasjon", exact: true })).toBeVisible();
    await expect(observation.locator("[data-section-disclosure]")).toHaveCount(0);
    const observationText = overview.getByText("Samme lagrede observasjon i begge innganger.", { exact: true });
    await expect(observationText).toBeVisible();
    await expect(night.locator("svg.lucide-battery-medium")).toBeVisible();
    if (width === 390) {
      for (const name of ["Natt", "Dag"]) {
        const jump = page.getByRole("navigation", { name: "Gå til registrering" }).getByRole("link", { name, exact: true });
        expect((await jump.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      const score = await night.getByRole("radio", { name: "Svært dårlig", exact: true }).boundingBox();
      const menu = await page.getByRole("navigation", { name: "Mobilmeny", exact: true }).boundingBox();
      expect(score).not.toBeNull(); expect(score!.y + score!.height).toBeLessThan(menu!.y);
    }
    await overview.getByRole("button", { name: "Se grunnlaget", exact: true }).click(); await expect(page.getByRole("dialog")).toBeVisible(); await page.keyboard.press("Escape");
    await expect(observationText).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Gå til registrering", exact: true })).toHaveCount(1);
    await expect(page.getByLabel("Registrer eller endre dato", { exact: true })).toHaveAttribute("max", date);
    expect(calls.some(path => path.startsWith("dashboard"))).toBe(false);
    // StrictMode may abort an initial effect; no dashboard repeats either period read.
    for (const kind of ["night", "day"]) {
      const reads = calls.filter(path => path.startsWith("day?") && path.includes(`kind=${kind}`));
      expect(reads.length).toBeGreaterThanOrEqual(1); expect(reads.length).toBeLessThanOrEqual(2);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("earlier dates use their own completed day readings", async ({ page }) => {
  await setup(page); await page.goto("/today");
  const stress = page.locator("#day dl > div").filter({ has: page.getByText("Gjennomsnittlig stress", { exact: true }) });
  await expect(stress).toContainText("19 poeng");
  await expect(page.locator("#day")).toContainText("Hittil i dag");
  await page.getByRole("button", { name: "Forrige dag" }).click();
  await expect(stress).toContainText("27 poeng");
  await expect(page.locator("#day")).not.toContainText("Hittil i dag");
});

test("sleep endpoints and menu labels fit on narrow screens with larger text", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 960 });
  await page.goto("/today");
  await page.evaluate(() => { document.documentElement.style.fontSize = "150%"; });
  const period = page.getByRole("region", { name: "Søvnperioden" });
  await expect(period).toContainText("22:44");
  await expect(period).toContainText("07:19");
  expect(await period.evaluate(node => {
    const bounds = node.getBoundingClientRect();
    return [...node.querySelectorAll("dt, dd")].every(label => {
      const range = document.createRange();
      range.selectNodeContents(label);
      return [...range.getClientRects()].every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1);
    });
  })).toBe(true);
  const nav = page.getByRole("navigation", { name: "Mobilmeny" });
  for (const label of ["Dagbok", "Innsikt", "Trening"]) {
    const link = nav.getByRole("link", { name: label, exact: true });
    expect(await link.locator("span").filter({ hasText: label }).first().evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects().length;
    })).toBe(1);
  }
});

test("trends are primary and the date tab retains its date opener", async ({ page }) => {
  await setup(page); await page.setViewportSize({ width: 390, height: 900 }); await page.goto("/history");
  await expect(page.getByRole("tab", { name: "Utvikling", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Finn en dag", { exact: true })).toBeHidden();
  const week = page.getByRole("radiogroup", { name: "Tidsrom", exact: true }).getByRole("radio", { name: "7 dager", exact: true });
  await expect(week).toHaveCSS("border-top-right-radius", "8px");
  await week.click();
  await page.getByRole("combobox", { name: "Datakilde", exact: true }).click(); await page.getByRole("option", { name: "Syntetisk demo", exact: true }).click();
  await page.getByRole("tab", { name: "Datoer", exact: true }).click();
  await expect(page.getByLabel("Finn en dag", { exact: true })).toBeVisible(); await expect(page.getByRole("button", { name: "Åpne dato", exact: true })).toBeVisible();
});

test("diary overview stays a navigation card while summarizing only explicit measurements", async ({ page }) => {
  await setup(page); await page.goto(`/history?from=${date}&to=${date}&source=demo&kind=night`);
  const card = page.locator("article");
  await expect(card.getByRole("link")).toHaveCount(1); await expect(card.getByRole("button")).toHaveCount(0);
  await expect(card).toContainText("HRV gjennom natten"); await expect(card).toContainText("Hvilepuls"); await expect(card).toContainText("Body Battery ved oppvåkning"); await expect(card).not.toContainText("99");
  await expect(card.getByRole("button", { name: "Se grunnlaget", exact: true })).toHaveCount(0);
  await card.getByRole("link").click(); await expect(page).toHaveURL(new RegExp(`/history/${date}\\?`));
  expect(new URL(page.url()).searchParams.getAll("kind")).toEqual(["night"]);
  await expect(page.getByRole("region", { name: "Dagsobservasjon", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Tilbake til dagboken" }).click();
  await expect(page.getByRole("tab", { name: "Datoer", exact: true })).toHaveAttribute("aria-selected", "true");
});
