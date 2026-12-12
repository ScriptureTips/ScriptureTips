import { describe, expect, it, vi } from "vitest";
import { DesignerEngine } from "./engine.ts";
import { DEFAULT_LIMITS, type Design, type TextLayer } from "./format.ts";
import { getDesigner, removeDesigner } from "./registry.ts";

const start: Design = {
  version: 1,
  layers: [
    {
      type: "text",
      id: "l1",
      box: { x: 0.1, y: 0.1, w: 0.8, h: 0.1 },
      text: "Heading",
      size: 20,
      align: "center",
      bold: true,
      italic: false,
      color: "#000000",
    },
  ],
};

/** An engine with the design loaded, and every commit it emits. */
function open(options: ConstructorParameters<typeof DesignerEngine>[1] = {}) {
  const engine = new DesignerEngine("test", { design: start, ...options });
  const commits: Design[] = [];
  engine.onCommit(({ design }) => commits.push(design));
  return { engine, commits };
}

const texts = (d: Design) =>
  d.layers.map((l) => (l.type === "text" ? l.text : l.type === "image" ? l.asset : l.style));

describe("designer §4: loading and committing", () => {
  it("loads a design without a commit", () => {
    const { engine, commits } = open();
    engine.setDesign({ ...start, layers: [] });
    expect(engine.state.design.layers).toEqual([]);
    expect(commits).toEqual([]);
    expect(engine.state.canUndo).toBe(false);
  });

  it("shows a draft without committing it, and commits it when flushed or on selection", () => {
    const { engine, commits } = open();
    engine.update("l1", { text: "Typing" }, { draft: true });
    expect(texts(engine.state.design)).toEqual(["Typing"]);
    expect(engine.state.drafting).toBe(true);
    expect(commits).toEqual([]);
    engine.select(null);
    expect(commits.map(texts)).toEqual([["Typing"]]);
    engine.update("l1", { text: "More" }, { draft: true });
    engine.flush();
    expect(commits).toHaveLength(2);
  });

  it("drops a draft given up, and a commit the same as the last", () => {
    const { engine, commits } = open();
    engine.update("l1", { text: "Typing" }, { draft: true });
    engine.cancelDraft();
    expect(texts(engine.state.design)).toEqual(["Heading"]);
    engine.update("l1", { text: "Heading" });
    expect(commits).toEqual([]);
  });

  it("refuses a change past the host's limits, with an error", () => {
    const { engine, commits } = open({ limits: { ...DEFAULT_LIMITS, maxText: 7 } });
    const errors = vi.fn();
    engine.onError(errors);
    engine.update("l1", { text: "Too long" });
    expect(commits).toEqual([]);
    expect(errors).toHaveBeenCalledWith({ code: "invalid-design" });
    expect(texts(engine.state.design)).toEqual(["Heading"]);
    engine.update("l1", { rotation: -90 });
    expect(engine.state.design.layers[0]?.rotation).toBe(270);
  });

  it("adds a layer at the front, selected, with the host's starting values", () => {
    const { engine, commits } = open();
    const selected = vi.fn();
    engine.onSelect(selected);
    const id = engine.add("image", { box: { x: 0, y: 0, w: 1, h: 1 } });
    expect(id).toBe("l2");
    expect(engine.state.selected).toBe("l2");
    expect(commits.at(-1)?.layers.at(-1)).toMatchObject({ type: "image", asset: null });
    expect(selected).toHaveBeenCalledWith({
      layer: expect.objectContaining({ id: "l2" }),
      layers: [expect.objectContaining({ id: "l2" })],
    });
  });

  it("asks before deleting a layer", async () => {
    const confirmRemove = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const { engine, commits } = open({ confirmRemove });
    expect(await engine.remove("l1")).toBe(false);
    expect(commits).toEqual([]);
    expect(await engine.remove("l1")).toBe(true);
    expect(commits.at(-1)?.layers).toEqual([]);
  });

  it("puts the asset the host's picker returns in the frame", async () => {
    const pickAsset = vi.fn().mockResolvedValue({ asset: "doc-1", assetPage: 3 });
    const { engine, commits } = open({ pickAsset });
    const id = engine.add("image") ?? "";
    await engine.pickAsset(id);
    expect(commits.at(-1)?.layers.at(-1)).toMatchObject({ asset: "doc-1", assetPage: 3 });
  });

  it("adds a picture only once one is chosen, in one step", async () => {
    const pickAsset = vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ asset: "doc-2" });
    const { engine, commits } = open({ pickAsset });
    expect(await engine.addImage()).toBeNull();
    expect(commits).toEqual([]);
    const id = await engine.addImage({ fit: "fill" });
    expect(engine.state.selected).toBe(id);
    expect(commits).toHaveLength(1);
    expect(commits[0]?.layers.at(-1)).toMatchObject({ asset: "doc-2", assetPage: 1, fit: "fill" });
    engine.undo();
    expect(engine.state.design.layers).toHaveLength(1);
  });
});

describe("designer §4: several layers chosen", () => {
  it("adds a layer to those chosen and takes it out, with no one layer selected while several are", () => {
    const { engine } = open();
    engine.add("text");
    engine.toggle("l1");
    expect(engine.state.selection).toEqual(["l2", "l1"]);
    expect(engine.state.selected).toBeNull();
    engine.toggle("l2");
    expect(engine.state.selection).toEqual(["l1"]);
    expect(engine.state.selected).toBe("l1");
    engine.toggle("l2");
    engine.select("l2");
    expect(engine.state.selection).toEqual(["l2"]);
    engine.select(null);
    expect(engine.state.selection).toEqual([]);
  });

  it("changes several layers as one step, and gives back the selection with it", () => {
    const { engine, commits } = open();
    engine.add("text");
    engine.toggle("l1");
    const moved = { x: 0.2, y: 0.2, w: 0.5, h: 0.1 };
    engine.updateAll(
      [
        ["l1", { box: moved }],
        ["l2", { box: moved }],
      ],
      { draft: true },
    );
    expect(commits).toHaveLength(1);
    engine.flush();
    expect(commits).toHaveLength(2);
    expect(commits.at(-1)?.layers.map((l) => l.box)).toEqual([moved, moved]);
    engine.select(null);
    engine.undo();
    expect(commits.at(-1)?.layers.map((l) => l.box.y)).toEqual([0.1, 0.45]);
    expect(engine.state.selection).toEqual(["l2", "l1"]);
  });

  it("deletes the chosen layers as one step, asking about each, and none if one is refused", async () => {
    const asked: string[] = [];
    let answer = true;
    const { engine, commits } = open({
      confirmRemove: async (l) => {
        asked.push(l.id);
        return answer;
      },
    });
    engine.add("text");
    engine.add("text");
    answer = false;
    expect(await engine.removeAll(["l1", "l3"])).toBe(false);
    expect(engine.state.design.layers).toHaveLength(3);
    answer = true;
    engine.toggle("l1");
    expect(await engine.removeAll(["l1", "l3"])).toBe(true);
    expect(asked).toEqual(["l1", "l1", "l3"]);
    expect(commits.at(-1)?.layers.map((l) => l.id)).toEqual(["l2"]);
    expect(engine.state.selection).toEqual([]);
    engine.undo();
    expect(engine.state.design.layers).toHaveLength(3);
    expect(engine.state.selection).toEqual(["l3", "l1"]);
  });
});

describe("designer §4: undo and redo", () => {
  it("steps back and forward through commits, each a commit for the host", () => {
    const { engine, commits } = open();
    engine.update("l1", { text: "One" });
    engine.update("l1", { text: "Two" });
    expect(engine.undo()).toBe(true);
    expect(texts(engine.state.design)).toEqual(["One"]);
    engine.undo();
    expect(texts(engine.state.design)).toEqual(["Heading"]);
    expect(engine.undo()).toBe(false);
    engine.redo();
    expect(texts(engine.state.design)).toEqual(["One"]);
    expect(commits.map(texts)).toEqual([["One"], ["Two"], ["One"], ["Heading"], ["One"]]);
  });

  it("commits a draft before undoing it, and can redo it after", () => {
    const { engine } = open();
    engine.update("l1", { text: "Typing" }, { draft: true });
    expect(engine.undo()).toBe(true);
    expect(texts(engine.state.design)).toEqual(["Heading"]);
    expect(engine.state.canRedo).toBe(true);
    engine.redo();
    expect(texts(engine.state.design)).toEqual(["Typing"]);
    engine.undo();
    engine.update("l1", { text: "Other" }, { draft: true });
    expect(engine.redo()).toBe(false);
    expect(texts(engine.state.design)).toEqual(["Other"]);
  });

  it("counts a drag as one step, and a new change ends what could be redone", () => {
    const { engine } = open();
    for (const y of [0.2, 0.3, 0.4])
      engine.update("l1", { box: { x: 0.1, y, w: 0.8, h: 0.1 } }, { draft: true });
    engine.flush();
    engine.undo();
    expect(engine.state.design.layers[0]?.box.y).toBe(0.1);
    engine.update("l1", { text: "Other" });
    expect(engine.state.canRedo).toBe(false);
  });

  it("gives back the selection with the step: undoing an add selects what was before", () => {
    const { engine } = open();
    engine.select("l1");
    engine.add("text", { text: "New" });
    engine.undo();
    expect(engine.state.selected).toBe("l1");
    engine.redo();
    expect(engine.state.selected).toBe("l2");
  });

  it("undoes a template applied, and keeps at most the history's size", () => {
    const { engine } = open({ historySize: 2 });
    engine.apply({ version: 1, layers: [] });
    expect(engine.state.design.layers).toEqual([]);
    engine.undo();
    expect(texts(engine.state.design)).toEqual(["Heading"]);
    engine.redo();
    engine.apply(start);
    engine.apply({ version: 1, layers: [] });
    expect(engine.undo() && engine.undo()).toBe(true);
    expect(engine.undo()).toBe(false);
  });

  it("after a refused save, puts the saved design back and goes on undoing from there", () => {
    const { engine, commits } = open();
    engine.update("l1", { text: "One" });
    engine.update("l1", { text: "Refused" });
    // The host's save of "Refused" fails: it puts back what it saved last.
    engine.revert({ ...start, layers: [{ ...(start.layers[0] as TextLayer), text: "One" }] });
    expect(texts(engine.state.design)).toEqual(["One"]);
    expect(commits).toHaveLength(2);
    engine.undo();
    expect(texts(engine.state.design)).toEqual(["Heading"]);
  });
});

describe("designer §4: events and the registry", () => {
  it("keeps calling the others when one subscriber throws", () => {
    const { engine } = open();
    // The core's tests have no DOM or Node types.
    const { console } = globalThis as unknown as { console: { error: () => void } };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const after = vi.fn();
    engine.onChange(() => {
      throw new Error("boom");
    });
    engine.onChange(after);
    engine.update("l1", { text: "One" });
    expect(after).toHaveBeenCalled();
    quiet.mockRestore();
  });

  it("tells a commit what the design was before it, undo and redo included", () => {
    const e = new DesignerEngine("before", { design: start });
    const seen: [Design, Design][] = [];
    e.onCommit(({ design, previous }) => seen.push([previous, design]));
    e.update("l1", { text: "Changed" });
    e.undo();
    expect(seen).toHaveLength(2);
    expect(seen[0]?.[0]).toEqual(start);
    expect(seen[1]?.[0]).toEqual(seen[0]?.[1]);
    expect(seen[1]?.[1]).toEqual(start);
  });

  it("shares one engine by name, and commits what's only shown when it ends", () => {
    const a = getDesigner("shared", { design: start });
    expect(getDesigner("shared")).toBe(a);
    const commit = vi.fn();
    a.onCommit(commit);
    a.update("l1", { text: "Unsaved" }, { draft: true });
    removeDesigner("shared");
    expect(commit).toHaveBeenCalledOnce();
    expect(getDesigner("shared")).not.toBe(a);
    removeDesigner("shared");
  });
});
