import { guide } from "../../../../guide/guide.ts";

/** A screenshot of the guide. Named by its file in `guide/en-NZ/images`. */
export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const bytes = (await guide()).images.get(name);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" },
  });
}
