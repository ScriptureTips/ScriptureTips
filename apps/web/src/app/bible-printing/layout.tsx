import type { ReactNode } from "react";
import { AccountsOnly } from "../../account/AccountsOnly.tsx";

/** Every Bible printing page; `.printing` gives it the whole width and height (globals.css). */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="printing">
      <AccountsOnly>{children}</AccountsOnly>
    </div>
  );
}
