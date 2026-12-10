import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { answerQuestions, createProject, projectUrl, storedProject, waitSaved } from './helpers';

/**
 * Visual settings in the test environment (the art playground): every change is visible in the
 * rendered scene, saved to the project's Visual Profile, and carried into the Unity build manifest.
 */

interface Stats {
  luminance: number;
  /** share of pixels close to the given color */
  share: (rgb: [number, number, number]) => number;
  png: PNG;
}

async function shoot(el: Locator): Promise<Stats> {
  // let the renderer draw a few frames after a change
  await el.page().waitForTimeout(400);
  const png = PNG.sync.read(await el.screenshot());
  let lum = 0;
  const n = png.width * png.height;
  for (let i = 0; i < n; i++) lum += 0.2126 * png.data[i * 4] + 0.7152 * png.data[i * 4 + 1] + 0.0722 * png.data[i * 4 + 2];
  return {
    luminance: lum / n,
    png,
    share: ([r, g, b]) => {
      let c = 0;
      for (let i = 0; i < n; i++) if (Math.abs(png.data[i * 4] - r) + Math.abs(png.data[i * 4 + 1] - g) + Math.abs(png.data[i * 4 + 2] - b) < 120) c++;
      return c / n;
    },
  };
}

function changedShare(a: PNG, b: PNG): number {
  let c = 0;
  const n = a.width * a.height;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(a.data[i * 4] - b.data[i * 4]) + Math.abs(a.data[i * 4 + 1] - b.data[i * 4 + 1]) + Math.abs(a.data[i * 4 + 2] - b.data[i * 4 + 2]);
    if (d > 24) c++;
  }
  return c / n;
}

async function profile(page: Page, id: string): Promise<any> {
  await waitSaved(page);
  const doc = await storedProject(page, id);
  return doc.visualProfiles.find((v: any) => v.id === doc.activeVisualProfileId) ?? doc.visualProfiles[0];
}

test('visual settings change the test scene, persist and reach the Unity manifest', async ({ page }) => {
  const id = await createProject(page, 'Visual test');
  await answerQuestions(page, { genre: 'arena', symmetry: 'none' });
  await page.goto(projectUrl(id, 'art'));
  const create = page.getByTestId('create-visual-profile');
  if (await create.count()) await create.click();
  const canvas = page.getByTestId('art-playground-canvas');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(800);
  const base = await shoot(canvas);
  expect(base.luminance).toBeGreaterThan(10); // something was actually rendered

  // style
  await page.getByTestId('style-cel').click();
  expect((await profile(page, id)).style).toBe('cel');
  const cel = await shoot(canvas);
  expect(changedShare(base.png, cel.png)).toBeGreaterThan(0.02);
  // planned styles cannot be chosen
  await expect(page.getByTestId('style-painterly')).toBeDisabled();

  // palette: ground turns magenta
  const magenta: [number, number, number] = [255, 0, 255];
  const beforeGround = cel.share(magenta);
  await page.getByTestId('palette-ground').fill('#ff00ff');
  expect((await profile(page, id)).palette.ground).toBe('#ff00ff');
  const painted = await shoot(canvas);
  expect(painted.share(magenta)).toBeGreaterThan(beforeGround + 0.05);

  // lighting: no sun makes the scene darker
  await page.getByTestId('sun-intensity').fill('0');
  expect((await profile(page, id)).lighting.sunIntensity).toBe(0);
  const dark = await shoot(canvas);
  expect(dark.luminance).toBeLessThan(painted.luminance - 3);

  // shadows and outlines
  await page.getByTestId('shadows-toggle').uncheck();
  await page.getByTestId('outline-toggle').check();
  const saved = await profile(page, id);
  expect(saved.shadows.enabled).toBe(false);
  expect(saved.outline.enabled).toBe(true);
  await page.screenshot({ path: 'test-results/visual-settings.png' });

  // survives a reload
  await page.reload();
  await expect(page.getByTestId('art-playground-canvas')).toBeVisible();
  await expect(page.getByTestId('style-cel')).toHaveClass(/selected/);
  await expect(page.getByTestId('palette-ground')).toHaveValue('#ff00ff');

  // the same settings go to Unity with the map
  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map').click();
  await waitSaved(page);
  await page.goto(projectUrl(id, 'unity'));
  const dl = page.waitForEvent('download');
  await page.getByTestId('download-manifest').click();
  const manifest = JSON.parse(readFileSync((await (await dl).path())!, 'utf8'));
  expect(manifest.visual.style).toBe('cel');
  expect(manifest.visual.styleSupported).toBe(true);
  expect(manifest.visual.ground).toBe('#ff00ff');
  expect(manifest.visual.sunIntensity).toBe(0);
  expect(manifest.visual.shadowsEnabled).toBe(false);
  expect(manifest.visual.outlineEnabled).toBe(true);
});
