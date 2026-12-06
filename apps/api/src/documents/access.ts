/**
 * Who may read a document (domain-model §8.1): its owner, and everyone for those of ScriptureTips'
 * library, which have no owner. Changes match the owner alone, so no one changes the library.
 */

import { document, eq, isNull, or, type SQL } from "@scripturetips/db";

export const readableBy = (ownerId: string): SQL =>
  or(eq(document.ownerId, ownerId), isNull(document.ownerId)) as SQL;
