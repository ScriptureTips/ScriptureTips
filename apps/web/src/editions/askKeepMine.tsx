"use client";

import { isDesign } from "@scripturetips/designer";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { Modal } from "../annotations/Modal.tsx";
import type { PageDesign } from "./arrangement.ts";
import { DesignView } from "./DesignView.tsx";
import type { PageFormat } from "./pageDesign.ts";

/** What each side has, for the owner to choose by (book-designer.md §8, *Two devices*). */
export interface Comparison {
  /** In words, a line each: what this tab has and what the other device has. */
  readonly mine?: readonly string[];
  readonly theirs?: readonly string[];
  /** A picture page: each side's design drawn small. */
  readonly page?: {
    readonly format: PageFormat;
    readonly mine: PageDesign | null;
    readonly theirs: PageDesign | null;
  };
}

type Key =
  | "syncTitle"
  | "syncMessage"
  | "syncMine"
  | "syncTheirs"
  | "syncClose"
  | "syncYours"
  | "syncNewer"
  | "syncBlank";
export type Say = (key: Key) => string;

function Side({
  title,
  lines,
  page,
  blank,
  choose,
  action,
}: {
  title: string;
  lines: readonly string[] | undefined;
  page: { design: PageDesign | null; format: PageFormat } | undefined;
  blank: string;
  choose: () => void;
  action: string;
}) {
  const design = page?.design && isDesign(page.design) ? page.design : null;
  return (
    <section className="keep-side">
      <h3 className="keep-head">{title}</h3>
      <div className="keep-body">
        {page && (
          <div
            className="keep-page"
            style={{ aspectRatio: `${page.format.width} / ${page.format.height}` }}
          >
            {design ? (
              <DesignView design={design} format={page.format} />
            ) : (
              <span className="keep-blank">{blank}</span>
            )}
          </div>
        )}
        {lines && lines.length > 0 && (
          <ul>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="keep-foot">
        <button type="button" className="action-button" onClick={choose}>
          {action}
        </button>
      </div>
    </section>
  );
}

/**
 * Both devices changed the same thing: which is kept. `ask` resolves true to keep this tab's, false
 * for the newer one (also when it's closed). Render `node` in the component.
 */
export function useKeepMine(t: Say): {
  ask: (what?: Comparison) => Promise<boolean>;
  node: ReactNode;
} {
  const [open, setOpen] = useState<Comparison | null>(null);
  const waiting = useRef<((keep: boolean) => void) | null>(null);
  const ask = useCallback(
    (what: Comparison = {}) =>
      new Promise<boolean>((resolve) => {
        waiting.current?.(false);
        waiting.current = resolve;
        setOpen(what);
      }),
    [],
  );
  const answer = (keep: boolean) => {
    const done = waiting.current;
    waiting.current = null;
    setOpen(null);
    done?.(keep);
  };
  const node = open && (
    <Modal wide title={t("syncTitle")} closeLabel={t("syncClose")} onClose={() => answer(false)}>
      <p className="modal-intro">{t("syncMessage")}</p>
      <div className="keep-compare">
        <Side
          title={t("syncYours")}
          lines={open.mine}
          page={open.page && { design: open.page.mine, format: open.page.format }}
          blank={t("syncBlank")}
          choose={() => answer(true)}
          action={t("syncMine")}
        />
        <Side
          title={t("syncNewer")}
          lines={open.theirs}
          page={open.page && { design: open.page.theirs, format: open.page.format }}
          blank={t("syncBlank")}
          choose={() => answer(false)}
          action={t("syncTheirs")}
        />
      </div>
    </Modal>
  );
  return { ask, node };
}
