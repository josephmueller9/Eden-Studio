import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { projectUrl, REPO, storedProject } from './helpers';

/**
 * The example project (examples/projects/moba-example.eden.json) imports through the home page with
 * its source image, opens in the map designer, builds for Unity without warnings, and plays in the
 * browser playtest: the player walks to the middle and minions march down the lane.
 */
test('import the example project and play it', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('import-project-input').setInputFiles(join(REPO, 'examples', 'projects', 'moba-example.eden.json'));
  const card = page.getByTestId('project-card').filter({ hasText: 'MOBA example' }).first();
  await expect(card).toBeVisible();
  await card.getByTestId('open-project').click();
  const id = /#\/p\/([^/]+)/.exec(page.url())![1];
  const doc = await storedProject(page, id);
  expect(doc.maps[0].entities).toHaveLength(21);
  expect(doc.maps[0].reference.assetId).toBeTruthy();

  await page.goto(projectUrl(id, 'map'));
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  await page.screenshot({ path: 'test-results/example-map.png' });

  await page.goto(projectUrl(id, 'unity'));
  await expect(page.getByTestId('unity-preflight')).toContainText('21 entities');
  await expect(page.getByTestId('unity-preflight').locator('.notice.warn')).toHaveCount(0);

  await page.goto(projectUrl(id, 'playtest'));
  await page.getByTestId('playtest-start').click();
  await expect(page.getByTestId('playtest-hud')).toBeVisible();
  await page.waitForFunction(() => (window as any).__edenPlaytest?.sim);
  await page.evaluate(() => {
    const rt = (window as any).__edenPlaytest;
    rt.speed = 4;
    return rt.sim.issue({ type: 'move', x: 60, y: 60 });
  });
  await page.waitForFunction(() => {
    const sim = (window as any).__edenPlaytest.sim;
    return sim.time > 12 && sim.units.filter((u: any) => u.kind === 'minion' && u.alive).length >= 6;
  }, null, { timeout: 30_000 });
  const off = await page.evaluate(() => {
    const sim = (window as any).__edenPlaytest.sim;
    return sim.units.filter((u: any) => u.alive && ['player', 'minion', 'monster'].includes(u.kind) && !sim.nav.isWalkable(u.pos)).map((u: any) => u.name);
  });
  expect(off).toEqual([]);
  await expect(page.getByTestId('playtest-log')).toContainText('Minions have spawned');
  await page.screenshot({ path: 'test-results/example-playtest.png' });
});
