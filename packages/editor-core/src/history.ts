export type PushOptions = {
  /**
   * Consecutive pushes with the same key inside `coalesceMs` replace the
   * newest entry instead of adding one, so typing "1280" into a field or a
   * burst of arrow-key nudges is a single undo step.
   */
  coalesceKey?: string;
  /** Override the clock (ms). Defaults to Date.now(). */
  now?: number;
};

export class HistoryStack<T> {
  private past: T[] = [];
  private future: T[] = [];
  private present: T;
  private readonly limit: number;
  private readonly coalesceMs: number;
  private lastKey: string | null = null;
  private lastTime = 0;

  constructor(initial: T, limit = 100, coalesceMs = 1000) {
    this.present = initial;
    this.limit = limit;
    this.coalesceMs = coalesceMs;
  }

  get current(): T {
    return this.present;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  push(next: T, options: PushOptions = {}): T {
    const now = options.now ?? Date.now();
    const key = options.coalesceKey ?? null;
    const coalesce =
      key !== null &&
      key === this.lastKey &&
      now - this.lastTime <= this.coalesceMs &&
      this.past.length > 0;

    if (!coalesce) {
      this.past.push(this.present);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.present = next;
    this.future = [];
    this.lastKey = key;
    this.lastTime = now;
    return this.present;
  }

  /** Replace the present entry without touching undo/redo. */
  replace(next: T): T {
    this.present = next;
    return this.present;
  }

  /** Start over from `initial` with empty undo/redo stacks. */
  reset(initial: T): T {
    this.past = [];
    this.future = [];
    this.present = initial;
    this.breakCoalescing();
    return this.present;
  }

  /** The next push always creates a new entry. */
  breakCoalescing(): void {
    this.lastKey = null;
  }

  undo(): T {
    this.breakCoalescing();
    if (this.past.length === 0) return this.present;
    this.future.push(this.present);
    this.present = this.past.pop() as T;
    return this.present;
  }

  redo(): T {
    this.breakCoalescing();
    if (this.future.length === 0) return this.present;
    this.past.push(this.present);
    this.present = this.future.pop() as T;
    return this.present;
  }
}
