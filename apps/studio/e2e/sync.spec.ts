import { expect, test, type Page } from '@playwright/test';
import { answerQuestions, createProject, storedProject, waitSaved } from './helpers';
import { SYNC_TOKEN, SYNC_URL } from './env';

/**
 * Two devices editing one project through the Eden sync server:
 *  - device A is the studio on localhost:4173, device B is the studio served by the sync server
 *    itself (another origin, so a separate local database, like a phone on the same network);
 *  - B connects with the one-tap `#/connect/<token>` link and copies the project from the server;
 *  - both rename the project, A also changes the guidance level: the name conflicts and A is asked
 *    which to keep, the guidance level merges automatically, and a safety snapshot is stored;
 *  - B edits while offline: the edit is kept locally, sync reports the failure, and the edit is sent
 *    once B is back online.
 */

async function renameProject(page: Page, name: string): Promise<void> {
  const input = page.getByTestId('project-name');
  await input.fill(name);
  await input.press('Enter');
  await waitSaved(page);
}

async function syncNow(page: Page): Promise<void> {
  await page.getByTestId('sync-now').click();
}

async function serverDoc(page: Page, id: string): Promise<{ revision: number; project: any }> {
  const res = await page.request.get(`${SYNC_URL}/api/projects/${id}`, { headers: { Authorization: `Bearer ${SYNC_TOKEN}` } });
  expect(res.ok()).toBe(true);
  return res.json();
}

test('two devices: merge, conflict choice, safety snapshot and offline edits', async ({ page: a, browser }) => {
  // ---- device A creates the project and sends it to the server
  const id = await createProject(a, 'Sync test');
  await answerQuestions(a, { genre: 'arena', symmetry: 'none' });
  await waitSaved(a);
  await a.goto(`./#/p/${id}/settings`);
  await a.getByTestId('sync-url').fill(SYNC_URL);
  await a.getByTestId('sync-token').fill(SYNC_TOKEN);
  await a.getByTestId('sync-connect').click();
  await expect(a.getByTestId('sync-status')).toContainText('Connected to Eden sync server');
  await syncNow(a);
  await expect(a.getByTestId('sync-status')).toContainText('Sent your changes');
  expect((await serverDoc(a, id)).project.name).toBe('Sync test');

  // ---- device B connects with the one-tap link and copies the project
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const b = await ctxB.newPage();
  await b.goto(`${SYNC_URL}/#/connect/${SYNC_TOKEN}`);
  const remote = b.getByTestId('remote-projects');
  await expect(remote).toContainText('Sync test');
  await remote.locator('.row', { hasText: 'Sync test' }).getByTestId('clone-remote').click();
  await expect(b.getByTestId('project-card').filter({ hasText: 'Sync test' })).toBeVisible();
  await b.goto(`${SYNC_URL}/#/p/${id}/settings`);
  await expect(b.getByTestId('project-name')).toHaveValue('Sync test');
  // the token arrived with the link; nothing had to be typed
  await expect(b.getByTestId('sync-token')).toHaveValue(SYNC_TOKEN);

  // ---- B renames and syncs first
  await renameProject(b, 'Name from B');
  await syncNow(b);
  await expect(b.getByTestId('sync-status')).toContainText('Sent your changes');

  // ---- A renames too and changes the guidance level, then syncs
  await renameProject(a, 'Name from A');
  await a.getByTestId('guidance-detailed').click();
  await waitSaved(a);
  await syncNow(a);
  const dialog = a.getByTestId('conflict-dialog');
  await expect(dialog).toBeVisible();
  // only the name conflicts; the guidance level was changed on one side only and merges by itself
  await expect(dialog.getByTestId('conflict-row')).toHaveCount(1);
  await expect(dialog.getByTestId('conflict-row')).toContainText('Name from A');
  await expect(dialog.getByTestId('conflict-row')).toContainText('Name from B');
  // nothing changes before the developer decides
  expect((await storedProject(a, id)).name).toBe('Name from A');
  expect((await serverDoc(a, id)).project.name).toBe('Name from B');
  await dialog.getByTestId('conflict-theirs').click();
  await dialog.getByTestId('conflict-apply').click();
  await expect(a.getByTestId('sync-status')).toContainText('Applied your choices');
  await waitSaved(a);
  let docA = await storedProject(a, id);
  expect(docA.name).toBe('Name from B');
  expect(docA.settings.guidanceLevel).toBe('detailed');
  await expect(a.getByTestId('project-name')).toHaveValue('Name from B');
  // a safety snapshot of A's version was stored before it was replaced
  await expect(a.getByTestId('snapshot-row').filter({ hasText: 'Before sync' }).first()).toBeVisible();
  let server = await serverDoc(a, id);
  expect(server.project.name).toBe('Name from B');
  expect(server.project.settings.guidanceLevel).toBe('detailed');

  // ---- B takes the merged result
  await syncNow(b);
  await expect(b.getByTestId('sync-status')).toContainText('Took the newer version');
  await waitSaved(b);
  const docB = await storedProject(b, id);
  expect(docB.settings.guidanceLevel).toBe('detailed');
  expect(docB.name).toBe('Name from B');

  // ---- B goes offline, keeps editing; nothing is lost
  await ctxB.setOffline(true);
  await renameProject(b, 'Edited offline');
  await syncNow(b);
  await expect(b.getByTestId('sync-error')).toBeVisible();
  expect((await storedProject(b, id)).name).toBe('Edited offline');
  await b.reload();
  await expect(b.getByTestId('project-name')).toHaveValue('Edited offline');
  await ctxB.setOffline(false);
  await syncNow(b);
  await expect(b.getByTestId('sync-status')).toContainText('Sent your changes');
  server = await serverDoc(a, id);
  expect(server.project.name).toBe('Edited offline');

  // ---- and A receives it
  await syncNow(a);
  await expect(a.getByTestId('sync-status')).toContainText('Took the newer version');
  await waitSaved(a);
  docA = await storedProject(a, id);
  expect(docA.name).toBe('Edited offline');
  expect(docA.settings.guidanceLevel).toBe('detailed');
  await ctxB.close();
});
