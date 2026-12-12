import { describe, expect, it } from "vitest";
import { merge3 } from "./merge.ts";

describe("two devices (book-designer.md §8)", () => {
  const base = { size: 9, font: "a", out: ["Gen"], inserts: [{ id: "a", after: 2 }] };

  it("keeps changes to different items", () => {
    const merged = merge3(base, { ...base, size: 10 }, { ...base, font: "b" });
    expect(merged).toEqual({ ok: true, value: { ...base, size: 10, font: "b" } });
  });

  it("refuses two changes to one item", () => {
    expect(merge3(base, { ...base, size: 10 }, { ...base, size: 11 })).toEqual({ ok: false });
  });

  it("changes nothing of theirs when nothing of mine changed", () => {
    expect(merge3(base, base, { ...base, size: 11 })).toEqual({
      ok: true,
      value: { ...base, size: 11 },
    });
  });

  it("merges lists left out as sets", () => {
    const merged = merge3(base, { ...base, out: ["Gen", "Exod"] }, { ...base, out: ["Lev"] });
    expect(merged.ok && merged.value.out).toEqual(["Lev", "Exod"]);
  });

  it("keeps leaves added on both sides", () => {
    const merged = merge3(
      base,
      { ...base, inserts: [...base.inserts, { id: "b", after: 4 }] },
      { ...base, inserts: [{ id: "c", after: 0 }, ...base.inserts] },
    );
    expect(merged.ok && merged.value.inserts.map((i) => i.id)).toEqual(["c", "a", "b"]);
  });

  it("refuses to take out a leaf the other side changed", () => {
    const theirs = { ...base, inserts: [{ id: "a", after: 3 }] };
    expect(merge3(base, { ...base, inserts: [] }, theirs)).toEqual({ ok: false });
  });

  it("never merges inside what's named whole", () => {
    const page = { design: { x: 1, y: 1 } };
    const merged = merge3(page, { design: { x: 2, y: 1 } }, { design: { x: 1, y: 2 } }, (p) =>
      p.includes("design"),
    );
    expect(merged).toEqual({ ok: false });
  });
});
