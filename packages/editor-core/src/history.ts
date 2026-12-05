export class HistoryStack<T> {
  private past: T[] = [];
  private future: T[] = [];
  private present: T;
  private readonly limit: number;

  constructor(initial: T, limit = 50) {
    this.present = initial;
    this.limit = limit;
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

  push(next: T): T {
    this.past.push(this.present);
    if (this.past.length > this.limit) {
      this.past.shift();
    }
    this.present = next;
    this.future = [];
    return this.present;
  }

  replace(next: T): T {
    this.present = next;
    return this.present;
  }

  undo(): T {
    const previous = this.past.pop();
    if (!previous) return this.present;
    this.future.push(this.present);
    this.present = previous;
    return this.present;
  }

  redo(): T {
    const next = this.future.pop();
    if (!next) return this.present;
    this.past.push(this.present);
    this.present = next;
    return this.present;
  }
}
