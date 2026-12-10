/**
 * Stable identifiers. Every persisted object (map, shape, entity, rule, ...) carries an id that never changes
 * for the lifetime of the object. Ids are used for referential integrity, sync merging and repeatable
 * Unity generation, so they must never be derived from array positions.
 */
let counter = 0;
let deterministicSeed: number | null = null;

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

function randomChunk(length: number): string {
  let out = '';
  if (deterministicSeed !== null) {
    for (let i = 0; i < length; i++) {
      deterministicSeed = (deterministicSeed * 1664525 + 1013904223) >>> 0;
      out += ALPHABET[deterministicSeed % 36];
    }
    return out;
  }
  const g = globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } };
  if (g.crypto?.getRandomValues) {
    const bytes = g.crypto.getRandomValues(new Uint8Array(length));
    for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % 36];
    return out;
  }
  for (let i = 0; i < length; i++) out += ALPHABET[Math.floor(Math.random() * 36)];
  return out;
}

/** Create a new unique id such as `ent_k3j9x2ab01`. */
export function createId(prefix: string): string {
  counter = (counter + 1) % 1296;
  return `${prefix}_${randomChunk(8)}${counter.toString(36).padStart(2, '0')}`;
}

/** Make id generation deterministic (tests only). Pass null to restore random ids. */
export function setDeterministicIds(seed: number | null): void {
  deterministicSeed = seed;
  counter = 0;
}

/** Run fn with deterministic ids (restoring the previous id state afterwards). */
export function withDeterministicIds<T>(seed: number, fn: () => T): T {
  const saved = { seed: deterministicSeed, counter };
  deterministicSeed = seed >>> 0;
  counter = 0;
  try {
    return fn();
  } finally {
    deterministicSeed = saved.seed;
    counter = saved.counter;
  }
}

/** Small deterministic hash (FNV-1a, 32 bit) used for content hashes. Not cryptographic. */
export function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Deterministic pseudo random generator (mulberry32). Used by the simulation and tests. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
