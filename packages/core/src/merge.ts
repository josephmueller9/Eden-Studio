/**
 * Three-way merge used by synchronization. Given the last synchronized version (base), the local
 * version (mine) and the server version (theirs):
 * - changes made on only one side are taken automatically,
 * - arrays of objects with `id` are merged item by item (adds, deletes and edits),
 * - a value changed differently on both sides is a conflict. Conflicts are never resolved
 *   silently: the merged result temporarily keeps "mine" and every conflict is reported so the
 *   developer can choose.
 */

export type PathSegment = string | { id: string };

export interface MergeConflict {
  path: PathSegment[];
  base: unknown;
  mine: unknown;
  theirs: unknown;
  description: string;
}

export interface MergeResult<T> {
  merged: T;
  conflicts: MergeConflict[];
}

const IGNORED_KEYS = new Set(['updatedAt', 'revision']);

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Vectors are atomic values: x and y of one position are never merged separately. */
function isAtomicObject(v: Record<string, unknown>): boolean {
  const keys = Object.keys(v).sort().join(',');
  return keys === 'x,y' || keys === 'x,y,z';
}

function isIdArray(v: unknown): v is { id: string }[] {
  return Array.isArray(v) && v.every((x) => isPlainObject(x) && typeof x.id === 'string');
}

function pathText(path: PathSegment[]): string {
  return path.map((p) => (typeof p === 'string' ? p : `[${p.id}]`)).join('.');
}

function mergeValue(base: unknown, mine: unknown, theirs: unknown, path: PathSegment[], conflicts: MergeConflict[]): unknown {
  if (equal(mine, theirs)) return mine;
  if (equal(base, mine)) return theirs;
  if (equal(base, theirs)) return mine;
  if (isPlainObject(mine) && isPlainObject(theirs) && !isAtomicObject(mine) && !isAtomicObject(theirs)) {
    const b = isPlainObject(base) ? base : {};
    const out: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(mine), ...Object.keys(theirs)]);
    for (const k of keys) {
      if (IGNORED_KEYS.has(k) && path.length === 0) {
        out[k] = mine[k];
        continue;
      }
      const v = mergeValue(b[k], mine[k], theirs[k], [...path, k], conflicts);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (isIdArray(mine) && isIdArray(theirs) && (base === undefined || isIdArray(base))) {
    const b = (base as { id: string }[] | undefined) ?? [];
    const bMap = new Map(b.map((x) => [x.id, x]));
    const mMap = new Map(mine.map((x) => [x.id, x]));
    const tMap = new Map(theirs.map((x) => [x.id, x]));
    const order: string[] = [];
    for (const x of mine) order.push(x.id);
    for (const x of theirs) if (!mMap.has(x.id)) order.push(x.id);
    const out: unknown[] = [];
    for (const id of order) {
      const bi = bMap.get(id);
      const mi = mMap.get(id);
      const ti = tMap.get(id);
      const p = [...path, { id }];
      if (mi && ti) out.push(mergeValue(bi, mi, ti, p, conflicts));
      else if (mi && !ti) {
        if (!bi) out.push(mi); // added locally
        else if (equal(bi, mi)) continue; // deleted remotely, unchanged locally
        else {
          conflicts.push({ path: p, base: bi, mine: mi, theirs: undefined, description: `${pathText(p)} was changed here but deleted elsewhere.` });
          out.push(mi);
        }
      } else if (!mi && ti) {
        if (!bi) out.push(ti); // added remotely
        else if (equal(bi, ti)) continue; // deleted locally, unchanged remotely
        else {
          conflicts.push({ path: p, base: bi, mine: undefined, theirs: ti, description: `${pathText(p)} was deleted here but changed elsewhere.` });
        }
      }
    }
    return out;
  }
  conflicts.push({ path, base, mine, theirs, description: `${pathText(path)} was changed differently in both places.` });
  return mine;
}

export function mergeThreeWay<T>(base: T, mine: T, theirs: T): MergeResult<T> {
  const conflicts: MergeConflict[] = [];
  const merged = mergeValue(base, mine, theirs, [], conflicts) as T;
  return { merged, conflicts };
}

/** Set the value at a merge path (used to apply the developer's conflict choices). */
export function setAtPath<T>(root: T, path: PathSegment[], value: unknown): T {
  if (path.length === 0) return value as T;
  const [head, ...rest] = path;
  if (typeof head === 'string') {
    const obj = { ...(root as Record<string, unknown>) };
    obj[head] = setAtPath(obj[head], rest, value);
    if (obj[head] === undefined) delete obj[head];
    return obj as T;
  }
  const arr = [...((root as unknown as { id: string }[]) ?? [])];
  const idx = arr.findIndex((x) => x.id === head.id);
  if (rest.length === 0) {
    if (value === undefined) {
      if (idx >= 0) arr.splice(idx, 1);
    } else if (idx >= 0) arr[idx] = value as { id: string };
    else arr.push(value as { id: string });
    return arr as unknown as T;
  }
  if (idx >= 0) arr[idx] = setAtPath(arr[idx], rest, value);
  return arr as unknown as T;
}

export function resolveConflict<T>(merged: T, conflict: MergeConflict, choice: 'mine' | 'theirs'): T {
  return setAtPath(merged, conflict.path, choice === 'mine' ? conflict.mine : conflict.theirs);
}
