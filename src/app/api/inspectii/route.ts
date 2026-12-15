import { api, err, json, str } from "@/lib/api";
import { track } from "@/lib/track";
import { devices, inspAction, pairCode, revokeDevice, saveInspection, testDevice, tplAction } from "@/lib/insp";
import { createPost } from "@/lib/collab";

/**
 * Inspecții (module `inspectii`, in test: super-admins only). POST {action}:
 * save (new / edit; with `collab_post` = the Colaborări post published from the form, for "Un coleg din Colaborări"), schedule, status,
 * delete, simulate (test), tpl_new, tpl_duplicate, tpl_save, tpl_publish, tpl_delete, pair_code, device_status (the web waits for the phone),
 * test_device, revoke_device.
 */
export async function POST(req: Request) {
  const a = await api();
  if ("res" in a) return a.res;
  const { db, c } = a;
  if (!c.modules.includes("inspectii")) return err("Modulul Inspecții nu este încă disponibil.", 403);
  const b = await json(req);
  const action = str(b.action, 30);
  let r: { ok: true; id?: string; post?: { id: string; notified: number } | { error: string } } | { error: string };
  if (action === "save") {
    r = await saveInspection(db, c, b);
    // the Colaborări post for the inspection, in the same step (only with the module; its error does not undo the inspection)
    if ("ok" in r && r.id && b.collab_post && typeof b.collab_post === "object" && b.assignee_kind === "collab") {
      const post = c.modules.includes("colaborari")
        ? await createPost(db, c.user, { ...(b.collab_post as Record<string, unknown>), inspection_id: r.id }).then((p) => ("error" in p ? { error: p.error } : { id: p.id, notified: p.notified }))
        : { error: "Colaborările nu sunt disponibile pentru contul tău." };
      r.post = post;
      if ("id" in post) await track(db, c, "colaborari", "post", post.id, c.collab === "on" ? { insp: 1 } : { test: 1, insp: 1 });
    }
  }
  else if (action.startsWith("tpl_")) r = await tplAction(db, c, b);
  else if (action === "pair_code") { const p = await pairCode(db, c.user.id); return Response.json({ code: p.code, token: p.token, uid: c.user.id }); }
  else if (action === "device_status") return Response.json({ devices: (await devices(db, c.user.id)).length });
  else if (action === "test_device") { await testDevice(db, c.user.id); r = { ok: true }; }
  else if (action === "revoke_device") { await revokeDevice(db, c.user.id, str(b.id, 64)); r = { ok: true }; }
  else r = await inspAction(db, c, b);
  if ("error" in r) return err(r.error);
  await track(db, c, "inspectii", action, r.id ?? null, { test: 1 });
  return Response.json(r);
}
