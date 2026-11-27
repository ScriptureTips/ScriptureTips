import { describe, expect, it } from "vitest";
import {
  checkpointPrefix,
  fullJobId,
  isPdfFile,
  previewImage,
  previewJobId,
  previewPrefix,
} from "./build.ts";

const job = { checkpointId: "c1", book: "Ruth", boost: false, first: "right" } as const;

describe("book-designer.md §8, §9: where a checkpoint's files are", () => {
  it("keeps each preview apart, by book, mode and first page", () => {
    expect(previewPrefix(job)).toBe("pdf-builds/c1/previews/Ruth.full.right/");
    expect(previewPrefix({ ...job, boost: true, first: "left" })).toBe(
      "pdf-builds/c1/previews/Ruth.boost.left/",
    );
    expect(previewPrefix(job).startsWith(checkpointPrefix("c1"))).toBe(true);
    expect(previewImage(3)).toBe("page-3.png");
  });

  it("gives a job one ID per checkpoint, or per preview, without the colon BullMQ refuses", () => {
    expect(fullJobId({ checkpointId: "c1" })).toBe("c1");
    expect(previewJobId(job)).toBe("c1.Ruth.full.right");
    expect(previewJobId({ ...job, boost: true })).not.toBe(previewJobId(job));
    expect(previewJobId(job)).not.toContain(":");
  });

  it("offers the three PDFs to download, and nothing else", () => {
    expect(["cover.pdf", "print.pdf", "read.pdf"].every(isPdfFile)).toBe(true);
    expect(isPdfFile("book.json")).toBe(false);
  });
});
