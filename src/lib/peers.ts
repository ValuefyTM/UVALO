// Server-only: Inspecții → "Colegi asociați". Two valuers (each with their own UVALO account, ANEVAR card) linked to each other so
// that either can give the other inspections from "Cine o face". One invites (by name / card / email), the other accepts; either
// ends it. Each side chooses whether the colleague's inspections reach them directly or as a request to accept on the phone
// (peer_links, migration 0047). The links are personal: they do not depend on firms or on Colaborări.
import { now, uuid } from "./db";
import { audit } from "./auth";
import { esc, layout, sendEmail } from "./email";
import { origin } from "./site";
import { notifyUser } from "./webpush";
import type { Ctx } from "./access";

type Row = { id: string; a_id: string; b_id: string; by_id: string; status: string; a_auto: number; b_auto: number; created_at: string; decided_at: string | null; ended_at: string | null };
type U = { id: string; name: string | null; email: string; anevar_no: string | null; county: string | null; status: string; has_avatar: number };
export type PeerRow = {
  id: string; status: string; created_at: string; decided_at: string | null; ended_at: string | null;
  /** the colleague */
  user: { id: string; name: string; legit: string | null; county: string | null; av: boolean };
  /** I sent the invitation */
  byMe: boolean;
  /** I receive their inspections directly (no request) */
  myAuto: boolean;
  /** they receive mine directly */
  theirAuto: boolean;
};

const pair = (x: string, y: string) => (x < y ? [x, y] : [y, x]) as [string, string];
const who = (u: { name: string | null; email: string }) => u.name?.trim() || u.email;
const U_COLS = "u.id, u.name, u.email, u.anevar_no, u.county, u.status, u.avatar IS NOT NULL AS has_avatar";

/** My links ("Colegi asociați"): invitations received, active colleagues, invitations sent, the ended ones (last 10). */
export async function myPeers(db: D1Database, userId: string): Promise<PeerRow[]> {
  // the colleague's columns are aliased: l.* has id and status too
  const { results } = await db.prepare(`SELECT l.*, u.name, u.email, u.anevar_no, u.county, u.avatar IS NOT NULL AS has_avatar
    FROM peer_links l JOIN users u ON u.id = CASE WHEN l.a_id = ?1 THEN l.b_id ELSE l.a_id END
    WHERE (l.a_id = ?1 OR l.b_id = ?1) AND l.status IN ('invited', 'active', 'ended')
    ORDER BY CASE l.status WHEN 'invited' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, COALESCE(l.ended_at, l.decided_at, l.created_at) DESC LIMIT 80`).bind(userId)
    .all<Row & Omit<U, "id" | "status">>();
  let ended = 0;
  return results.filter((r) => r.status !== "ended" || ++ended <= 10).map((r) => {
    const amA = r.a_id === userId;
    return {
      id: r.id, status: r.status, created_at: r.created_at, decided_at: r.decided_at, ended_at: r.ended_at,
      user: { id: amA ? r.b_id : r.a_id, name: who(r), legit: r.anevar_no, county: r.county, av: !!r.has_avatar },
      byMe: r.by_id === userId, myAuto: !!(amA ? r.a_auto : r.b_auto), theirAuto: !!(amA ? r.b_auto : r.a_auto),
    };
  });
}

/** How many invitations wait for my answer (the badge on Inspecții → Setări). */
export async function pendingPeerInvites(db: D1Database, userId: string) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM peer_links WHERE status = 'invited' AND by_id <> ?1 AND (a_id = ?1 OR b_id = ?1)").bind(userId).first<{ n: number }>();
  return r?.n ?? 0;
}

/** The colleagues linked with this person right now, with whether each receives their inspections directly ("Cine o face"). */
export async function activePeers(db: D1Database, userId: string) {
  const { results } = await db.prepare(`SELECT l.a_id, l.b_id, l.a_auto, l.b_auto, ${U_COLS} FROM peer_links l JOIN users u ON u.id = CASE WHEN l.a_id = ?1 THEN l.b_id ELSE l.a_id END
    WHERE (l.a_id = ?1 OR l.b_id = ?1) AND l.status = 'active' AND u.status NOT IN ('disabled', 'closed')`).bind(userId).all<Pick<Row, "a_id" | "b_id" | "a_auto" | "b_auto"> & U>();
  // "auto" = the colleague accepts my inspections automatically (their own flag)
  return results.map((r) => ({ id: r.id, name: who(r), legit: r.anevar_no, av: !!r.has_avatar, auto: !!(r.a_id === userId ? r.b_auto : r.a_auto) }));
}

/** Valuers to invite: by name (Tablou name in the account), ANEVAR card or exact email; active accounts, not me, not already linked. */
export async function searchPeers(db: D1Database, userId: string, q: string) {
  const t = q.trim().slice(0, 80);
  if (t.length < 2) return [];
  const digits = t.replace(/\D/g, "");
  const byMail = t.includes("@");
  const { results } = await db.prepare(`SELECT ${U_COLS} FROM users u WHERE u.status = 'active' AND COALESCE(u.anevar_no, '') <> '' AND u.id <> ?1
      AND (${byMail ? "lower(u.email) = lower(?2)" : digits.length >= 4 && digits === t.replace(/[\s.-]/g, "") ? "u.anevar_no = ?2" : "u.name LIKE ?2 ESCAPE '\\'"})
      AND u.id NOT IN (SELECT CASE WHEN a_id = ?1 THEN b_id ELSE a_id END FROM peer_links WHERE (a_id = ?1 OR b_id = ?1) AND status IN ('invited', 'active'))
    ORDER BY u.name LIMIT 12`)
    .bind(userId, byMail ? t : digits.length >= 4 && digits === t.replace(/[\s.-]/g, "") ? digits : `%${t.replace(/[\\%_]/g, (m) => `\\${m}`)}%`).all<U>();
  // the email itself is never shown back (search by it, see the name)
  return results.map((u) => ({ id: u.id, name: who(u), legit: u.anevar_no, county: u.county, av: !!u.has_avatar }));
}

const P = (t: string) => `<p style="margin:0 0 10px;font-size:15px;line-height:1.65;color:#4A4A4A">${t}</p>`;
async function mail(to: string, subject: string, title: string, body: string) {
  const url = `${await origin()}/login?next=%2Finspectii%2Fcolegi`;
  await sendEmail({
    to, subject, text: `${body.replace(/<[^>]+>/g, "")}\n${url}`,
    html: layout({ eyebrow: "Inspecții · colegi asociați", title, body, button: { label: "Vezi colegii asociați →", url }, foot: "UVALO · platformă pentru evaluatori" }),
  }).catch(() => {});
}

/** The same news on the phone (the inspection app), when the colleague has notifications on; opens the app's account screen. */
async function push(db: D1Database, userId: string, title: string, body: string) {
  await notifyUser(db, userId, { title, body, url: "/?peers=1", tag: `peer-${userId}` }).catch(() => 0);
}

/** Everything about colleague links, one entry point: `{ action: invite | accept | decline | cancel | end | auto, ... }`. */
export async function peerAction(db: D1Database, c: Ctx, b: Record<string, unknown>): Promise<{ error: string } | { ok: true }> {
  const action = String(b.action ?? "");
  const me = c.user, t = now();
  if (!me.anevar_no?.trim() && !c.super) return { error: "Colegii asociați sunt pentru evaluatori (cu legitimație ANEVAR în cont)." };

  if (action === "invite") {
    const id = typeof b.user_id === "string" ? b.user_id.trim() : "";
    const raw = typeof b.who === "string" ? b.who.trim() : "";
    const digits = raw.replace(/\D/g, "");
    const u = id ? await db.prepare(`SELECT ${U_COLS} FROM users u WHERE u.id = ?`).bind(id).first<U>()
      : raw.includes("@") ? await db.prepare(`SELECT ${U_COLS} FROM users u WHERE lower(u.email) = lower(?)`).bind(raw).first<U>()
      : digits ? await db.prepare(`SELECT ${U_COLS} FROM users u WHERE u.anevar_no = ? AND u.status NOT IN ('disabled', 'closed')`).bind(digits).first<U>() : null;
    if (!id && !raw) return { error: "Alege colegul din listă sau scrie emailul / legitimația ANEVAR." };
    if (!u || u.status !== "active") return { error: "Nu găsim un cont UVALO activ pentru acest coleg. Asocierea e pentru evaluatorii care au deja cont în UVALO." };
    if (!u.anevar_no) return { error: "Se pot asocia doar evaluatori (cu legitimație ANEVAR în cont)." };
    if (u.id === me.id) return { error: "Nu te poți asocia cu tine." };
    const [a, bb] = pair(me.id, u.id);
    const open = await db.prepare("SELECT status, by_id FROM peer_links WHERE a_id = ? AND b_id = ? AND status IN ('invited', 'active')").bind(a, bb).first<{ status: string; by_id: string }>();
    if (open) return { error: open.status === "active" ? `${who(u)} este deja colegul tău asociat.` : open.by_id === me.id ? "Invitația a fost trimisă deja." : `${who(u)} te-a invitat deja: acceptă invitația din listă.` };
    await db.prepare("INSERT INTO peer_links (id, a_id, b_id, by_id, status) VALUES (?, ?, ?, ?, 'invited')").bind(uuid(), a, bb, me.id).run();
    await audit(db, me.id, "peer.invite", "user", u.id, u.email);
    const name = who(me);
    await mail(u.email, `${name} vrea să fiți colegi asociați în UVALO`, `Invitație de la ${name}`,
      P(`<b>${esc(name)}</b>${me.anevar_no ? ` (legitimație ANEVAR ${esc(me.anevar_no)})` : ""} te invită să fiți <b>colegi asociați</b> în modulul Inspecții.`) +
      P("Odată asociați, fiecare îl poate alege pe celălalt la „Cine face inspecția”: inspecția ajunge pe telefonul colegului, iar fișa, pozele și actele vin înapoi la cine a pregătit-o. Tu decizi dacă primești inspecțiile direct sau ca solicitare pe care o accepți. Asocierea se poate încheia oricând."));
    await push(db, u.id, "Invitație: colegi asociați", `${name} vrea să fiți colegi asociați: vă puteți da inspecții unul altuia. Acceptă din aplicație.`);
    return { ok: true };
  }

  const id = String(b.id ?? "");
  const l = await db.prepare("SELECT * FROM peer_links WHERE id = ? AND (a_id = ?2 OR b_id = ?2)").bind(id, me.id).first<Row>();
  if (!l) return { error: "Asocierea nu mai există." };
  const otherId = l.a_id === me.id ? l.b_id : l.a_id;
  const other = await db.prepare("SELECT name, email FROM users WHERE id = ?").bind(otherId).first<{ name: string | null; email: string }>();
  if (!other) return { error: "Colegul nu mai are cont." };
  const myName = who(me);

  if (action === "accept" || action === "decline") {
    if (l.status !== "invited" || l.by_id === me.id) return { error: "Invitația nu mai este în așteptare." };
    await db.prepare("UPDATE peer_links SET status = ?, decided_at = ? WHERE id = ?").bind(action === "accept" ? "active" : "declined", t, id).run();
    await audit(db, me.id, `peer.${action}`, "user", otherId, other.email);
    if (action === "accept") await mail(other.email, `${myName} a acceptat: sunteți colegi asociați`, `${myName} este acum colegul tău asociat`,
      P(`<b>${esc(myName)}</b> a acceptat invitația. Îl poți alege la „Cine face inspecția” când pregătești o inspecție; o primește pe telefon.`));
    if (action === "accept") await push(db, otherId, "Sunteți colegi asociați", `${myName} a acceptat invitația: îl poți alege la „Cine face inspecția”.`);
    return { ok: true };
  }
  if (action === "cancel") {
    if (l.status !== "invited" || l.by_id !== me.id) return { error: "Nu mai este nimic de retras." };
    await db.prepare("UPDATE peer_links SET status = 'cancelled', decided_at = ? WHERE id = ?").bind(t, id).run();
    await audit(db, me.id, "peer.cancel", "user", otherId, other.email);
    return { ok: true };
  }
  if (action === "end") {
    if (l.status !== "active") return { error: "Asocierea nu este activă." };
    await db.prepare("UPDATE peer_links SET status = 'ended', ended_by = ?, ended_at = ? WHERE id = ?").bind(me.id, t, id).run();
    await audit(db, me.id, "peer.end", "user", otherId, other.email);
    await mail(other.email, `${myName} a încheiat asocierea`, `Asocierea cu ${myName} s-a încheiat`,
      P(`<b>${esc(myName)}</b> a încheiat asocierea de colegi. Inspecțiile deja primite rămân așa cum sunt; altele noi nu se mai pot da între voi.`));
    return { ok: true };
  }
  if (action === "auto") {
    // my side only: whether the colleague's inspections reach me directly or as a request
    if (l.status !== "active") return { error: "Asocierea nu este activă." };
    const col = l.a_id === me.id ? "a_auto" : "b_auto";
    await db.prepare(`UPDATE peer_links SET ${col} = ? WHERE id = ?`).bind(b.on ? 1 : 0, id).run();
    await audit(db, me.id, "peer.auto", "user", otherId, b.on ? "direct" : "solicitare");
    return { ok: true };
  }
  return { error: "Acțiune necunoscută." };
}
