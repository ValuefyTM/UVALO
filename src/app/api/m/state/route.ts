import { api } from "@/lib/api";
import { origin } from "@/lib/site";
import { myAssigned, phoneCollab, phoneFirms, phoneInfo, phoneNotifs, usableTemplates } from "@/lib/insp";
import { surveyFor } from "@/lib/survey";
import { myPeers } from "@/lib/peers";

/** Phone app: who is signed in (profile, activity, this phone), the inspections they have to do, the sheets for a new one. */
export async function GET() {
  const a = await api();
  if ("res" in a) return a.res;
  const { db, c } = a;
  const allowed = c.modules.includes("inspectii");
  const u = c.user, o = c.org;
  const [items, info, tpls, notifs, collab, firms] = allowed
    ? await Promise.all([myAssigned(db, u.id), phoneInfo(db, u.id, c.session.id), usableTemplates(db, c), phoneNotifs(db, u.id), phoneCollab(db, u.id), phoneFirms(db, u.id)])
    : [[], null, [], [], [], []];
  // whether the account has a signature (the image itself is read on demand, GET /api/account/signature)
  const sig = await db.prepare("SELECT signature IS NOT NULL AS s FROM users WHERE id = ?").bind(u.id).first<{ s: number }>();
  const collabOn = c.modules.includes("colaborari");
  // Angajare (the offices' job ads): „Posturi” in the Colaborări tab; without Colaborări the tab is only Angajare
  const jobsOn = c.modules.includes("angajare");
  // the badge on the Colaborări tab (the in-app notifications not read yet; only the Angajare ones without Colaborări)
  // and the colleague invitations waiting for my answer
  const [collabNew, peers] = await Promise.all([
    collabOn || jobsOn ? db.prepare(`SELECT COUNT(*) AS n FROM collab_notifs WHERE user_id = ? AND read_at IS NULL${collabOn ? "" : " AND type LIKE 'Angajare%'"}`).bind(u.id)
      .first<{ n: number }>().then((r) => r?.n ?? 0).catch(() => 0) : 0,
    allowed && (u.anevar_no || c.super) ? myPeers(db, u.id).catch(() => []) : [],
  ]);
  return Response.json({
    user: {
      id: u.id, name: u.name || u.email, email: u.email, avatar: !!u.has_avatar, anevar_no: u.anevar_no, county: u.county, phone: u.phone, has_sig: !!sig?.s,
      // the radar of colleagues (first phase): super-admins only
      super: c.super,
      org: o && (o.office_at || c.orgs.length > 1) ? { id: o.id, name: o.name, logo: !!o.has_logo, role: c.role } : null,
    },
    allowed, items, info, notifs, collab, firms,
    // Colaborări in the phone tab (same module and mode as on the web) and the web address for what stays on the web (profile, zones)
    collabOn, jobsOn, collabNew, locOn: c.modules.includes("localizare"), app: await origin(),
    // "Colegi asociați": the invitations received, accepted or declined from the app (Acasă)
    peerInvites: peers.filter((p) => p.status === "invited" && !p.byMe).map((p) => ({ id: p.id, user: p.user, created_at: p.created_at })),
    templates: tpls.map((t) => ({ id: t.id, name: t.name, prop_type: t.prop_type })),
    // the feedback questionnaire, mandatory once (the same as on the web); null = nothing to answer
    survey: await surveyFor(db, c).catch(() => null),
  }, { headers: { "Cache-Control": "no-store" } });
}
