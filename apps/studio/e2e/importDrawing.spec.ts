import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { answerQuestions, createProject, MAPS, projectUrl, storedProject, waitSaved } from './helpers';

/**
 * Smart Map Import of a map drawn on a page (examples/maps/moba-page.png): Eden Studio asks whether only
 * the framed part is the map (a legend sits under it), the developer marks the dark lines as boundary lines
 * (not walls) and the emblem's ring as part of the drawing, and answers the questions about the emblem's
 * label and the rings around the turret dots. The result has no gaps along the lines, one objective and
 * four turrets, and the stored image lines up with the cropped map.
 */
test('import a map drawn on a page: crop, boundary lines, emblem and outlined markers', async ({ page }) => {
  const id = await createProject(page, 'Page import');
  await answerQuestions(page, { genre: 'moba' });
  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map-import').click();
  await page.getByTestId('import-file-input').setInputFiles(join(MAPS, 'moba-page.png'));
  const width = page.getByTestId('import-map-width').locator('input').or(page.getByTestId('import-map-width')).first();
  await width.fill('120');
  await width.press('Enter');
  await page.getByTestId('import-analyze').click();
  await expect(page.getByTestId('import-color-row').first()).toBeVisible({ timeout: 30_000 });

  // the legend under the map: asked, not assumed
  await expect(page.getByTestId('import-crop-question')).toBeVisible();
  await page.getByTestId('import-crop-yes').click();
  await expect(page.getByTestId('import-crop-active')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('import-crop-question')).toHaveCount(0);

  const meaning: Record<string, string> = {
    '#7fc97f': 'Walkable ground',
    '#fce5c5': 'Road',
    '#1e3d53': 'Boundary line between areas (not a wall)',
    '#101415': 'Wall',
    '#f46b69': 'Objective',
    '#951918': 'Part of the drawing around it (shading, details, text)',
    '#08def9': 'Turret',
    '#ffffff': 'Ignore (background, legend)',
  };
  const rows = page.getByTestId('import-color-row');
  await expect(rows).toHaveCount(Object.keys(meaning).length);
  for (const [color, label] of Object.entries(meaning)) {
    await page.locator(`[data-testid=import-color-row][data-color="${color}"]`).getByTestId('import-color-category').selectOption({ label });
  }
  await page.getByTestId('import-to-check').click();
  const check = page.getByTestId('import-check');
  await expect(check).toBeVisible();
  await expect(check.getByTestId('answer-inside-marker')).toHaveCount(5); // the emblem's label
  await expect(check.getByTestId('answer-marker-outline')).toHaveCount(4); // rings around the turret dots
  await expect(page.getByTestId('import-to-preview')).toBeDisabled();
  await expect(page.getByTestId('import-check-left')).toContainText('to continue'); // says why Next is not ready
  await page.getByTestId('merge-all-inside').click();
  await page.getByTestId('merge-all-rings').click();
  if (await page.getByTestId('merge-all-small').count()) await page.getByTestId('merge-all-small').click();
  for (const ack of ['ack-unmatched-pixels', 'ack-blend-colors']) {
    const b = page.getByTestId(ack);
    if (await b.count()) await b.click();
  }
  await expect(check.locator('.listrow')).toHaveCount(0);
  await expect(page.getByTestId('import-check-left')).toHaveCount(0);
  await page.getByTestId('import-to-preview').click();
  await expect(page.getByTestId('import-preview-step')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/page-import-preview.png' });
  await page.getByTestId('import-apply').click();
  await expect(page.getByTestId('import-wizard')).toHaveCount(0);
  await waitSaved(page);

  const map = (await storedProject(page, id)).maps[0];
  expect(map.entities.filter((e: any) => e.typeId === 'turret')).toHaveLength(4);
  expect(map.entities.filter((e: any) => e.typeId === 'objective')).toHaveLength(1);
  expect(map.shapes.filter((s: any) => s.categoryId === 'cat_wall')).toHaveLength(2);
  const record = map.imports[0];
  expect(record.settings.crop.y + record.settings.crop.height).toBeLessThan(520); // the legend is left out
  expect(record.colorAssignments).toEqual(expect.objectContaining({}));
  expect(Object.values(record.colorAssignments)).toContain('outline');
  // the whole image is kept, placed so that the framed part covers the map
  expect(map.reference.assetId).toBe(record.assetId);
  expect(map.reference.x).toBeLessThan(0);
  expect(map.reference.width).toBeGreaterThan(map.width);
  await page.screenshot({ path: 'test-results/page-import.png' });
});

/**
 * Several regions at once: an emblem drawn as many pieces is selected with a box and given one meaning.
 */
test('select several regions with a box and give them one meaning', async ({ page }) => {
  const id = await createProject(page, 'Box import');
  await answerQuestions(page, { genre: 'moba' });
  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map-import').click();
  await page.getByTestId('import-file-input').setInputFiles(join(MAPS, 'moba-page.png'));
  await page.getByTestId('import-analyze').click();
  await expect(page.getByTestId('import-crop-question')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('import-crop-yes').click();
  await expect(page.getByTestId('import-crop-active')).toBeVisible({ timeout: 30_000 });
  const meaning: Record<string, string> = {
    '#7fc97f': 'Walkable ground',
    '#fce5c5': 'Road',
    '#1e3d53': 'Boundary line between areas (not a wall)',
    '#101415': 'Wall',
    '#f46b69': 'Objective',
    '#951918': 'Part of the drawing around it (shading, details, text)',
    '#08def9': 'Turret',
    '#ffffff': 'Ignore (background, legend)',
  };
  for (const [color, label] of Object.entries(meaning)) {
    await page.locator(`[data-testid=import-color-row][data-color="${color}"]`).getByTestId('import-color-category').selectOption({ label });
  }

  // the emblem (centre 170, 300 on the 600 px page; radius 40) inside the crop (57, 37): drag a box around it
  await page.getByTestId('import-box-mode').click();
  const canvas = page.getByTestId('import-preview-canvas');
  const box = (await canvas.boundingBox())!;
  const crop = { x: 57, y: 37, w: 487, h: 467 };
  const at = (px: number, py: number) => ({ x: box.x + ((px - crop.x) / crop.w) * box.width, y: box.y + ((py - crop.y) / crop.h) * box.height });
  const from = at(124, 254);
  const to = at(216, 346);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  const panel = page.getByTestId('multi-region-panel');
  await expect(panel).toBeVisible();
  const selected = Number(/(\d+) regions selected/.exec(await panel.innerText())![1]);
  expect(selected).toBeGreaterThanOrEqual(8); // two red pieces, the dark-red ring, five letters
  await panel.getByTestId('multi-region-assign').selectOption({ label: 'Objective' });

  // the letters are now part of the objective: no questions about them
  await page.getByTestId('import-to-check').click();
  const check = page.getByTestId('import-check');
  await expect(check).toBeVisible();
  await expect(check.getByTestId('answer-inside-marker')).toHaveCount(0);
  await page.getByTestId('merge-all-rings').click();
  if (await page.getByTestId('merge-all-small').count()) await page.getByTestId('merge-all-small').click();
  for (const ack of ['ack-unmatched-pixels', 'ack-blend-colors']) {
    const b = page.getByTestId(ack);
    if (await b.count()) await b.click();
  }
  await page.getByTestId('import-to-preview').click();
  await expect(page.getByTestId('import-preview-step')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('import-apply').click();
  await expect(page.getByTestId('import-wizard')).toHaveCount(0);
  await waitSaved(page);
  const map = (await storedProject(page, id)).maps[0];
  expect(map.entities.filter((e: any) => e.typeId === 'objective')).toHaveLength(1);
  expect(map.shapes.filter((s: any) => s.categoryId === 'cat_wall')).toHaveLength(2);
  expect(Object.values(map.imports[0].regionAssignments).filter((v) => v === 'cat_objective').length).toBe(selected);
});

/**
 * Finding one color: while a color is picked, everything else on the preview is grey (no other hue is left),
 * the picked color keeps its own color, and each small mark of it gets a ring. "Show all colors" ends it.
 */
test('picking a color greys out the rest of the map and circles its small marks', async ({ page }) => {
  const id = await createProject(page, 'Find a color');
  await answerQuestions(page, { genre: 'moba' });
  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map-import').click();
  await page.getByTestId('import-file-input').setInputFiles(join(MAPS, 'moba-page.png'));
  await page.getByTestId('import-analyze').click();
  await expect(page.getByTestId('import-color-row').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('[data-testid=import-color-row][data-color="#08def9"] .swatch').click();
  await expect(page.getByTestId('import-focus-bar')).toContainText('#08def9');
  await expect(page.getByTestId('import-focus-bar')).toContainText('4 small marks circled');
  await expect(page.getByTestId('import-locator')).toHaveCount(4);
  const pixels = await page.getByTestId('import-preview-canvas').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let picked = 0;
    let otherHue = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] === d[i + 1] && d[i + 1] === d[i + 2]) continue; // grey
      if (d[i] === 8 && d[i + 1] === 222 && d[i + 2] === 249) picked++;
      else otherHue++;
    }
    return { picked, otherHue };
  });
  expect(pixels.picked).toBeGreaterThan(0);
  expect(pixels.otherHue).toBe(0);
  await page.getByTestId('import-focus-clear').click();
  await expect(page.getByTestId('import-focus-bar')).toHaveCount(0);
  await expect(page.getByTestId('import-locator')).toHaveCount(0);
});
