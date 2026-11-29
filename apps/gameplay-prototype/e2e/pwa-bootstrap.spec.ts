import { expect, test, type Page } from '@playwright/test';
import { createNewWorld, STORAGE_KEY } from '../src/simulation.js';

async function seedIsolatedSave(page: Page): Promise<void> {
  const world = createNewWorld();
  world.lastSimulatedAtMs = Date.now();
  await page.addInitScript(({ key, state }) => {
    if (sessionStorage.getItem(`${key}:pwa-bootstrap-seeded`) === '1') return;
    localStorage.setItem(key, JSON.stringify(state));
    sessionStorage.setItem(`${key}:pwa-bootstrap-seeded`, '1');
  }, { key: STORAGE_KEY, state: world });
}

async function waitForGame(page: Page): Promise<void> {
  await expect(page.locator('#world-scene canvas')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('#boot-recovery')).toBeHidden();
  await expect(page.locator('#catchup-status')).toBeHidden();
}

test('an online warm PWA cache cold-starts offline with the same settlement', async ({ page, context }) => {
  test.setTimeout(120_000);
  await seedIsolatedSave(page);
  await page.goto('/');
  await waitForGame(page);
  await page.locator('#menu-button').click();
  await expect(page.locator('#offline-cache-status')).toBeVisible({ timeout: 30_000 });

  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 30_000 }).toBe(true);
  const savedBeforeOffline = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  expect(savedBeforeOffline).not.toBeNull();

  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForGame(page);
  const savedOffline = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  expect(JSON.parse(savedOffline!).residents).toHaveLength(3);
  await page.locator('#menu-button').click();
  await expect(page.locator('#offline-cache-status')).toBeVisible();
  await context.setOffline(false);
});

test('a missing JavaScript bundle shows a useful retry without hiding the export controls', async ({ page }) => {
  test.setTimeout(90_000);
  await seedIsolatedSave(page);
  let failBundle = true;
  await page.route('**/assets/*.js', (route) => failBundle
    ? route.fulfill({ status: 502, contentType: 'text/plain', body: 'temporary tunnel gateway failure' })
    : route.continue());
  await page.goto('/');
  await expect(page.locator('#boot-recovery')).toHaveAttribute('data-state', 'error');
  await expect(page.locator('#boot-recovery-message')).toContainText('игры');
  await expect(page.locator('#boot-retry')).toBeVisible();
  await expect(page.locator('#boot-export-save')).toBeVisible();
  await expect(page.locator('#boot-export-diagnostics')).toBeVisible();
  await expect(page.locator('#world-scene')).toHaveCSS('visibility', 'hidden');

  failBundle = false;
  await page.locator('#boot-retry').click();
  await waitForGame(page);
});

test('a missing stylesheet leaves the boot shell styled and reports the specific stage', async ({ page }) => {
  test.setTimeout(90_000);
  await seedIsolatedSave(page);
  let failStylesheet = true;
  await page.route('**/assets/*.css', (route) => failStylesheet
    ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing stylesheet' })
    : route.continue());
  await page.goto('/');
  await expect(page.locator('#boot-recovery')).toHaveAttribute('data-state', 'error');
  await expect(page.locator('#boot-recovery-message')).toContainText('стили игры');
  await expect(page.locator('#world-scene')).toHaveCSS('visibility', 'hidden');

  failStylesheet = false;
  await page.locator('#boot-retry').click();
  await waitForGame(page);
});

test('a noncritical icon 404 does not flash a fatal startup message', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('**/icons/favicon-32.png', (route) => route.fulfill({ status: 404, body: 'missing icon' }));
  await page.goto('/');
  await waitForGame(page);
  await page.waitForTimeout(200);
  await expect(page.locator('#boot-recovery')).toBeHidden();
});
