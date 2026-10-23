import { test, expect } from "@playwright/test";

test.use({serviceWorkers:"allow"});
test("PWA caches only static icons and gives a generic offline page",async({page,context})=>{
  await page.goto("/login");
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  const manifest=await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({name:"LifeHint",start_url:"/today",display:"standalone"});
  for(const icon of manifest.icons)expect((await page.request.get(icon.src)).ok()).toBe(true);
  const personal=await page.request.get("/api/day?date=2026-10-01&kind=day");
  expect(personal.status()).toBe(401);
  expect(personal.headers()["cache-control"]).toContain("no-store");
  const cached=await page.evaluate(async()=>{
    const paths:string[]=[];
    for(const key of await caches.keys())for(const request of await (await caches.open(key)).keys())paths.push(new URL(request.url).pathname);
    return paths.sort();
  });
  expect(cached).toEqual(["/icons/lifehint-192.png","/icons/lifehint-512.png","/icons/lifehint.svg"]);
  expect(await page.evaluate(()=>Object.keys(localStorage))).toEqual([]);
  await context.setOffline(true);
  await page.goto("/today");
  await expect(page.getByRole("heading",{name:"Du er frakoblet"})).toBeVisible();
  await expect(page.getByText("Ingen helsedata er lagret for frakoblet bruk.",{exact:false})).toBeVisible();
  expect(await page.evaluate(()=>Object.keys(localStorage))).toEqual([]);
});
