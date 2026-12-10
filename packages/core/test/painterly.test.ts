import { describe, expect, it } from 'vitest';
import { buildManifest, createArena, defaultVisualProfile, PAINTERLY_DEFAULTS, painterlyAnimeProfile } from '../src/index.js';

describe('painterly anime look', () => {
  it('the preset is a painterly profile with every setting filled in', () => {
    const v = painterlyAnimeProfile();
    expect(v.style).toBe('painterly');
    expect(v.painterly).toEqual(PAINTERLY_DEFAULTS);
  });

  it('reaches the build manifest as flat, supported settings (readable by Unity JsonUtility)', () => {
    const v = painterlyAnimeProfile();
    v.painterly!.rimStrength = 0.6;
    const arena = createArena('art-playground', { visual: v });
    const m = buildManifest(arena, arena.maps[0].id);
    expect(m.visual).toMatchObject({ style: 'painterly', styleSupported: true, rimStrength: 0.6, shadowTint: PAINTERLY_DEFAULTS.shadowTint, skyTop: PAINTERLY_DEFAULTS.skyTop });
    expect(m.warnings.some((w) => /planned/.test(w))).toBe(false);
  });

  it('profiles without painterly settings (older projects) get the defaults', () => {
    const arena = createArena('art-playground', { visual: defaultVisualProfile() });
    const m = buildManifest(arena, arena.maps[0].id);
    expect(m.visual.bandSoftness).toBe(PAINTERLY_DEFAULTS.bandSoftness);
    expect(m.visual.skyHorizon).toBe(PAINTERLY_DEFAULTS.skyHorizon);
  });
});
