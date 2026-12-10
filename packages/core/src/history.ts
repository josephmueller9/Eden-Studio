/**
 * Undo / redo based on Immer patches. Every change is recorded as a labelled step so the editor
 * can show what will be undone. Patches are small, so long histories are cheap.
 */
import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';

enablePatches();

interface Step {
  label: string;
  patches: Patch[];
  inverse: Patch[];
  at: number;
}

export class History<T> {
  private past: Step[] = [];
  private future: Step[] = [];
  private current: T;

  constructor(initial: T, private readonly limit = 300) {
    this.current = initial;
  }

  get state(): T {
    return this.current;
  }

  /** Replace state without recording history (e.g. loading a project). */
  reset(state: T): void {
    this.current = state;
    this.past = [];
    this.future = [];
  }

  /** Apply a change. Returns the new state. No-op changes are not recorded. */
  apply(label: string, recipe: (draft: Draft<T>) => void): T {
    const [next, patches, inverse] = produceWithPatches(this.current, recipe);
    if (patches.length === 0) return this.current;
    this.current = next as T;
    const last = this.past[this.past.length - 1];
    // merge rapid repeated changes with the same label (e.g. dragging a slider)
    if (last && last.label === label && Date.now() - last.at < 600 && label.startsWith('~')) {
      last.patches = [...last.patches, ...patches];
      last.inverse = [...inverse, ...last.inverse];
      last.at = Date.now();
    } else {
      this.past.push({ label, patches, inverse, at: Date.now() });
      if (this.past.length > this.limit) this.past.shift();
    }
    this.future = [];
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoLabel(): string | undefined {
    return this.past[this.past.length - 1]?.label.replace(/^~/, '');
  }

  get redoLabel(): string | undefined {
    return this.future[this.future.length - 1]?.label.replace(/^~/, '');
  }

  undo(): T {
    const step = this.past.pop();
    if (!step) return this.current;
    this.current = applyPatches(this.current as object, step.inverse) as T;
    this.future.push(step);
    return this.current;
  }

  redo(): T {
    const step = this.future.pop();
    if (!step) return this.current;
    this.current = applyPatches(this.current as object, step.patches) as T;
    this.past.push(step);
    return this.current;
  }

  labels(): { past: string[]; future: string[] } {
    return { past: this.past.map((s) => s.label.replace(/^~/, '')), future: this.future.map((s) => s.label.replace(/^~/, '')) };
  }
}
export type { Draft } from 'immer';
