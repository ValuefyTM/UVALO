import { api, err } from "@/lib/api";
import { cvFile } from "@/lib/jobs";

export const dynamic = "force-dynamic";

/** A CV (PDF): `?me=1` the one kept in my account; `?app=<application>` the one sent with an application (the candidate and the firm). */
export async function GET(req: Request) {
  const a = await api();
  if ("res" in a) return a.res;
  if (!a.c.modules.includes("angajare")) return err("Angajarea nu este disponibilă pentru contul tău.", 403);
  const q = new URL(req.url).searchParams;
  const f = await cvFile(a.db, a.c, { app: q.get("app"), me: q.get("me") === "1" });
  if (!f) return err("CV-ul nu mai este disponibil.", 404);
  const name = f.name.replace(/[^\w.\- ăâîșțĂÂÎȘȚ]+/g, "_");
  return new Response(f.obj.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${q.get("dl") === "1" ? "attachment" : "inline"}; filename="CV.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
