/**
 * Tears down what the seeder made (seed.ts), and everything added to those accounts since: their
 * compilations, editions, releases, checkpoints and previews, publications, links, annotations and
 * collections, documents and document collections, saved pages, sessions and sign-in codes, the PDF builds'
 * and the documents' files in the file store and their jobs in the queues. Only accounts at exactly the addresses given (a `+tag` is another address) that
 * are also in `seeded_account`: a real account at an address given is reported and left alone.
 *
 * A plan first, which changes nothing; `apply` carries it out. The queue jobs go first, then the
 * files, then the database rows in one transaction, so a failure part way leaves what a second
 * run can still find. A job the PDF worker is running stops it: wait for it and run it again.
 *
 * Kept, as they serve the abuse controls and the blocklist: `code_request` (the log of code
 * requests, by keyed hash) and `email_block`. `email_redeemed` is removed only when no account
 * is left at the same address without its `+tag`, which shares the hash.
 */

import { checkpointPrefix, documentJobId, previewJobId } from "@scripturetips/book";
import {
  annotation,
  annotationCollection,
  checkpointPreview,
  compilation,
  type Database,
  document,
  documentCollection,
  edition,
  editionRelease,
  emailRedeemed,
  eq,
  inArray,
  like,
  or,
  publication,
  publicationChapter,
  publicationVersion,
  publishRequest,
  releaseCheckpoint,
  savedPage,
  scriptureLink,
  seededAccount,
  session,
  storedFile,
  user,
  verification,
} from "@scripturetips/db";
import type { FileStore } from "@scripturetips/storage";
import { normalizeEmail } from "../auth/abuse.ts";
import type { PdfQueues } from "../pdf-builds/settings.ts";
import { accountEmail } from "./seed.ts";

export interface TeardownSettings {
  readonly db: Database;
  readonly store: FileStore;
  readonly queues: PdfQueues;
  /** Keys an address's hash (`EMAIL_HASH_SECRET`), for `email_redeemed`; without it that's kept. */
  readonly emailHash?: ((address: string) => string) | undefined;
}

/** What's held for one account torn down. */
export interface AccountPlan {
  readonly email: string;
  readonly handle: string | null;
  readonly persona: string;
  readonly counts: Readonly<Record<string, number>>;
}

export interface TeardownPlan {
  readonly accounts: readonly AccountPlan[];
  /** Addresses given that aren't torn down, and why. */
  readonly skipped: readonly { readonly email: string; readonly reason: string }[];
  /** The users' IDs. */
  readonly userIds: readonly string[];
  readonly checkpointIds: readonly string[];
  /** Queue jobs that may still be there: the queue, and the job's ID. */
  readonly jobs: readonly { readonly queue: keyof PdfQueues; readonly id: string }[];
  readonly publicationIds: readonly string[];
  readonly versionIds: readonly string[];
}

const count = async (q: Promise<unknown[]>) => (await q).length;

/** What would go for each address; changes nothing. */
export async function planTeardown(
  db: Database,
  addresses: readonly string[],
): Promise<TeardownPlan> {
  const emails = [...new Set(addresses.map(accountEmail))];
  if (emails.length === 0) throw new Error("Give at least one email address");
  const rows = await db
    .select({ id: user.id, email: user.email, handle: user.handle, persona: seededAccount.persona })
    .from(user)
    .leftJoin(seededAccount, eq(seededAccount.userId, user.id))
    .where(inArray(user.email, emails));
  const skipped = emails.flatMap((email) => {
    const row = rows.find((r) => r.email === email);
    if (!row) return [{ email, reason: "no account" }];
    if (!row.persona) return [{ email, reason: "not made by the seeder: left alone" }];
    return [];
  });
  const seeded = rows.filter((r) => r.persona !== null);
  const userIds = seeded.map((r) => r.id);

  const checkpoints = userIds.length
    ? await db
        .select({
          id: releaseCheckpoint.id,
          owner: edition.ownerId,
          status: releaseCheckpoint.status,
        })
        .from(releaseCheckpoint)
        .innerJoin(editionRelease, eq(editionRelease.id, releaseCheckpoint.releaseId))
        .innerJoin(edition, eq(edition.id, editionRelease.editionId))
        .where(inArray(edition.ownerId, userIds))
    : [];
  const checkpointIds = checkpoints.map((c) => c.id);
  const previews = checkpointIds.length
    ? await db
        .select()
        .from(checkpointPreview)
        .where(inArray(checkpointPreview.checkpointId, checkpointIds))
    : [];
  const jobs = [
    ...checkpointIds.map((id) => ({ queue: "full" as const, id })),
    ...previews.map((p) => ({
      queue: p.boost ? ("boost" as const) : ("preview" as const),
      id: previewJobId(p),
    })),
    ...(userIds.length
      ? await db
          .select({ id: storedFile.id })
          .from(storedFile)
          .where(inArray(storedFile.ownerId, userIds))
      : []
    ).map((f) => ({ queue: "document" as const, id: documentJobId(f.id) })),
  ];
  const publications = userIds.length
    ? await db
        .select({ id: publication.id, owner: publication.ownerId })
        .from(publication)
        .where(inArray(publication.ownerId, userIds))
    : [];
  const publicationIds = publications.map((p) => p.id);
  const versions = publicationIds.length
    ? await db
        .select({ id: publicationVersion.id })
        .from(publicationVersion)
        .where(inArray(publicationVersion.publicationId, publicationIds))
    : [];

  const accounts: AccountPlan[] = [];
  for (const r of seeded) {
    const mine = checkpoints.filter((c) => c.owner === r.id).map((c) => c.id);
    accounts.push({
      email: r.email,
      handle: r.handle,
      persona: r.persona ?? "",
      counts: {
        compilations: await count(
          db.select({ id: compilation.id }).from(compilation).where(eq(compilation.ownerId, r.id)),
        ),
        editions: await count(
          db.select({ id: edition.id }).from(edition).where(eq(edition.ownerId, r.id)),
        ),
        checkpoints: mine.length,
        previews: previews.filter((p) => mine.includes(p.checkpointId)).length,
        publications: publications.filter((p) => p.owner === r.id).length,
        collections: await count(
          db
            .select({ id: annotationCollection.id })
            .from(annotationCollection)
            .where(eq(annotationCollection.ownerId, r.id)),
        ),
        annotations: await count(
          db.select({ id: annotation.id }).from(annotation).where(eq(annotation.ownerId, r.id)),
        ),
        documents: await count(
          db.select({ id: document.id }).from(document).where(eq(document.ownerId, r.id)),
        ),
        "document collections": await count(
          db
            .select({ id: documentCollection.id })
            .from(documentCollection)
            .where(eq(documentCollection.ownerId, r.id)),
        ),
        "saved pages": await count(
          db.select({ id: savedPage.id }).from(savedPage).where(eq(savedPage.ownerId, r.id)),
        ),
        links: await count(
          db
            .select({ id: scriptureLink.id })
            .from(scriptureLink)
            .where(eq(scriptureLink.ownerId, r.id)),
        ),
        sessions: await count(
          db.select({ id: session.id }).from(session).where(eq(session.userId, r.id)),
        ),
      },
    });
  }
  return {
    accounts,
    skipped,
    userIds,
    checkpointIds,
    jobs,
    publicationIds,
    versionIds: versions.map((v) => v.id),
  };
}

/** Carries out the plan. Throws, having changed nothing, if the PDF worker is running a job of it. */
export async function applyTeardown(s: TeardownSettings, plan: TeardownPlan): Promise<void> {
  if (plan.userIds.length === 0) return;
  const running: string[] = [];
  for (const j of plan.jobs)
    if ((await s.queues[j.queue].state(j.id))?.state === "active") running.push(j.id);
  if (running.length > 0)
    throw new Error(
      `The PDF worker is running ${running.length} of their jobs (${running.join(", ")}): run this again when it's done`,
    );
  for (const j of plan.jobs) await s.queues[j.queue].remove(j.id);
  for (const id of plan.checkpointIds) await s.store.removeAll(checkpointPrefix(id));
  // Their documents' files and thumbnails (documents.service.ts keeps them under the owner's ID).
  for (const id of plan.userIds) await s.store.removeAll(`documents/${id}/`);

  const emails = plan.accounts.map((a) => a.email);
  await s.db.transaction(async (tx) => {
    // Publications are kept when a compilation goes, so they don't go with the user: these first.
    await tx
      .delete(publishRequest)
      .where(
        or(
          inArray(publishRequest.requestedBy, [...plan.userIds]),
          plan.publicationIds.length
            ? inArray(publishRequest.publicationId, [...plan.publicationIds])
            : undefined,
          plan.versionIds.length
            ? inArray(publishRequest.versionId, [...plan.versionIds])
            : undefined,
        ),
      );
    if (plan.versionIds.length) {
      await tx
        .delete(publicationChapter)
        .where(inArray(publicationChapter.versionId, [...plan.versionIds]));
      await tx
        .delete(publicationVersion)
        .where(inArray(publicationVersion.id, [...plan.versionIds]));
    }
    if (plan.publicationIds.length)
      await tx.delete(publication).where(inArray(publication.id, [...plan.publicationIds]));
    // Codes waiting to be used (Better Auth's identifier for a sign-in code).
    await tx.delete(verification).where(
      inArray(
        verification.identifier,
        emails.map((e) => `sign-in-otp-${e}`),
      ),
    );
    // Everything else is deleted with the user (cascade); a key that isn't stops it here.
    await tx.delete(user).where(inArray(user.id, [...plan.userIds]));

    if (!s.emailHash) return;
    for (const email of emails) {
      const base = normalizeEmail(email);
      const domain = base.slice(base.lastIndexOf("@"));
      const left = await tx
        .select({ email: user.email })
        .from(user)
        .where(like(user.email, `%${domain}`));
      if (!left.some((u) => normalizeEmail(u.email) === base))
        await tx.delete(emailRedeemed).where(eq(emailRedeemed.hash, s.emailHash(email)));
    }
  });
}

/** The plan in words, for the command line. */
export function describePlan(plan: TeardownPlan, applied: boolean): string {
  const lines: string[] = [];
  for (const a of plan.accounts) {
    const held = Object.entries(a.counts)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${k} ${n}`)
      .join(", ");
    lines.push(
      `${applied ? "Deleted" : "Would delete"} ${a.email} (@${a.handle ?? "?"}, ${a.persona}): ${held || "nothing else"}`,
    );
  }
  if (plan.checkpointIds.length)
    lines.push(
      `${applied ? "Removed" : "Would remove"} the files of ${plan.checkpointIds.length} checkpoints and up to ${plan.jobs.length} queue jobs`,
    );
  for (const s of plan.skipped) lines.push(`Skipped ${s.email}: ${s.reason}`);
  if (!applied && plan.accounts.length)
    lines.push("Nothing was changed. Run again with --confirm to delete.");
  return lines.join("\n");
}
