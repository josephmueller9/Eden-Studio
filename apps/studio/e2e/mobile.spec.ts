import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { answerQuestions, createProject, mapToPage, projectUrl, storedProject, waitSaved } from './helpers';

// Runs in the "mobile" project (Pixel 7: touch screen, 412x915). The phone layout is its own design:
// bottom navigation, a bottom toolbar, a sliding inspector sheet, touch drawing, pinch zoom and touch pan.

async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i, radiusX: 4, radiusY: 4, force: 1 })) });
}

async function touchDrag(page: Page, cdp: CDPSession, from: { x: number; y: number }, to: { x: number; y: number }) {
  await touch(cdp, 'touchStart', [from]);
  for (let i = 1; i <= 8; i++) {
    await touch(cdp, 'touchMove', [{ x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 }]);
    await page.waitForTimeout(16);
  }
  await touch(cdp, 'touchEnd', []);
}

const noHorizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('phone layout: navigation, guided setup and touch map editing', async ({ page }) => {
  await page.goto('./');
  expect(await noHorizontalOverflow(page)).toBe(true);

  const id = await createProject(page, 'Phone test');
  await answerQuestions(page, { genre: 'arena', symmetry: 'none' });
  expect(await noHorizontalOverflow(page)).toBe(true);

  // bottom navigation instead of the desktop side bar
  await expect(page.getByTestId('bottomnav')).toBeVisible();
  await expect(page.getByTestId('sidenav')).toBeHidden();
  await page.getByTestId('more-nav').click();
  await expect(page.getByTestId('sidenav')).toBeVisible();
  await page.getByTestId('more-nav').click();
  await expect(page.getByTestId('sidenav')).toBeHidden();

  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map').click();
  const canvas = page.getByTestId('map-canvas');
  await expect(canvas).toBeVisible();
  await page.waitForFunction(() => (window as any).__edenView);
  expect(await noHorizontalOverflow(page)).toBe(true);

  // tools sit in a horizontal bar under the map; the inspector is a sheet that slides up
  const canvasBox = (await canvas.boundingBox())!;
  const toolBox = (await page.getByTestId('tool-rect').boundingBox())!;
  expect(toolBox.y).toBeGreaterThan(canvasBox.y + canvasBox.height / 2);
  expect(canvasBox.width).toBeGreaterThan(380);
  const sheet = page.getByTestId('designer-panel');
  const closedTop = (await sheet.boundingBox())!.y;
  await page.getByTestId('sheet-toggle').click();
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBeLessThan(closedTop - 100);
  await page.getByTestId('sheet-toggle').click();
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBeGreaterThan(closedTop - 5);

  const cdp = await page.context().newCDPSession(page);

  // draw a wall with a finger
  await page.getByTestId('tool-rect').click();
  // what to draw is chosen in the sheet: open it, pick Wall, close it again
  await page.getByTestId('sheet-toggle').click();
  await page.getByTestId('target-cat_wall').click();
  await page.getByTestId('sheet-toggle').click();
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBeGreaterThan(closedTop - 5);
  const a = await mapToPage(page, 20, 20);
  const b = await mapToPage(page, 40, 35);
  await touchDrag(page, cdp, a, b);
  await waitSaved(page);
  let m = (await storedProject(page, id)).maps[0];
  const wall = m.shapes.find((s: any) => s.categoryId === 'cat_wall');
  expect(wall).toBeTruthy();
  const xs = wall.geometry[0].outer.map((p: any) => p.x);
  const ys = wall.geometry[0].outer.map((p: any) => p.y);
  expect(Math.min(...xs)).toBeCloseTo(20, 0);
  expect(Math.max(...ys)).toBeCloseTo(35, 0);

  // pinch to zoom in
  const view0 = await page.evaluate(() => ({ ...(window as any).__edenView }));
  const c = { x: canvasBox.x + canvasBox.width / 2, y: canvasBox.y + canvasBox.height / 2 };
  await touch(cdp, 'touchStart', [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }]);
  for (let i = 1; i <= 8; i++) {
    await touch(cdp, 'touchMove', [{ x: c.x - 40 - i * 12, y: c.y }, { x: c.x + 40 + i * 12, y: c.y }]);
    await page.waitForTimeout(16);
  }
  await touch(cdp, 'touchEnd', []);
  const view1 = await page.evaluate(() => ({ ...(window as any).__edenView }));
  expect(view1.scale).toBeGreaterThan(view0.scale * 1.5);

  // one finger on empty ground with the select tool pans the view (and changes nothing)
  await page.getByTestId('tool-select').click();
  const empty = await mapToPage(page, 70, 70);
  await touchDrag(page, cdp, empty, { x: empty.x - 60, y: empty.y - 40 });
  const view2 = await page.evaluate(() => ({ ...(window as any).__edenView }));
  expect(Math.abs(view2.ox - view1.ox) + Math.abs(view2.oy - view1.oy)).toBeGreaterThan(40);
  m = (await storedProject(page, id)).maps[0];
  expect(m.shapes.filter((s: any) => s.categoryId === 'cat_wall')).toHaveLength(1);

  // undo is reachable on the phone header
  await page.getByTestId('undo').click();
  await waitSaved(page);
  m = (await storedProject(page, id)).maps[0];
  expect(m.shapes.filter((s: any) => s.categoryId === 'cat_wall')).toHaveLength(0);
  await page.screenshot({ path: 'test-results/mobile-designer.png' });
});
