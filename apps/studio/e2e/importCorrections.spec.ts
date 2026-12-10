import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { answerQuestions, createProject, MAPS, projectUrl, storedProject, waitSaved } from './helpers';

/**
 * Smart Map Import of the hand-drawn test map: highlighter strokes over grass and over a turret,
 * anti-aliased edges and specks. Eden Studio asks instead of guessing; the developer assigns colors,
 * corrects single regions and confirms noise. The layout is preserved (6 + 6 turrets, 4 camps,
 * 2 spawns) and every correction is recorded with the import.
 */
test('correct ambiguous regions of a hand-drawn map', async ({ page }) => {
  const id = await createProject(page, 'Hand-drawn import');
  await answerQuestions(page, { genre: 'moba', symmetry: 'rotate-180' });
  for (const s of ['teams', 'symmetry']) {
    const b = page.getByTestId(`enable-${s}`);
    if (await b.count()) await b.click();
  }
  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map-import').click();
  await page.getByTestId('import-file-input').setInputFiles(join(MAPS, 'moba-handdrawn.png'));
  const width = page.getByTestId('import-map-width').locator('input').or(page.getByTestId('import-map-width')).first();
  await width.fill('120');
  await width.press('Enter');
  await page.getByTestId('import-analyze').click();
  await expect(page.getByTestId('import-color-row').first()).toBeVisible({ timeout: 30_000 });

  // the developer's meaning for each color; nothing is applied until chosen
  const meaning: Record<string, [string, string?]> = {
    '#fdfdfd': ['Ignore (decoration, labels, background)'],
    '#7fc97f': ['Walkable ground'],
    '#acd553': ['Walkable ground'], // yellow highlighter over grass
    '#3c3c3c': ['Wall'],
    '#4b90d9': ['Water'],
    '#d8201f': ['Turret', 'red'],
    '#204fd8': ['Turret', 'blue'],
    '#6d858c': ['Turret', 'blue'], // highlighter across a blue turret
    '#fd8d02': ['Monster camp'],
    '#fdcd02': ['Player spawn'],
  };
  const rows = page.getByTestId('import-color-row');
  await expect(rows).toHaveCount(Object.keys(meaning).length);
  await expect(page.getByTestId('import-to-check')).toBeDisabled(); // every color needs a decision
  for (const [color, [label, team]] of Object.entries(meaning)) {
    const row = page.locator(`[data-testid=import-color-row][data-color="${color}"]`);
    await row.getByTestId('import-color-category').selectOption({ label });
    if (team) await row.getByTestId('import-color-team').selectOption(team);
  }
  await page.getByTestId('import-to-check').click();
  const check = page.getByTestId('import-check');
  await expect(check).toBeVisible();
  // uncertain spots are listed, and the preview cannot start until each one is decided
  const spots = check.locator('.listrow');
  const spotCount = await spots.count();
  expect(spotCount).toBeGreaterThan(0);
  await expect(page.getByTestId('import-to-preview')).toBeDisabled();

  // correct one region by hand: focus it, then decide for this region only
  await spots.first().click();
  const panel = page.getByTestId('region-panel');
  await expect(panel).toBeVisible();
  const regionLabel = (await panel.locator('strong').innerText()).trim();
  await panel.getByTestId('region-assign').selectOption('merge');
  await expect(spots).toHaveCount(spotCount - 1);
  // the remaining specks are noise
  if (await page.getByTestId('merge-all-small').count()) await page.getByTestId('merge-all-small').click();
  else if (await spots.count()) await spots.first().getByRole('button', { name: 'Noise' }).click();
  await expect(spots).toHaveCount(0);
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
  const count = (t: string, team?: string) => map.entities.filter((e: any) => e.typeId === t && (!team || e.team === team)).length;
  expect(count('turret', 'blue')).toBe(6);
  expect(count('turret', 'red')).toBe(6);
  expect(count('monster')).toBe(4);
  expect(count('player-spawn')).toBe(2);
  // every decision is recorded with the import, and the source image stays with the project
  const record = map.imports[0];
  expect(Object.keys(record.colorAssignments)).toHaveLength(Object.keys(meaning).length);
  expect(Object.values(record.regionAssignments).filter((v) => v === 'merge').length).toBe(spotCount);
  expect(regionLabel).toMatch(/^Region \d+$/);
  expect(map.reference.assetId).toBe(record.assetId);
  await page.screenshot({ path: 'test-results/handdrawn-import.png' });
});
