import { expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const MAPS = join(REPO, 'examples', 'maps');

/** Create a project from the home page and return its id. */
export async function createProject(page: Page, name: string): Promise<string> {
  await page.goto('./');
  await page.getByTestId('new-project-name').fill(name);
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('question-card')).toBeVisible();
  return /#\/p\/([^/]+)/.exec(page.url())![1];
}

/**
 * Answer the guided questions one at a time. `answers` picks options by question id; other
 * questions take the recommended option (or the first one).
 */
export async function answerQuestions(page: Page, answers: Record<string, string> = {}): Promise<string[]> {
  const asked: string[] = [];
  for (let i = 0; i < 40; i++) {
    const card = page.getByTestId('question-card');
    const done = page.getByTestId('questions-done');
    await expect(card.or(done)).toBeVisible();
    if (await done.isVisible()) return asked;
    const q = (await card.getAttribute('data-question'))!;
    asked.push(q);
    if (answers[q]) await card.getByTestId(`option-${answers[q]}`).click();
    else if (await card.getByTestId('answer-continue').count()) await card.getByTestId('answer-continue').click();
    else if (await card.locator('.option:has(.rec)').count()) await card.locator('.option:has(.rec)').first().click();
    else await card.locator('.option').first().click();
    await expect(page.locator(`[data-testid=question-card][data-question="${q}"]`)).toHaveCount(0);
  }
  throw new Error('Too many questions');
}

export function projectUrl(id: string, ...rest: string[]): string {
  return `./#/p/${id}/${rest.join('/')}`;
}

/** Project document as stored in IndexedDB (what survives a reload). */
export async function storedProject(page: Page, id: string): Promise<any> {
  return page.evaluate(
    (pid) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('eden-studio');
        req.onsuccess = () => {
          const tx = req.result.transaction('projects', 'readonly');
          const g = tx.objectStore('projects').get(pid);
          g.onsuccess = () => resolve(g.result?.project ?? null);
          g.onerror = () => reject(g.error);
        };
        req.onerror = () => reject(req.error);
      }),
    id,
  );
}

export async function waitSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-status')).toHaveText('Saved', { timeout: 10_000 });
}

/** Map-space point → page coordinates on the designer canvas (uses the exposed viewport). */
export async function mapToPage(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const vp = await page.evaluate(() => (window as any).__edenView as { scale: number; ox: number; oy: number });
  return { x: box.x + vp.ox + x * vp.scale, y: box.y + vp.oy + y * vp.scale };
}

export async function dragOnMap(page: Page, pts: { x: number; y: number }[], opts: { button?: 'left' | 'right' } = {}): Promise<void> {
  const first = await mapToPage(page, pts[0].x, pts[0].y);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down({ button: opts.button ?? 'left' });
  for (const p of pts.slice(1)) {
    const q = await mapToPage(page, p.x, p.y);
    await page.mouse.move(q.x, q.y, { steps: 6 });
  }
  await page.mouse.up({ button: opts.button ?? 'left' });
}

export async function clickOnMap(page: Page, x: number, y: number): Promise<void> {
  const p = await mapToPage(page, x, y);
  await page.mouse.click(p.x, p.y);
}
