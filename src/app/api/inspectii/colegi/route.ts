import { NextResponse } from "next/server";
import { api, err, json } from "@/lib/api";
import { track } from "@/lib/track";
import { peerAction, searchPeers } from "@/lib/peers";

export const dynamic = "force-dynamic";

/** Colegi asociați: `?q=` = valuers to invite (by name, ANEVAR card or exact email). */
export async function GET(req: Request) {
  const a = await api();
  if ("res" in a) return a.res;
  if (!a.c.modules.includes("inspectii")) return err("Modulul Inspecții nu este disponibil.", 403);
  return NextResponse.json({ people: await searchPeers(a.db, a.c.user.id, new URL(req.url).searchParams.get("q") ?? "") });
}

/** `{ action: invite | accept | decline | cancel | end | auto, ... }` */
export async function POST(req: Request) {
  const a = await api();
  if ("res" in a) return a.res;
  if (!a.c.modules.includes("inspectii")) return err("Modulul Inspecții nu este disponibil.", 403);
  const b = await json(req);
  const r = await peerAction(a.db, a.c, b);
  if ("error" in r) return err(r.error);
  await track(a.db, a.c, "inspectii", `peer_${String(b.action ?? "")}`.slice(0, 30), typeof b.id === "string" ? b.id : null);
  return NextResponse.json(r);
}
