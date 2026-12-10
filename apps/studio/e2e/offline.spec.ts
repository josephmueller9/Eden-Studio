import { expect, test } from '@playwright/test';
import { answerQuestions, createProject, dragOnMap, projectUrl, storedProject, waitSaved } from './helpers';

/**
 * Offline first: once the studio has been opened, it loads and edits with no network at all
 * (the service worker serves the app, projects live in the browser's database).
 */
test('the studio reloads and edits offline', async ({ page, context }) => {
  const id = await createProject(page, 'Offline test');
  await answerQuestions(page, { genre: 'arena', symmetry: 'none' });
  await waitSaved(page);
  // wait until the service worker controls the page and has precached the app
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.ready;
    return !!reg.active && !!navigator.serviceWorker.controller;
  });
  await page.waitForFunction(async () => (await caches.keys()).some((k) => k.startsWith('eden-studio-')));

  await context.setOffline(true);
  expect(await page.evaluate(() => fetch('./index.html?probe=' + Date.now(), { cache: 'no-store' }).then(() => 'served', () => 'failed'))).toBe('served');
  await page.reload();
  await page.goto(projectUrl(id, 'map'));
  // lazily loaded parts of the app (map designer, 3D) also come from the cache
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  await page.waitForFunction(() => (window as any).__edenView);
  await page.getByTestId('tool-rect').click();
  await page.getByTestId('target-cat_walkable').click();
  await dragOnMap(page, [{ x: 20, y: 20 }, { x: 60, y: 50 }]);
  await waitSaved(page);
  await page.reload();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  const doc = await storedProject(page, id);
  expect(doc.maps[0].shapes).toHaveLength(1);
  // a request to the outside world really fails: this is not a hidden online fallback
  expect(await page.evaluate(() => fetch('https://example.com/', { mode: 'no-cors' }).then(() => 'online', () => 'offline'))).toBe('offline');
  await context.setOffline(false);
});
