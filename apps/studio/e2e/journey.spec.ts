import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { answerQuestions, clickOnMap, createProject, MAPS, projectUrl, storedProject, waitSaved } from './helpers';

test('guided setup, smart map import and color meaning', async ({ page }) => {
  const id = await createProject(page, 'Journey test');
  const asked = await answerQuestions(page, { genre: 'moba' });
  // adaptive: MOBA asks about teams and symmetry, one question at a time
  expect(asked).toContain('teams');
  expect(asked).toContain('symmetry');
  // projects begin empty: answering questions adds no mechanics, maps or entities
  await waitSaved(page);
  let doc = await storedProject(page, id);
  expect(doc.maps).toHaveLength(0);
  expect(doc.templates).toHaveLength(0);
  expect(doc.rules).toHaveLength(0);

  // recommendations are explained and only added on request
  await expect(page.getByTestId('system-recommendations')).toBeVisible();
  for (const s of ['teams', 'lanes-minions', 'monster-camps', 'turrets-structures', 'world-rules']) {
    const b = page.getByTestId(`enable-${s}`);
    if (await b.count()) await b.click();
  }

  await page.goto(projectUrl(id, 'player'));
  await answerQuestions(page);
  await expect(page.getByTestId('questions-done')).toBeVisible();

  // Smart Map Import
  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map-import').click();
  await expect(page.getByTestId('import-wizard')).toBeVisible();
  await page.getByTestId('import-file-input').setInputFiles(join(MAPS, 'moba-clean.png'));
  await page.getByTestId('import-map-width').locator('input').or(page.getByTestId('import-map-width')).first().fill('120');
  await page.getByTestId('import-map-width').locator('input').or(page.getByTestId('import-map-width')).first().press('Enter');
  await page.getByTestId('import-analyze').click();
  await expect(page.getByTestId('import-color-row').first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/import-colors.png' });
  // assign a meaning to every color (suggestions are only applied when clicked)
  const meaning: Record<string, [string, string?]> = {
    '#ffffff': ['Ignore (decoration, labels, background)'],
    '#7fc97f': ['Walkable ground'],
    '#3c3c3c': ['Wall'],
    '#4a90d9': ['Water'],
    '#d81f1f': ['Turret', 'red'],
    '#1f4fd8': ['Turret', 'blue'],
    '#fe8c01': ['Monster camp'],
    '#fecd01': ['Player spawn'],
  };
  const rows = page.getByTestId('import-color-row');
  await expect(rows).toHaveCount(8);
  for (const [color, [label, team]] of Object.entries(meaning)) {
    const row = page.locator(`[data-testid=import-color-row][data-color="${color}"]`);
    await row.getByTestId('import-color-category').selectOption({ label });
    if (team) await row.getByTestId('import-color-team').selectOption(team);
  }
  await page.getByTestId('import-to-check').click();
  await expect(page.getByTestId('import-check')).toBeVisible();
  await page.screenshot({ path: 'test-results/import-check.png' });
  for (const ack of ['ack-unmatched-pixels', 'ack-blend-colors']) {
    const b = page.getByTestId(ack);
    if (await b.count()) await b.click();
  }
  await page.getByTestId('import-to-preview').click();
  await expect(page.getByTestId('import-preview-step')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/import-preview.png' });
  console.log(await page.getByTestId('import-entity-summary').innerText());
  await page.getByTestId('import-apply').click();
  await expect(page.getByTestId('import-wizard')).toHaveCount(0);
  await waitSaved(page);
  doc = await storedProject(page, id);
  const map = doc.maps[0];
  const count = (t: string, team?: string) => map.entities.filter((e: any) => e.typeId === t && (!team || e.team === team)).length;
  console.log('shapes', map.shapes.length, 'entities', map.entities.length, map.width, map.height);
  expect(count('turret', 'red')).toBe(6);
  expect(count('turret', 'blue')).toBe(6);
  expect(count('monster')).toBe(4);
  expect(count('player-spawn')).toBe(2);
  expect(map.reference?.assetId).toBeTruthy();
  expect(map.width).toBe(120);
  await page.screenshot({ path: 'test-results/after-import.png' });

  // ---- entity configuration: instance override, then a reusable template
  await page.waitForFunction(() => (window as any).__edenView);
  const camp = map.entities.find((e: any) => e.typeId === 'monster');
  await page.getByTestId('tool-select').click();
  await clickOnMap(page, camp.position.x, camp.position.y);
  await expect(page.getByTestId('inspector-entity')).toBeVisible();
  const hp = page.getByTestId('property-maxHp').locator('input');
  await hp.fill('900');
  await hp.press('Enter');
  await expect(page.getByTestId('property-maxHp')).toContainText('Instance');
  await page.getByPlaceholder('New template name').fill('Jungle wolf');
  await page.getByTestId('save-template').click();
  doc = await waitDoc(page, id);
  const wolfTpl = doc.templates.find((t: any) => t.name === 'Jungle wolf');
  expect(wolfTpl.properties.maxHp).toBe(900);
  expect(doc.maps[0].entities.find((e: any) => e.id === camp.id).templateId).toBe(wolfTpl.id);

  // ---- lane path from the blue base to the red base, and a blue minion spawner on it
  const spawns = doc.maps[0].entities.filter((e: any) => e.typeId === 'player-spawn').map((e: any) => e.position);
  const bl = spawns.reduce((a: any, b: any) => (a.x < b.x ? a : b));
  const tr = spawns.reduce((a: any, b: any) => (a.x > b.x ? a : b));
  await page.getByTestId('tool-path').click();
  await clickOnMap(page, bl.x + 4, bl.y - 4);
  await clickOnMap(page, (bl.x + tr.x) / 2, (bl.y + tr.y) / 2);
  await clickOnMap(page, tr.x - 4, tr.y + 4);
  await page.keyboard.press('Enter');
  const dismiss = page.getByTestId('ghost-dismiss');
  if (await dismiss.count()) await dismiss.click();
  doc = await waitDoc(page, id);
  const lane = doc.maps[0].paths[0];
  expect(lane.points).toHaveLength(3);

  await page.getByTestId('tool-entity').click();
  await page.getByTestId('palette-minion-spawner').click();
  await page.getByTestId('palette-team').selectOption('blue');
  await clickOnMap(page, bl.x + 6, bl.y - 2);
  if (await dismiss.count()) await dismiss.click();
  await page.getByTestId('tool-select').click();
  await clickOnMap(page, bl.x + 6, bl.y - 2);
  await expect(page.getByTestId('inspector-entity')).toBeVisible();
  await page.getByTestId('property-pathId').locator('select').selectOption(lane.id);
  await page.getByTestId('property-firstWaveTime').locator('input').fill('1');
  await page.getByTestId('property-firstWaveTime').locator('input').press('Enter');
  doc = await waitDoc(page, id);
  const spawner = doc.maps[0].entities.find((e: any) => e.typeId === 'minion-spawner');
  expect(spawner.overrides.pathId).toBe(lane.id);
  expect(spawner.team).toBe('blue');

  // ---- a world rule from a recipe
  await page.goto(projectUrl(id, 'rules'));
  await page.getByTestId('recipe-monster-bounty').click();
  await expect(page.getByTestId('rule-editor')).toBeVisible();
  await expect(page.getByTestId('rule-sentence')).toContainText('WHEN');
  doc = await waitDoc(page, id);
  expect(doc.rules).toHaveLength(1);

  // ---- playtest: walk, collide, monsters and minions
  await page.goto(projectUrl(id, 'playtest'));
  await page.getByTestId('playtest-start').click();
  await expect(page.getByTestId('playtest-hud')).toBeVisible();
  await page.waitForFunction(() => (window as any).__edenPlaytest?.sim);
  const start = await page.evaluate(() => {
    const rt = (window as any).__edenPlaytest;
    rt.speed = 4;
    const p = rt.sim.player;
    return { x: p.pos.x, y: p.pos.y };
  });
  // walk along the lane toward the middle of the map
  const goal = { x: (bl.x + tr.x) / 2, y: (bl.y + tr.y) / 2 };
  const err = await page.evaluate((g) => (window as any).__edenPlaytest.sim.issue({ type: 'move', x: g.x, y: g.y }), goal);
  expect(err).toBeNull();
  await page.waitForFunction(
    (g) => {
      const p = (window as any).__edenPlaytest.sim.player;
      return Math.hypot(p.pos.x - g.x, p.pos.y - g.y) < 2;
    },
    goal,
    { timeout: 30_000 },
  );
  // a destination inside a wall is refused or clamped; the player never stands inside a wall
  const wallCheck = await page.evaluate(() => {
    const sim = (window as any).__edenPlaytest.sim;
    return sim.units.filter((u: any) => u.alive && ['player', 'minion', 'monster', 'boss'].includes(u.kind) && !sim.nav.isWalkable(u.pos)).map((u: any) => u.name);
  });
  expect(wallCheck).toEqual([]);
  const state = await page.evaluate(() => {
    const sim = (window as any).__edenPlaytest.sim;
    return {
      minions: sim.units.filter((u: any) => u.kind === 'minion' && u.alive).length,
      monsters: sim.units.filter((u: any) => u.kind === 'monster').map((u: any) => ({ name: u.name, maxHp: u.maxHp })),
      turrets: sim.units.filter((u: any) => u.kind === 'turret').length,
    };
  });
  console.log(JSON.stringify(state));
  expect(state.minions).toBeGreaterThan(0);
  expect(state.monsters.find((m: any) => m.maxHp === 900)).toBeTruthy();
  expect(start).toBeTruthy();
  await page.screenshot({ path: 'test-results/playtest.png' });
});

async function waitDoc(page: any, id: string) {
  await waitSaved(page);
  return storedProject(page, id);
}
