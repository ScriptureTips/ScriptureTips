import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import type { DocumentType } from "@scripturetips/book";

/** A file's type from its first bytes (never its name, nor what the browser says it is). */
export function sniff(head: Uint8Array): DocumentType | null {
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "pdf"; // %PDF-
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (starts(0xff, 0xd8, 0xff)) return "jpeg";
  return null;
}

/** An upload being read: its type, found from its first bytes, and the whole of it to store. */
export interface Upload {
  readonly type: DocumentType | null;
  /** Every byte of the upload, the first ones included, hashed as they pass. */
  readonly body: Readable;
  /** The SHA-256 of what has passed through `body` (hex): read it once `body` has ended. */
  sha256(): string;
}

/**
 * Reads an upload's first bytes, to tell its type, and gives it back whole as a stream that hashes
 * what passes through, so a large file is never held in memory.
 */
export async function readUpload(source: Readable): Promise<Upload> {
  const chunks = source[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
  let head = Buffer.alloc(0);
  while (head.length < 8) {
    const next = await chunks.next();
    if (next.done) break;
    head = Buffer.concat([head, Buffer.from(next.value)]);
  }
  const hash = createHash("sha256");
  async function* all() {
    hash.update(head);
    yield head;
    for (;;) {
      const next = await chunks.next();
      if (next.done) return;
      const chunk = Buffer.from(next.value);
      hash.update(chunk);
      yield chunk;
    }
  }
  return {
    type: sniff(head),
    body: Readable.from(all(), { objectMode: false }),
    sha256: () => hash.digest("hex"),
  };
}

/** The longest file name kept. */
const NAME_LENGTH = 200;

/**
 * A file name as kept and shown: the last part of a path, without control characters or the
 * characters that can't be in a download's name, at most `NAME_LENGTH` characters; when nothing
 * is left, `document` with the type's extension.
 */
export function safeFileName(name: string | undefined, type: DocumentType): string {
  const base = (name ?? "").split(/[/\\]/).at(-1) ?? "";
  const clean = base
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes.
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_LENGTH);
  return clean && !/^\.+$/.test(clean) ? clean : `document.${type === "jpeg" ? "jpg" : type}`;
}

/**
 * A `Content-Disposition` naming a download: its name in ASCII for old clients, and in full
 * (RFC 5987) for the rest.
 */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
