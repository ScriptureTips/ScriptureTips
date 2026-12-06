/** A document as the API lists it (apps/api `DocumentView`, domain-model §8.1). */
export interface Doc {
  readonly id: string;
  /** One of ScriptureTips' library: read-only. */
  readonly library: boolean;
  readonly title: string | null;
  readonly caption: string | null;
  readonly rights: Rights | null;
  readonly license: string | null;
  readonly credit: string | null;
  readonly collections: readonly string[];
  readonly file: {
    readonly type: "pdf" | "png" | "jpeg";
    readonly name: string;
    readonly size: number;
    readonly status: "pending" | "ready" | "unreadable";
    readonly reason: string | null;
    readonly pages: number | null;
    /** A PDF's page sizes in mm, named where they have a name; null for an image, or until read. */
    readonly pageSizes: readonly PageSize[] | null;
    /** How large an image prints at `dpi`, and the largest named size that fits; null for a PDF. */
    readonly printSize: {
      readonly width: number;
      readonly height: number;
      readonly dpi: number;
      readonly upTo: string | null;
    } | null;
    readonly width: number | null;
    readonly height: number | null;
    readonly colorProfile: boolean | null;
    readonly uploadedAt: string;
  };
}

/** Pages of one size in a PDF (apps/api `NamedPageSize`). */
export interface PageSize {
  readonly width: number;
  readonly height: number;
  readonly pages: number;
  /** Its name ("a4"), when it's a named size. */
  readonly paper: string | null;
  readonly landscape: boolean;
}

export const RIGHTS = ["own_work", "public_domain", "licensed", "permission_confirmed"] as const;
export type Rights = (typeof RIGHTS)[number];

/** A document collection of the user's, with how many documents are in it. */
export interface DocCollection {
  readonly id: string;
  readonly title: string;
  readonly count: number;
}

/** The file types a document can be, for the file picker. */
export const ACCEPT = "application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg";

/** A document in a few words: its title, or its file's name. */
export const docName = (doc: Doc): string => doc.title ?? doc.file.name;

/** A size in bytes, in the reader's own number format: KB below a megabyte, then MB. */
export function fileSize(bytes: number, locale: string): string {
  const format = (n: number, unit: "kilobyte" | "megabyte" | "gigabyte") =>
    new Intl.NumberFormat(locale, {
      style: "unit",
      unit,
      unitDisplay: "short",
      maximumFractionDigits: n < 10 ? 1 : 0,
    }).format(n);
  if (bytes < 1000 * 1000) return format(Math.max(bytes / 1000, 0.1), "kilobyte");
  if (bytes < 1000 * 1000 * 1000) return format(bytes / (1000 * 1000), "megabyte");
  return format(bytes / (1000 * 1000 * 1000), "gigabyte");
}

/**
 * Uploads a file into a collection (`default`: none) as the request's body, telling `progress` the
 * share sent (0 to 1) as it goes. Resolves with the response's status and body (null when the
 * request didn't get through).
 */
export function uploadFile(
  file: File,
  into: string,
  progress: (sent: number) => void,
): Promise<{ status: number; body: unknown } | null> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open(
      "POST",
      `/api/documents?in=${encodeURIComponent(into)}&name=${encodeURIComponent(file.name)}`,
    );
    // Not the file's own type: the API reads the type from the bytes, and takes only this.
    request.setRequestHeader("content-type", "application/octet-stream");
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(e.loaded / e.total);
    };
    request.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(request.responseText);
      } catch {}
      resolve({ status: request.status, body });
    };
    request.onerror = () => resolve(null);
    request.send(file);
  });
}
