/** The designer widget's elements, for JSX (`@scripturetips/designer/elements` registers them). */

import type { HTMLAttributes, Ref } from "react";

interface DesignerElementAttributes extends HTMLAttributes<HTMLElement> {
  /** Elements with the same instance edit one design. */
  instance?: string;
  ref?: Ref<HTMLElement>;
}

declare module "react" {
  // biome-ignore lint/style/noNamespace: this is how JSX is told about custom elements.
  namespace JSX {
    interface IntrinsicElements {
      "st-designer": DesignerElementAttributes;
      "st-designer-canvas": DesignerElementAttributes;
      "st-designer-toolbox": DesignerElementAttributes & { flyout?: boolean };
      "st-designer-view": DesignerElementAttributes;
    }
  }
}
