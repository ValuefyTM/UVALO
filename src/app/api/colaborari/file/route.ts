import { NextResponse } from "next/server";
import { api, err } from "@/lib/api";
import { getFiles } from "@/lib/db";
import { track } from "@/lib/track";
import { sendFile } from "@/lib/collab";

export const dynamic = "force-dynamic";

/**
 * "Trimite CF / plan" in a Colaborări conversation: multipart `conv_id`, `doc` (cf | releveu | doc) and `file` (PDF / JPG / PNG / WEBP,
 * ≤ 15 MB). When the post stands for an inspection, the file is attached to it as well.
 */
export async function POST(req: Request) {
  const a = await api();
  if ("res" in a) return a.res;
  if (!a.c.modules.includes("colaborari")) return err("Colaborările nu sunt disponibile pentru contul tău.", 403);
  const bucket = await getFiles();
  if (!bucket) return err("Stocarea fișierelor nu este disponibilă.", 503);
  let form: FormData;
  try { form = await req.formData(); } catch { return err("Trimite fișierul ca formular."); }
  const f = form.get("file");
  if (!(f instanceof File) || !f.size) return err("Alege un fișier.");
  const r = await sendFile(a.db, bucket, a.c.user, { conv_id: form.get("conv_id"), doc: form.get("doc") }, f);
  if ("error" in r) return err(r.error);
  await track(a.db, a.c, "colaborari", "file", String(form.get("conv_id") ?? ""), a.c.collab === "on" ? { doc: String(form.get("doc") ?? "") } : { test: 1 });
  return NextResponse.json(r);
}
