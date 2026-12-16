import { NextResponse } from "next/server";
import { api, err, json } from "@/lib/api";
import { track } from "@/lib/track";
import {
  acceptSlot, colleagueProfile, collabState, createPost, deletePost, editPost, extendPost, finishPost, markSeen, messages, openConversation, pickRequest, placeOf,
  proposeSlot, readNotifs, refuseRequest, requestDetails, reviewPost, saveProfile, sendAddress, sendMessage, setPostStatus, withdrawRequest,
} from "@/lib/collab";

export const dynamic = "force-dynamic";

async function access() {
  const a = await api();
  if ("res" in a) return a;
  if (!a.c.modules.includes("colaborari")) return { res: err("Colaborările nu sunt disponibile pentru contul tău.", 403) };
  return a;
}

/**
 * The page's data. `?conv=<id>`: the messages of one conversation (also marks it read) and when the other side last read it;
 * `?profile=<user>`: a colleague's profile ("Vezi profilul"); `?geo=<locality>&county=`: the coordinates of a base locality
 * (the first opening counts the posts in the zone while the radius is chosen).
 */
export async function GET(req: Request) {
  const a = await access();
  if ("res" in a) return a.res;
  const q = new URL(req.url).searchParams;
  const conv = q.get("conv");
  if (conv) {
    const m = await messages(a.db, a.c.user, conv);
    return m ? NextResponse.json(m) : err("Conversația nu mai există.", 404);
  }
  const uid = q.get("profile");
  if (uid) {
    const p = await colleagueProfile(a.db, a.c.user, uid, a.c.super);
    return p ? NextResponse.json({ profile: p }) : err("Profilul nu este disponibil.", 404);
  }
  if (q.has("geo")) return NextResponse.json({ place: await placeOf(q.get("geo") ?? "", q.get("county") ?? "") });
  return NextResponse.json({ ...(await collabState(a.db, a.c.user)), mode: a.c.collab });
}

type Me = { id: string; name: string; email: string };
const ACTIONS = {
  profile: async (db: D1Database, me: Me, b: Record<string, unknown>) => ({ ok: true, ...(await saveProfile(db, me.id, b)) }),
  post: createPost, edit: editPost, delete: deletePost, request: requestDetails, withdraw: withdrawRequest, refuse: refuseRequest, open_chat: openConversation,
  pick: pickRequest, status: setPostStatus, finish: finishPost, review: reviewPost, extend: extendPost, seen: markSeen,
  message: sendMessage, slot: proposeSlot, accept_slot: acceptSlot, addr: sendAddress, read: readNotifs,
} as const;
// usage statistics in Admin → Instrumente → Colaborări (messages, views and read marks are not counted)
const TRACK: Partial<Record<keyof typeof ACTIONS, string>> = {
  profile: "profile", post: "post", edit: "post_edit", delete: "post_delete", request: "request", refuse: "refuse", open_chat: "open_chat", pick: "pick",
  status: "post_status", finish: "finish", review: "review", extend: "extend", slot: "slot", accept_slot: "accept_slot", addr: "addr",
};

export async function POST(req: Request) {
  const a = await access();
  if ("res" in a) return a.res;
  const b = await json(req);
  const action = String(b.action ?? "") as keyof typeof ACTIONS;
  const fn = ACTIONS[action];
  if (!fn) return err("Acțiune necunoscută.");
  // "Alege pentru lucrare" also gives (or creates) the inspection behind the post, which needs the author's context (Inspecții module, sheets)
  const r = (action === "pick" ? await pickRequest(a.db, a.c.user, b, a.c) : await fn(a.db, a.c.user, b)) as { error?: string };
  if (r.error) return err(r.error);
  const target = typeof b.post_id === "string" ? b.post_id : typeof b.conv_id === "string" ? b.conv_id : null;
  if (TRACK[action]) await track(a.db, a.c, "colaborari", TRACK[action]!, target, a.c.collab === "on" ? (action === "review" || action === "finish" ? { rating: String(b.rating ?? "") } : undefined) : { test: 1 });
  return NextResponse.json(r);
}
