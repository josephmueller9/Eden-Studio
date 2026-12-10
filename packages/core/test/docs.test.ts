import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers.js';

/** The permanent product rules exist in two places (CLAUDE.md requires them to stay consistent). */
describe('project documentation', () => {
  it('PRODUCT_CONSTITUTION.md carries Part I of MASTER_SPEC.md word for word', () => {
    const spec = readFileSync(join(ROOT, 'MASTER_SPEC.md'), 'utf8');
    const start = spec.indexOf('# PART I — PERMANENT PRODUCT CONSTITUTION');
    const end = spec.indexOf('# PART II — GUIDED DEVELOPMENT EXPERIENCE');
    expect(start).toBeGreaterThan(0);
    const part1 = spec.slice(start, end).replace(/\s*---\s*$/, '').trim();
    const constitution = readFileSync(join(ROOT, 'PRODUCT_CONSTITUTION.md'), 'utf8');
    const body = constitution.slice(constitution.indexOf('# PART I')).trim();
    expect(body).toBe(part1);
  });

  it('every document CLAUDE.md asks for exists', () => {
    for (const f of ['PRODUCT_CONSTITUTION.md', 'ARCHITECTURE.md', 'ROADMAP.md', 'DEVELOPMENT_LOG.md', 'TESTING.md', 'README.md', 'CLAUDE.md', 'MASTER_SPEC.md']) {
      expect(existsSync(join(ROOT, f)), f).toBe(true);
    }
  });
});
