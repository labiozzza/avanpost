import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { test, expect, type Page } from '@playwright/test';
import { LAND_GRID_CONFIG, footprintCenterX } from '../src/land-grid.js';
import { createNewWorld, STORAGE_KEY, WORLD, type PrototypeWorld } from '../src/simulation.js';

const evidence = process.env.PLAYWRIGHT_EVIDENCE_DIR ??
  resolve(dirname(fileURLToPath(import.meta.url)), '../docs/mobile-ux-catchup-fix');
const viewports = [
  { name: 'portrait-390x844', width: 390, height: 844 },
  { name: 'landscape-844x390', width: 844, height: 390 },
  { name: 'portrait-375x667', width: 375, height: 667 },
  { name: 'desktop-1366x768', width: 1366, height: 768 },
  { name: 'desktop-1792x828', width: 1792, height: 828 }
] as const;
const TEST_SAWMILL_X = footprintCenterX({ column: 0, row: LAND_GRID_CONFIG.surfaceCellRow },
  { widthCells: 2, heightCells: 1 });

function freshWorld(): PrototypeWorld {
  const world = createNewWorld();
  // Keep seeded fixtures within the actual 120-unit warehouse capacity. An
  // invalid fixture intentionally opens the user's save-recovery dialog and
  // blocks all pointer-driven UI coverage.
  world.stores[0]!.wood = 30;
  world.stores[0]!.ore = 20;
  world.lastSimulatedAtMs = Date.now();
  return world;
}

function sixResidentWorld(): PrototypeWorld {
  const world = freshWorld();
  const template = structuredClone(world.residents[0]!);
  for (const [index, x] of [900, 1120, 1760].entries()) {
    world.residents.push({ ...structuredClone(template), id: `r${index + 4}`, name: `Житель ${index + 4}`, x,
      role: 'idle', mode: 'idle', task: 'Ждёт назначения', blockedReason: null, cargo: null, cargoAmount: 0,
      targetX: null, targetY: null, targetSiteId: null, targetStoreId: null, pickupStoreId: null,
      pickupResource: null, pickupStockpileId: null, pickupAmount: 0, progress: 0, logisticsRequestId: null });
  }
  return world;
}

async function seed(page: Page, world: PrototypeWorld): Promise<void> {
  await page.addInitScript(({ key, state }) => {
    const marker = `${key}:mobile-ux-test-seeded`;
    if (sessionStorage.getItem(marker) === '1') return;
    localStorage.setItem(key, JSON.stringify(state));
    sessionStorage.setItem(marker, '1');
  },
    { key: STORAGE_KEY, state: world });
}

async function readWorld(page: Page): Promise<PrototypeWorld> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)!) as PrototypeWorld, STORAGE_KEY);
}

async function openGame(page: Page, viewport = { width: 1366, height: 768 }): Promise<void> {
  await page.setViewportSize(viewport);
  await page.goto('/');
  await expect(page.locator('#world-scene canvas')).toBeVisible();
  await expect(page.locator('#catchup-status')).toBeHidden();
}

async function pagePointForWorld(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.locator('canvas').evaluate((element, target) => {
    const canvas = element as HTMLCanvasElement;
    const bounds = canvas.getBoundingClientRect();
    const view = JSON.parse(canvas.dataset.worldView!) as { x: number; y: number; width: number; height: number };
    return {
      x: bounds.x + (target.x - view.x) * bounds.width / view.width,
      y: bounds.y + (target.y - view.y) * bounds.height / view.height
    };
  }, { x, y });
}

async function tapWorld(page: Page, x: number, y: number): Promise<void> {
  const point = await page.locator('canvas').evaluate((element, target) => {
    const canvas = element as HTMLCanvasElement;
    const bounds = canvas.getBoundingClientRect();
    const view = JSON.parse(canvas.dataset.worldView!) as { x: number; y: number; width: number; height: number };
    return {
      x: (target.x - view.x) * bounds.width / view.width,
      y: (target.y - view.y) * bounds.height / view.height
    };
  }, { x, y });
  await page.locator('canvas').click({ position: point });
}

async function dragResident(page: Page, residentId: string, target: { x: number; y: number }, role: string,
  screenshotName?: string, assertNoTeleport = true): Promise<PrototypeWorld['residents'][number]> {
  const roleCodes: Record<string, string> = {
    'Лесоруб': 'woodcutter', 'Каменщик': 'miner', 'Строитель': 'builder', 'Грузчик': 'hauler'
  };
  const roleCode = roleCodes[role];
  expect(roleCode, `known drag role label: ${role}`).toBeTruthy();
  const { start, end, startX } = await page.locator('canvas').evaluate((element, input) => {
    const canvas = element as HTMLCanvasElement;
    const bounds = canvas.getBoundingClientRect();
    const view = JSON.parse(canvas.dataset.worldView!) as { x: number; y: number; width: number; height: number };
    const person = (JSON.parse(localStorage.getItem(input.key)!) as PrototypeWorld).residents
      .find((resident) => resident.id === input.residentId)!;
    const point = (x: number, y: number) => ({
      x: bounds.x + (x - view.x) * bounds.width / view.width,
      y: bounds.y + (y - view.y) * bounds.height / view.height
    });
    return { start: point(person.x, person.y - 50), end: point(input.target.x, input.target.y), startX: person.x };
  }, { key: STORAGE_KEY, residentId, target });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 2 });
  await expect(page.locator('canvas')).toHaveAttribute('data-drag-role', roleCode!);
  if (screenshotName) await capture(page, screenshotName);
  await page.mouse.up();
  const savedWorld = await readWorld(page);
  const assigned = savedWorld.residents.find((candidate) => candidate.id === residentId)!;
  expect(assigned.role, 'the role is persisted by the drag action').toBe(roleCode);
  if (assertNoTeleport) {
    const distanceToDrop = Math.abs(target.x - startX);
    expect(Math.abs(assigned.x - startX), `${residentId} walks to the target instead of teleporting`)
      .toBeLessThan(distanceToDrop * 0.8);
  }
  return assigned;
}

async function capture(page: Page, name: string): Promise<void> {
  mkdirSync(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, `${name}.png`) });
}

test('closing sawmill and placement panels leaves navigation, residents, menu and camera responsive', async ({ page }) => {
  const world = freshWorld();
  world.buildings.push({ id: 'ready-sawmill-card', kind: 'sawmill', x: 1450, y: WORLD.groundY,
    gridColumn: 5, gridRow: 2, footprint: { widthCells: 2, heightCells: 1 }, sourceTreeId: 'tree-home' });
  await seed(page, world);
  await openGame(page);

  const readySawmill = (await readWorld(page)).buildings.find((building) => building.id === 'ready-sawmill-card')!;
  await tapWorld(page, readySawmill.x, WORLD.groundY - 80);
  await expect(page.locator('#selection-title')).toHaveText('Лесопилка');
  await capture(page, 'p0-sawmill-card-open');
  await page.locator('#close-panel').click();
  await expect(page.locator('#control-panel')).toBeHidden();
  await capture(page, 'p0-sawmill-card-closed');
  const cameraBefore = JSON.parse((await page.locator('canvas').getAttribute('data-world-view'))!).x as number;
  const bounds = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * 0.72, bounds.y + bounds.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.55, bounds.y + bounds.height * 0.3, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Number(JSON.parse((await page.locator('canvas').getAttribute('data-world-view'))!).x))
    .not.toBe(cameraBefore);

  const warehouse = (await readWorld(page)).stores[0]!;
  await tapWorld(page, warehouse.x, WORLD.groundY - 80);
  await expect(page.locator('#selection-title')).toHaveText('Склад');
  await page.locator('#close-panel').click();

  await page.locator('#dock-build').click();
  await page.locator('#build-sawmill').click();
  await expect(page.locator('#placement-banner')).toBeVisible();
  await expect(page.locator('#grid-button')).toHaveText('Режим размещения');
  await tapWorld(page, 750, 450);
  await expect(page.locator('#confirm-placement')).toBeVisible();
  await page.locator('#close-panel').click();
  await expect(page.locator('#placement-banner')).toBeVisible();
  await expect(page.locator('#grid-button')).toHaveText('Режим размещения');
  await page.locator('#cancel-placement').click();
  await expect(page.locator('#placement-banner')).toBeHidden();
  await expect(page.locator('#grid-button')).toHaveText('Сетка: выкл.');

  await page.locator('#dock-build').click();
  await page.locator('#build-sawmill').click();
  await page.locator('#dock-residents').click();
  await expect(page.locator('#placement-banner')).toBeHidden();
  await expect(page.locator('.resident-row')).toHaveCount(3);
  await page.locator('.resident-row').first().click();
  await expect(page.locator('#selection-title')).toContainText('Илья');

  await page.locator('#dock-build').click();
  await page.locator('#build-sawmill').click();
  await page.locator('#menu-button').click();
  await expect(page.locator('#control-panel')).toHaveAttribute('data-mode', 'menu');
  await expect(page.locator('#placement-banner')).toBeHidden();
  await page.locator('#dock-focus').click();
  await expect(page.locator('#control-panel')).toBeHidden();
  await expect(page.locator('#placement-banner')).toBeHidden();
  await expect(page.locator('canvas')).toHaveAttribute('data-scene-heartbeat', /\d+/);
  await capture(page, 'placement-cancel-and-navigation-1366x768');
});

test('50 real touch cycles after building a sawmill preserve camera, selection, residents and drag input', async ({ browser }) => {
  test.setTimeout(12 * 60_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true
  });
  const page = await context.newPage();
  const world = freshWorld();
  world.stores[0]!.wood = 75;
  world.stores[0]!.ore = 40;
  Object.assign(world.residents[0]!, { role: 'builder', mode: 'idle', task: 'Готов строить' });
  await seed(page, world);
  await openGame(page, { width: 390, height: 844 });
  const canvas = page.locator('#world-scene canvas');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });

  const touchTap = async (point: { x: number; y: number }): Promise<void> => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, ...point }] });
    await new Promise((resolve) => setTimeout(resolve, 25));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await new Promise((resolve) => setTimeout(resolve, 35));
  };
  const touchButton = async (selector: string): Promise<void> => {
    const button = page.locator(selector);
    await expect(button, `${selector} is available for touch`).toBeVisible();
    await button.tap();
  };
  const pointForWorld = async (x: number, y: number): Promise<{ x: number; y: number }> =>
    canvas.evaluate((element, target) => {
      const targetCanvas = element as HTMLCanvasElement;
      const bounds = targetCanvas.getBoundingClientRect();
      const view = JSON.parse(targetCanvas.dataset.worldView ?? '{}') as { x: number; y: number; width: number; height: number };
      return { x: bounds.left + (target.x - view.x) * bounds.width / view.width,
        y: bounds.top + (target.y - view.y) * bounds.height / view.height };
    }, { x, y });
  const emptyTouchPoint = async (): Promise<{ x: number; y: number }> => canvas.evaluate((element) => {
    const target = element as HTMLCanvasElement;
    const bounds = target.getBoundingClientRect();
    const view = JSON.parse(target.dataset.worldView ?? '{}') as { x: number; y: number };
    const zoom = Number(target.dataset.cameraZoom);
    const objects = JSON.parse(target.dataset.objectBounds ?? '{}') as {
      warehouse: { left: number; right: number; top: number; bottom: number } | null;
      residents: Array<{ left: number; right: number; top: number; bottom: number }>;
    };
    const rectangles = [objects.warehouse, ...objects.residents].filter(Boolean).map((object) => ({
      left: bounds.left + (object!.left - view.x) * zoom,
      right: bounds.left + (object!.right - view.x) * zoom,
      top: bounds.top + (object!.top - view.y) * zoom,
      bottom: bounds.top + (object!.bottom - view.y) * zoom
    }));
    const labels = JSON.parse(target.dataset.labelScreenBounds ?? '[]') as Array<{
      x: number; y: number; width: number; height: number
    }>;
    const obstructions = ['.hud-top', '.action-dock', '#control-panel:not([hidden])']
      .map((selector) => document.querySelector<HTMLElement>(selector))
      .filter((overlay): overlay is HTMLElement => Boolean(overlay))
      .map((overlay) => overlay.getBoundingClientRect());
    const intersects = (rect: { left: number; right: number; top: number; bottom: number },
      point: { x: number; y: number }): boolean => point.x >= rect.left && point.x <= rect.right &&
        point.y >= rect.top && point.y <= rect.bottom;
    for (const y of [0.4, 0.32, 0.48]) for (const x of [0.5, 0.35, 0.65]) {
      const point = { x: bounds.left + bounds.width * x, y: bounds.top + bounds.height * y };
      const labelRects = labels.map((label) => ({ left: label.x, right: label.x + label.width,
        top: label.y, bottom: label.y + label.height }));
      if ([...rectangles, ...labelRects].some((rect) => intersects(rect, point)) ||
          obstructions.some((rect) => intersects(rect, point))) continue;
      return point;
    }
    throw new Error('No empty touch point is available away from residents, labels, and controls.');
  });
  const swipe = async (from: { x: number; y: number }, to: { x: number; y: number }, steps = 6): Promise<void> => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, ...from }] });
    await new Promise((resolve) => setTimeout(resolve, 16));
    for (let step = 1; step <= steps; step += 1) {
      const amount = step / steps;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1,
        x: from.x + (to.x - from.x) * amount, y: from.y + (to.y - from.y) * amount }] });
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await new Promise((resolve) => setTimeout(resolve, 25));
  };
  const moveCameraToSawmill = async (): Promise<void> => {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const state = await canvas.evaluate((element) => {
        const target = element as HTMLCanvasElement;
        return { view: JSON.parse(target.dataset.worldView ?? '{}') as { x: number; width: number },
          zoom: Number(target.dataset.cameraZoom), bounds: target.getBoundingClientRect() };
      });
      const centerX = state.view.x + state.view.width / 2;
      const worldDelta = TEST_SAWMILL_X - centerX;
      if (Math.abs(worldDelta) < state.view.width * 0.2) return;
      const point = { x: state.bounds.left + state.bounds.width * 0.5, y: state.bounds.top + state.bounds.height * 0.38 };
      const dx = Math.max(-155, Math.min(155, -worldDelta * state.zoom));
      await swipe(point, { x: point.x + dx, y: point.y });
    }
    const finalView = await canvas.evaluate((element) => JSON.parse((element as HTMLCanvasElement).dataset.worldView ?? '{}') as { x: number; width: number });
    expect(TEST_SAWMILL_X).toBeGreaterThan(finalView.x - 20);
    expect(TEST_SAWMILL_X).toBeLessThan(finalView.x + finalView.width + 20);
  };
  const advanceOfflineTime = async (seconds: number): Promise<void> => {
    const nextTime = await page.evaluate(() => Date.now() + 1000);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.setSystemTime(nextTime + seconds * 1000);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.locator('#catchup-status')).toBeHidden({ timeout: 30_000 });
  };

  // Build once through the placement UI, then exercise the repeated close and touch flow.
  await touchButton('#dock-build');
  await touchButton('#build-sawmill');
  await moveCameraToSawmill();
  const placementPoint = await pointForWorld(TEST_SAWMILL_X, WORLD.groundY - 45);
  await touchTap(placementPoint);
  await expect(page.locator('#selection-title')).toHaveText('Предпросмотр: лесопилка');
  await touchButton('#confirm-placement');
  await expect.poll(async () => (await readWorld(page)).sites.some((site) => site.kind === 'sawmill')).toBe(true);
  let completed = false;
  for (let waited = 0; waited < 900 && !completed; waited += 60) {
    await advanceOfflineTime(60);
    completed = (await readWorld(page)).buildings.some((building) => building.kind === 'sawmill');
  }
  expect(completed, 'the funded sawmill completes through worker delivery and construction').toBe(true);
  const builtWorld = await readWorld(page);
  const sawmill = builtWorld.buildings.find((building) => building.kind === 'sawmill')!;
  const coveredTreeId = sawmill.sourceTreeId!;
  await expect.poll(async () => {
    const trees = await canvas.getAttribute('data-trees');
    return (JSON.parse(trees ?? '[]') as Array<{ id: string; visible: boolean }>).find((tree) => tree.id === coveredTreeId)?.visible;
  }).toBe(false);

  for (let cycle = 0; cycle < 50; cycle += 1) {
    const viewport = Math.floor(cycle / 10) % 2 === 0
      ? { width: 390, height: 844 }
      : { width: 844, height: 390 };
    if (cycle % 10 === 0) {
      await page.setViewportSize(viewport);
      await expect.poll(async () => canvas.evaluate((element) => (element as HTMLCanvasElement).width)).toBe(viewport.width);
    }
    await touchButton('#dock-focus');
    await moveCameraToSawmill();
    const pinchScale = cycle % 2 === 0 ? 1.18 : 0.84;
    const bounds = await canvas.boundingBox();
    expect(bounds).not.toBeNull();
    const pinchCenter = { x: bounds!.x + bounds!.width * 0.5, y: bounds!.y + bounds!.height * 0.38 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
      { id: 1, x: pinchCenter.x - 42, y: pinchCenter.y }, { id: 2, x: pinchCenter.x + 42, y: pinchCenter.y }
    ] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
      { id: 1, x: pinchCenter.x - 42 * pinchScale, y: pinchCenter.y },
      { id: 2, x: pinchCenter.x + 42 * pinchScale, y: pinchCenter.y }
    ] });
    await new Promise((resolve) => setTimeout(resolve, 24));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await moveCameraToSawmill();
    const sawmillPoint = await pointForWorld(sawmill.x + 150, WORLD.groundY - 200);
    await touchTap(sawmillPoint);
    await expect(page.locator('#selection-title')).toHaveText('Лесопилка');
    await touchButton('#close-panel');
    await expect(page.locator('#control-panel')).toBeHidden();

    const empty = await emptyTouchPoint();
    const cameraBefore = await canvas.evaluate((element) => ({
      view: JSON.parse((element as HTMLCanvasElement).dataset.worldView ?? '{}') as {
        x: number; y: number; width: number; height: number
      },
      bounds: JSON.parse((element as HTMLCanvasElement).dataset.worldBounds ?? '{}') as {
        left: number; top: number; right: number; bottom: number
      }
    }));
    const amount = 42;
    let panTarget: { x: number; y: number };
    if (cameraBefore.view.x > cameraBefore.bounds.left + 10) panTarget = { x: empty.x + amount, y: empty.y };
    else if (cameraBefore.view.x + cameraBefore.view.width < cameraBefore.bounds.right - 10) {
      panTarget = { x: empty.x - amount, y: empty.y };
    } else if (cameraBefore.view.y > cameraBefore.bounds.top + 10) {
      panTarget = { x: empty.x, y: empty.y + amount };
    } else panTarget = { x: empty.x, y: empty.y - amount };
    await swipe(empty, panTarget);
    const cameraAfter = await canvas.evaluate((element) => JSON.parse(
      (element as HTMLCanvasElement).dataset.worldView ?? '{}') as { x: number; y: number });
    expect(cameraAfter.x !== cameraBefore.view.x || cameraAfter.y !== cameraBefore.view.y,
      `camera should pan after closing sawmill on touch cycle ${cycle + 1}`).toBe(true);

    await touchButton('#dock-residents');
    await expect(page.locator('#resident-list-section')).toBeVisible();
    const firstResident = page.locator('#resident-list .resident-row').first();
    await expect(firstResident).toBeVisible();
    await firstResident.tap();
    await expect(page.locator('#resident-actions')).toBeVisible();
    await touchButton('#close-panel');
    await expect(page.locator('#control-panel')).toBeHidden();

    const residentStart = await canvas.evaluate((element) => {
      const target = element as HTMLCanvasElement;
      const bounds = target.getBoundingClientRect();
      const view = JSON.parse(target.dataset.worldView ?? '{}') as { x: number; y: number; width: number; height: number };
      const residents = JSON.parse(target.dataset.objectBounds ?? '{}').residents as Array<{
        id: string; left: number; right: number; top: number; bottom: number
      }>;
      const resident = residents.find((candidate) => candidate.id === 'r1')!;
      return { x: bounds.left + ((resident.left + resident.right) / 2 - view.x) * bounds.width / view.width,
        y: bounds.top + ((resident.top + resident.bottom) / 2 - view.y) * bounds.height / view.height };
    });
    const dragTarget = await pointForWorld(sawmill.x, WORLD.groundY - 90);
    await swipe(residentStart, dragTarget, 8);
    await expect.poll(async () => (await readWorld(page)).residents.find((person) => person.id === 'r1')?.role)
      .toBe('woodcutter');
    await expect(canvas).not.toHaveAttribute('data-resident-drag-id', /.+/);
  }

  const sawmillAnimation = async (): Promise<{ active: boolean; angle: number; outputAmount: number }> =>
    canvas.evaluate((element, sawmillId) => {
      const states = JSON.parse((element as HTMLCanvasElement).dataset.sawmillAnimation ?? '[]') as Array<{
        id: string; active: boolean; angle: number; outputAmount: number
      }>;
      const state = states.find((candidate) => candidate.id === sawmillId);
      return state ?? { active: false, angle: 0, outputAmount: 0 };
    }, sawmill.id);
  await expect.poll(async () => {
    const animation = await sawmillAnimation();
    const current = await readWorld(page);
    const tree = current.trees.find((candidate) => candidate.id === coveredTreeId);
    const worker = tree?.workerId ? current.residents.find((resident) => resident.id === tree.workerId) : undefined;
    return { active: animation.active, treeState: tree?.state, cutProgress: tree?.cutProgress,
      workerId: tree?.workerId, workerRole: worker?.role, workerMode: worker?.mode,
      workplaceId: worker?.workplaceId, woodSource: worker?.woodSource };
  }, { timeout: 30_000 }).toMatchObject({ active: true });
  const activeAngle = (await sawmillAnimation()).angle;
  await expect.poll(async () => (await sawmillAnimation()).angle, { timeout: 5_000 })
    .not.toBe(activeAngle);

  await touchButton('#dock-residents');
  await page.locator('#resident-list .resident-row').first().tap();
  await touchButton('#toggle-roles');
  await touchButton('[data-role="idle"]');
  await touchButton('#close-panel');
  await expect.poll(async () => (await readWorld(page)).residents.find((person) => person.id === 'r1')?.role)
    .toBe('idle');
  await expect.poll(async () => (await sawmillAnimation()).active).toBe(false);
  expect((await sawmillAnimation()).angle).toBe(0);

  await touchButton('#dock-residents');
  await page.locator('#resident-list .resident-row').first().tap();
  await touchButton('#toggle-roles');
  await touchButton('[data-role="woodcutter"]');
  await touchButton('#close-panel');
  await expect.poll(async () => (await sawmillAnimation()).active, { timeout: 30_000 })
    .toBe(true);
  await expect.poll(async () => (await sawmillAnimation()).outputAmount).toBeGreaterThan(0);

  await page.reload();
  await expect(canvas).toBeVisible();
  await expect.poll(async () => (await sawmillAnimation()).active, { timeout: 30_000 })
    .toBe(true);
  const savedMill = (await readWorld(page)).buildings.find((building) => building.id === sawmill.id)!;
  expect(savedMill.sourceTreeId).toBe(coveredTreeId);
  expect((await readWorld(page)).stockpiles.find((pile) => pile.treeId === coveredTreeId)?.capacity).toBe(50);

  // Use an available resident to finish demolition through the visible card.
  await touchButton('#dock-residents');
  await page.locator('#resident-list .resident-row').nth(1).tap();
  await touchButton('#toggle-roles');
  await touchButton('[data-role="builder"]');
  await touchButton('#close-panel');
  await touchTap(await pointForWorld(sawmill.x + 150, WORLD.groundY - 200));
  await expect(page.locator('#selection-title')).toHaveText('Лесопилка');
  await touchButton('[data-testid="start-demolition"]');
  await expect(page.locator('#demolition-dialog')).toBeVisible();
  await touchButton('#confirm-demolition');
  await expect.poll(async () => (await readWorld(page)).buildings.find((building) => building.id === sawmill.id)?.demolition?.workerId)
    .toBeTruthy();
  await advanceOfflineTime(60);
  await expect.poll(async () => (await readWorld(page)).buildings.some((building) => building.id === sawmill.id))
    .toBe(false);
  await expect.poll(async () => {
    const trees = JSON.parse((await canvas.getAttribute('data-trees')) ?? '[]') as Array<{
      id: string; visible: boolean
    }>;
    return trees.find((tree) => tree.id === coveredTreeId)?.visible;
  }).toBe(true);
  await expect(canvas).toHaveAttribute('data-scene-heartbeat', /\d+/);
  await cdp.detach();
  await context.close();
});

test('resident drag assigns tree, sawmill, ore, active construction and warehouse targets with clear invalid feedback', async ({ page }) => {
  const world = sixResidentWorld();
  world.residents[0]!.x = 650;
  world.residents[1]!.x = 1420;
  world.residents[2]!.x = 1580;
  world.residents[3]!.x = 870;
  world.residents[4]!.x = 1730;
  world.residents[5]!.x = 1000;
  world.trees[0]!.x = 234;
  world.stockpiles.find((pile) => pile.treeId === 'tree-home')!.x = 234;
  world.trees.push({ id: 'tree-home-secondary', cellId: 0, sourceId: 'home', x: 750,
    state: 'mature', growthSeconds: 120, cutProgress: 0, stateSeconds: 0, workerId: null, planted: true });
  world.trees.push({ id: 'tree-still-growing', cellId: 1, sourceId: 'home', x: 1400,
    state: 'growing', growthSeconds: 12, cutProgress: 0, stateSeconds: 0, workerId: null, planted: true });
  world.buildings.push({ id: 'drag-sawmill', kind: 'sawmill', x: 1200, y: WORLD.groundY,
    gridColumn: 4, gridRow: 2, footprint: { widthCells: 2, heightCells: 1 }, sourceTreeId: 'tree-home' });
  world.sites.push({ id: 'drag-active-site', kind: 'house', x: 1650, y: WORLD.groundY, deliveredWood: 0,
    deliveredOre: 0, progress: 0, stage: 0, priority: 2, paused: false });
  await seed(page, world);
  await openGame(page, { width: 1792, height: 828 });

  const dragWorld = await readWorld(page);
  const dragSawmill = dragWorld.buildings.find((building) => building.id === 'drag-sawmill')!;
  const secondaryTree = dragWorld.trees.find((tree) => tree.id === 'tree-home-secondary')!;
  const dragSite = dragWorld.sites.find((site) => site.id === 'drag-active-site')!;
  const dragWarehouse = dragWorld.stores[0]!;
  await dragResident(page, 'r5', { x: dragSawmill.x, y: WORLD.groundY - 90 }, 'Лесоруб', 'drag-01-sawmill-target');
  await dragResident(page, 'r1', { x: secondaryTree.x, y: WORLD.groundY - 90 }, 'Лесоруб', 'drag-02-adult-tree-target');
  await dragResident(page, 'r2', { x: 1950, y: 510 }, 'Каменщик', 'drag-03-ore-target');
  await dragResident(page, 'r3', { x: dragSite.x, y: WORLD.groundY - 100 }, 'Строитель', 'drag-04-construction-target');
  await dragResident(page, 'r4', { x: dragWarehouse.x, y: WORLD.groundY - 80 }, 'Грузчик', 'drag-05-warehouse-target');

  const invalidBefore = (await readWorld(page)).residents.find((resident) => resident.id === 'r6')!;
  const start = await pagePointForWorld(page, invalidBefore.x, invalidBefore.y - 50);
  const end = await pagePointForWorld(page, 1400, 510);
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await expect(page.locator('canvas')).toHaveAttribute('data-drag-feedback', 'Дерево ещё не выросло.');
  await capture(page, 'drag-06-invalid-growing-tree');
  await page.mouse.up();
  expect((await readWorld(page)).residents.find((resident) => resident.id === 'r6')?.role).toBe('idle');

  expect((await readWorld(page)).residents).toHaveLength(6);
  await capture(page, 'drag-assignments-six-residents');
  const savedRoles = (await readWorld(page)).residents.map(({ id, role }) => ({ id, role }));
  await page.reload();
  await expect(page.locator('#world-scene canvas')).toBeVisible();
  await expect(page.locator('#catchup-status')).toBeHidden();
  const restored = await readWorld(page);
  expect(restored.residents).toHaveLength(6);
  expect(restored.residents.map(({ id, role }) => ({ id, role }))).toEqual(savedRoles);
});

test('a depleted deposit accepts a miner only at a completed mine; pointercancel leaves the previous job unchanged', async ({ page }) => {
  const world = sixResidentWorld();
  world.oreSource = 0;
  world.buildings.push({ id: 'drag-complete-mine', kind: 'mine', x: 1950, y: WORLD.groundY,
    gridColumn: 6, gridRow: 2, footprint: { widthCells: 1, heightCells: 1 } });
  await seed(page, world);
  await openGame(page, { width: 1792, height: 828 });

  await dragResident(page, 'r1', { x: 1950, y: 510 }, 'Каменщик', 'drag-07-completed-mine-target');
  const resident = (await readWorld(page)).residents.find((candidate) => candidate.id === 'r2')!;
  const start = await pagePointForWorld(page, resident.x, resident.y - 50);
  const end = await pagePointForWorld(page, (await readWorld(page)).stores[0]!.x, WORLD.groundY - 80);
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await expect(page.locator('canvas')).toHaveAttribute('data-drag-role', 'hauler');
  await page.locator('canvas').evaluate((canvas) => canvas.dispatchEvent(new PointerEvent('pointercancel', {
    bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse'
  })));
  await page.mouse.up();
  expect((await readWorld(page)).residents.find((candidate) => candidate.id === 'r2')?.role).toBe('idle');
});

test('120 consecutive profession changes use resident drag gestures and persist after each assignment', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  const world = freshWorld();
  world.residents[0]!.x = 650;
  await seed(page, world);
  await openGame(page, { width: 1366, height: 768 });
  // Stress only the UI assignment path; hide the page to suspend normal ticks
  // so long test loops do not move residents into overlapping hit areas.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });

  for (let index = 0; index < 120; index++) {
    const role = index % 2 === 0 ? 'woodcutter' : 'hauler';
    const current = await readWorld(page);
    const target = role === 'woodcutter'
      ? { x: current.trees.find((tree) => tree.id === 'tree-home')!.x, y: WORLD.groundY - 90 }
      : { x: current.stores[0]!.x, y: WORLD.groundY - 80 };
    const saved = await dragResident(page, 'r1', target,
      role === 'woodcutter' ? 'Лесоруб' : 'Грузчик', undefined, false);
    expect(saved.role).toBe(role);
  }
  await page.reload();
  await openGame(page, { width: 1366, height: 768 });
  expect((await readWorld(page)).residents[0]!.role).toBe('hauler');
});

test('one-hour catch-up stays in the scene, reports real progress and ignores duplicate resume events', async ({ page }) => {
  const world = sixResidentWorld();
  const now = Date.now();
  world.lastSimulatedAtMs = now - 60 * 60 * 1000;
  const elapsedBefore = world.elapsedSeconds;
  await page.addInitScript(() => {
    const target = window as Window & { __avanpostBootStages?: Array<{ stage: string; percent?: number }> };
    target.__avanpostBootStages = [];
    window.addEventListener('avanpost:boot-stage', (event) => {
      const detail = (event as CustomEvent<{ stage?: string; percent?: number }>).detail;
      if (detail?.stage) target.__avanpostBootStages?.push({ stage: detail.stage, percent: detail.percent });
    });
  });
  await seed(page, world);
  const startedAt = performance.now();
  await page.goto('/');
  const canvas = page.locator('#world-scene canvas');
  await expect(canvas).toBeVisible();
  const bootStages = await page.evaluate(() =>
    (window as Window & { __avanpostBootStages?: Array<{ stage: string; percent?: number }> }).__avanpostBootStages ?? []);
  const catchupProgress = bootStages.filter((stage) => stage.stage === 'catchup' && typeof stage.percent === 'number');
  expect(catchupProgress.some((stage) => stage.percent! > 0 && stage.percent! < 100),
    'the bootstrap screen should report measured catch-up progress before the game becomes interactive').toBe(true);
  expect(catchupProgress.at(-1)?.percent).toBe(100);
  await expect(page.locator('#boot-recovery')).toBeHidden();
  await expect(page.locator('#catchup-status')).toBeHidden();
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#catchup-status')).toBeHidden({ timeout: 30_000 });
  const durationMs = performance.now() - startedAt;
  const restored = await readWorld(page);
  const elapsedDuringCatchup = restored.elapsedSeconds - elapsedBefore;
  expect(elapsedDuringCatchup).toBeGreaterThanOrEqual(3600);
  expect(elapsedDuringCatchup).toBeLessThan(3600 + Math.ceil(durationMs / 1000) + 1);
  expect(restored.lastSimulatedAtMs).toBeGreaterThanOrEqual(now);
  await capture(page, 'catchup-one-hour-complete');
  await test.info().attach('catchup-measurement.json', { body: JSON.stringify({
    absenceSeconds: 3600, durationMs: Number(durationMs.toFixed(2)), residents: restored.residents.length,
    elapsedSeconds: restored.elapsedSeconds
  }, null, 2), contentType: 'application/json' });
});

test('placement, catch-up and grid controls do not overlap at five supported viewport sizes', async ({ page }) => {
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    if (page.url() === 'about:blank') {
      await seed(page, freshWorld());
      await page.goto('/');
    } else await page.reload();
    await expect(page.locator('canvas')).toBeVisible();
    await page.locator('#dock-build').click();
    await page.locator('#build-sawmill').click();
    await expect(page.locator('#placement-banner')).toBeVisible();
    await page.locator('#catchup-status').evaluate((element) => {
      element.textContent = 'Поселение догоняет время отсутствия: 37%';
      element.removeAttribute('hidden');
    });

    const geometry = await page.evaluate(() => {
      const ids = ['#grid-button', '#menu-button', '.goal-chip', '#placement-banner', '#catchup-status', '.action-dock'];
      const rectangles = ids.map((selector) => {
        const element = document.querySelector<HTMLElement>(selector)!;
        const rect = element.getBoundingClientRect();
        return { selector, hidden: element.hidden || rect.width === 0 || rect.height === 0,
          left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      }).filter((rect) => !rect.hidden);
      const overlaps: string[] = [];
      for (let i = 0; i < rectangles.length; i++) for (let j = i + 1; j < rectangles.length; j++) {
        const a = rectangles[i]!, b = rectangles[j]!;
        if (a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2) {
          overlaps.push(`${a.selector}:${b.selector}`);
        }
      }
      return { rectangles, overlaps, scrollWidth: document.documentElement.scrollWidth, innerWidth };
    });
    expect(geometry.overlaps, viewport.name).toEqual([]);
    expect(geometry.scrollWidth, viewport.name).toBeLessThanOrEqual(geometry.innerWidth);
    expect(await page.locator('#grid-button').innerText()).toBe('Режим размещения');
    await capture(page, `hud-${viewport.name}`);
    await page.locator('#cancel-placement').click();
  }
});
