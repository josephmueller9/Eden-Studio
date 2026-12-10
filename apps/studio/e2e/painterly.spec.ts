import { expect, test } from '@playwright/test';
import { answerQuestions, createProject, projectUrl, storedProject } from './helpers';

/**
 * The painterly anime look: one click adds a ready-made profile, its controls appear, the preview's
 * shader compiles (no WebGL errors) and the profile is saved. (The manifest side is tested in visual.test.ts.)
 */
test('painterly anime look: preset, controls, shader and manifest', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || /shader|THREE\\.WebGLProgram/i.test(m.text())) errors.push(m.text());
  });
  const id = await createProject(page, 'Painterly check');
  await answerQuestions(page, { genre: 'arena', symmetry: 'none' });
  await page.goto(projectUrl(id, 'art'));
  const create = page.getByTestId('create-visual-profile');
  if (await create.isVisible()) await create.click();
  await page.getByTestId('new-painterly-profile').click();
  await expect(page.getByTestId('painterly-controls')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/painterly-preview.png' });

  const doc = await storedProject(page, id);
  const look = doc.visualProfiles.find((v: any) => v.id === doc.activeVisualProfileId);
  expect(look.style).toBe('painterly');
  expect(look.painterly.shadowTint).toBe('#7b84c9');

  expect(errors.filter((e) => /shader|WebGL|glsl/i.test(e))).toEqual([]);
});
