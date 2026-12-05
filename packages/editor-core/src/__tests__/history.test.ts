import { describe, expect, it } from "vitest";
import { HistoryStack } from "../history";

describe("HistoryStack", () => {
  it("pushes, undoes and redoes", () => {
    const h = new HistoryStack(0);
    h.push(1);
    h.push(2);
    expect(h.current).toBe(2);
    expect(h.undo()).toBe(1);
    expect(h.undo()).toBe(0);
    expect(h.canUndo).toBe(false);
    expect(h.undo()).toBe(0);
    expect(h.redo()).toBe(1);
    expect(h.canRedo).toBe(true);
  });

  it("clears redo on push", () => {
    const h = new HistoryStack(0);
    h.push(1);
    h.undo();
    h.push(5);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe(0);
  });

  it("respects the limit", () => {
    const h = new HistoryStack(0, 3);
    for (let i = 1; i <= 10; i += 1) h.push(i);
    h.undo();
    h.undo();
    h.undo();
    expect(h.canUndo).toBe(false);
    expect(h.current).toBe(7);
  });

  it("coalesces pushes with the same key inside the window", () => {
    const h = new HistoryStack("");
    h.push("1", { coalesceKey: "a:width", now: 0 });
    h.push("12", { coalesceKey: "a:width", now: 300 });
    h.push("128", { coalesceKey: "a:width", now: 900 });
    expect(h.current).toBe("128");
    expect(h.undo()).toBe("");
    expect(h.canUndo).toBe(false);
  });

  it("measures the window from the last push", () => {
    const h = new HistoryStack(0);
    h.push(1, { coalesceKey: "k", now: 0 });
    h.push(2, { coalesceKey: "k", now: 800 });
    h.push(3, { coalesceKey: "k", now: 1600 });
    expect(h.undo()).toBe(0);
  });

  it("does not coalesce after the window, across keys, or without a key", () => {
    const h = new HistoryStack(0);
    h.push(1, { coalesceKey: "k", now: 0 });
    h.push(2, { coalesceKey: "k", now: 2000 });
    h.push(3, { coalesceKey: "other", now: 2100 });
    h.push(4, { now: 2200 });
    h.push(5, { now: 2300 });
    expect([h.undo(), h.undo(), h.undo(), h.undo(), h.undo()]).toEqual([4, 3, 2, 1, 0]);
  });

  it("undo breaks the coalescing chain", () => {
    const h = new HistoryStack(0);
    h.push(1, { coalesceKey: "k", now: 0 });
    h.push(2, { coalesceKey: "x", now: 10 });
    h.undo();
    h.push(3, { coalesceKey: "k", now: 20 });
    expect(h.current).toBe(3);
    expect(h.undo()).toBe(1);
  });

  it("reset clears both stacks", () => {
    const h = new HistoryStack(0);
    h.push(1);
    h.push(2);
    h.undo();
    h.reset(9);
    expect(h.current).toBe(9);
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
  });
});
