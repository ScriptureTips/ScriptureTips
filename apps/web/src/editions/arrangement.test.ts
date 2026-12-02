import { describe, expect, it } from "vitest";
import {
  type Arrangement,
  type ArrangementState,
  bookletPages,
  bookletVerses,
  boundaryAfter,
  newInsertId,
  pageBefore,
  withBookletSize,
  withInsert,
} from "./arrangement.ts";

const silk = { kind: "silk", gsm: 150 } as const;
const insert = (id: string, at: number) => ({
  id,
  at,
  leaves: 1 as const,
  paper: silk,
  anchor: null,
});
const empty: Arrangement = { fixed: {}, inserts: [] };

describe("book-designer §6.6: the arrange modal's rules", () => {
  it("puts a leaf after the leaf holding a page, so the page keeps its side", () => {
    expect([0, 1, 2, 3, 4].map(boundaryAfter)).toEqual([0, 1, 1, 2, 2]);
    expect([0, 1, 2].map(pageBefore)).toEqual([0, 2, 4]);
  });

  it("fixes a booklet's size, and leaves it to the automatic split again", () => {
    const fixed = withBookletSize(empty, 2, 4);
    expect(fixed.fixed).toEqual({ "2": 4 });
    expect(withBookletSize(fixed, 2, null).fixed).toEqual({});
    expect(fixed.inserts).toBe(empty.inserts);
  });

  it("adds, changes and removes an insert, keeping them in book order", () => {
    const a = withInsert(withInsert(empty, "b", insert("b", 3)), "a", insert("a", 1));
    expect(a.inserts.map((i) => i.id)).toEqual(["a", "b"]);
    expect(withInsert(a, "a", insert("a", 5)).inserts.map((i) => i.id)).toEqual(["b", "a"]);
    expect(withInsert(a, "a", null).inserts.map((i) => i.id)).toEqual(["b"]);
  });

  it("names a new insert after the ones there are", () => {
    expect(newInsertId([])).toBe("p1");
    expect(newInsertId([insert("p1", 0), insert("p3", 0)])).toBe("p2");
  });

  it("describes a booklet by its numbered pages and the verses on them", () => {
    const state = {
      plan: {
        binding: "saddle",
        pages: [
          { kind: "text", text: 1, number: 1 },
          { kind: "picture", insert: "a", page: 0 },
          { kind: "text", text: 2, number: 3 },
          { kind: "blank" },
        ],
        booklets: [],
        insertPages: {},
        dropped: [],
        textLeaves: 1,
      },
      map: [
        { first: "Ruth 1:1", last: "Ruth 1:9" },
        { first: "Ruth 1:10", last: "Ruth 1:20" },
      ],
    } as unknown as ArrangementState;
    const booklet = { number: 1, textSheets: 1, fixed: false, start: 0, length: 4, textLeaves: 1 };
    expect(bookletPages(state.plan, booklet)).toBe("1–3");
    expect(bookletVerses(state, booklet)).toEqual({ first: "Ruth 1:1", last: "Ruth 1:20" });
    expect(bookletPages(state.plan, { ...booklet, start: 3, length: 1 })).toBe("—");
    expect(bookletVerses(state, { ...booklet, start: 3, length: 1 })).toBeNull();
  });
});
