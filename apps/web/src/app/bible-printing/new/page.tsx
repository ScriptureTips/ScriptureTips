import { redirect } from "next/navigation";

/** *Choose compilation* was a page here; it's now a modal on *Bible printing* (book-designer.md §8). */
export default function ChooseCompilation() {
  redirect("/bible-printing");
}
