import { describe, expect, it } from "vitest";
import { rebaseForm } from "./sync.ts";

describe("two devices (book-designer.md §8)", () => {
  const base = { size: "9", font: "a", content: { books: ["Gen"] } };

  it("follows the server in what hasn't been changed here", () => {
    const out = rebaseForm({ ...base, size: "10" }, base, { ...base, font: "b" });
    expect(out).toEqual({
      form: { ...base, size: "10", font: "b" },
      base: { ...base, font: "b" },
      clashed: false,
    });
  });

  it("keeps what's here when both changed it, still to be asked about", () => {
    const out = rebaseForm({ ...base, size: "10" }, base, { ...base, size: "11" });
    expect(out).toEqual({ form: { ...base, size: "10" }, base, clashed: true });
  });
});
