"use client";

import type { Strings } from "@scripturetips/designer/elements";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

/** The designer widget's words, from the messages (`printing.designer`; the widget fills them). */
export function useDesignerStrings(): Partial<Strings> {
  const t = useTranslations("printing");
  return useMemo(() => ({ ...(t.raw("designer") as Partial<Strings>) }), [t]);
}
