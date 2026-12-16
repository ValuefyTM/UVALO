import { api, err } from "@/lib/api";
import { getFiles } from "@/lib/db";
import { fileOfMessage } from "@/lib/collab";

/** A file sent in a Colaborări conversation (`id` = the message): only the two people of the conversation and the UVALO administrators. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await api();
  if ("res" in a) return a.res;
  const id = Number((await params).id);
  const f = Number.isInteger(id) && id > 0 ? await fileOfMessage(a.db, a.c.user, a.c.super, id) : null;
  const bucket = await getFiles();
  if (!f || !bucket) return err("Fișierul nu există.", 404);
  const o = await bucket.get(f.key);
  if (!o) return err("Fișierul nu mai există în stocare.", 404);
  const name = f.name.replace(/[^\w.\- ]+/g, "_");
  return new Response(o.body, { headers: {
    "Content-Type": f.type || o.httpMetadata?.contentType || "application/octet-stream", "Content-Disposition": `inline; filename="${name}"`,
    "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff",
  } });
}
