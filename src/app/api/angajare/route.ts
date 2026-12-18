import { NextResponse } from "next/server";
import { api, err, json } from "@/lib/api";
import { track } from "@/lib/track";
import type { Ctx } from "@/lib/access";
import { modeSettings } from "@/lib/modmode";
import {
  acceptInterview, addNote, apply, candidate, deleteCv, deleteDraft, deleteNote, editPost, extendPost, hire, hireAnswer, inbox, jobsState, moveStage, myApplication,
  openChat, postView, proposeInterview, publish, reachOf, readJobNotifs, reject, reportPost, saveAlerts, saveCv, saveDraft, sendMessage, setStars, setStatus, toggleSaved, withdraw,
} from "@/lib/jobs";

export const dynamic = "force-dynamic";

async function access() {
  const a = await api();
  if ("res" in a) return a;
  if (!a.c.modules.includes("angajare")) return { res: err("Angajarea nu este disponibilă pentru contul tău.", 403) };
  return a;
}

/**
 * Colaborări → Angajare. Without a query: the page's state (the open ads with the match, my applications, alerts, saved
 * ads, my CV, the firm's ads when I may publish). `?post=` an ad as a candidate opens it; `?app=` my application with
 * the conversation; `?inbox=<post>` the applications of an ad (firm); `?cand=<application>` a candidate (firm).
 */
export async function GET(req: Request) {
  const a = await access();
  if ("res" in a) return a.res;
  const q = new URL(req.url).searchParams;
  const one = async (v: unknown, missing: string) => (v ? NextResponse.json(v) : err(missing, 404));
  if (q.get("post")) return one(await postView(a.db, a.c, q.get("post")!), "Anunțul nu mai este disponibil.");
  if (q.get("app")) return one(await myApplication(a.db, a.c, q.get("app")!), "Cererea nu mai există.");
  if (q.get("inbox")) return one(await inbox(a.db, a.c, q.get("inbox")!), "Anunțul nu mai există.");
  if (q.get("cand")) return one(await candidate(a.db, a.c, q.get("cand")!), "Cererea nu mai există.");
  return NextResponse.json(await jobsState(a.db, a.c));
}

type Fn = (db: D1Database, c: Ctx, b: Record<string, unknown>) => Promise<object>;
const ACTIONS: Record<string, Fn> = {
  // the firm
  draft: saveDraft, publish, edit: editPost, delete_draft: deleteDraft, status: setStatus, extend: extendPost,
  reach: async (db, c, b) => ({ ok: true, n: await reachOf(db, c, b) }),
  open_chat: openChat, stage: moveStage, reject, note: addNote, note_delete: deleteNote, stars: setStars, hire,
  // both sides
  message: sendMessage, slot: proposeInterview, accept_slot: acceptInterview,
  // the candidate
  withdraw, hire_answer: hireAnswer, alerts: saveAlerts, save: toggleSaved, report: reportPost, cv_delete: (db, c) => deleteCv(db, c), read: readJobNotifs,
};
// usage statistics in Admin → Instrumente → Angajare (drafts, messages, notes, stars and saved ads are not counted)
const TRACK: Record<string, string> = {
  publish: "publish", edit: "edit", status: "status", extend: "extend", open_chat: "open_chat", stage: "stage", reject: "reject", hire: "hire",
  slot: "slot", accept_slot: "accept_slot", withdraw: "withdraw", hire_answer: "hire_answer", alerts: "alerts", report: "report",
};

export async function POST(req: Request) {
  const a = await access();
  if ("res" in a) return a.res;
  const test = modeSettings(a.db, "angajare").then((m) => m.mode !== "on");
  // applying and the account's CV come as a form (the PDF); everything else as JSON
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    let form: FormData;
    try { form = await req.formData(); } catch { return err("Trimite formularul din nou."); }
    const action = String(form.get("action") ?? "");
    const f = form.get("file");
    const file = f instanceof File && f.size ? f : null;
    if (action === "cv") {
      const r = await saveCv(a.db, a.c, file);
      if ("error" in r) return err(r.error);
      await track(a.db, a.c, "angajare", "cv", null, (await test) ? { test: 1 } : undefined);
      return NextResponse.json(r);
    }
    if (action !== "apply") return err("Acțiune necunoscută.");
    const b: Record<string, unknown> = {};
    for (const [k, v] of form.entries()) if (k !== "file" && typeof v === "string") b[k] = v;
    const r = await apply(a.db, a.c, b, file);
    if ("error" in r) return err(r.error);
    await track(a.db, a.c, "angajare", "apply", String(b.post_id ?? ""), (await test) ? { test: 1 } : undefined);
    return NextResponse.json(r);
  }
  const b = await json(req);
  const action = String(b.action ?? "");
  const fn = ACTIONS[action];
  if (!fn) return err("Acțiune necunoscută.");
  const r = (await fn(a.db, a.c, b)) as { error?: string };
  if (r.error) return err(r.error);
  if (TRACK[action]) {
    const target = typeof b.id === "string" ? b.id : typeof b.app_id === "string" ? b.app_id : typeof b.post_id === "string" ? b.post_id : null;
    const meta = (await test) ? { test: 1 } : action === "status" ? { to: String(b.to ?? "") } : action === "hire" ? { kind: String(b.kind ?? "") } : action === "reject" ? { reason: String(b.reason ?? ""), n: Array.isArray(b.ids) ? b.ids.length : 0 } : undefined;
    await track(a.db, a.c, "angajare", TRACK[action], target, meta);
  }
  return NextResponse.json(r);
}
