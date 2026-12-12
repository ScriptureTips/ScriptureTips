import type { ReactNode } from "react";

/**
 * A notice in the page: a short message with a color for what kind it is, and, when it can be
 * put away, a dismiss button (`onDismiss`, named `dismissLabel`). More to read goes in `children`
 * under the message, the caller's to fold (a `<details>`). Shown to everyone who has the page
 * open, so a toast (`Toast.tsx`) is for what the user just did, and a notice for what they should
 * know about the page.
 */
export function Notice({
  tone = "info",
  message,
  onDismiss,
  dismissLabel,
  children,
}: {
  tone?: "info" | "warning" | "error" | "success";
  message: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`notice notice-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <div className="notice-body">
        <p className="notice-message">{message}</p>
        {children}
      </div>
      {onDismiss ? (
        <button
          type="button"
          className="notice-close"
          aria-label={dismissLabel}
          onClick={onDismiss}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}
