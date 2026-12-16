// Server-only: Colaborări (occasional work between valuers). Who may use it (Dezactivat / Test / Activ, chosen in the
// administration), profiles with the coverage zone, posts, "Vreau detalii" requests, conversations, in-app notifications
// and the test data (everything written while the module is not "Activ" has test = 1 and can be deleted at once).
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getFiles, now, uuid } from "./db";
import { geocode } from "./gmaps";
import { magicLink } from "./auth";
import { esc, greetName, layout, sendEmail, sendEmails } from "./email";
import { origin } from "./site";
import type { Ctx } from "./access";
import { inspectionForPost, logIt } from "./insp";
import { notifyUser, type PushMsg } from "./webpush";
import { COUNTIES, daysTo, distText, inZoneOf, KINDS, km, POST_SPECS, PROPS, RATINGS, todayRo, YEARS, type CollabMode, type Kind, type Rating } from "./collab-shared";

/* ---------- mode and test users (app_settings "collab") ---------- */

export type CollabSettings = { mode: CollabMode; users: string[] };
let cache: { at: number; v: CollabSettings } | null = null;

export async function collabSettings(db: D1Database): Promise<CollabSettings> {
  if (cache && Date.now() - cache.at < 5000) return cache.v;
  let d: Partial<CollabSettings> = {};
  try {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'collab'").first<{ value: string }>();
    if (row) d = JSON.parse(row.value);
  } catch {}
  const v: CollabSettings = {
    mode: d.mode === "on" || d.mode === "test" ? d.mode : "off",
    users: Array.isArray(d.users) ? d.users.filter((x): x is string => typeof x === "string") : [],
  };
  cache = { at: Date.now(), v };
  return v;
}

export async function setCollabSettings(db: D1Database, actor: string, v: CollabSettings) {
  await db.prepare(`INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('collab', ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .bind(JSON.stringify(v), now(), actor).run();
  cache = { at: Date.now(), v };
  return v;
}

/** Whether a person may open Colaborări: super-admins always; in Test the chosen people; when Activ, everyone with access. */
export function collabAllowed(s: CollabSettings, c: { super: boolean; userId: string; hasAccess: boolean }) {
  if (c.super) return true;
  if (s.mode === "test") return s.users.includes(c.userId);
  return s.mode === "on" && c.hasAccess;
}

/* ---------- small helpers ---------- */

const arr = (v: unknown): string[] => { try { const a = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; } catch { return []; } };
const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const text = (v: unknown, max = 2000) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const initials = (name: string, email: string) => (name.trim() ? name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("") : email[0] ?? "?").toUpperCase();
const specList = (s: string | null) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

type PersonRow = { id: string; name: string; email: string; phone: string | null; anevar_no: string | null; county: string | null; specs: string | null; has_avatar: number };
const PERSON_COLS = "u.id, u.name, u.email, u.phone, u.anevar_no, u.county, u.specs, u.avatar IS NOT NULL AS has_avatar";
/** `jobs` = finished collaborations the person took part in (as author with a chosen colleague, or as the one chosen); `recs` = "aș lucra din nou". */
export type Person = { id: string; name: string; init: string; sub: string; avatar: boolean; phone?: string | null; email?: string; specs?: string; legit?: string | null; jobs?: number; recs?: number };
function person(u: PersonRow, contact = false): Person {
  const sub = [specList(u.specs).join(", "), u.anevar_no ? `leg. ${u.anevar_no}` : null, u.county].filter(Boolean).join(" · ");
  return { id: u.id, name: u.name || u.email, init: initials(u.name, u.email), sub, avatar: !!u.has_avatar, specs: specList(u.specs).join(", "), legit: u.anevar_no,
    ...(contact ? { phone: u.phone, email: u.email } : {}) };
}
const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");
/** D1 takes at most 100 bound values in one statement: a long IN list runs in parts of `n` values and the rows are put together. */
async function inParts<T>(ids: string[], n: number, run: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += n) parts.push(ids.slice(i, i + n));
  return (await Promise.all(parts.map(run))).flat();
}
async function people(db: D1Database, ids: string[]) {
  const u = [...new Set(ids)];
  if (!u.length) return new Map<string, PersonRow>();
  const rows = await inParts(u, 90, async (part) => (await db.prepare(`SELECT ${PERSON_COLS} FROM users u WHERE u.id IN (${marks(part.length)})`).bind(...part).all<PersonRow>()).results);
  return new Map(rows.map((r) => [r.id, r]));
}

/** Finished collaborations and recommendations per person ("4 lucrări finalizate", "prima lucrare"). */
async function jobsOf(db: D1Database, ids: string[]) {
  const u = [...new Set(ids)].slice(0, 400);
  const m = new Map<string, { jobs: number; recs: number }>(u.map((id) => [id, { jobs: 0, recs: 0 }]));
  if (!u.length) return m;
  // each part counts only its own people (the uid is always one of the part), so the parts never overlap
  const [done, recs] = await Promise.all([
    inParts(u, 45, async (part) => (await db.prepare(`SELECT uid, COUNT(*) AS n FROM (SELECT chosen_id AS uid FROM collab_posts WHERE status = 'finalizat' AND chosen_id IN (${marks(part.length)})
        UNION ALL SELECT user_id AS uid FROM collab_posts WHERE status = 'finalizat' AND chosen_id IS NOT NULL AND user_id IN (${marks(part.length)})) GROUP BY uid`)
      .bind(...part, ...part).all<{ uid: string; n: number }>()).results),
    inParts(u, 90, async (part) => (await db.prepare(`SELECT user_id AS uid, COUNT(*) AS n FROM collab_reviews WHERE rating = 'good' AND user_id IN (${marks(part.length)}) GROUP BY user_id`)
      .bind(...part).all<{ uid: string; n: number }>()).results),
  ]);
  for (const r of done) { const x = m.get(r.uid); if (x) x.jobs = r.n; }
  for (const r of recs) { const x = m.get(r.uid); if (x) x.recs = r.n; }
  return m;
}

/** Data written now is test data unless the module is Activ. */
const testFlag = async (db: D1Database) => ((await collabSettings(db)).mode === "on" ? 0 : 1);

/** Work after the answer (phone notifications, emails): kept alive by the worker, not awaited by the page. */
async function later(p: Promise<unknown>) {
  const q = p.catch(() => {});
  try { (await getCloudflareContext({ async: true })).ctx.waitUntil(q); } catch { await q; }
}

/**
 * A phone notification (the inspection app's Web Push) for Colaborări, unless the person turned them off (Zone de acoperire).
 * The link opens the app's Colaborări tab: `/?collab=feed&post=` (a post), `mine&post=` (my post), `chat&conv=` (a conversation).
 */
async function pushTo(db: D1Database, userIds: string[], msg: (uid: string) => PushMsg) {
  const ids = [...new Set(userIds)].slice(0, 500);
  if (!ids.length) return 0;
  const results = await inParts(ids, 90, async (part) => (await db.prepare(`SELECT DISTINCT s.user_id AS uid FROM insp_push s LEFT JOIN collab_profiles z ON z.user_id = s.user_id
    WHERE s.user_id IN (${marks(part.length)}) AND COALESCE(z.push_notif, 1) = 1`).bind(...part).all<{ uid: string }>()).results);
  let n = 0;
  for (const r of results) n += await notifyUser(db, r.uid, msg(r.uid)).catch(() => 0);
  return n;
}
const short = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

async function place(q: string) {
  try {
    const r = await geocode(q);
    return r && r[0] ? { lat: r[0].lat, lng: r[0].lng } : null;
  } catch {
    return null;
  }
}

export async function notify(db: D1Database, userId: string, type: string, body: string, go: Record<string, string>, test: number) {
  await db.prepare("INSERT INTO collab_notifs (user_id, type, text, go, test) VALUES (?, ?, ?, ?, ?)").bind(userId, type, body.slice(0, 300), JSON.stringify(go), test).run();
}

/* ---------- profile ---------- */

export type ProfileRow = {
  user_id: string; available: number; years: string | null; skills: string; experience: string; about: string | null; driving: number; travel: number;
  address: string | null; city: string | null; county: string | null; lat: number | null; lng: number | null; zone_mode: string; radius: number; extra: string; kinds: string;
  email_notif: number; push_notif: number; created_at: string;
};
export type Profile = Omit<ProfileRow, "skills" | "experience" | "extra" | "kinds"> & { skills: string[]; experience: { firm: string; role: string; period: string }[]; extra: string[]; kinds: Kind[] };

function parseProfile(r: ProfileRow): Profile {
  let exp: { firm: string; role: string; period: string }[] = [];
  try { exp = (JSON.parse(r.experience) as unknown[]).filter((e): e is { firm: string; role: string; period: string } => !!e && typeof e === "object"); } catch {}
  return { ...r, skills: arr(r.skills), experience: exp, extra: arr(r.extra), kinds: arr(r.kinds).filter((k): k is Kind => k in KINDS) };
}
export async function getProfile(db: D1Database, userId: string) {
  const r = await db.prepare("SELECT * FROM collab_profiles WHERE user_id = ?").bind(userId).first<ProfileRow>();
  return r ? parseProfile(r) : null;
}

/** Creates or updates the profile (activation and later changes). The base address is turned into coordinates. */
export async function saveProfile(db: D1Database, userId: string, b: Record<string, unknown>) {
  const cur = await getProfile(db, userId);
  const county = COUNTIES.includes(String(b.county)) ? String(b.county) : cur?.county ?? null;
  const city = b.city !== undefined ? clean(b.city, 80) || null : cur?.city ?? null;
  const address = b.address !== undefined ? clean(b.address, 160) || null : cur?.address ?? null;
  const exp = Array.isArray(b.experience)
    ? (b.experience as Record<string, unknown>[]).slice(0, 12).map((e) => ({ firm: clean(e?.firm, 100), role: clean(e?.role, 100), period: clean(e?.period, 40) })).filter((e) => e.firm || e.role)
    : cur?.experience ?? [];
  const skills = Array.isArray(b.skills) ? [...new Set((b.skills as unknown[]).map((s) => clean(s, 60)).filter(Boolean))].slice(0, 30) : cur?.skills ?? [];
  const extra = Array.isArray(b.extra) ? [...new Set((b.extra as unknown[]).map(String).filter((j) => COUNTIES.includes(j) && j !== county))] : (cur?.extra ?? []).filter((j) => j !== county);
  const kinds = Array.isArray(b.kinds) ? (b.kinds as unknown[]).map(String).filter((k) => k in KINDS) : cur?.kinds ?? ["inspectie", "raport"];
  const bool = (k: string, d: number) => (typeof b[k] === "boolean" ? (b[k] ? 1 : 0) : d);
  const radius = Number.isFinite(Number(b.radius)) ? Math.min(300, Math.max(5, Math.round(Number(b.radius)))) : cur?.radius ?? 50;
  const v = {
    available: bool("available", cur?.available ?? 1), email_notif: bool("email_notif", cur?.email_notif ?? 1), push_notif: bool("push_notif", cur?.push_notif ?? 1),
    years: YEARS.includes(String(b.years)) ? String(b.years) : cur?.years ?? null,
    skills: JSON.stringify(skills), experience: JSON.stringify(exp), about: b.about !== undefined ? text(b.about, 1200) || null : cur?.about ?? null,
    driving: bool("driving", cur?.driving ?? 0), travel: bool("travel", cur?.travel ?? 0),
    address, city, county, zone_mode: b.zone_mode === "judet" ? "judet" : b.zone_mode === "raza" ? "raza" : cur?.zone_mode ?? "raza", radius,
    extra: JSON.stringify(extra), kinds: JSON.stringify(kinds),
  };
  let lat = cur?.lat ?? null, lng = cur?.lng ?? null;
  if (!cur || cur.address !== address || cur.city !== city || cur.county !== county) {
    const p = city || address ? await place([address, city, county ? `județul ${county}` : null].filter(Boolean).join(", ")) : null;
    lat = p?.lat ?? null; lng = p?.lng ?? null;
  }
  const t = now();
  if (cur) {
    await db.prepare(`UPDATE collab_profiles SET available = ?, email_notif = ?, push_notif = ?, years = ?, skills = ?, experience = ?, about = ?, driving = ?, travel = ?, address = ?, city = ?, county = ?,
      lat = ?, lng = ?, zone_mode = ?, radius = ?, extra = ?, kinds = ?, updated_at = ? WHERE user_id = ?`)
      .bind(v.available, v.email_notif, v.push_notif, v.years, v.skills, v.experience, v.about, v.driving, v.travel, v.address, v.city, v.county, lat, lng, v.zone_mode, v.radius, v.extra, v.kinds, t, userId).run();
  } else {
    await db.prepare(`INSERT INTO collab_profiles (user_id, available, email_notif, push_notif, years, skills, experience, about, driving, travel, address, city, county, lat, lng, zone_mode, radius, extra, kinds, test, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(userId, v.available, v.email_notif, v.push_notif, v.years, v.skills, v.experience, v.about, v.driving, v.travel, v.address, v.city, v.county, lat, lng, v.zone_mode, v.radius, v.extra, v.kinds, await testFlag(db), t).run();
  }
  return { profile: await getProfile(db, userId), located: lat != null };
}

/** The base locality as coordinates (the first opening shows how many posts fall in the zone while the radius is chosen). */
export async function placeOf(city: string, county: string) {
  const c = clean(city, 80);
  return c && COUNTIES.includes(county) ? place(`${c}, județul ${county}`) : null;
}

/* ---------- zone ---------- */

type PostRow = {
  id: string; user_id: string; kind: Kind; title: string; note: string; city: string; county: string; lat: number | null; lng: number | null; prop: string | null; spec: string | null;
  due: string | null; budget: number | null; status: string; chosen_id: string | null; test: number; created_at: string;
  /** the inspection behind the post (published from the inspection form, or created when a colleague was chosen) */
  inspection_id: string | null;
  finished_at: string | null; expire_asked_at: string | null; auto_archived_at: string | null; updated_at: string | null;
};

export function inZone(p: Pick<PostRow, "kind" | "county" | "lat" | "lng">, z: Profile | null) {
  return inZoneOf(p, z);
}

/** For the menu: active posts in the person's zones, not their own, not asked about yet and not past their date. */
export async function relevantCount(db: D1Database, userId: string) {
  const z = await getProfile(db, userId);
  if (!z || !z.available) return 0;
  const { results } = await db.prepare(`SELECT kind, county, lat, lng, due FROM collab_posts p WHERE p.status = 'active' AND p.user_id <> ?1
      AND NOT EXISTS (SELECT 1 FROM collab_requests r WHERE r.post_id = p.id AND r.user_id = ?1) LIMIT 500`)
    .bind(userId).all<Pick<PostRow, "kind" | "county" | "lat" | "lng" | "due">>();
  return results.filter((p) => inZone(p, z) && (daysTo(p.due) ?? 0) >= 0).length;
}

/* ---------- the page's data ---------- */

export async function collabState(db: D1Database, me: { id: string }) {
  const profile = await getProfile(db, me.id);
  const [feed, mine, myReqs, convs, notifs, act, done, push, firsts] = await Promise.all([
    db.prepare("SELECT p.*, (SELECT COUNT(*) FROM collab_requests r WHERE r.post_id = p.id AND r.status <> 'retras') AS n FROM collab_posts p WHERE p.status = 'active' ORDER BY p.created_at DESC LIMIT 300")
      .all<PostRow & { n: number }>(),
    db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM collab_views v WHERE v.post_id = p.id) AS views FROM collab_posts p WHERE p.user_id = ? AND p.status <> 'deleted'
      ORDER BY p.status = 'finalizat', p.status = 'archived', p.created_at DESC LIMIT 100`).bind(me.id).all<PostRow & { views: number }>(),
    db.prepare(`SELECT r.id, r.post_id, r.status, r.created_at, r.msg, r.decided_at FROM collab_requests r WHERE r.user_id = ? AND r.status <> 'retras' ORDER BY r.created_at DESC LIMIT 100`)
      .bind(me.id).all<{ id: string; post_id: string; status: string; created_at: string; msg: string | null; decided_at: string | null }>(),
    db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM collab_messages m WHERE m.conv_id = c.id AND m.user_id IS NOT NULL AND m.user_id <> ?1
        AND m.created_at > COALESCE(CASE WHEN c.author_id = ?1 THEN c.author_read ELSE c.peer_read END, '')) AS unread,
        (SELECT body FROM collab_messages m WHERE m.conv_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_body,
        (SELECT user_id FROM collab_messages m WHERE m.conv_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_user
      FROM collab_convs c WHERE c.author_id = ?1 OR c.peer_id = ?1 ORDER BY c.last_at DESC LIMIT 100`)
      .bind(me.id).all<{ id: string; post_id: string; request_id: string; author_id: string; peer_id: string; last_at: string; created_at: string; unread: number; last_body: string | null; last_user: string | null }>(),
    db.prepare("SELECT id, type, text, go, read_at, created_at FROM collab_notifs WHERE user_id = ? ORDER BY id DESC LIMIT 40").bind(me.id)
      .all<{ id: number; type: string; text: string; go: string | null; read_at: string | null; created_at: string }>(),
    activatedCount(db),
    // the jobs I did for colleagues, finished (the "Finalizate" tab); only a recommendation is shown back, never a bad rating
    db.prepare(`SELECT p.*, CASE WHEN rv.rating = 'good' THEN 1 ELSE 0 END AS rec, CASE WHEN rv.rating IN ('good', 'ok') THEN rv.note END AS rnote
      FROM collab_posts p LEFT JOIN collab_reviews rv ON rv.post_id = p.id WHERE p.chosen_id = ? AND p.status = 'finalizat' ORDER BY p.finished_at DESC LIMIT 50`)
      .bind(me.id).all<PostRow & { rec: number; rnote: string | null }>(),
    db.prepare("SELECT COUNT(*) AS n FROM insp_push WHERE user_id = ?").bind(me.id).first<{ n: number }>(),
    // how soon the first colleague answers a post ("prima cerere vine, în medie, în N ore"), over the last half year
    db.prepare(`SELECT (julianday(MIN(r.created_at)) - julianday(p.created_at)) * 24 AS h FROM collab_posts p JOIN collab_requests r ON r.post_id = p.id
      WHERE p.created_at > ? GROUP BY p.id`).bind(new Date(Date.now() - 180 * 864e5).toISOString()).all<{ h: number }>().catch(() => ({ results: [] as { h: number }[] })),
  ]);

  // the requests on my posts, the posts I asked about, and the posts of the conversations
  const myIds = mine.results.map((p) => p.id);
  type ReqRow = { id: string; post_id: string; user_id: string; msg: string | null; status: string; created_at: string; decided_at: string | null; conv_id: string | null };
  const reqsOnMine = (await inParts(myIds, 90, async (part) => (await db.prepare(`SELECT r.*, (SELECT id FROM collab_convs c WHERE c.request_id = r.id) AS conv_id
      FROM collab_requests r WHERE r.status <> 'retras' AND r.post_id IN (${marks(part.length)})`).bind(...part).all<ReqRow>()).results))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const otherIds = [...new Set([...myReqs.results.map((r) => r.post_id), ...convs.results.map((c) => c.post_id)])].filter((id) => !myIds.includes(id));
  const others = await inParts(otherIds, 90, async (part) => (await db.prepare(`SELECT * FROM collab_posts WHERE id IN (${marks(part.length)})`).bind(...part).all<PostRow>()).results);
  const postById = new Map([...mine.results, ...others, ...feed.results, ...done.results].map((p) => [p.id, p]));
  const peerIds = [...new Set(convs.results.map((c) => (c.author_id === me.id ? c.peer_id : c.author_id)))];
  const userIds = [me.id, ...feed.results.map((p) => p.user_id), ...others.map((p) => p.user_id), ...done.results.map((p) => p.user_id), ...reqsOnMine.map((r) => r.user_id),
    ...mine.results.map((p) => p.chosen_id).filter((x): x is string => !!x), ...peerIds];
  const reqUsers = [...new Set(reqsOnMine.map((r) => r.user_id))];
  const inspIds = [...new Set(convs.results.map((c) => postById.get(c.post_id)).filter((p) => p && p.user_id === me.id && p.inspection_id).map((p) => p!.inspection_id!))];
  const [users, jobs, profs, reviews, together, links, insps] = await Promise.all([
    people(db, userIds),
    jobsOf(db, userIds),
    inParts(reqUsers, 90, async (part) => (await db.prepare(`SELECT * FROM collab_profiles WHERE user_id IN (${marks(part.length)})`).bind(...part).all<ProfileRow>()).results)
      .then((rows) => new Map(rows.map((x) => [x.user_id, parseProfile(x)]))),
    inParts(myIds, 90, async (part) => (await db.prepare(`SELECT post_id, rating, note FROM collab_reviews WHERE post_id IN (${marks(part.length)})`).bind(...part)
      .all<{ post_id: string; rating: Rating; note: string | null }>()).results).then((rows) => new Map(rows.map((x) => [x.post_id, x]))),
    // jobs finished together with each colleague of a conversation ("Asociază-te cu X" after one); ?1 = me, then the part twice
    inParts(peerIds, 45, async (part) => (await db.prepare(`SELECT CASE WHEN user_id = ?1 THEN chosen_id ELSE user_id END AS uid, COUNT(*) AS n FROM collab_posts
        WHERE status = 'finalizat' AND ((user_id = ?1 AND chosen_id IN (${marks(part.length)})) OR (chosen_id = ?1 AND user_id IN (${marks(part.length)}))) GROUP BY uid`)
      .bind(me.id, ...part, ...part).all<{ uid: string; n: number }>()).results).then((rows) => new Map(rows.map((x) => [x.uid, x.n]))),
    db.prepare("SELECT CASE WHEN a_id = ?1 THEN b_id ELSE a_id END AS uid, status FROM peer_links WHERE (a_id = ?1 OR b_id = ?1) AND status IN ('invited', 'active')").bind(me.id)
      .all<{ uid: string; status: string }>().then((r) => new Map(r.results.map((x) => [x.uid, x.status]))).catch(() => new Map<string, string>()),
    // "Trimite adresa": the address of the inspection behind my post
    inParts(inspIds, 90, async (part) => (await db.prepare(`SELECT id, address, lat, lng FROM inspections WHERE id IN (${marks(part.length)}) AND deleted_at IS NULL`).bind(...part)
      .all<{ id: string; address: string | null; lat: number | null; lng: number | null }>()).results).then((rows) => new Map(rows.map((x) => [x.id, x]))),
  ]);
  const myReqByPost = new Map(myReqs.results.map((r) => [r.post_id, r]));
  const convByReq = new Map(convs.results.map((c) => [c.request_id, c]));

  const card = (p: PostRow) => ({
    id: p.id, kind: p.kind, title: p.title, note: p.note, city: p.city, county: p.county, prop: p.prop, spec: p.spec, due: p.due, budget: p.budget,
    status: p.status, created_at: p.created_at, test: !!p.test, dist: profile ? km(profile, p) : null,
    // the place (locality, geocoded) for the distance from the phone's position in the phone app
    lat: p.lat, lng: p.lng,
  });
  const u = (id: string, contact = false): Person => {
    const r = users.get(id);
    return r ? { ...person(r, contact), ...(jobs.get(id) ?? { jobs: 0, recs: 0 }) } : { id, name: "Cont șters", init: "?", sub: "", avatar: false };
  };

  return {
    me: { ...u(me.id), specs: specList(users.get(me.id)?.specs ?? null), county: users.get(me.id)?.county ?? null, anevar: users.get(me.id)?.anevar_no ?? null },
    profile,
    /** the person has the phone app with notifications on (the push switch in "Zone de acoperire" depends on it) */
    pushReady: (push?.n ?? 0) > 0,
    /** the median time to the first request, in hours (only with enough posts to say it) */
    firstReplyHours: median(firsts.results.map((r) => r.h).filter((h) => h >= 0)),
    feed: feed.results.map((p) => ({ ...card(p), author: u(p.user_id), own: p.user_id === me.id, inZone: inZone(p, profile), requests: p.n,
      myRequest: myReqByPost.get(p.id)?.status ?? null })),
    mine: mine.results.map((p) => ({ ...card(p), chosen_id: p.chosen_id, chosen: p.chosen_id ? u(p.chosen_id, true) : null, inspection_id: p.inspection_id ?? null,
      views: p.views, finished_at: p.finished_at, expire_asked_at: p.expire_asked_at, auto_archived: !!p.auto_archived_at,
      review: reviews.get(p.id) ? { rating: reviews.get(p.id)!.rating, note: reviews.get(p.id)!.note } : null,
      requests: reqsOnMine.filter((r) => r.post_id === p.id).map((r) => {
        const pr = profs.get(r.user_id);
        return { id: r.id, msg: r.msg, status: r.status, created_at: r.created_at, decided_at: r.decided_at, conv_id: r.conv_id, user: u(r.user_id, !!r.conv_id),
          base: pr?.city ?? null, dist: pr ? km(pr, p) : null, years: pr?.years ?? null, skills: pr?.skills ?? [], about: pr?.about ?? null };
      }) })),
    myRequests: myReqs.results.flatMap((r) => {
      const p = postById.get(r.post_id);
      if (!p || p.status === "deleted") return [];
      const cv = convs.results.find((c) => c.request_id === r.id);
      // chosen: the inspection the author gave me through the post (on my phone)
      return [{ id: r.id, status: r.status, created_at: r.created_at, decided_at: r.decided_at, msg: r.msg, post: { ...card(p), author: u(p.user_id) }, conv_id: cv?.id ?? null,
        contacted_at: cv?.created_at ?? null, unread: cv?.unread ?? 0, chosen_other: !!p.chosen_id && p.chosen_id !== me.id,
        inspection_id: r.status === "ales" && p.chosen_id === me.id ? p.inspection_id ?? null : null }];
    }),
    /** jobs I did for colleagues, finished by their authors */
    doneForOthers: done.results.map((p) => ({ ...card(p), author: u(p.user_id), finished_at: p.finished_at, rec: !!p.rec, note: p.rnote })),
    convs: convs.results.flatMap((c) => {
      const p = postById.get(c.post_id);
      if (!p) return [];
      const role = c.author_id === me.id ? "author" : "requester";
      const peerId = role === "author" ? c.peer_id : c.author_id;
      const chosen = p.chosen_id === c.peer_id;
      const ins = role === "author" && p.inspection_id ? insps.get(p.inspection_id) : null;
      return [{ id: c.id, request_id: c.request_id, role, last_at: c.last_at, created_at: c.created_at, unread: c.unread, last: c.last_body ? { body: c.last_body, me: c.last_user === me.id } : null,
        peer: u(peerId, true),
        post: { id: p.id, kind: p.kind, title: p.title, city: p.city, county: p.county, due: p.due, budget: p.budget, prop: p.prop, spec: p.spec, status: p.status, inspection_id: role === "author" ? p.inspection_id ?? null : null },
        state: p.status === "deleted" ? "sters" : p.status === "finalizat" && chosen ? "finalizat" : chosen ? "ales" : p.chosen_id ? "altul" : p.status === "archived" ? "arhivat" : "",
        /** the author may choose this colleague (the conversation is open, nobody chosen yet) */
        canPick: role === "author" && !p.chosen_id && p.status === "active",
        /** "Trimite adresa": the address of the inspection behind my post */
        addr: ins?.address ? { text: ins.address, lat: ins.lat, lng: ins.lng } : null,
        together: together.get(peerId) ?? 0, peerLink: links.get(peerId) ?? null }];
    }),
    notifs: notifs.results.map((n) => { let go = {}; try { go = JSON.parse(n.go ?? "{}"); } catch {} return { id: n.id, type: n.type, text: n.text, go, read: !!n.read_at, created_at: n.created_at }; }),
    convByReq: Object.fromEntries([...convByReq.entries()].map(([k, v]) => [k, v.id])),
    activated: act,
  };
}

export type CollabState = Awaited<ReturnType<typeof collabState>>;

function median(a: number[]) {
  if (a.length < 5) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return Math.max(1, Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2));
}

/** "X colegi îl folosesc deja": the active accounts with a Colaborări profile, shown as at least 20. */
export async function activatedCount(db: D1Database) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM collab_profiles p JOIN users u ON u.id = p.user_id WHERE u.status = 'active'").first<{ n: number }>().catch(() => null);
  return Math.max(20, r?.n ?? 0);
}

/** Home page banner for those who have not activated Colaborări: active posts in their county (else everywhere) and the newest one. */
export async function collabLaunch(db: D1Database, me: { id: string; county: string | null }) {
  const w = me.county ? "AND county = ?2" : "";
  const p = me.county ? [me.id, me.county] : [me.id];
  const [n, latest] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n FROM collab_posts WHERE status = 'active' AND user_id <> ?1 ${w}`).bind(...p).first<{ n: number }>(),
    db.prepare(`SELECT kind, title, city, county, budget, created_at FROM collab_posts WHERE status = 'active' AND user_id <> ?1 ${w} ORDER BY created_at DESC LIMIT 1`).bind(...p)
      .first<{ kind: Kind; title: string; city: string; county: string; budget: number | null; created_at: string }>(),
  ]);
  return { count: n?.n ?? 0, county: me.county, latest: latest ?? null, activated: await activatedCount(db) };
}

/* ---------- actions ---------- */

type Me = { id: string; name: string; email: string };
const nameOf = (m: Me) => m.name || m.email;
const fail = (error: string) => ({ error });
const J = <T>(s: string | null | undefined, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };
/** "12 dec." */
const dmy = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" });
/** "marți, 17 dec. · 10:00" */
export const slotText = (date: string, time: string) =>
  `${new Date(`${date}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" })} · ${time}`;
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export async function createPost(db: D1Database, me: Me, b: Record<string, unknown>) {
  const kind = String(b.kind) as Kind;
  if (!(kind in KINDS)) return fail("Alege tipul anunțului: inspecție sau raport + inspecție.");
  const note = text(b.note, 2000), city = clean(b.city, 80), county = String(b.county ?? "");
  if (note.length < 10) return fail("Descrie lucrarea în câteva cuvinte (cel puțin 10 caractere).");
  if (!city || !COUNTIES.includes(county)) return fail("Alege localitatea și județul, ca anunțul să ajungă la colegii din zonă.");
  const prop = PROPS.includes(String(b.prop)) ? String(b.prop) : null;
  const spec = POST_SPECS.includes(String(b.spec)) ? String(b.spec) : "EPI";
  const due = typeof b.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
  const budget = b.budget === null || b.budget === "" || b.budget === undefined ? null : Number.isFinite(Number(b.budget)) && Number(b.budget) > 0 ? Math.round(Number(b.budget)) : null;
  const title = clean(b.title, 120) || `${prop ?? "Proprietate"}, ${city}`;
  // published from an inspection (Inspecții → "Un coleg din Colaborări"): the post stands for it; the chosen colleague receives it
  let inspId: string | null = null;
  if (typeof b.inspection_id === "string" && b.inspection_id) {
    const i = await db.prepare("SELECT id, status, lat, lng FROM inspections WHERE id = ? AND created_by = ? AND deleted_at IS NULL").bind(b.inspection_id, me.id)
      .first<{ id: string; status: string; lat: number | null; lng: number | null }>();
    if (!i) return fail("Inspecția nu există sau nu e pregătită de tine.");
    if (i.status === "gata" || i.status === "pred") return fail("Inspecția e deja finalizată.");
    if (await db.prepare("SELECT 1 FROM collab_posts WHERE inspection_id = ? AND status IN ('active', 'inlucru')").bind(i.id).first()) return fail("Inspecția are deja un anunț activ în Colaborări.");
    inspId = i.id;
  }
  const p = await place(`${city}, județul ${county}`);
  const id = uuid(), test = await testFlag(db);
  await db.prepare(`INSERT INTO collab_posts (id, user_id, kind, title, note, city, county, lat, lng, prop, spec, due, budget, test, inspection_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, me.id, kind, title, note, city, county, p?.lat ?? null, p?.lng ?? null, prop, spec, due, budget, test, inspId).run();
  // in-app notification for the colleagues whose zone covers the place
  const { results } = await db.prepare("SELECT * FROM collab_profiles WHERE available = 1 AND user_id <> ?").bind(me.id).all<ProfileRow>();
  const post = { kind, county, lat: p?.lat ?? null, lng: p?.lng ?? null };
  const who = results.map(parseProfile).filter((z) => inZone(post, z)).slice(0, 500);
  const label = kind === "inspectie" ? "caută ajutor la o inspecție" : "predă o lucrare (raport + inspecție)";
  const body = `${nameOf(me)} ${label}: ${title}, ${city}`.slice(0, 300), go = JSON.stringify({ view: "feed", hl: id });
  for (let i = 0; i < who.length; i += 50)
    await db.batch(who.slice(i, i + 50).map((z) => db.prepare("INSERT INTO collab_notifs (user_id, type, text, go, test) VALUES (?, 'Anunț nou în zona ta', ?, ?, ?)").bind(z.user_id, body, go, test)));
  const emailed = await emailNewPost(db, who.filter((z) => z.email_notif !== 0).map((z) => z.user_id), { id, kind, title, city, county, note, due, budget });
  // and on the phone (the inspection app's notifications), with the distance from each colleague's base
  const byId = new Map(who.map((z) => [z.user_id, z]));
  await later(pushTo(db, who.map((z) => z.user_id), (uid) => {
    const z = byId.get(uid), d = z ? distText(km(z, post)) : null;
    return { title: "Anunț nou în zona ta", body: [`${KINDS[kind]} · ${title}`, [city, d].filter(Boolean).join(" · "), budget ? `${budget.toLocaleString("ro-RO")} lei` : null].filter(Boolean).join(" · "),
      url: `/?collab=feed&post=${id}`, tag: `collab-post-${id}` };
  }));
  return { id, notified: who.length, emailed };
}

/** Email for a new post: "Un coleg are nevoie de ajutorul tău", with a sign-in link straight to the post (valid 3 days, once). */
async function emailNewPost(db: D1Database, ids: string[], p: { id: string; kind: Kind; title: string; city: string; county: string; note: string; due: string | null; budget: number | null }) {
  if (!ids.length) return 0;
  const us = await inParts([...new Set(ids)], 90, async (part) => (await db.prepare(`SELECT id, email, name FROM users WHERE status = 'active' AND id IN (${marks(part.length)})`)
    .bind(...part).all<{ id: string; email: string; name: string }>()).results);
  const what = p.kind === "inspectie" ? "o inspecție" : "o lucrare (raport + inspecție)";
  const due = p.due ? p.due.split("-").reverse().join(".") : null;
  const facts = [`${KINDS[p.kind]}`, `${p.city}, ${p.county}`, due ? `termen ${due}` : null, p.budget ? `buget ${p.budget.toLocaleString("ro-RO")} lei` : "onorariu de stabilit"].filter(Boolean).join(" · ");
  const brief = p.note.length > 280 ? `${p.note.slice(0, 277).trimEnd()}…` : p.note;
  const list = [];
  for (const u of us) {
    const link = await magicLink(db, u.email, `/colaborari?post=${p.id}`);
    const hi = u.name?.trim() ? `Bună ziua, ${greetName(u.name)}!` : "Bună ziua!";
    list.push({
      to: u.email,
      subject: `Un coleg are nevoie de ajutorul tău: ${p.title}`,
      text: `${hi}\nUn coleg evaluator caută ajutor pentru ${what} în zona ta.\n\n${p.title}\n${facts}\n${brief}\n\nIntră în UVALO să vezi anunțul: ${link}\n(Linkul te autentifică direct și este valabil 3 zile.)\n\nEmailurile pentru anunțuri noi le poți opri din Colaborări → Zone de acoperire.`,
      html: layout({
        eyebrow: "Colaborări", title: "Un coleg are nevoie de ajutorul tău",
        body: `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#4A4A4A">${esc(hi)} Un coleg evaluator caută ajutor pentru ${esc(what)} în zona ta.</p>
<div style="border:1px solid #E2D8C4;border-radius:12px;padding:14px 16px;background:#FBF8F2"><b style="font-size:15px">${esc(p.title)}</b>
<div style="margin-top:4px;font-size:12px;color:#9A5F00;font-weight:bold">${esc(facts)}</div>
<p style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#4A4A4A">${esc(brief)}</p></div>`,
        button: { label: "Intră în app să vezi anunțul", url: link },
        foot: "Butonul te autentifică direct în UVALO și este valabil 3 zile. Primești acest email pentru că anunțul este în zonele tale de acoperire; emailurile le poți opri din Colaborări → Zone de acoperire.",
      }),
    });
  }
  return sendEmails(list);
}

async function postOf(db: D1Database, id: unknown) {
  return typeof id === "string" ? db.prepare("SELECT * FROM collab_posts WHERE id = ?").bind(id).first<PostRow>() : null;
}

/**
 * "Vreau detalii". The profile is completed when it is used: the experience and a phrase about me are asked at the first request
 * (years, about), not at the first opening.
 */
export async function requestDetails(db: D1Database, me: Me, b: Record<string, unknown>) {
  const p = await postOf(db, b.post_id);
  if (!p || p.status !== "active") return fail("Anunțul nu mai este disponibil.");
  if (p.user_id === me.id) return fail("Este anunțul tău.");
  const msg = text(b.msg, 1000) || null;
  const old = await db.prepare("SELECT id, status FROM collab_requests WHERE post_id = ? AND user_id = ?").bind(p.id, me.id).first<{ id: string; status: string }>();
  if (old && old.status !== "retras") return fail(old.status === "respins" || old.status === "inchis" ? "Autorul a închis deja cererea ta la acest anunț." : "Ai cerut deja detalii la acest anunț.");
  const upd: Record<string, unknown> = {};
  if (YEARS.includes(String(b.years))) upd.years = String(b.years);
  if (typeof b.about === "string" && b.about.trim()) upd.about = b.about;
  if (Object.keys(upd).length && (await getProfile(db, me.id))) await saveProfile(db, me.id, upd);
  const test = await testFlag(db);
  if (old) await db.prepare("UPDATE collab_requests SET status = 'nou', msg = ?, created_at = ?, decided_at = NULL WHERE id = ?").bind(msg, now(), old.id).run();
  else await db.prepare("INSERT INTO collab_requests (id, post_id, user_id, msg, test) VALUES (?, ?, ?, ?, ?)").bind(uuid(), p.id, me.id, msg, test).run();
  await notify(db, p.user_id, "Cerere de detalii", `${nameOf(me)} vrea detalii despre anunțul tău „${p.title}”`, { view: "mine", hl: p.id }, test);
  await later(pushTo(db, [p.user_id], () => ({ title: "Cerere de detalii", body: `${nameOf(me)} vrea detalii despre „${p.title}”${msg ? `: ${short(msg, 90)}` : ""}`,
    url: `/?collab=mine&post=${p.id}`, tag: `collab-req-${p.id}` })));
  return { ok: true };
}

export async function withdrawRequest(db: D1Database, me: Me, b: Record<string, unknown>) {
  const r = await db.prepare("SELECT id, status FROM collab_requests WHERE id = ? AND user_id = ?").bind(String(b.id ?? ""), me.id).first<{ id: string; status: string }>();
  if (!r) return fail("Cererea nu mai există.");
  if (r.status === "ales") return fail("Ai fost ales pentru această lucrare; scrie-i autorului în chat dacă renunți.");
  await db.prepare("UPDATE collab_requests SET status = 'retras' WHERE id = ?").bind(r.id).run();
  return { ok: true };
}

/** "Nu de data asta": the author closes a request; the colleague gets a polite notification (no free text from the author). */
export async function refuseRequest(db: D1Database, me: Me, b: Record<string, unknown>) {
  const r = await db.prepare("SELECT id, post_id, user_id, status FROM collab_requests WHERE id = ?").bind(String(b.request_id ?? "")).first<{ id: string; post_id: string; user_id: string; status: string }>();
  const p = r ? await postOf(db, r.post_id) : null;
  if (!r || !p || p.user_id !== me.id) return fail("Cererea nu mai există.");
  if (r.status === "ales") return fail("Colegul a fost ales pentru lucrare.");
  if (r.status !== "nou" && r.status !== "contactat") return fail("Cererea este deja închisă.");
  const test = await testFlag(db);
  await db.prepare("UPDATE collab_requests SET status = 'respins', decided_at = ? WHERE id = ?").bind(now(), r.id).run();
  const cv = await db.prepare("SELECT id FROM collab_convs WHERE request_id = ?").bind(r.id).first<{ id: string }>();
  if (cv) await sysMessage(db, cv.id, `${nameOf(me)} a închis cererea: nu de data asta.`, test);
  await notify(db, r.user_id, "Cerere închisă", `${nameOf(me)} a închis cererea ta pentru „${p.title}”: nu de data asta. Mulțumim că ai răspuns.`, { view: "mine", tab: "req" }, test);
  return { ok: true };
}

async function sysMessage(db: D1Database, convId: string, body: string, test: number) {
  const t = now();
  await db.batch([
    db.prepare("INSERT INTO collab_messages (conv_id, user_id, body, test, created_at) VALUES (?, NULL, ?, ?, ?)").bind(convId, body, test, t),
    db.prepare("UPDATE collab_convs SET last_at = ? WHERE id = ?").bind(t, convId),
  ]);
}

/** The author opens (or reopens) the conversation with someone who asked for details; the contact details show from now on. */
export async function openConversation(db: D1Database, me: Me, b: Record<string, unknown>) {
  const r = await db.prepare("SELECT r.*, u.name, u.email FROM collab_requests r JOIN users u ON u.id = r.user_id WHERE r.id = ?").bind(String(b.request_id ?? ""))
    .first<{ id: string; post_id: string; user_id: string; msg: string | null; status: string; name: string; email: string }>();
  const p = r ? await postOf(db, r.post_id) : null;
  if (!r || !p || p.user_id !== me.id) return fail("Cererea nu mai există.");
  const old = await db.prepare("SELECT id FROM collab_convs WHERE request_id = ?").bind(r.id).first<{ id: string }>();
  if (old) return { id: old.id };
  if (r.status !== "nou" && r.status !== "contactat" && r.status !== "ales") return fail("Cererea este închisă.");
  const id = uuid(), test = await testFlag(db);
  await db.prepare("INSERT INTO collab_convs (id, post_id, request_id, author_id, peer_id, author_read, test) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, p.id, r.id, me.id, r.user_id, now(), test).run();
  await sysMessage(db, id, `${r.name || r.email} a cerut detalii${r.msg ? `: „${r.msg}”` : "."} ${nameOf(me)} a deschis conversația.`, test);
  if (r.status === "nou") await db.prepare("UPDATE collab_requests SET status = 'contactat' WHERE id = ?").bind(r.id).run();
  await notify(db, r.user_id, "Te-a contactat", `${nameOf(me)} a deschis conversația pentru „${p.title}”`, { view: "chat", conv: id }, test);
  await later(pushTo(db, [r.user_id], () => ({ title: "Te-a contactat", body: `${nameOf(me)} a deschis conversația pentru „${p.title}”`, url: `/?collab=chat&conv=${id}`, tag: `collab-conv-${id}` })));
  return { id };
}

/** The inspection behind a post is scheduled at the time agreed in the chat (only while it has not started). */
async function scheduleInsp(db: D1Database, userId: string, inspId: string, date: string, time: string) {
  const when = `${date}T${time}`;
  const r = await db.prepare("UPDATE inspections SET scheduled_at = ?, status = 'plan', updated_at = ? WHERE id = ? AND deleted_at IS NULL AND status IN ('prog', 'plan')")
    .bind(when, now(), inspId).run();
  if ((r.meta.changes ?? 0) > 0) await logIt(db, inspId, userId, `Programată pentru ${when.replace("T", " ")} (ora stabilită în Colaborări)`);
}

type FileMeta = { name: string; size: number; type: string; key: string; doc: string; insp_file: string | null; insp: string | null };
const DOC_LABEL: Record<string, string> = { cf: "Extras CF", releveu: "Plan / releveu", doc: "Document" };

/** A document sent in the chat becomes a document of the inspection behind the post (its own copy in R2). */
async function attachToInsp(db: D1Database, bucket: R2Bucket | null, inspId: string, f: FileMeta, userId: string, data?: ArrayBuffer) {
  if (!bucket) return null;
  const bytes = data ?? (await (await bucket.get(f.key))?.arrayBuffer());
  if (!bytes) return null;
  const id = uuid(), key = `insp/${inspId}/${id}.${f.key.split(".").pop()}`;
  await bucket.put(key, bytes, { httpMetadata: { contentType: f.type } });
  await db.prepare("INSERT INTO insp_files (id, inspection_id, kind, name, r2_key, meta) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, inspId, f.doc, f.name.slice(0, 120), key, JSON.stringify({ type: f.type, size: f.size, by: userId, from: "colaborari" })).run();
  await logIt(db, inspId, userId, `Document adăugat din Colaborări: ${f.name.slice(0, 80)}`);
  return id;
}

/** After "Alege": the time accepted in the chat schedules the inspection, the documents sent there are attached to it. */
async function toInspection(db: D1Database, userId: string, inspId: string, convId: string) {
  const { results } = await db.prepare("SELECT id, kind, meta FROM collab_messages WHERE conv_id = ? AND kind IN ('slot', 'file') ORDER BY id").bind(convId)
    .all<{ id: number; kind: string; meta: string | null }>();
  const slot = results.filter((m) => m.kind === "slot").map((m) => J<{ date?: string; time?: string; state?: string }>(m.meta, {})).filter((m) => m.state === "accepted" && m.date && m.time).pop();
  if (slot) await scheduleInsp(db, userId, inspId, slot.date!, slot.time!);
  const files = results.filter((m) => m.kind === "file").map((m) => ({ id: m.id, meta: J<FileMeta | null>(m.meta, null) })).filter((m) => m.meta && !m.meta.insp_file);
  if (!files.length) return;
  const bucket = await getFiles();
  for (const m of files) {
    const fid = await attachToInsp(db, bucket, inspId, m.meta!, userId).catch(() => null);
    if (fid) await db.prepare("UPDATE collab_messages SET meta = ? WHERE id = ?").bind(JSON.stringify({ ...m.meta, insp_file: fid, insp: inspId }), m.id).run();
  }
}

/**
 * The author chooses who does the work, after talking to them (the conversation must be open): the post goes "În lucru" and leaves
 * the feed, the other requests are closed with an automatic answer. With the author's context (`c`), the inspection behind the post
 * is given to the chosen colleague — or created now from the post — so it reaches their phone (Inspecții), scheduled at the time
 * agreed in the chat and with the documents sent there.
 */
export async function pickRequest(db: D1Database, me: Me, b: Record<string, unknown>, c?: Ctx) {
  const r = await db.prepare("SELECT * FROM collab_requests WHERE id = ?").bind(String(b.request_id ?? "")).first<{ id: string; post_id: string; user_id: string; status: string }>();
  const p = r ? await postOf(db, r.post_id) : null;
  if (!r || !p || p.user_id !== me.id) return fail("Cererea nu mai există.");
  if (p.chosen_id) return fail("Ai ales deja pe cineva pentru această lucrare.");
  if (p.status !== "active") return fail(p.status === "archived" ? "Anunțul este arhivat." : "Anunțul nu mai este activ.");
  if (r.status !== "nou" && r.status !== "contactat") return fail("Cererea este închisă.");
  const conv = await db.prepare("SELECT id FROM collab_convs WHERE request_id = ?").bind(r.id).first<{ id: string }>();
  if (!conv) return fail("Deschide întâi conversația cu colegul: „Alege” apare după ce ați vorbit.");
  const test = await testFlag(db), t = now();
  const { results: rest } = await db.prepare("SELECT user_id FROM collab_requests WHERE post_id = ? AND id <> ? AND status IN ('nou', 'contactat')").bind(p.id, r.id).all<{ user_id: string }>();
  await db.batch([
    db.prepare("UPDATE collab_posts SET status = 'inlucru', chosen_id = ?, updated_at = ? WHERE id = ?").bind(r.user_id, t, p.id),
    db.prepare("UPDATE collab_requests SET status = 'ales', decided_at = ? WHERE id = ?").bind(t, r.id),
    // the others get their answer automatically, without free text from the author
    db.prepare("UPDATE collab_requests SET status = 'inchis', decided_at = ? WHERE post_id = ? AND id <> ? AND status IN ('nou', 'contactat')").bind(t, p.id, r.id),
  ]);
  const chosen = await db.prepare("SELECT name, email FROM users WHERE id = ?").bind(r.user_id).first<{ name: string; email: string }>();
  // Inspecții: the inspection goes to the colleague (created from the post when the author did not publish it from an inspection)
  const inspId = c ? await inspectionForPost(db, c, p, r.user_id).catch(() => null) : null;
  if (inspId) await toInspection(db, me.id, inspId, conv.id).catch(() => {});
  const { results: convs } = await db.prepare("SELECT id, peer_id FROM collab_convs WHERE post_id = ?").bind(p.id).all<{ id: string; peer_id: string }>();
  for (const cv of convs) await sysMessage(db, cv.id, cv.peer_id === r.user_id
    ? `${chosen?.name || chosen?.email} a fost ales pentru această lucrare. Lucrarea e acum „În lucru”.${inspId ? " Inspecția i-a fost alocată în aplicația UVALO de pe telefon." : ""}`
    : "Lucrarea a fost atribuită altui coleg.", test);
  await notify(db, r.user_id, "Ai fost ales", `${nameOf(me)} te-a ales pentru lucrarea „${p.title}”${inspId ? "; inspecția îți apare în aplicația de pe telefon" : ""}`, { view: "chat", conv: conv.id }, test);
  await later(pushTo(db, [r.user_id], () => ({ title: "Ai fost ales", body: `${nameOf(me)} te-a ales pentru „${p.title}”${inspId ? " · inspecția e în aplicație" : ""}`,
    url: inspId ? `/?open=${inspId}` : `/?collab=chat&conv=${conv.id}`, tag: `collab-pick-${p.id}` })));
  for (const x of rest) await notify(db, x.user_id, "Cerere închisă", `${nameOf(me)} a ales pe altcineva pentru „${p.title}”. Mulțumim că ai răspuns.`, { view: "mine", tab: "req" }, test);
  return { ok: true, inspection_id: inspId };
}

export async function setPostStatus(db: D1Database, me: Me, b: Record<string, unknown>) {
  const p = await postOf(db, b.post_id);
  if (!p || p.user_id !== me.id || p.status === "deleted") return fail("Anunțul nu mai există.");
  if (p.status === "finalizat") return fail("Lucrarea este finalizată.");
  const status = b.archive ? "archived" : p.chosen_id ? "inlucru" : "active";
  // restored after it archived itself: asked again in 7 days, unless the date is moved ("Prelungește")
  await db.prepare(`UPDATE collab_posts SET status = ?, updated_at = ?, expire_asked_at = CASE WHEN ? AND auto_archived_at IS NOT NULL THEN ? ELSE expire_asked_at END,
      auto_archived_at = CASE WHEN ? THEN NULL ELSE auto_archived_at END WHERE id = ?`).bind(status, now(), b.archive ? 0 : 1, now(), b.archive ? 0 : 1, p.id).run();
  return { ok: true, status };
}

/** The author changes the post (text, place, type, date, fee). Those who asked for details get an in-app notification. */
export async function editPost(db: D1Database, me: Me, b: Record<string, unknown>) {
  const p = await postOf(db, b.post_id);
  if (!p || p.user_id !== me.id || p.status === "deleted" || p.status === "finalizat") return fail("Anunțul nu mai există.");
  const kind = String(b.kind) as Kind;
  if (!(kind in KINDS)) return fail("Alege tipul anunțului: inspecție sau raport + inspecție.");
  const note = text(b.note, 2000), city = clean(b.city, 80), county = String(b.county ?? "");
  if (note.length < 10) return fail("Descrie lucrarea în câteva cuvinte (cel puțin 10 caractere).");
  if (!city || !COUNTIES.includes(county)) return fail("Alege localitatea și județul.");
  const prop = PROPS.includes(String(b.prop)) ? String(b.prop) : null;
  const spec = POST_SPECS.includes(String(b.spec)) ? String(b.spec) : p.spec ?? "EPI";
  const due = typeof b.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
  const budget = b.budget === null || b.budget === "" || b.budget === undefined ? null : Number.isFinite(Number(b.budget)) && Number(b.budget) > 0 ? Math.round(Number(b.budget)) : null;
  const title = clean(b.title, 120) || `${prop ?? "Proprietate"}, ${city}`;
  let lat = p.lat, lng = p.lng;
  if (city !== p.city || county !== p.county) { const g = await place(`${city}, județul ${county}`); lat = g?.lat ?? null; lng = g?.lng ?? null; }
  // a new date starts the expiry again
  await db.prepare(`UPDATE collab_posts SET kind = ?, title = ?, note = ?, city = ?, county = ?, lat = ?, lng = ?, prop = ?, spec = ?, due = ?, budget = ?, updated_at = ?,
      expire_asked_at = CASE WHEN ? THEN NULL ELSE expire_asked_at END WHERE id = ?`)
    .bind(kind, title, note, city, county, lat, lng, prop, spec, due, budget, now(), due !== p.due ? 1 : 0, p.id).run();
  const { results } = await db.prepare("SELECT user_id FROM collab_requests WHERE post_id = ? AND status IN ('nou', 'contactat', 'ales')").bind(p.id).all<{ user_id: string }>();
  const test = await testFlag(db);
  for (const r of results) await notify(db, r.user_id, "Anunț modificat", `${nameOf(me)} a modificat anunțul „${title}”, la care ai cerut detalii.`, { view: "feed", hl: p.id }, test);
  return { ok: true, notified: results.length };
}

/**
 * The author deletes the post: it leaves the feed and "Postările mele" (kept as status 'deleted', with its conversations,
 * which show "Anunț șters"). Those who asked for details get an in-app notification.
 */
export async function deletePost(db: D1Database, me: Me, b: Record<string, unknown>) {
  const p = await postOf(db, b.post_id);
  if (!p || p.user_id !== me.id || p.status === "deleted") return fail("Anunțul nu mai există.");
  await db.prepare("UPDATE collab_posts SET status = 'deleted', updated_at = ? WHERE id = ?").bind(now(), p.id).run();
  const { results } = await db.prepare("SELECT r.user_id, (SELECT id FROM collab_convs c WHERE c.request_id = r.id) AS conv_id FROM collab_requests r WHERE r.post_id = ? AND r.status <> 'retras'")
    .bind(p.id).all<{ user_id: string; conv_id: string | null }>();
  const test = await testFlag(db);
  for (const r of results) {
    await notify(db, r.user_id, "Anunț șters", `${nameOf(me)} a șters anunțul „${p.title}”, la care ai cerut detalii.`, r.conv_id ? { view: "chat", conv: r.conv_id } : { view: "feed" }, test);
    if (r.conv_id) await sysMessage(db, r.conv_id, "Autorul a șters anunțul.", test);
  }
  return { ok: true, notified: results.length };
}

/** "Au fost probleme": only the UVALO team hears it (email to the super-admins); nothing public. */
async function reportProblem(db: D1Database, me: Me, p: PostRow, note: string | null) {
  const [chosen, admins] = await Promise.all([
    db.prepare("SELECT name, email FROM users WHERE id = ?").bind(p.chosen_id).first<{ name: string; email: string }>(),
    db.prepare("SELECT email FROM users WHERE is_superadmin = 1 AND status = 'active'").all<{ email: string }>(),
  ]);
  const url = `${await origin()}/admin/instrumente/colaborari#probleme`;
  const who = `${nameOf(me)} (${me.email}) → ${chosen?.name || "?"} (${chosen?.email ?? "?"})`;
  for (const a of admins.results) await sendEmail({
    to: a.email, subject: `Colaborări: au fost probleme · ${p.title}`,
    text: `${who}\nLucrarea: ${p.title}, ${p.city}, ${p.county}\n${note ? `Nota: ${note}\n` : ""}${url}`,
    html: layout({ eyebrow: "Colaborări · doar pentru echipă", title: "Au fost probleme la o lucrare",
      body: `<p style="margin:0 0 10px;font-size:15px;line-height:1.65;color:#4A4A4A"><b>${esc(nameOf(me))}</b> a marcat lucrarea „${esc(p.title)}” (${esc(p.city)}, ${esc(p.county)}) ca finalizată și a spus că au fost probleme cu <b>${esc(chosen?.name || "colegul ales")}</b>.</p>${note ? `<p style="margin:0 0 10px;font-size:15px;line-height:1.65;color:#4A4A4A">„${esc(note)}”</p>` : ""}<p style="margin:0;font-size:13px;color:#6B6B6B">${esc(who)}</p>`,
      button: { label: "Vezi în administrare", url }, foot: "Nota nu apare nicăieri public; colegul nu o vede." }),
  }).catch(() => false);
}

async function saveReview(db: D1Database, me: Me, p: PostRow, b: Record<string, unknown>, test: number) {
  const rating = String(b.rating ?? "") as Rating;
  if (!p.chosen_id || !(rating in RATINGS)) return false;
  const note = text(b.note, 300) || null;
  await db.prepare(`INSERT INTO collab_reviews (post_id, by_id, user_id, rating, note, test) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(post_id) DO UPDATE SET rating = excluded.rating, note = excluded.note`).bind(p.id, me.id, p.chosen_id, rating, note, test).run();
  if (rating === "good") await notify(db, p.chosen_id, "Recomandare", `${nameOf(me)} ar lucra din nou cu tine, după „${p.title}”.${note ? ` „${short(note, 120)}”` : ""}`, { view: "mine", tab: "done" }, test);
  if (rating === "bad") await later(reportProblem(db, me, p, note));
  return true;
}

/**
 * "Marchează finalizată" (also from the expiry question): the end of the job, with "Cum a mers?" (rating + an optional phrase).
 * The colleague is told; a bad rating goes only to the UVALO team. A post finished without a chosen colleague just closes.
 */
export async function finishPost(db: D1Database, me: Me, b: Record<string, unknown>) {
  const p = await postOf(db, b.post_id);
  if (!p || p.user_id !== me.id || p.status === "deleted") return fail("Anunțul nu mai există.");
  if (p.status === "finalizat") return fail("Lucrarea este deja finalizată.");
  const t = now(), test = await testFlag(db);
  const { results: open } = await db.prepare("SELECT user_id FROM collab_requests WHERE post_id = ? AND status IN ('nou', 'contactat')").bind(p.id).all<{ user_id: string }>();
  await db.batch([
    db.prepare("UPDATE collab_posts SET status = 'finalizat', finished_at = ?, updated_at = ? WHERE id = ?").bind(t, t, p.id),
    db.prepare("UPDATE collab_requests SET status = 'inchis', decided_at = ? WHERE post_id = ? AND status IN ('nou', 'contactat')").bind(t, p.id),
  ]);
  for (const x of open) await notify(db, x.user_id, "Cerere închisă", `Lucrarea „${p.title}” s-a rezolvat. Mulțumim că ai răspuns.`, { view: "mine", tab: "req" }, test);
  if (p.chosen_id) {
    const cv = await db.prepare("SELECT id FROM collab_convs WHERE post_id = ? AND peer_id = ?").bind(p.id, p.chosen_id).first<{ id: string }>();
    if (cv) await sysMessage(db, cv.id, `${nameOf(me)} a marcat lucrarea ca finalizată.`, test);
    await notify(db, p.chosen_id, "Lucrare finalizată", `${nameOf(me)} a marcat lucrarea „${p.title}” ca finalizată. Mulțumim!`, { view: "mine", tab: "done" }, test);
  }
  const review = await saveReview(db, me, { ...p, status: "finalizat" }, b, test);
  return { ok: true, review };
}

/** "Cum a mers?" later, for a job finished without an answer. */
export async function reviewPost(db: D1Database, me: Me, b: Record<string, unknown>) {
  const p = await postOf(db, b.post_id);
  if (!p || p.user_id !== me.id || p.status !== "finalizat" || !p.chosen_id) return fail("Lucrarea nu este finalizată.");
  if (await db.prepare("SELECT 1 FROM collab_reviews WHERE post_id = ?").bind(p.id).first()) return fail("Ai spus deja cum a mers.");
  if (!(String(b.rating ?? "") in RATINGS)) return fail("Alege cum a mers.");
  await saveReview(db, me, p, b, await testFlag(db));
  return { ok: true };
}

/** "Prelungește": a new due date; the post is back where it was if it had archived itself. */
export async function extendPost(db: D1Database, me: Me, b: Record<string, unknown>) {
  const p = await postOf(db, b.post_id);
  if (!p || p.user_id !== me.id || p.status === "deleted" || p.status === "finalizat") return fail("Anunțul nu mai există.");
  const due = typeof b.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
  if (!due || (daysTo(due) ?? -1) < 0) return fail("Alege un termen nou, de azi încolo.");
  const status = p.status === "archived" && p.auto_archived_at ? (p.chosen_id ? "inlucru" : "active") : p.status;
  await db.prepare("UPDATE collab_posts SET due = ?, status = ?, expire_asked_at = NULL, auto_archived_at = NULL, updated_at = ? WHERE id = ?").bind(due, status, now(), p.id).run();
  return { ok: true, status };
}

/** "Văzut de N colegi": the posts that were on someone's screen (sent by the page, a few at a time). */
export async function markSeen(db: D1Database, me: Me, b: Record<string, unknown>) {
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.filter((x): x is string => typeof x === "string" && /^[\w-]{8,64}$/.test(x)))].slice(0, 60) : [];
  if (!ids.length) return { ok: true };
  const test = await testFlag(db);
  await db.batch(ids.map((id) => db.prepare("INSERT OR IGNORE INTO collab_views (post_id, user_id, test) SELECT id, ?, ? FROM collab_posts WHERE id = ? AND user_id <> ?").bind(me.id, test, id, me.id)));
  return { ok: true };
}

/**
 * Called by the schedule (/api/m/cron, every 15 minutes): 7 days after the due date (30 days after publishing, without one) the
 * author is asked whether the job was done ("Marchează finalizată · Prelungește · Arhivează"); 7 days later, without an answer,
 * the post archives itself.
 */
export async function collabExpiry(db: D1Database) {
  const today = todayRo(), t = now();
  const { results: ask } = await db.prepare(`SELECT * FROM collab_posts WHERE status IN ('active', 'inlucru') AND expire_asked_at IS NULL
      AND ((due IS NOT NULL AND due < ?1) OR (due IS NULL AND substr(created_at, 1, 10) < ?2)) LIMIT 100`).bind(shiftDay(today, -7), shiftDay(today, -30)).all<PostRow>();
  for (const p of ask) {
    const r = await db.prepare("UPDATE collab_posts SET expire_asked_at = ? WHERE id = ? AND expire_asked_at IS NULL").bind(t, p.id).run();
    if (!(r.meta.changes ?? 0)) continue;
    await notify(db, p.user_id, "Lucrarea s-a rezolvat?", `„${p.title}”: ${p.due ? `termenul a trecut pe ${dmy(p.due)}` : "anunțul e publicat de o lună"}. Marchează lucrarea finalizată, prelungește termenul sau arhivează anunțul; altfel se arhivează singur peste 7 zile.`,
      { view: "mine", hl: p.id }, p.test);
    await pushTo(db, [p.user_id], () => ({ title: "Lucrarea s-a rezolvat?", body: `${p.title} · marchează finalizată, prelungește sau arhivează`, url: `/?collab=mine&post=${p.id}`, tag: `collab-exp-${p.id}` }));
  }
  const { results: arch } = await db.prepare("SELECT id, user_id, title, test FROM collab_posts WHERE status IN ('active', 'inlucru') AND expire_asked_at IS NOT NULL AND expire_asked_at < ? LIMIT 100")
    .bind(new Date(Date.now() - 7 * 864e5).toISOString()).all<{ id: string; user_id: string; title: string; test: number }>();
  for (const p of arch) {
    await db.prepare("UPDATE collab_posts SET status = 'archived', auto_archived_at = ?, updated_at = ? WHERE id = ?").bind(t, t, p.id).run();
    await notify(db, p.user_id, "Anunț arhivat", `Anunțul „${p.title}” s-a arhivat singur, la 7 zile după întrebare. Îl poți restaura din Anunțurile mele.`, { view: "mine", hl: p.id }, p.test);
  }
  return { asked: ask.length, archived: arch.length };
}

/* ---------- conversations ---------- */

type ConvRow = { id: string; post_id: string; author_id: string; peer_id: string; author_read: string | null; peer_read: string | null; test: number };
async function myConv(db: D1Database, me: { id: string }, id: unknown) {
  const c = typeof id === "string" ? await db.prepare("SELECT * FROM collab_convs WHERE id = ?").bind(id).first<ConvRow>() : null;
  return c && (c.author_id === me.id || c.peer_id === me.id) ? c : null;
}

/** The messages (special kinds: a proposed time, a file, the address) and when the other side last read the conversation ("Văzut"). */
export async function messages(db: D1Database, me: Me, convId: string) {
  const c = await myConv(db, me, convId);
  if (!c) return null;
  const { results } = await db.prepare("SELECT id, user_id, body, kind, meta, created_at FROM collab_messages WHERE conv_id = ? ORDER BY id LIMIT 500").bind(c.id)
    .all<{ id: number; user_id: string | null; body: string; kind: string | null; meta: string | null; created_at: string }>();
  await db.prepare(`UPDATE collab_convs SET ${c.author_id === me.id ? "author_read" : "peer_read"} = ? WHERE id = ?`).bind(now(), c.id).run();
  return {
    messages: results.map((m) => {
      const meta = J<Record<string, unknown> | null>(m.meta, null);
      // the R2 key stays on the server; the file is served by /api/colaborari/file/<message>
      if (meta && m.kind === "file") delete meta.key;
      return { id: m.id, body: m.body, sys: m.user_id === null, me: m.user_id === me.id, at: m.created_at, kind: m.kind, meta };
    }),
    seen: (c.author_id === me.id ? c.peer_read : c.author_read) ?? null,
  };
}

async function insertMessage(db: D1Database, c: ConvRow, me: Me, body: string, kind: string | null = null, meta: unknown = null) {
  const t = now(), test = await testFlag(db);
  await db.batch([
    db.prepare("INSERT INTO collab_messages (conv_id, user_id, body, kind, meta, test, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(c.id, me.id, body, kind, meta ? JSON.stringify(meta) : null, test, t),
    db.prepare(`UPDATE collab_convs SET last_at = ?, ${c.author_id === me.id ? "author_read" : "peer_read"} = ? WHERE id = ?`).bind(t, t, c.id),
  ]);
  const other = c.author_id === me.id ? c.peer_id : c.author_id;
  await later(pushTo(db, [other], () => ({ title: nameOf(me), body: short(body, 140), url: `/?collab=chat&conv=${c.id}`, tag: `collab-conv-${c.id}` })));
}

export async function sendMessage(db: D1Database, me: Me, b: Record<string, unknown>) {
  const c = await myConv(db, me, b.conv_id);
  if (!c) return fail("Conversația nu mai există.");
  const body = text(b.body, 2000);
  if (!body) return fail("Scrie un mesaj.");
  await insertMessage(db, c, me, body);
  return { ok: true };
}

/** "Propune o oră": a card in the chat with Acceptă / Propune altă oră; a new proposal replaces the one still open. */
export async function proposeSlot(db: D1Database, me: Me, b: Record<string, unknown>) {
  const c = await myConv(db, me, b.conv_id);
  if (!c) return fail("Conversația nu mai există.");
  const date = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : "";
  const time = typeof b.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time) ? b.time : "";
  if (!date || !time || (daysTo(date) ?? -1) < 0) return fail("Alege ziua (de azi încolo) și ora.");
  const note = clean(b.note, 140);
  const { results: open } = await db.prepare("SELECT id, meta FROM collab_messages WHERE conv_id = ? AND kind = 'slot'").bind(c.id).all<{ id: number; meta: string | null }>();
  for (const m of open) {
    const x = J<Record<string, unknown>>(m.meta, {});
    if (x.state === "open") await db.prepare("UPDATE collab_messages SET meta = ? WHERE id = ?").bind(JSON.stringify({ ...x, state: "replaced" }), m.id).run();
  }
  await insertMessage(db, c, me, `Propunere de oră: ${slotText(date, time)}${note ? ` · ${note}` : ""}`, "slot", { date, time, note, state: "open" });
  return { ok: true };
}

/** The other side accepts the proposed time; when the colleague is already chosen, the inspection behind the post is scheduled then. */
export async function acceptSlot(db: D1Database, me: Me, b: Record<string, unknown>) {
  const c = await myConv(db, me, b.conv_id);
  const m = c ? await db.prepare("SELECT id, user_id, meta FROM collab_messages WHERE id = ? AND conv_id = ? AND kind = 'slot'").bind(Number(b.msg_id), c.id)
    .first<{ id: number; user_id: string | null; meta: string | null }>() : null;
  if (!c || !m) return fail("Propunerea nu mai există.");
  const x = J<{ date: string; time: string; note?: string; state?: string }>(m.meta, { date: "", time: "" });
  if (m.user_id === me.id) return fail("Ora ai propus-o tu: așteaptă răspunsul colegului.");
  if (x.state !== "open") return fail(x.state === "accepted" ? "Ora a fost deja acceptată." : "Propunerea a fost înlocuită de una nouă.");
  await db.prepare("UPDATE collab_messages SET meta = ? WHERE id = ?").bind(JSON.stringify({ ...x, state: "accepted", by: me.id, at: now() }), m.id).run();
  await sysMessage(db, c.id, `${nameOf(me)} a acceptat ora: ${slotText(x.date, x.time)}.`, await testFlag(db));
  const p = await postOf(db, c.post_id);
  if (p?.inspection_id && p.chosen_id === c.peer_id) await scheduleInsp(db, me.id, p.inspection_id, x.date, x.time);
  const other = c.author_id === me.id ? c.peer_id : c.author_id;
  await later(pushTo(db, [other], () => ({ title: `${nameOf(me)} a acceptat ora`, body: slotText(x.date, x.time), url: `/?collab=chat&conv=${c.id}`, tag: `collab-conv-${c.id}` })));
  return { ok: true };
}

/** "Trimite adresa": a card with a link to the map (the address of the inspection behind the post, or written by hand). */
export async function sendAddress(db: D1Database, me: Me, b: Record<string, unknown>) {
  const c = await myConv(db, me, b.conv_id);
  if (!c) return fail("Conversația nu mai există.");
  const t = clean(b.text, 200);
  if (t.length < 4) return fail("Scrie adresa.");
  const lat = Number(b.lat), lng = Number(b.lng);
  const ok = Number.isFinite(lat) && Number.isFinite(lng) && lat > 43 && lat < 49 && lng > 20 && lng < 30;
  await insertMessage(db, c, me, `Adresa: ${t}`, "addr", { text: t, lat: ok ? lat : null, lng: ok ? lng : null });
  return { ok: true };
}

const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/**
 * "Trimite CF / plan": a file in the chat (R2, `collab/<conversation>/<id>.<ext>`). When the post stands for an inspection, what the
 * author (or the chosen colleague) sends is attached to it too ("se atașează la inspecție").
 */
export async function sendFile(db: D1Database, bucket: R2Bucket, me: Me, b: { conv_id: unknown; doc: unknown }, f: File) {
  const c = await myConv(db, me, b.conv_id);
  if (!c) return fail("Conversația nu mai există.");
  const ext = FILE_TYPES[f.type];
  if (!ext) return fail("Trimite un PDF sau o imagine (JPG, PNG, WEBP).");
  if (f.size > 15 * 1024 * 1024) return fail("Fișierul are peste 15 MB.");
  const doc = ["cf", "releveu", "doc"].includes(String(b.doc)) ? String(b.doc) : "doc";
  const name = clean(f.name, 120) || `document.${ext}`;
  const key = `collab/${c.id}/${uuid()}.${ext}`;
  const data = await f.arrayBuffer();
  await bucket.put(key, data, { httpMetadata: { contentType: f.type } });
  const meta: FileMeta = { name, size: f.size, type: f.type, key, doc, insp_file: null, insp: null };
  const p = await postOf(db, c.post_id);
  if (p?.inspection_id && (me.id === p.user_id || me.id === p.chosen_id)
    && (await db.prepare("SELECT 1 FROM inspections WHERE id = ? AND deleted_at IS NULL AND status NOT IN ('gata', 'pred')").bind(p.inspection_id).first())) {
    meta.insp_file = await attachToInsp(db, bucket, p.inspection_id, meta, me.id, data).catch(() => null);
    meta.insp = meta.insp_file ? p.inspection_id : null;
  }
  await insertMessage(db, c, me, `${DOC_LABEL[doc]}: ${name}`, "file", meta);
  return { ok: true, attached: !!meta.insp_file };
}

/** A file of a conversation: only the two people of the conversation (and the UVALO administrators). */
export async function fileOfMessage(db: D1Database, me: { id: string }, superAdmin: boolean, msgId: number) {
  const m = await db.prepare("SELECT m.meta, c.author_id, c.peer_id FROM collab_messages m JOIN collab_convs c ON c.id = m.conv_id WHERE m.id = ? AND m.kind = 'file'").bind(msgId)
    .first<{ meta: string | null; author_id: string; peer_id: string }>();
  if (!m || (!superAdmin && m.author_id !== me.id && m.peer_id !== me.id)) return null;
  return J<FileMeta | null>(m.meta, null);
}

/**
 * "Vezi profilul": what a colleague shows to the people they work with — specializations (Tablou ANEVAR), experience, the phrase about
 * them, the finished jobs and the recommendations (with the positive phrases), the jobs done together. Only between people who have a
 * conversation, or for the author of a post the colleague asked about.
 */
export async function colleagueProfile(db: D1Database, me: { id: string }, uid: string, superAdmin = false) {
  if (!/^[\w-]{3,64}$/.test(uid)) return null;
  if (uid !== me.id && !superAdmin) {
    // also the author of a post in the feed ("Profil" on an open post): the professional profile, without contact details
    const rel = await db.prepare(`SELECT 1 AS x FROM collab_convs WHERE (author_id = ?1 AND peer_id = ?2) OR (author_id = ?2 AND peer_id = ?1)
      UNION ALL SELECT 1 FROM collab_requests r JOIN collab_posts p ON p.id = r.post_id WHERE r.user_id = ?2 AND p.user_id = ?1
      UNION ALL SELECT 1 FROM collab_posts WHERE user_id = ?2 AND status = 'active' LIMIT 1`).bind(me.id, uid).first();
    if (!rel) return null;
  }
  const [users, z, jobs, done, notes, together, link] = await Promise.all([
    people(db, [uid]),
    getProfile(db, uid),
    jobsOf(db, [uid]),
    db.prepare("SELECT COUNT(*) AS n FROM collab_posts WHERE status = 'finalizat' AND chosen_id = ?").bind(uid).first<{ n: number }>(),
    db.prepare(`SELECT rv.note, rv.created_at, u.name FROM collab_reviews rv JOIN users u ON u.id = rv.by_id
      WHERE rv.user_id = ? AND rv.rating IN ('good', 'ok') AND COALESCE(rv.note, '') <> '' ORDER BY rv.created_at DESC LIMIT 5`).bind(uid)
      .all<{ note: string; created_at: string; name: string | null }>(),
    db.prepare(`SELECT id, title, kind, city, finished_at, CASE WHEN user_id = ?1 THEN 'eu' ELSE 'el' END AS who FROM collab_posts WHERE status = 'finalizat'
      AND ((user_id = ?1 AND chosen_id = ?2) OR (user_id = ?2 AND chosen_id = ?1)) ORDER BY finished_at DESC LIMIT 10`).bind(me.id, uid)
      .all<{ id: string; title: string; kind: Kind; city: string; finished_at: string; who: "eu" | "el" }>(),
    db.prepare("SELECT status FROM peer_links WHERE a_id = ? AND b_id = ? AND status IN ('invited', 'active')").bind(...(me.id < uid ? [me.id, uid] : [uid, me.id]))
      .first<{ status: string }>().catch(() => null),
  ]);
  const r = users.get(uid);
  if (!r) return null;
  return {
    ...person(r), ...(jobs.get(uid) ?? { jobs: 0, recs: 0 }), done: done?.n ?? 0, county: r.county,
    years: z?.years ?? null, about: z?.about ?? null, skills: z?.skills ?? [], experience: z?.experience ?? [], driving: !!z?.driving, travel: !!z?.travel,
    base: z?.city ?? null, since: z?.created_at ?? null,
    // the author of a phrase is named, never shown by email
    notes: notes.results.map((n) => ({ text: n.note, by: n.name || "Un coleg", at: n.created_at })),
    together: together.results, peerLink: link?.status ?? null,
  };
}

export async function readNotifs(db: D1Database, me: Me, b: Record<string, unknown>) {
  if (typeof b.id === "number") await db.prepare("UPDATE collab_notifs SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL").bind(now(), b.id, me.id).run();
  else await db.prepare("UPDATE collab_notifs SET read_at = ? WHERE user_id = ? AND read_at IS NULL").bind(now(), me.id).run();
  return { ok: true };
}

/* ---------- administration ---------- */

const TABLES = ["collab_messages", "collab_convs", "collab_requests", "collab_notifs", "collab_views", "collab_reviews", "collab_posts", "collab_profiles"] as const;

export async function collabCounts(db: D1Database) {
  const rows = await Promise.all(TABLES.map((t) => db.prepare(`SELECT COUNT(*) AS n, SUM(test) AS t FROM ${t}`).first<{ n: number; t: number | null }>().catch(() => null)));
  return Object.fromEntries(TABLES.map((t, i) => [t.replace("collab_", ""), { all: rows[i]?.n ?? 0, test: rows[i]?.t ?? 0 }])) as Record<string, { all: number; test: number }>;
}

/** Deletes everything written in test mode (children first; a real row that points to test data goes too), with the files sent in those chats. */
export async function purgeTest(db: D1Database) {
  const before = await collabCounts(db);
  const testConvs = `SELECT id FROM collab_convs WHERE test = 1 OR post_id IN (SELECT id FROM collab_posts WHERE test = 1) OR request_id IN (SELECT id FROM collab_requests WHERE test = 1)`;
  const { results: files } = await db.prepare(`SELECT meta FROM collab_messages WHERE kind = 'file' AND (test = 1 OR conv_id IN (${testConvs}))`).all<{ meta: string | null }>();
  const bucket = files.length ? await getFiles() : null;
  if (bucket) for (const f of files) { const k = J<{ key?: string }>(f.meta, {}).key; if (k?.startsWith("collab/")) await bucket.delete(k).catch(() => {}); }
  await db.batch([
    db.prepare(`DELETE FROM collab_messages WHERE test = 1 OR conv_id IN (${testConvs})`),
    db.prepare(`DELETE FROM collab_convs WHERE id IN (${testConvs})`),
    db.prepare("DELETE FROM collab_requests WHERE test = 1 OR post_id IN (SELECT id FROM collab_posts WHERE test = 1)"),
    db.prepare("DELETE FROM collab_notifs WHERE test = 1"),
    db.prepare("DELETE FROM collab_views WHERE test = 1 OR post_id IN (SELECT id FROM collab_posts WHERE test = 1)"),
    db.prepare("DELETE FROM collab_reviews WHERE test = 1 OR post_id IN (SELECT id FROM collab_posts WHERE test = 1)"),
    db.prepare("DELETE FROM collab_posts WHERE test = 1"),
    db.prepare("DELETE FROM collab_profiles WHERE test = 1"),
  ]);
  return Object.values(before).reduce((s, x) => s + x.test, 0);
}

/** Admin → Colaborări → "Au fost probleme": the jobs marked so by their authors (only the UVALO team sees them). */
export async function collabProblems(db: D1Database) {
  const { results } = await db.prepare(`SELECT rv.post_id, rv.note, rv.created_at, rv.test, p.title, p.city, p.county, p.kind,
      a.id AS by_id, a.name AS by_name, a.email AS by_email, u.id AS user_id, u.name AS user_name, u.email AS user_email
    FROM collab_reviews rv JOIN collab_posts p ON p.id = rv.post_id LEFT JOIN users a ON a.id = rv.by_id LEFT JOIN users u ON u.id = rv.user_id
    WHERE rv.rating = 'bad' ORDER BY rv.created_at DESC LIMIT 100`)
    .all<{ post_id: string; note: string | null; created_at: string; test: number; title: string; city: string; county: string; kind: Kind;
      by_id: string | null; by_name: string | null; by_email: string | null; user_id: string | null; user_name: string | null; user_email: string | null }>().catch(() => ({ results: [] }));
  const { results: tally } = await db.prepare("SELECT rating, COUNT(*) AS n FROM collab_reviews GROUP BY rating").all<{ rating: Rating; n: number }>().catch(() => ({ results: [] as { rating: Rating; n: number }[] }));
  return { list: results, tally: Object.fromEntries(tally.map((t) => [t.rating, t.n])) as Partial<Record<Rating, number>> };
}

export async function testUsers(db: D1Database, ids: string[]) {
  const m = await people(db, ids);
  return ids.map((id) => { const r = m.get(id); return { id, name: r ? r.name || r.email : "Cont șters", email: r?.email ?? "", anevar: r?.anevar_no ?? null }; });
}

/* ---------- launch email ---------- */

/**
 * Those who pressed "Anunță-mă la lansare" for Colaborări and have not activated it: who may receive the launch email now
 * (mode Activ: all of them; Test: only the test group and the UVALO administrators) and who already got it.
 */
export async function launchSubscribers(db: D1Database) {
  const s = await collabSettings(db);
  const { results } = await db.prepare(`SELECT u.id, u.email, u.name, u.is_superadmin AS sup, u.anevar_no, MIN(e.at) AS at,
      EXISTS (SELECT 1 FROM collab_profiles p WHERE p.user_id = u.id) AS active,
      (SELECT MAX(x.at) FROM events x WHERE x.user_id = u.id AND x.module = 'colaborari' AND x.action = 'launch_mail') AS mailed
    FROM events e JOIN users u ON u.id = e.user_id
    WHERE e.module = 'home' AND e.action = 'notify' AND e.target = 'colaborari' AND u.status = 'active' GROUP BY u.id ORDER BY at DESC`)
    .all<{ id: string; email: string; name: string; sup: number; anevar_no: string | null; at: string; active: number; mailed: string | null }>();
  // only valuers (ANEVAR card) or UVALO administrators may use Colaborări
  return results.map((r) => ({ ...r, allowed: (!!r.sup || !!r.anevar_no?.trim()) && (s.mode === "on" || (s.mode === "test" && (s.users.includes(r.id) || !!r.sup))) }));
}

/** The launch email ("Colaborările sunt aici"), with a sign-in link straight to Colaborări, to the subscribers who may use it now. */
export async function sendLaunchEmails(db: D1Database) {
  const list = (await launchSubscribers(db)).filter((r) => r.allowed && !r.active && !r.mailed);
  if (!list.length) return { sent: 0 };
  const n = await activatedCount(db);
  const base = await origin();
  const mails = [];
  for (const u of list) {
    const link = await magicLink(db, u.email, "/colaborari", 7);
    const hi = u.name?.trim() ? `Bună ziua, ${greetName(u.name)}!` : "Bună ziua!";
    mails.push({
      to: u.email,
      subject: "Colaborările sunt aici: găsește un coleg pentru inspecție în câteva minute",
      text: `${hi}\nAi cerut să te anunțăm: Colaborările s-au lansat în UVALO.\nPublici o inspecție sau un raport + inspecție, colegii din zonă primesc notificare și îți cer detalii; alegi pe cine vrei și vorbiți în chat. Sau preiei tu lucrări din zonele în care lucrezi.\n${n} colegi îl folosesc deja.\n\nDeschide Colaborările: ${link}\n(Linkul te autentifică direct și este valabil 7 zile.)`,
      html: launchHtml({ hi, n, link, img: `${base}/email/colaborari-lansare.png` }),
    });
  }
  const sent = await sendEmails(mails);
  if (sent) await db.batch(list.slice(0, sent).map((u) => db.prepare("INSERT INTO events (user_id, module, action) VALUES (?, 'colaborari', 'launch_mail')").bind(u.id)));
  return { sent };
}

function launchHtml({ hi, n, link, img }: { hi: string; n: number; link: string; img: string }) {
  const feat = (t: string, d: string) => `<tr><td style="padding:0 0 12px;vertical-align:top;width:30px"><div style="width:22px;height:22px;border-radius:11px;background:#141414;color:#E0AD4F;font-size:12px;font-weight:bold;text-align:center;line-height:22px">✓</div></td>
<td style="padding:0 0 12px;font-size:14px;line-height:1.55;color:#4A4A4A"><b style="color:#141414">${esc(t)}</b><br>${esc(d)}</td></tr>`;
  return `<!DOCTYPE html><html lang="ro"><body style="margin:0;padding:0;background:#F2ECE0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2ECE0;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:18px;overflow:hidden;font-family:Verdana,Geneva,sans-serif;color:#141414">
<tr><td style="background:#141414;padding:18px 28px"><span style="color:#fff;font-size:15px;font-weight:bold;letter-spacing:2px">UVA<span style="color:#E0AD4F">LO</span></span>
<span style="float:right;background:#E0AD4F;color:#141414;font-size:10px;font-weight:bold;letter-spacing:1px;padding:5px 10px;border-radius:999px">NOU ÎN UVALO</span></td></tr>
<tr><td style="background:#141414"><a href="${esc(link)}"><img src="${esc(img)}" width="600" alt="Colaborări în UVALO: un anunț de inspecție din zona ta și o conversație între doi evaluatori" style="display:block;width:100%;height:auto;border:0"></a></td></tr>
<tr><td style="padding:30px 32px 8px">
<p style="margin:0 0 6px;font-size:12px;font-weight:bold;letter-spacing:1px;color:#9A5F00;text-transform:uppercase">Ai cerut să te anunțăm · Colaborări</p>
<h1 style="margin:0 0 14px;font-size:24px;line-height:1.25">Colaborările sunt aici.<br><span style="color:#B07A12">Găsești un coleg pentru inspecție în câteva minute.</span></h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#4A4A4A">${esc(hi)} Publici o lucrare, colegii din zonă primesc notificare și îți cer detalii. Alegi pe cine vrei și vorbiți în chat. Sau preiei tu inspecții și rapoarte de la colegi, în zonele în care lucrezi.</p>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%">
${feat("Lucrări din zona ta", "Alegi raza în jurul adresei sau județe întregi; primești anunțurile noi în aplicație și pe email.")}
${feat("Profil verificat", "Specializările vin direct din Tabloul ANEVAR.")}
${feat("Discuți în aplicație", "Datele de contact apar doar după ce începe conversația.")}
</table>
<p style="margin:10px 0 26px"><a href="${esc(link)}" style="display:inline-block;background:#F2A93B;color:#111111;font-weight:bold;text-decoration:none;padding:15px 26px;border-radius:12px;font-size:15px">Deschide Colaborările →</a>
<span style="display:inline-block;margin-left:12px;font-size:13px;color:#6B6B6B"><b style="color:#141414">${n}</b> colegi îl folosesc deja</span></p>
</td></tr>
<tr><td style="background:#FBF8F2;padding:16px 32px;font-size:12px;line-height:1.6;color:#6B6B6B">Primești acest email pentru că ai apăsat „Anunță-mă la lansare” în UVALO. Butonul te autentifică direct și este valabil 7 zile.</td></tr>
</table></td></tr></table></body></html>`;
}
