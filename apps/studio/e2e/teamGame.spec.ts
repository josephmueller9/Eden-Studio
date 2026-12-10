import { expect, test } from '@playwright/test';
import { answerQuestions, createProject, projectUrl } from './helpers';

/**
 * Team-game test environment in the browser playtest: bots play, gold piles show their amount in the
 * team colour (blue = yours, red = the enemy's, white = anyone's), fog of war hides what the team does
 * not see, a lantern is claimed and turns the team colour, the match rules page edits the settings.
 */
test('team game: bots, dropped gold colours, fog of war, lanterns and match rules', async ({ page }) => {
  const id = await createProject(page, 'Team game check');
  await answerQuestions(page, { genre: 'arena', symmetry: 'none' });

  await page.goto(projectUrl(id, 'playtest'));
  await page.getByTestId('playtest-source').selectOption('arena:team-game');
  await page.getByTestId('playtest-start').click();
  await expect(page.getByTestId('playtest-hud')).toBeVisible();
  await page.waitForFunction(() => (window as any).__edenPlaytest?.sim);

  const setup = await page.evaluate(() => {
    const rt = (window as any).__edenPlaytest;
    return { heroes: rt.sim.heroes.length, bots: rt.sim.heroes.filter((h: any) => h.bot).length, fog: !!rt.fog };
  });
  expect(setup).toEqual({ heroes: 6, bots: 5, fog: true });

  // let the bots play until gold lies on the ground, then check the label colours
  await page.evaluate(() => ((window as any).__edenPlaytest.speed = 4));
  await page.waitForFunction(() => (window as any).__edenPlaytest.sim.drops.length > 0, null, { timeout: 60_000 });
  const colours = await page.evaluate(() => {
    const rt = (window as any).__edenPlaytest;
    const me = rt.sim.player;
    return rt.sim.drops.map((d: any) => {
      const v = rt.drops.get(d.id);
      const locked = d.ownerTeam && rt.sim.time < d.lockedUntil;
      const want = !locked ? '#ffffff' : d.ownerTeam === me.team ? '#4dabf7' : '#ff6b6b';
      return v ? v.color === want : 'not drawn yet';
    });
  });
  expect(colours.every((c: unknown) => c === true || c === 'not drawn yet')).toBe(true);
  await page.screenshot({ path: 'test-results/team-game-playtest.png' });

  // fog: at least part of the map is dark for the player's team
  const fogged = await page.evaluate(() => {
    const rt = (window as any).__edenPlaytest;
    const g = rt.fog.canvas.getContext('2d').getImageData(0, 0, rt.fog.cols, rt.fog.rows).data;
    let dark = 0;
    for (let i = 3; i < g.length; i += 4) if (g[i] > 0) dark++;
    return dark / (g.length / 4);
  });
  expect(fogged).toBeGreaterThan(0.2);

  // claim a lantern: hit it 5 times
  const claimed = await page.evaluate(() => {
    const rt = (window as any).__edenPlaytest;
    rt.paused = true;
    const sim = rt.sim;
    const me = sim.player;
    const lantern = sim.units.find((u: any) => u.kind === 'capture');
    for (let i = 0; i < 5; i++) sim.applyDamage(lantern, 10, me, false);
    rt.paused = false;
    return lantern.team === me.team;
  });
  expect(claimed).toBe(true);
  expect(await page.evaluate(() => (window as any).__edenPlaytest.sim.log.some((e: any) => e.kind === 'capture'))).toBe(true);

  // match rules page: change the team size
  await page.goto(projectUrl(id, 'data', 'match'));
  await page.getByTestId('match-teamSize').fill('5');
  await page.getByTestId('match-teamSize').blur();
  await page.getByTestId('match-shopGearLimit').selectOption('loadout');
  await expect(page.getByTestId('test-loadout')).toBeVisible();
});
