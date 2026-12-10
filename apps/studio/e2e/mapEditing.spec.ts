import { expect, test, type Page } from '@playwright/test';
import { answerQuestions, clickOnMap, createProject, dragOnMap, mapToPage, projectUrl, storedProject, waitSaved } from './helpers';

async function setupMap(page: Page, name: string): Promise<string> {
  const id = await createProject(page, name);
  await answerQuestions(page, { genre: 'moba', symmetry: 'rotate-180' });
  for (const s of ['teams', 'symmetry']) {
    const b = page.getByTestId(`enable-${s}`);
    if (await b.count()) await b.click();
  }
  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  await page.waitForFunction(() => (window as any).__edenView);
  return id;
}

const map0 = async (page: Page, id: string) => {
  await waitSaved(page);
  return (await storedProject(page, id)).maps[0];
};

test('draw, erase, move, resize and place with guided 180° symmetry', async ({ page }) => {
  const id = await setupMap(page, 'Editing test');
  let m = await map0(page, id);
  expect(m.symmetry.type).toBe('rotate-180');
  expect(m.symmetry.mode).toBe('guided');
  expect(m.width).toBe(120);

  // 1. brush: paint walkable ground; guided mode shows a ghost and does not touch committed geometry
  await page.getByTestId('tool-brush').click();
  await page.getByTestId('target-cat_walkable').click();
  await dragOnMap(page, [{ x: 10, y: 20 }, { x: 40, y: 20 }, { x: 50, y: 30 }]);
  await expect(page.getByTestId('ghost-bar')).toBeVisible();
  m = await map0(page, id);
  expect(m.shapes).toHaveLength(1);
  await page.getByTestId('ghost-accept').click();
  m = await map0(page, id);
  expect(m.shapes).toHaveLength(2);
  const [a, b] = m.shapes;
  // exact 180° counterpart: every point p maps to (120 - x, 120 - y)
  const pa = a.geometry[0].outer.map((p: any) => `${(120 - p.x).toFixed(3)},${(120 - p.y).toFixed(3)}`).sort();
  const pb = b.geometry[0].outer.map((p: any) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).sort();
  expect(pb).toEqual(pa);
  // (brush strokes are area painting: they merge with touching ground, so they are not linked
  // one-to-one; drawn shapes and entities are linked, see below)

  // 2. rectangle wall, counterpart placed elsewhere (override of the suggestion)
  await page.getByTestId('tool-rect').click();
  await page.getByTestId('target-cat_wall').click();
  await dragOnMap(page, [{ x: 20, y: 50 }, { x: 30, y: 60 }]);
  await expect(page.getByTestId('ghost-bar')).toBeVisible();
  await page.getByTestId('ghost-elsewhere').click();
  await expect(page.getByTestId('placing-bar')).toBeVisible();
  await clickOnMap(page, 80, 80);
  m = await map0(page, id);
  const walls = m.shapes.filter((s: any) => s.categoryId === 'cat_wall');
  expect(walls).toHaveLength(2);
  const moved = walls.find((s: any) => s.symmetry?.deviated);
  expect(moved).toBeTruthy();

  // 3. entities: player spawn with accepted counterpart (team mapped blue -> red)
  await page.getByTestId('tool-entity').click();
  await page.getByTestId('palette-player-spawn').click();
  await clickOnMap(page, 15, 100);
  await expect(page.getByTestId('ghost-bar')).toBeVisible();
  await page.getByTestId('ghost-accept').click();
  await page.getByTestId('palette-structure').click();
  await clickOnMap(page, 30, 90);
  await page.getByTestId('ghost-accept').click();
  m = await map0(page, id);
  const spawns = m.entities.filter((e: any) => e.typeId === 'player-spawn');
  expect(spawns.map((e: any) => [e.position.x, e.position.y].map((v: number) => Math.round(v)))).toEqual([
    [15, 100],
    [105, 20],
  ]);
  const structures = m.entities.filter((e: any) => e.typeId === 'structure');
  expect(structures).toHaveLength(2);

  // 4. move: drag the first structure with the select tool
  await page.getByTestId('tool-select').click();
  await dragOnMap(page, [{ x: 30, y: 90 }, { x: 34, y: 92 }]);
  m = await map0(page, id);
  const s0 = m.entities.find((e: any) => e.id === structures[0].id);
  expect(Math.round(s0.position.x)).toBe(34);
  expect(Math.round(s0.position.y)).toBe(92);
  // the partner is not changed silently: a resync suggestion is offered instead
  await expect(page.getByTestId('ghost-bar')).toBeVisible();
  await page.getByTestId('ghost-accept').click();
  m = await map0(page, id);
  const s1 = m.entities.find((e: any) => e.id === structures[1].id);
  expect([Math.round(s1.position.x), Math.round(s1.position.y)]).toEqual([86, 28]);

  // 5. resize: select the original wall and drag its south-east handle
  await clickOnMap(page, 25, 55);
  await expect(page.getByTestId('panel-tab-inspect')).toBeVisible();
  const se = await mapToPage(page, 30, 60);
  await page.mouse.move(se.x, se.y);
  await page.mouse.down();
  await page.mouse.move(se.x + 40, se.y + 40, { steps: 8 });
  await page.mouse.up();
  m = await map0(page, id);
  const wall = m.shapes.find((s: any) => s.id === walls.find((w: any) => !w.symmetry?.deviated)?.id) ?? m.shapes.find((s: any) => s.categoryId === 'cat_wall');
  const xs = wall.geometry[0].outer.map((p: any) => p.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(12);
  const dismiss = page.getByTestId('ghost-dismiss');
  if (await dismiss.count()) await dismiss.click();

  // 6. erase a hole through the first walkable stroke
  await page.getByTestId('tool-eraser').click();
  await dragOnMap(page, [{ x: 25, y: 10 }, { x: 25, y: 30 }]);
  m = await map0(page, id);
  const walk = m.shapes.filter((s: any) => s.categoryId === 'cat_walkable');
  expect(walk.length).toBeGreaterThanOrEqual(2);

  // 7. undo / redo
  const before = JSON.stringify((await map0(page, id)).shapes);
  await page.getByTestId('undo').click();
  const undone = JSON.stringify((await map0(page, id)).shapes);
  expect(undone).not.toBe(before);
  await page.getByTestId('redo').click();
  expect(JSON.stringify((await map0(page, id)).shapes)).toBe(before);

  // 8. close and reopen: nothing is lost
  const snapshot = JSON.stringify(await map0(page, id));
  await page.goto('./');
  await page.reload();
  await page.goto(projectUrl(id, 'map'));
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  expect(JSON.stringify((await storedProject(page, id)).maps[0])).toBe(snapshot);
  await page.screenshot({ path: 'test-results/map-editing.png' });
});
