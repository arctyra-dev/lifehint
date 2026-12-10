import { test, expect, chromium, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Independent synthetic UI responses. Native Auth/AI/health providers are never used.
async function syntheticApi(page: Page, anonymous = false) {
  const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Syntetisk PWA-test", timeZone: "Europe/Oslo", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
  await page.route("**/api/**", async (route) => {
    const endpoint = new URL(route.request().url()).pathname.slice(5);
    const data = endpoint === "session" ? { user: anonymous ? null : { id: profile.userId, email: "synthetic-pwa@example.test" }, profile: anonymous ? null : profile, capabilities: { openai: false, garmin: false, frost: false }, budget: null }
      : endpoint === "profile" ? { profile, conditions: [], regimens: [], labResults: [], goals: [], preferences: [], archive: [] }
        : endpoint === "places" ? { places: [], stays: [] }
          : endpoint === "events" ? { events: [] }
            : endpoint === "connections" ? { connections: [] } : null;
    await route.fulfill({ json: { data }, headers: { "Cache-Control": "no-store" } });
  });
}

async function browserLifecycleFixture(page: Page, options: { waiting?: boolean; ios?: boolean; standalone?: boolean } = {}) {
  await page.addInitScript((settings) => {
    const workerEvents = new EventTarget();
    const registered = new EventTarget() as EventTarget & { waiting: { postMessage: (message: unknown) => void } | null; installing: null; update: () => Promise<void> };
    const fixture = { messages: [] as unknown[], prompts: 0, checks: 0 };
    let controller = {};
    registered.installing = null;
    registered.update = async () => { fixture.checks++; };
    registered.waiting = settings.waiting ? { postMessage(message: unknown) {
      fixture.messages.push(message);
      registered.waiting = null;
      controller = {};
      workerEvents.dispatchEvent(new Event("controllerchange"));
    } } : null;
    Object.defineProperty(workerEvents, "controller", { get: () => controller });
    Object.defineProperty(workerEvents, "register", { value: async () => registered });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: workerEvents });
    if (settings.ios) Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Synthetic iPhone Safari" });
    if (settings.standalone) Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    Object.assign(window, { pwaFixture: fixture, inviteInstallation(outcome: "accepted" | "dismissed") {
      const invitation = new Event("beforeinstallprompt", { cancelable: true });
      Object.defineProperties(invitation, { prompt: { value: async () => { fixture.prompts++; } }, userChoice: { value: Promise.resolve({ outcome }) } });
      window.dispatchEvent(invitation);
    } });
  }, options);
}

test("the Fold wordmark follows the app theme and links home at both widths", async ({ page }) => {
  await syntheticApi(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/me");

  const desktopBrand = page.locator(".sidebar").getByRole("link", { name: "LifeHint", exact: true });
  await expect(desktopBrand).toHaveAttribute("href", "/today");
  await expect(desktopBrand.getByRole("img", { name: "LifeHint" })).toBeVisible();
  await expect(desktopBrand).toHaveCSS("color", "rgb(250, 246, 255)");

  await page.evaluate(() => localStorage.setItem("theme", "light"));
  await page.reload();
  await page.setViewportSize({ width: 360, height: 800 });
  const mobileBrand = page.locator(".mobile-header").getByRole("link", { name: "LifeHint", exact: true });
  await expect(mobileBrand).toHaveAttribute("href", "/today");
  await expect(mobileBrand.getByRole("img", { name: "LifeHint" })).toBeVisible();
  await expect(mobileBrand).toHaveCSS("color", "rgb(67, 36, 69)");
});

test("install invitation handles dismissal, acceptance and appinstalled without inventing installation", async ({ page }) => {
  await browserLifecycleFixture(page);
  await syntheticApi(page);
  await page.goto("/me");
  await page.getByRole("button", { name: "LifeHint som app", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Installering", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Installer LifeHint", exact: true })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as Window & { inviteInstallation: (outcome: string) => void }).inviteInstallation("dismissed"));
  await page.getByRole("button", { name: "Installer LifeHint", exact: true }).click();
  await expect(page.getByText("Installasjonen ble avbrutt.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Window & { pwaFixture: { prompts: number } }).pwaFixture.prompts)).toBe(1);
  await expect(page.getByText("LifeHint er installert.", { exact: true })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as Window & { inviteInstallation: (outcome: string) => void }).inviteInstallation("accepted"));
  await page.getByRole("button", { name: "Installer LifeHint", exact: true }).click();
  await expect(page.getByText("Installasjonen er i gang.", { exact: true })).toBeVisible();
  await expect(page.getByText("LifeHint er installert.", { exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(page.getByText("LifeHint er installert.", { exact: true })).toBeVisible();
});

test("iOS fallback gives truthful instructions and standalone mode is detected", async ({ page }) => {
  await browserLifecycleFixture(page, { ios: true });
  await syntheticApi(page);
  await page.goto("/me");
  await page.getByRole("button", { name: "LifeHint som app", exact: true }).click();
  await expect(page.getByText(/På iPhone eller iPad åpner du LifeHint i Safari/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Installer LifeHint", exact: true })).toHaveCount(0);
  await page.evaluate(() => { Object.defineProperty(navigator, "standalone", { configurable: true, value: true }); window.dispatchEvent(new Event("appinstalled")); });
  await expect(page.getByText("LifeHint er installert.", { exact: true })).toBeVisible();
});

test("waiting update activates explicitly and never reloads until separately confirmed", async ({ page }) => {
  await browserLifecycleFixture(page, { waiting: true });
  await syntheticApi(page);
  await page.goto("/me");
  await page.getByRole("button", { name: "Profil og utseende", exact: true }).click();
  await page.getByRole("button", { name: "LifeHint som app", exact: true }).click();
  await expect(page.getByRole("button", { name: "Aktiver oppdatering", exact: true })).toBeVisible();
  const evidence = ".superpowers/sdd/2026-10-23-lifehint-local-first-draft/ui-evidence";
  mkdirSync(evidence, { recursive: true });
  for (const viewport of [{ width: 1440, height: 1000, name: "desktop" }, { width: 360, height: 900, name: "mobile" }] as const) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.emulateMedia({ colorScheme: viewport.name === "mobile" ? "dark" : "light" });
    await page.getByRole("heading", { name: "Installering", exact: true }).evaluate((title) => title.closest('[data-slot="card"]')?.scrollIntoView({ block: "start", behavior: "instant" }));
    await page.screenshot({ path: `${evidence}/pwa-settings-${viewport.name}-viewport.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator("#display-name").fill("Ulagret syntetisk profilutkast");
  let navigations = 0;
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) navigations++; });
  expect(await page.evaluate(() => (window as unknown as Window & { pwaFixture: { messages: unknown[] } }).pwaFixture.messages.length)).toBe(0);
  await page.getByRole("button", { name: "Aktiver oppdatering", exact: true }).click();
  await expect(page.getByRole("button", { name: "Last siden på nytt", exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Window & { pwaFixture: { messages: unknown[] } }).pwaFixture.messages)).toEqual([{ type: "ACTIVATE_UPDATE" }]);
  expect(navigations).toBe(0);
  await expect(page.locator("#display-name")).toHaveValue("Ulagret syntetisk profilutkast");
  await page.getByRole("button", { name: "Last siden på nytt", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Lagre journal og utkast først.");
  await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Vent, jeg vil lagre først", exact: true }).click();
  await expect(page.locator("#display-name")).toHaveValue("Ulagret syntetisk profilutkast");
  expect(navigations).toBe(0);
  await page.getByRole("button", { name: "Last siden på nytt", exact: true }).click();
  await Promise.all([page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame()), page.getByRole("button", { name: "Ja, last siden på nytt", exact: true }).click()]);
  await expect(page.locator("#display-name")).toHaveValue("Syntetisk PWA-test");
  expect(navigations).toBeGreaterThan(0);
});

test("service worker waits for a same-origin activation message and caches only the three static icons", async () => {
  const handlers = new Map<string, (event: { waitUntil?: (promise: Promise<unknown>) => void; data?: unknown; source?: { url: string }; request?: unknown; respondWith?: (response: Promise<Response>) => void }) => void>();
  const cached: string[] = [];
  const matches: string[] = [];
  let skips = 0;
  const work: Promise<unknown>[] = [];
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self: { location: { origin: "http://localhost:3018" }, addEventListener: (name: string, handler: typeof handlers extends Map<string, infer H> ? H : never) => handlers.set(name, handler), skipWaiting: async () => { skips++; }, clients: { claim: async () => {} } },
    caches: { open: async () => ({ addAll: async (paths: string[]) => { cached.push(...paths); } }), keys: async () => [], delete: async () => true, match: async (request: Request) => { matches.push(new URL(request.url).pathname); return undefined; } },
    fetch: async (request: Request) => { if (new URL(request.url).pathname === "/offline-test") throw new Error("synthetic offline"); return new Response("synthetic static response"); }, URL, Response,
  });
  const waitUntil = (promise: Promise<unknown>) => { work.push(promise); };
  handlers.get("install")!({ waitUntil });
  await Promise.all(work);
  expect(skips).toBe(0);
  expect(cached.sort()).toEqual(["/icons/lifehint-fold-192.png", "/icons/lifehint-fold-512.png", "/icons/lifehint-fold.svg"]);
  handlers.get("message")!({ waitUntil, data: { type: "ACTIVATE_UPDATE" }, source: { url: "https://unrelated.example/" } });
  expect(skips).toBe(0);
  handlers.get("message")!({ waitUntil, data: { type: "ACTIVATE_UPDATE" }, source: { url: "http://localhost:3018/me" } });
  await Promise.all(work);
  expect(skips).toBe(1);
  let responses = 0;
  for (const pathname of ["/api/session", "/api/day", "/api/captures", "/api/places"]) handlers.get("fetch")!({ request: new Request(`http://localhost:3018${pathname}`), respondWith: () => { responses++; } });
  handlers.get("fetch")!({ request: new Request("http://localhost:3018/today?_rsc=synthetic", { headers: { RSC: "1" } }), respondWith: () => { responses++; } });
  expect(responses).toBe(0);
  let offline: Promise<Response> | undefined;
  handlers.get("fetch")!({ request: { url: "http://localhost:3018/offline-test", method: "GET", headers: new Headers(), mode: "navigate" }, respondWith: (response) => { offline = response; } });
  const response = await offline;
  expect(response?.status).toBe(503);
  expect(response?.headers.get("cache-control")).toBe("no-store");
  expect(await response?.text()).toContain("Du er frakoblet");
  expect(matches).toEqual([]);
});

test("a real waiting worker activates only through the explicit control without reloading an unsaved page", async ({ page }) => {
  await syntheticApi(page);
  await page.goto("/me");
  await page.getByRole("button", { name: "Profil og utseende", exact: true }).click();
  await page.getByRole("button", { name: "LifeHint som app", exact: true }).click();
  await expect(page.locator("#display-name")).toHaveValue("Syntetisk PWA-test");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? ""), { timeout: 20_000 }).toBe("http://localhost:3018/sw.js");
  await page.locator("#display-name").fill("Ulagret syntetisk utkast under ekte oppdatering");
  let navigations = 0;
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) navigations++; });
  // A changed script URL triggers an actual same-scope update without editing the
  // source file, invoking Next HMR, or replacing navigator.serviceWorker.
  const probePath = `/sw.js?lifehint-update-probe=${Date.now()}`;
  const probeUrl = `http://localhost:3018${probePath}`;
  await page.evaluate(async (url) => { await navigator.serviceWorker.register(url, { scope: "/", updateViaCache: "none" }); }, probePath);
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration("/"))?.waiting?.scriptURL ?? ""), { timeout: 20_000 }).toBe(probeUrl);
  await expect(page.getByRole("button", { name: "Aktiver oppdatering", exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe("http://localhost:3018/sw.js");
  expect(navigations).toBe(0);
  await page.getByRole("button", { name: "Aktiver oppdatering", exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? ""), { timeout: 20_000 }).toBe(probeUrl);
  await expect(page.getByRole("button", { name: "Last siden på nytt", exact: true })).toBeVisible();
  await expect(page.locator("#display-name")).toHaveValue("Ulagret syntetisk utkast under ekte oppdatering");
  expect(navigations).toBe(0);
  const stored = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) if (name.startsWith("lifehint-static-")) for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
    return urls.sort();
  });
  expect(stored).toEqual(["/icons/lifehint-fold-192.png", "/icons/lifehint-fold-512.png", "/icons/lifehint-fold.svg"]);
});

test("actual Chromium reports the manifest installable and real worker storage contains only icons", async () => {
  // Playwright's ordinary isolated contexts are incognito and cannot install apps.
  // An empty path creates a fresh temporary persistent profile, removed on close.
  const context = await chromium.launchPersistentContext("", { headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, baseURL: "http://localhost:3018", serviceWorkers: "allow" });
  try {
  const page = await context.newPage();
  await syntheticApi(page, true);
  await page.goto("/login");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.enable");
  const manifest = await cdp.send("Page.getAppManifest");
  expect(manifest.errors).toEqual([]);
  expect(manifest.url).toContain("/manifest.webmanifest");
  expect(JSON.parse(manifest.data ?? "{}").start_url).toBe("/today");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(async () => (await cdp.send("Page.getInstallabilityErrors")).installabilityErrors.map((error) => error.errorId), { timeout: 20_000 }).toEqual([]);
  const stored = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) if (name.startsWith("lifehint-static-")) for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
    return urls.sort();
  });
  expect(stored).toEqual(["/icons/lifehint-fold-192.png", "/icons/lifehint-fold-512.png", "/icons/lifehint-fold.svg"]);
  } finally { await context.close(); }
});
