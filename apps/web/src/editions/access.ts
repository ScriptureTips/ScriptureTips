import { redirect } from "next/navigation";
import { type Account, currentAccount } from "../account/api.ts";

/**
 * The account a Bible printing page is for: signed in, with a handle (book-designer.md §8).
 * Without one, back to *Bible printing*, which says a handle is needed. Server only.
 */
export async function printingAccount(): Promise<Account & { handle: string }> {
  const account = await currentAccount();
  if (!account) redirect("/sign-in");
  if (!account.handle) redirect("/bible-printing");
  return { ...account, handle: account.handle };
}
