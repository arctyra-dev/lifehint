import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { assertTestDatabase } from '../scripts/local';

// Real local Auth/API/DB; only independent synthetic generic exercises.
test.use({ serviceWorkers: 'block', trace: 'off' });
const target = JSON.parse(readFileSync('.local/test-env.json', 'utf8')) as {databaseUrl: string; apiUrl: string; serviceKey: string};
assertTestDatabase(target.databaseUrl);
if (new URL(target.apiUrl).port !== '55331') throw new Error('Unexpected test Auth');
const db = postgres(target.databaseUrl, {max: 1, prepare: false});
const admin = createClient(target.apiUrl, target.serviceKey, {auth: {persistSession: false, autoRefreshToken: false}});
const token = crypto.randomUUID().slice(0, 8), emails = [0, 1].map(index => `exercise-${index}-${token}@synthetic.test`);
const owners: string[] = [], exerciseIds = new Set<string>();

test.beforeAll(async () => {
  for (const email of emails) {
    const result = await admin.auth.admin.createUser({email, email_confirm: true});
    if (result.error || !result.data.user) throw new Error('Synthetic Auth setup failed');
    owners.push(result.data.user.id);
    await db`insert into public.profiles(user_id,is_demo,display_name) values(${result.data.user.id},true,'Syntetisk øvelsesbruker')`;
  }
});
test.afterAll(async () => {
  for (const owner of owners) await admin.auth.admin.deleteUser(owner);
  for (const id of exerciseIds) await db`delete from public.exercises where id=${id}`;
  await db.end();
});
async function login(page: Page, index = 0) {
  const result = await admin.auth.admin.generateLink({type: 'magiclink', email: emails[index]});
  if (result.error) throw new Error('Synthetic login failed');
  expect((await page.request.post('/api/auth/verify', {data: {email: emails[index], token: result.data.properties.email_otp}, headers: {Origin: 'http://localhost:3018'}})).status()).toBe(200);
}

for (const mobile of [false, true]) test(`shared catalogue and guide ${mobile ? 'mobile dark' : 'desktop light'}`, async ({page, browser}, testInfo) => {
  await page.setViewportSize(mobile ? {width: 390, height: 844} : {width: 1365, height: 980});
  await page.emulateMedia({colorScheme: mobile ? 'dark' : 'light'});
  const errors: string[] = []; page.on('pageerror', failure => errors.push(failure.message));
  await login(page);
  const name = `Syntetisk trekk ${token} ${mobile ? 'mobil' : 'desktop'}`;
  const created = await page.request.post('/api/exercises', {data: {name, description: 'Uavhengig syntetisk utførelse.', aliases: [`Testnavn ${token} ${mobile}`], category: 'strength', equipment: 'cable', share: true, requestId: crypto.randomUUID()}, headers: {Origin: 'http://localhost:3018'}});
  expect(created.status()).toBe(201); const exercise = (await created.json()).data; exerciseIds.add(exercise.id);
  // Add independent synthetic facets so the combination can be tested without provider data.
  await db`update public.exercises set definition=jsonb_set(definition, '{primaryMuscles}', '["biceps"]'::jsonb) where id=${exercise.id}`;
  const other = await page.request.post('/api/exercises', {data: {name: `Syntetisk alternativ ${token} ${mobile}`, share: true, requestId: crypto.randomUUID()}, headers: {Origin: 'http://localhost:3018'}});
  expect(other.status()).toBe(201); const otherExercise = (await other.json()).data; exerciseIds.add(otherExercise.id);
  await db`update public.exercises set definition=jsonb_set(definition, '{primaryMuscles}', '["triceps"]'::jsonb) where id=${otherExercise.id}`;
  await page.goto('/health/training'); await expect(page).toHaveURL(/\/training$/);
  const mainNav = page.getByRole('navigation', {name: mobile ? 'Mobilmeny' : 'Hovedmeny', exact: true});
  await expect(mainNav.getByRole('link', {name: 'Trening', exact: true})).toHaveAttribute('aria-current', 'page');
  await page.getByRole('navigation', {name: 'Trening', exact: true}).getByRole('link', {name: 'Øvelser', exact: true}).click();
  await page.getByRole('searchbox', {name: 'Søk etter øvelse'}).fill(`Testnavn ${token} ${mobile}`);
  const card = page.getByRole('article', {name, exact: true}); await expect(card).toBeVisible();
  if (mobile) {
    const filters = page.getByRole('button', {name: 'Filtre (0)', exact: true});
    await expect(filters).toHaveAttribute('aria-expanded', 'false');
    await filters.focus(); await page.keyboard.press('Enter');
    await expect(filters).toHaveAttribute('aria-expanded', 'true');
  }
  await page.getByRole('combobox', {name: 'Kategori', exact: true}).click(); await page.getByRole('option', {name: 'Styrke', exact: true}).click();
  await expect(card).toBeVisible();
  await page.getByRole('combobox', {name: 'Utstyr', exact: true}).click(); await page.getByRole('option', {name: 'Kabel', exact: true}).click();
  await page.getByRole('combobox', {name: 'Muskelgruppe', exact: true}).click(); await page.getByRole('option', {name: 'Triceps', exact: true}).click();
  await expect(page.getByText('Ingen øvelser funnet', {exact: true})).toBeVisible();
  await page.getByRole('combobox', {name: 'Muskelgruppe', exact: true}).click(); await page.getByRole('option', {name: 'Biceps', exact: true}).click();
  await expect(card).toBeVisible();
  if (mobile) {
    const filters = page.getByRole('button', {name: 'Filtre (3)', exact: true});
    await filters.click(); await expect(filters).toHaveAttribute('aria-expanded', 'false');
    await expect(card).toBeVisible();
    await filters.click(); await expect(page.getByRole('combobox', {name: 'Kategori'})).toContainText('Styrke');
  }
  await expect(page.getByRole('combobox', {name: 'Kategori'})).toContainText('Styrke');
  await expect(page.getByRole('combobox', {name: 'Utstyr'})).toContainText('Kabel');
  await expect(page.getByRole('combobox', {name: 'Muskelgruppe'})).toContainText('Biceps');
  for (const label of ['Kategori', 'Utstyr', 'Muskelgruppe']) {
    await page.getByRole('combobox', {name: label, exact: true}).click(); await page.getByRole('option', {name: 'Alle', exact: true}).click();
  }
  if (mobile) await expect(page.getByRole('button', {name: 'Filtre (0)', exact: true})).toBeVisible();
  await expect(card).toBeVisible();
  await card.getByRole('button', {name: `Se veiledning for ${name}`, exact: true}).focus(); await page.keyboard.press('Enter');
  const guide = page.getByRole('dialog', {name, exact: true}); await expect(guide).toContainText('Uavhengig syntetisk utførelse.'); await expect(guide).toContainText('LifeHint-fellesskapet');
  await page.screenshot({path: testInfo.outputPath(`exercise-guide-${mobile ? 'mobile-dark' : 'desktop-light'}.png`), animations: 'disabled'});
  // Switching from keyboard-open to pointer-close must not replay the drawer
  // entrance animation and move the button away before pointerup.
  await guide.getByRole('button', {name: 'Lukk', exact: true}).click();
  await expect(guide).toHaveCount(0);
  await expect(page).toHaveURL(/\/training\/exercises$/);
  await page.getByRole('searchbox', {name: 'Søk etter øvelse'}).fill(`Finnes ikke ${token}`);
  await expect(page.getByText('Ingen øvelser funnet', {exact: true})).toBeVisible();
  const otherContext = await browser.newContext({baseURL: 'http://localhost:3018'});
  try {const secondPage = await otherContext.newPage(); await login(secondPage, 1); const shared = await secondPage.request.get(`/api/exercises/${exercise.id}`); expect(shared.status()).toBe(200); expect((await shared.json()).data).toMatchObject({id: exercise.id, name}); expect(JSON.stringify((await shared.json()).data)).not.toContain(owners[0]);} finally {await otherContext.close();}
  await page.emulateMedia({colorScheme: mobile ? 'light' : 'dark'}); await expect(page.locator('html')).toHaveClass(mobile ? /light/ : /dark/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); expect(errors).toEqual([]);
});

test('create missing shared exercise inside workout and preserve private prescription', async ({page}) => {
  await login(page); await page.goto('/training');
  await page.getByRole('button', {name: 'Ny treningsøkt', exact: true}).click();
  const editor = page.getByRole('dialog', {name: 'Ny treningsøkt', exact: true});
  await editor.getByLabel('Navn på treningsøkten').fill(`Syntetisk ny økt ${token}`);
  await editor.getByRole('button', {name: 'Legg til øvelse', exact: true}).click();
  const picker = page.getByRole('dialog', {name: 'Velg øvelse', exact: true}), name = `Syntetisk ny øvelse ${token}`;
  await picker.getByRole('searchbox', {name: 'Søk etter øvelse'}).fill(name); await expect(picker.getByText('Ingen øvelser funnet', {exact: true})).toBeVisible();
  await picker.getByRole('button', {name: 'Legg til manglende øvelse', exact: true}).click();
  const create = page.getByRole('dialog', {name: 'Ny felles øvelse', exact: true});
  await expect(create.getByRole('button', {name: 'Opprett felles øvelse', exact: true})).toBeDisabled();
  await create.getByLabel('Utførelse (valgfritt)', {exact: true}).fill('Felles syntetisk teknikk.');
  await create.getByRole('checkbox').check(); await create.getByRole('button', {name: 'Opprett felles øvelse', exact: true}).click();
  await expect(create).toHaveCount(0); await expect(editor).toContainText(name);
  await editor.getByLabel('Beskrivelse for øvelse 1').fill('Syntetisk privat opplegg som ikke skal deles.');
  await editor.getByRole('button', {name: 'Lagre treningsøkt', exact: true}).click(); await expect(editor).toHaveCount(0);
  const response = await page.request.get(`/api/exercises?q=${encodeURIComponent(name)}`), exercise = (await response.json()).data.exercises[0]; exerciseIds.add(exercise.id);
  expect(exercise.description).toBe('Felles syntetisk teknikk.'); expect(JSON.stringify(exercise)).not.toContain('Syntetisk privat opplegg');
  const list = await page.request.get('/api/workout-templates'), template = (await list.json()).data.templates.find((item: {name: string}) => item.name === `Syntetisk ny økt ${token}`);
  const detail = (await (await page.request.get(`/api/workout-templates/${template.id}`)).json()).data;
  expect(detail.template.exercises[0]).toMatchObject({exerciseId: exercise.id, name, description: 'Syntetisk privat opplegg som ikke skal deles.'});
});

test('catalogue authentication and bounded queries', async ({page, request}) => {
  const anonymous = await request.get('/api/exercises'); expect(anonymous.status()).toBe(401); expect(anonymous.headers()['cache-control']).toContain('no-store');
  await login(page); expect((await page.request.get('/api/exercises?limit=51')).status()).toBe(400);
});
