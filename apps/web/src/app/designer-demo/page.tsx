import { notFound } from "next/navigation";
import { DesignerDemo } from "../../designer/DesignerDemo.tsx";

/**
 * The designer widget on its own (docs/designer.md §10, phase 3), for development only: a page to
 * try the elements without an edition. Not served in production.
 */
export default function DesignerDemoPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="designer-demo">
      <h1>Designer widget</h1>
      <DesignerDemo />
    </main>
  );
}
