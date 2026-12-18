// Server-only: Angajare (Colaborări → Angajare). Valuation offices publish job ads (employment or long-term collaboration);
// valuers see them, get alerts and apply with what UVALO already knows about them (Tablou, Colaborări profile). The firm
// works the applications on stages (Noi → În discuție → Interviu → Ofertă), with team notes, a conversation per application,
// an interview card, polite answers and the hiring into the office (member, associated employee or collaborator).
//
// Free for now, built to be limited by the paid plan later: publishing goes through publishAccess(), which reads
// app_settings "angajare" = {access: free | plan, max_active, daily_apps}. With access = plan, only firms whose plan has the
// module "angajare" publish, up to plans.limits.jobs_active ads at once (else max_active). Who sees the module at all is
// its mode (Dezactivat / Test / Activ, app_settings "angajare_mode"); data written while it is not Activ has test = 1.
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getFiles, now, uuid } from "./db";
import { audit, getUser } from "./auth";
import { esc, greetName, layout, sendEmail, sendEmails } from "./email";
import { origin } from "./site";
import { canManageOrg, seatsUsed, type Ctx } from "./access";
import { modeSettings } from "./modmode";
import { linkAction } from "./links";
import { inviteMember } from "./orgs";
import { placeOf } from "./collab";
import { notifyUser, type PushMsg } from "./webpush";
import { COUNTIES, km, YEARS } from "./collab-shared";
import {
  ANEVAR_KINDS, AVAIL, CAR, CV_MAX, CV_MODES, firmLabel, HIRE_KINDS, INTERVIEW_PLACES, interviewText, JOB_ROLES, JOB_SPECS, matchOf, MAX_QUESTIONS,
  PAY_KINDS, payText, REJECT, rejectText, relGroup, RELATIONS, SCHEDULES, todayRoJ, visibleTo, YEARS_MIN,
  type Cand, type HireKind, type JobPost, type Question, type RejectKind,
} from "./jobs-shared";

/* ---------- the gate (free now, the paid plan later) ---------- */

export type JobSettings = { access: "free" | "plan"; max_active: number; daily_apps: number };
const DEF: JobSettings = { access: "free", max_active: 0, daily_apps: 20 };
let sCache: { at: number; v: JobSettings } | null = null;

export async function jobSettings(db: D1Database): Promise<JobSettings> {
  if (sCache && Date.now() - sCache.at < 5000) return sCache.v;
  let d: Partial<JobSettings> = {};
  try { const r = await db.prepare("SELECT value FROM app_settings WHERE key = 'angajare'").first<{ value: string }>(); if (r) d = JSON.parse(r.value); } catch {}
  const n = (x: unknown, def: number, max: number) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.min(max, Math.round(x))) : def);
  const v: JobSettings = { access: d.access === "plan" ? "plan" : "free", max_active: n(d.max_active, DEF.max_active, 100), daily_apps: n(d.daily_apps, DEF.daily_apps, 200) || DEF.daily_apps };
  sCache = { at: Date.now(), v };
  return v;
}
export async function setJobSettings(db: D1Database, actor: string, v: JobSettings) {
  await db.prepare(`INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('angajare', ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(JSON.stringify(v), now(), actor).run();
  sCache = { at: Date.now(), v };
  return v;
}

/** Why this person cannot publish for the current firm, or ok with the active-ads limit (null = unlimited). */
export type PublishAccess = { ok: boolean; kind: "ok" | "module" | "noOrg" | "noOffice" | "noAdmin" | "plan"; active: number; limit: number | null; officeAllowed: boolean; org: { id: string; name: string } | null };

export async function publishAccess(db: D1Database, c: Ctx): Promise<PublishAccess> {
  const base = { active: 0, limit: null, officeAllowed: c.office, org: c.org ? { id: c.org.id, name: c.org.name } : null };
  if (!c.modules.includes("angajare")) return { ok: false, kind: "module", ...base };
  if (!c.org) return { ok: false, kind: "noOrg", ...base };
  // the ads are signed by a valuation office (Firma mea): its owner and administrators publish (UVALO administrators too, for checks)
  if (!c.super && !c.org.office_at) return { ok: false, kind: "noOffice", ...base };
  if (!c.super && !canManageOrg(c)) return { ok: false, kind: "noAdmin", ...base };
  const s = await jobSettings(db);
  const active = (await db.prepare("SELECT COUNT(*) AS n FROM job_posts WHERE org_id = ? AND status IN ('activ', 'pauza')").bind(c.org.id).first<{ n: number }>())?.n ?? 0;
  let limit = s.max_active || null;
  if (s.access === "plan" && !c.super) {
    if (!c.org.modules.split(",").map((x) => x.trim()).includes("angajare")) return { ok: false, kind: "plan", ...base, active };
    const pl = await db.prepare("SELECT limits FROM plans WHERE id = ?").bind(c.org.plan_id).first<{ limits: string | null }>();
    const lim = J<{ jobs_active?: number }>(pl?.limits, {}).jobs_active;
    if (typeof lim === "number" && lim > 0) limit = lim;
  }
  return { ok: true, kind: "ok", ...base, active, limit };
}

/** The firm's side of an ad: its owner and administrators (UVALO administrators too). */
const canFirm = (c: Ctx, orgId: string) => c.super || (c.org?.id === orgId && canManageOrg(c));

/* ---------- small helpers ---------- */

const J = <T>(s: string | null | undefined, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };
const arr = (v: unknown): string[] => { try { const a = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : []; } catch { return []; } };
const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const text = (v: unknown, max = 2000) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");
const pick = <T extends string>(v: unknown, keys: readonly T[], def: T): T => (keys.includes(v as T) ? (v as T) : def);
const picks = (v: unknown, keys: readonly string[], max = 12) => [...new Set(arr(v).filter((x) => keys.includes(x)))].slice(0, max);
const specList = (s: string | null) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const initials = (name: string) => (name.trim() ? name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("") : "?").toUpperCase();
const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");
const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const int = (v: unknown, min: number, max: number) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[^\d]/g, "")) : NaN; return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : null; };
const fail = (error: string) => ({ error });
const short = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
/** A person's name as the other side sees it (never the email). */
const nameOf = (u: { name: string | null; email?: string }) => u.name?.trim() || "Candidatul";

async function inParts<T>(ids: string[], n: number, run: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += n) parts.push(ids.slice(i, i + n));
  return (await Promise.all(parts.map(run))).flat();
}
/** Work after the answer (phone notifications, emails): kept alive by the worker, not awaited by the page. */
async function later(p: Promise<unknown>) {
  const q = p.catch(() => {});
  try { (await getCloudflareContext({ async: true })).ctx.waitUntil(q); } catch { await q; }
}
const testFlag = async (db: D1Database) => ((await modeSettings(db, "angajare")).mode === "on" ? 0 : 1);

/** The people who may get Angajare notifications in the current mode (Test: the test group and the UVALO administrators). */
async function allowedIds(db: D1Database, ids: string[]) {
  const ms = await modeSettings(db, "angajare");
  const u = [...new Set(ids)];
  if (ms.mode === "on" || !u.length) return u;
  const sup = new Set((await db.prepare("SELECT id FROM users WHERE is_superadmin = 1").all<{ id: string }>()).results.map((r) => r.id));
  return u.filter((id) => sup.has(id) || (ms.mode === "test" && ms.users.includes(id)));
}

/** The labels of the in-app notifications (the bell shows them under the text; "Angajare · …" tells them apart from the work posts). */
const NOTIF: Record<string, string> = {
  job_new: "Angajare · post nou", job_open: "Angajare · cererea e în discuție", job_msg: "Angajare · mesaj nou", job_slot: "Angajare · interviu propus",
  job_slot_ok: "Angajare · interviu stabilit", job_reject: "Angajare · răspuns la cerere", job_closed: "Angajare · cerere închisă", job_hire: "Angajare · invitație în birou",
  job_hire_ok: "Angajare · răspuns la invitație", job_app: "Angajare · cerere nouă", job_expire: "Angajare · anunț la termen", job_auto: "Angajare · anunț închis",
};
/** In-app notification (the Colaborări bell): `go` = where it opens ({view: "jobs", sub, id}). */
async function notif(db: D1Database, userId: string, code: string, body: string, go: Record<string, string>, test: number) {
  await db.prepare("INSERT INTO collab_notifs (user_id, type, text, go, test) VALUES (?, ?, ?, ?, ?)").bind(userId, NOTIF[code] ?? "Angajare", body.slice(0, 300), JSON.stringify(go), test).run();
}
/** The Angajare notifications, for the people who have Angajare without Colaborări (the bell of the Angajare page). */
async function jobNotifs(db: D1Database, uid: string) {
  const { results } = await db.prepare("SELECT id, type, text, go, read_at, created_at FROM collab_notifs WHERE user_id = ? AND type LIKE 'Angajare%' ORDER BY id DESC LIMIT 30")
    .bind(uid).all<{ id: number; type: string; text: string; go: string | null; read_at: string | null; created_at: string }>();
  return results.map((n) => ({ id: n.id, type: n.type, text: n.text, go: J<Record<string, string>>(n.go, {}), read: !!n.read_at, created_at: n.created_at }));
}
export async function readJobNotifs(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  if (typeof b.id === "number") await db.prepare("UPDATE collab_notifs SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL").bind(now(), b.id, c.user.id).run();
  else await db.prepare("UPDATE collab_notifs SET read_at = ? WHERE user_id = ? AND type LIKE 'Angajare%' AND read_at IS NULL").bind(now(), c.user.id).run();
  return { ok: true as const };
}
/** Phone notifications through the inspection app's Web Push; the link opens the app's Colaborări tab on the job screen. */
async function push(db: D1Database, ids: string[], msg: PushMsg) {
  let n = 0;
  for (const id of [...new Set(ids)].slice(0, 300)) n += await notifyUser(db, id, msg).catch(() => 0);
  return n;
}
const P = (t: string) => `<p style="margin:0 0 10px;font-size:15px;line-height:1.65;color:#4A4A4A">${t}</p>`;
async function mailOf(to: string, subject: string, title: string, body: string, path: string, label: string, eyebrow = "Angajare") {
  const url = `${await origin()}/login?next=${encodeURIComponent(path)}`;
  return { to, subject, text: `${body.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&")}\n${url}`,
    html: layout({ eyebrow, title, body, button: { label, url }, foot: "UVALO · platforma evaluatorilor autorizați din România" }) };
}
async function mail(to: string, subject: string, title: string, body: string, path: string, label: string, eyebrow = "Angajare") {
  await sendEmail(await mailOf(to, subject, title, body, path, label, eyebrow));
}
/** The answer to the candidates, by email (closing, rejection): one short email each, sent together. */
async function mailAnswers(db: D1Database, rows: { user_id: string; app_id: string }[], title: string, firm: string) {
  if (!rows.length) return;
  const users = await inParts(rows.map((r) => r.user_id), 90, async (part) =>
    (await db.prepare(`SELECT id, email, name FROM users WHERE status = 'active' AND id IN (${marks(part.length)})`).bind(...part).all<{ id: string; email: string; name: string | null }>()).results);
  const by = new Map(users.map((u) => [u.id, u]));
  const list = [];
  for (const r of rows) {
    const u = by.get(r.user_id);
    if (!u) continue;
    list.push(await mailOf(u.email, `Răspuns la cererea ta: ${title}`, `${firm} ți-a răspuns`,
      P(`Bună ziua, ${esc(greetName(u.name))}!`) + P(`Ai primit un răspuns la cererea pentru postul <b>${esc(title)}</b>.`) + P("Îl citești în UVALO, la Colaborări → Angajare → Cererile mele."),
      `/colaborari?view=jobs&app=${r.app_id}`, "Vezi răspunsul →"));
  }
  if (list.length) await sendEmails(list);
}

/* ---------- rows ---------- */

type PostRow = Omit<JobPost, "field_counties" | "schedule" | "specs_req" | "specs_plus" | "work_types" | "car" | "benefits" | "questions" | "receivers"> & {
  field_counties: string; schedule: string; specs_req: string; specs_plus: string; work_types: string; car: string; benefits: string; questions: string; receivers: string;
  created_by: string; lat: number | null; lng: number | null; test: number; digest_at: string | null;
};
export function parsePost(r: PostRow): JobPost & { created_by: string; lat: number | null; lng: number | null; test: number } {
  return {
    ...r, field_counties: arr(r.field_counties), schedule: arr(r.schedule), specs_req: arr(r.specs_req), specs_plus: arr(r.specs_plus), work_types: arr(r.work_types),
    car: arr(r.car), benefits: arr(r.benefits), receivers: arr(r.receivers),
    questions: J<Question[]>(r.questions, []).filter((q) => q && typeof q.text === "string").slice(0, MAX_QUESTIONS),
  };
}
async function postRow(db: D1Database, id: unknown) {
  if (typeof id !== "string" || !id) return null;
  const r = await db.prepare("SELECT * FROM job_posts WHERE id = ?").bind(id).first<PostRow>();
  return r ? parsePost(r) : null;
}
type AppRow = {
  id: string; post_id: string; user_id: string; message: string | null; answers: string; years: string | null; driving: number | null; about: string | null;
  cv_key: string | null; cv_name: string | null; cv_size: number | null; share_collab: number; share_insp: number; available: string | null; available_note: string | null;
  expect: string | null; stage: string; seen_at: string | null; seen_by: string | null; opened_at: string | null; opened_by: string | null; firm_read_at: string | null;
  cand_read_at: string | null; last_at: string | null; interview_at: string | null; interview_place: string | null; reminded_at: string | null; hire_kind: string | null;
  hire_state: string | null; hire_by: string | null; hire_link: string | null; reply_kind: string | null; decided_at: string | null; test: number; created_at: string; updated_at: string;
};
async function appRow(db: D1Database, id: unknown) {
  if (typeof id !== "string" || !id) return null;
  return db.prepare("SELECT * FROM job_applications WHERE id = ?").bind(id).first<AppRow>();
}
const OPEN_STAGES = ["nou", "discutie", "interviu", "oferta"];
/** The hiring answer: an office invitation accepted or refused in "Contul meu" counts as the answer too. */
async function hireStateOf(db: D1Database, a: Pick<AppRow, "hire_state" | "hire_link">) {
  if (!a.hire_link || a.hire_state !== "pending") return a.hire_state;
  const l = await db.prepare("SELECT status FROM office_links WHERE id = ?").bind(a.hire_link).first<{ status: string }>();
  return l?.status === "active" || l?.status === "ended" ? "accepted" : l?.status === "declined" || l?.status === "cancelled" ? "declined" : "pending";
}

type ProfileBits = { years: string | null; driving: number | null; about: string | null; experience: string | null; lat: number | null; lng: number | null; city: string | null; skills: string | null };
const profileOf = (db: D1Database, uid: string) =>
  db.prepare("SELECT years, driving, about, experience, lat, lng, city, skills FROM collab_profiles WHERE user_id = ?").bind(uid).first<ProfileBits>();

/** The firm's owner and administrators (the receivers are chosen among them). */
async function firmAdmins(db: D1Database, orgId: string) {
  return (await db.prepare(`SELECT u.id, COALESCE(NULLIF(u.name, ''), u.email) AS name, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.org_id = ? AND m.status = 'active' AND m.role IN ('owner', 'admin') AND u.status = 'active' ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, name`)
    .bind(orgId).all<{ id: string; name: string; email: string; role: string }>()).results;
}
/** Who is told about new applications: the receivers chosen on the ad who are still administrators (else all of them). */
async function receiversOf(db: D1Database, p: { org_id: string; receivers: string[]; created_by: string }) {
  const adm = await firmAdmins(db, p.org_id);
  const chosen = adm.filter((a) => p.receivers.includes(a.id));
  if (chosen.length) return chosen;
  const author = adm.find((a) => a.id === p.created_by);
  return author ? [author] : adm;
}

/** The Colaborări history a candidate may send with the application (finished jobs, recommendations, the phrases with their authors). */
async function collabHistory(db: D1Database, uid: string, firmIds: string[] = []) {
  const [jobs, rev, phrases] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n FROM collab_posts WHERE status = 'finalizat' AND (chosen_id = ?1 OR (user_id = ?1 AND chosen_id IS NOT NULL))`).bind(uid).first<{ n: number }>(),
    db.prepare("SELECT SUM(rating = 'good') AS good, SUM(rating = 'ok') AS ok FROM collab_reviews WHERE user_id = ?").bind(uid).first<{ good: number | null; ok: number | null }>(),
    db.prepare(`SELECT r.note, r.created_at, COALESCE(NULLIF(u.name, ''), 'Un coleg') AS by FROM collab_reviews r JOIN users u ON u.id = r.by_id
      WHERE r.user_id = ? AND r.rating IN ('good', 'ok') AND r.note IS NOT NULL AND trim(r.note) <> '' ORDER BY r.created_at DESC LIMIT 4`).bind(uid)
      .all<{ note: string; created_at: string; by: string }>(),
  ]);
  let withFirm = 0;
  const ids = firmIds.filter((x) => x !== uid).slice(0, 40);
  if (ids.length) withFirm = (await db.prepare(`SELECT COUNT(*) AS n FROM collab_posts WHERE status = 'finalizat' AND
      ((chosen_id = ? AND user_id IN (${marks(ids.length)})) OR (user_id = ? AND chosen_id IN (${marks(ids.length)})))`).bind(uid, ...ids, uid, ...ids).first<{ n: number }>())?.n ?? 0;
  return { jobs: jobs?.n ?? 0, good: rev?.good ?? 0, ok: rev?.ok ?? 0, withFirm, phrases: phrases.results.map((p) => ({ text: p.note, by: p.by, at: p.created_at })) };
}
const inspDone = async (db: D1Database, uid: string) =>
  (await db.prepare("SELECT COUNT(*) AS n FROM inspections WHERE assignee_id = ? AND deleted_at IS NULL AND status IN ('gata', 'pred') AND finished_at > ?")
    .bind(uid, new Date(Date.now() - 365 * 864e5).toISOString()).first<{ n: number }>().catch(() => null))?.n ?? 0;

/* ---------- the page's state ---------- */

type Alerts = { counties: string[]; roles: string[]; relations: string[]; push: number; email: number };
async function alertsOf(db: D1Database, uid: string): Promise<Alerts | null> {
  const r = await db.prepare("SELECT counties, roles, relations, push, email FROM job_alerts WHERE user_id = ?").bind(uid).first<{ counties: string; roles: string; relations: string; push: number; email: number }>();
  return r ? { counties: arr(r.counties), roles: arr(r.roles), relations: arr(r.relations), push: r.push, email: r.email } : null;
}
const inAlerts = (p: Pick<JobPost, "county" | "field_counties" | "role" | "relation">, a: Alerts | null) => !!a
  && (!a.counties.length || (!!p.county && a.counties.includes(p.county)) || p.field_counties.some((x) => a.counties.includes(x)))
  && (!a.roles.length || a.roles.includes(p.role)) && (!a.relations.length || a.relations.includes(relGroup(p.relation)));

type CardOrg = { org_name: string; corporate: number; has_logo: number };
/** An ad as a card in the list (what a candidate may see: no receivers, no internal data). */
function card(p: JobPost & CardOrg, me: Cand, revealed: boolean) {
  const m = matchOf(p, me);
  const conf = !!p.confidential && !revealed;
  return {
    id: p.id, title: p.title, role: p.role, relation: p.relation, seats: p.seats, county: p.county, city: p.city, field_counties: p.field_counties, schedule: p.schedule,
    pay: payText(p), anevar_kind: p.anevar_kind, specs_req: p.specs_req, years_min: p.years_min, car: p.car,
    firm: { id: conf ? null : p.org_id, name: firmLabel(p.org_name, p.county, conf), corp: !conf && !!p.corporate, logo: !conf && !!p.has_logo, confidential: !!p.confidential },
    rows: m.rows.filter((r) => !r.plus && r.ok !== null).map((r) => ({ label: r.label.replace(/^Specializarea /, ""), ok: !!r.ok })),
    met: m.met, total: m.total, published_at: p.published_at, deadline: p.deadline, status: p.status,
  };
}
export type JobCard = ReturnType<typeof card> & { own: boolean; saved: boolean; inAlerts: boolean; app: { id: string; stage: string; seen_at: string | null; status: string; at: string } | null };

/** Colaborări → Angajare: the open ads (for this person), their applications, alerts, saved ads, the CV, and the firm's side when allowed. */
export async function jobsState(db: D1Database, c: Ctx) {
  const u = c.user;
  const legit = !!u.anevar_no?.trim();
  const [rows, apps, alerts, saved, cv, prof, mem, access, ms, notifs] = await Promise.all([
    db.prepare(`SELECT p.*, o.name AS org_name, o.corporate, o.logo IS NOT NULL AS has_logo FROM job_posts p JOIN orgs o ON o.id = p.org_id
      WHERE p.status = 'activ' AND p.hidden_at IS NULL ORDER BY p.published_at DESC LIMIT 300`).all<PostRow & CardOrg>(),
    db.prepare(`SELECT a.id, a.post_id, a.stage, a.seen_at, a.opened_at, a.hire_kind, a.hire_state, a.hire_link, a.interview_at, a.interview_place, a.created_at, a.updated_at,
        a.last_at, a.cand_read_at, a.years, a.driving, p.title, p.org_id, p.confidential, p.county, p.city, p.status AS post_status, p.relation, p.pay_kind, p.pay_min, p.pay_max,
        p.pay_net, p.pay_show, o.name AS org_name, o.logo IS NOT NULL AS has_logo,
        (SELECT COUNT(*) FROM job_messages m WHERE m.app_id = a.id AND m.side = 'firm' AND m.created_at > COALESCE(a.cand_read_at, '')) AS unread
      FROM job_applications a JOIN job_posts p ON p.id = a.post_id JOIN orgs o ON o.id = p.org_id WHERE a.user_id = ? ORDER BY a.created_at DESC LIMIT 100`).bind(u.id)
      .all<{ id: string; post_id: string; stage: string; seen_at: string | null; opened_at: string | null; hire_kind: string | null; hire_state: string | null; hire_link: string | null;
        interview_at: string | null; interview_place: string | null; created_at: string; updated_at: string; last_at: string | null; cand_read_at: string | null; years: string | null;
        driving: number | null; title: string; org_id: string; confidential: number; county: string | null; city: string | null; post_status: string; relation: string; pay_kind: string;
        pay_min: number | null; pay_max: number | null; pay_net: number; pay_show: number; org_name: string; has_logo: number; unread: number }>(),
    alertsOf(db, u.id),
    db.prepare("SELECT post_id FROM job_saved WHERE user_id = ?").bind(u.id).all<{ post_id: string }>(),
    db.prepare("SELECT name, size, uploaded_at FROM job_cv WHERE user_id = ?").bind(u.id).first<{ name: string | null; size: number | null; uploaded_at: string }>(),
    profileOf(db, u.id),
    db.prepare("SELECT org_id FROM memberships WHERE user_id = ? AND status = 'active'").bind(u.id).all<{ org_id: string }>(),
    publishAccess(db, c),
    modeSettings(db, "angajare"),
    jobNotifs(db, u.id),
  ]);
  const myOrgs = new Set(mem.results.map((r) => r.org_id));
  const last = apps.results[0];
  const me: Cand = { legit, specs: specList(u.specs), years: prof?.years ?? last?.years ?? null, driving: prof ? !!prof.driving : last?.driving != null ? !!last.driving : null };
  const savedSet = new Set(saved.results.map((r) => r.post_id));
  // the newest application per ad (a withdrawn one can be followed by a new one)
  const appOf = new Map<string, (typeof apps.results)[number]>();
  for (const a of apps.results) if (!appOf.has(a.post_id)) appOf.set(a.post_id, a);
  const posts: JobCard[] = rows.results.map((r) => ({ ...parsePost(r), org_name: r.org_name, corporate: r.corporate, has_logo: r.has_logo }))
    .filter((p) => visibleTo(p, legit) || appOf.has(p.id))
    .map((p) => {
      const a = appOf.get(p.id) ?? null;
      return {
        ...card(p, me, !!a?.opened_at), own: myOrgs.has(p.org_id), saved: savedSet.has(p.id), inAlerts: inAlerts(p, alerts),
        app: a ? { id: a.id, stage: a.stage, seen_at: a.seen_at, status: a.stage, at: a.updated_at } : null,
      };
    });
  const myApps = await Promise.all(apps.results.map(async (a) => ({
    id: a.id, post_id: a.post_id, title: a.title, stage: a.stage, seen_at: a.seen_at, opened: !!a.opened_at, interview_at: a.interview_at, interview_place: a.interview_place,
    hire_kind: a.hire_kind, hire_state: await hireStateOf(db, a), created_at: a.created_at, updated_at: a.updated_at, unread: a.unread, post_status: a.post_status,
    firm: { id: a.confidential && !a.opened_at ? null : a.org_id, name: firmLabel(a.org_name, a.county, !!a.confidential && !a.opened_at), logo: !(a.confidential && !a.opened_at) && !!a.has_logo },
    place: a.city || a.county || "", relation: a.relation, pay: payText(a),
  })));
  return {
    mode: ms.mode,
    me: { id: u.id, name: u.name || u.email, legit: u.anevar_no, specs: specList(u.specs), county: u.county, profile: !!prof, years: me.years, driving: me.driving,
      about: prof?.about ?? null, exp: J<unknown[]>(prof?.experience, []).length, avatar: !!u.has_avatar,
      cv: cv ? { name: cv.name || "CV.pdf", size: cv.size ?? 0, at: cv.uploaded_at } : null },
    alerts, posts, apps: myApps, saved: [...savedSet], notifs,
    access,
    firm: access.ok && c.org ? await firmSide(db, c.org.id) : null,
  };
}
export type JobsState = Awaited<ReturnType<typeof jobsState>>;

/** "Anunțurile firmei": every ad of the firm with its counts per stage, the new ones, the views, and the administrators (receivers). */
async function firmSide(db: D1Database, orgId: string) {
  const [org, posts, counts, views, adm] = await Promise.all([
    db.prepare("SELECT id, name, city, description, corporate, corp_no, logo IS NOT NULL AS has_logo, office_at FROM orgs WHERE id = ?").bind(orgId)
      .first<{ id: string; name: string; city: string | null; description: string | null; corporate: number; corp_no: string | null; has_logo: number; office_at: string | null }>(),
    db.prepare("SELECT * FROM job_posts WHERE org_id = ? ORDER BY CASE status WHEN 'activ' THEN 0 WHEN 'pauza' THEN 1 WHEN 'ciorna' THEN 2 ELSE 3 END, COALESCE(published_at, created_at) DESC LIMIT 100")
      .bind(orgId).all<PostRow>(),
    db.prepare(`SELECT a.post_id, a.stage, COUNT(*) AS n, SUM(a.seen_at IS NULL) AS unseen,
        SUM((SELECT COUNT(*) FROM job_messages m WHERE m.app_id = a.id AND m.side = 'cand' AND m.created_at > COALESCE(a.firm_read_at, '')) > 0) AS unread
      FROM job_applications a JOIN job_posts p ON p.id = a.post_id WHERE p.org_id = ? GROUP BY a.post_id, a.stage`).bind(orgId)
      .all<{ post_id: string; stage: string; n: number; unseen: number; unread: number }>(),
    db.prepare("SELECT v.post_id, COUNT(*) AS n FROM job_views v JOIN job_posts p ON p.id = v.post_id WHERE p.org_id = ? GROUP BY v.post_id").bind(orgId).all<{ post_id: string; n: number }>(),
    firmAdmins(db, orgId),
  ]);
  const by = new Map<string, Record<string, number>>();
  const fresh = new Map<string, number>(), unread = new Map<string, number>();
  for (const r of counts.results) {
    const m = by.get(r.post_id) ?? {};
    m[r.stage] = (m[r.stage] ?? 0) + r.n;
    by.set(r.post_id, m);
    if (r.stage !== "retras") fresh.set(r.post_id, (fresh.get(r.post_id) ?? 0) + (r.unseen ?? 0));
    unread.set(r.post_id, (unread.get(r.post_id) ?? 0) + (r.unread ?? 0));
  }
  const vm = new Map(views.results.map((v) => [v.post_id, v.n]));
  return {
    org: org ? { id: org.id, name: org.name, city: org.city, about: org.description, corp: !!org.corporate, logo: !!org.has_logo } : null,
    admins: adm.map((a) => ({ id: a.id, name: a.name, role: a.role })),
    posts: posts.results.map((r) => {
      const p = parsePost(r);
      const st = by.get(p.id) ?? {};
      const total = Object.entries(st).filter(([k]) => k !== "retras").reduce((s, [, n]) => s + n, 0);
      return { ...p, counts: st, total, fresh: fresh.get(p.id) ?? 0, unread: unread.get(p.id) ?? 0, views: vm.get(p.id) ?? 0 };
    }),
  };
}
export type FirmPost = NonNullable<JobsState["firm"]>["posts"][number];

/* ---------- an ad, as a candidate opens it ---------- */

export async function postView(db: D1Database, c: Ctx, id: string) {
  const r = await db.prepare(`SELECT p.*, o.name AS org_name, o.corporate, o.corp_no, o.city AS org_city, o.logo IS NOT NULL AS has_logo FROM job_posts p JOIN orgs o ON o.id = p.org_id WHERE p.id = ?`)
    .bind(id).first<PostRow & CardOrg & { corp_no: string | null; org_city: string | null }>();
  if (!r) return null;
  const p = parsePost(r);
  const firm = canFirm(c, p.org_id);
  const legit = !!c.user.anevar_no?.trim();
  const [a, prof, own, savedRow, cv, author] = await Promise.all([
    db.prepare("SELECT * FROM job_applications WHERE post_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1").bind(id, c.user.id).first<AppRow>(),
    profileOf(db, c.user.id),
    db.prepare("SELECT 1 AS x FROM memberships WHERE org_id = ? AND user_id = ? AND status = 'active'").bind(p.org_id, c.user.id).first(),
    db.prepare("SELECT 1 AS x FROM job_saved WHERE user_id = ? AND post_id = ?").bind(c.user.id, id).first(),
    db.prepare("SELECT name, size FROM job_cv WHERE user_id = ?").bind(c.user.id).first<{ name: string | null; size: number | null }>(),
    db.prepare(`SELECT COALESCE(NULLIF(u.name, ''), 'Un administrator') AS name, m.role FROM users u LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = ? AND m.status = 'active' WHERE u.id = ?`)
      .bind(p.org_id, p.created_by).first<{ name: string; role: string | null }>(),
  ]);
  // an ad that is not open any more stays readable for those who applied to it (and the firm)
  if (!firm && !a && (p.status !== "activ" || p.hidden_at || !visibleTo(p, legit))) return null;
  if (!own && !firm && p.status === "activ") await db.prepare("INSERT OR IGNORE INTO job_views (post_id, user_id, test) VALUES (?, ?, ?)").bind(id, c.user.id, p.test).run();
  const revealed = !p.confidential || !!a?.opened_at || firm;
  const members = revealed ? (await db.prepare(`SELECT COUNT(*) AS n FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.status = 'active' AND u.status = 'active' AND u.anevar_no IS NOT NULL AND u.anevar_no <> ''`)
    .bind(p.org_id).first<{ n: number }>())?.n ?? 0 : 0;
  const me: Cand = { legit, specs: specList(c.user.specs), years: a?.years ?? prof?.years ?? null, driving: a?.driving != null ? !!a.driving : prof ? !!prof.driving : null };
  const answers = a && a.stage !== "retras" ? J<Record<string, string>>(a.answers, {}) : null;
  const m = matchOf(p, { ...me, answers });
  const today = todayRoJ();
  const why = own ? "own" : a && a.stage !== "retras" ? "applied" : p.status !== "activ" || p.hidden_at ? "closed" : p.deadline && p.deadline < today ? "late"
    : !visibleTo(p, legit) ? "legit" : null;
  const hist = await collabHistory(db, c.user.id);
  return {
    post: { ...p, receivers: [], digest: "", created_by: "", lat: null, lng: null, pay: payText(p) },
    firm: { id: revealed ? p.org_id : null, name: firmLabel(r.org_name, p.county, !revealed), corp: revealed && !!r.corporate, logo: revealed && !!r.has_logo, city: revealed ? r.org_city : null, members },
    author: revealed && author ? { name: author.name, role: author.role === "owner" ? "titular" : "administrator" } : null,
    match: m, saved: !!savedRow, own: !!own, firmSide: firm, canApply: !why, why,
    app: a ? { id: a.id, stage: a.stage, seen_at: a.seen_at, created_at: a.created_at } : null,
    prefill: {
      years: me.years, driving: me.driving, about: prof?.about ?? null, profile: !!prof, experience: J<unknown[]>(prof?.experience, []).length,
      cv: cv ? { name: cv.name || "CV.pdf", size: cv.size ?? 0 } : null, collab: { jobs: hist.jobs, good: hist.good }, insp: await inspDone(db, c.user.id),
      name: c.user.name || c.user.email, legit: c.user.anevar_no, specs: specList(c.user.specs), county: c.user.county,
    },
  };
}

/* ---------- the conversation of an application ---------- */

type MsgRow = { id: number; app_id: string; user_id: string | null; side: string; body: string; kind: string | null; meta: string | null; created_at: string; name: string | null };
async function messagesOf(db: D1Database, appId: string) {
  const { results } = await db.prepare(`SELECT m.*, NULLIF(u.name, '') AS name FROM job_messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.app_id = ? ORDER BY m.id LIMIT 500`)
    .bind(appId).all<MsgRow>();
  return results.map((m) => ({ id: m.id, side: m.side, body: m.body, kind: m.kind, meta: J<Record<string, unknown> | null>(m.meta, null), at: m.created_at, name: m.name, user_id: m.user_id }));
}
async function insertMsg(db: D1Database, a: Pick<AppRow, "id" | "test">, userId: string | null, side: "firm" | "cand" | "sys", body: string, kind: string | null = null, meta: unknown = null) {
  const t = now();
  await db.prepare("INSERT INTO job_messages (app_id, user_id, side, body, kind, meta, test) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(a.id, userId, side, body.slice(0, 4000), kind, meta == null ? null : JSON.stringify(meta), a.test).run();
  await db.prepare(`UPDATE job_applications SET last_at = ?, updated_at = ?${side === "firm" ? ", firm_read_at = ?" : side === "cand" ? ", cand_read_at = ?" : ""} WHERE id = ?`)
    .bind(...(side === "sys" ? [t, t, a.id] : [t, t, t, a.id])).run();
}

/** The candidate's own application: the ad, the status, what was sent, the conversation (once the firm opened it). */
export async function myApplication(db: D1Database, c: Ctx, id: string) {
  const a = await appRow(db, id);
  if (!a || a.user_id !== c.user.id) return null;
  const p = await postRow(db, a.post_id);
  if (!p) return null;
  const org = await db.prepare("SELECT name, logo IS NOT NULL AS has_logo FROM orgs WHERE id = ?").bind(p.org_id).first<{ name: string; has_logo: number }>();
  await db.prepare("UPDATE job_applications SET cand_read_at = ? WHERE id = ?").bind(now(), a.id).run();
  const revealed = !p.confidential || !!a.opened_at;
  return {
    app: {
      id: a.id, stage: a.stage, seen_at: a.seen_at, opened_at: a.opened_at, created_at: a.created_at, message: a.message, answers: J<Record<string, string>>(a.answers, {}),
      available: a.available, available_note: a.available_note, expect: a.expect, cv: a.cv_key ? { name: a.cv_name || "CV.pdf", size: a.cv_size ?? 0 } : null,
      share_collab: !!a.share_collab, share_insp: !!a.share_insp, interview_at: a.interview_at, interview_place: a.interview_place, hire_kind: a.hire_kind,
      hire_state: await hireStateOf(db, a), years: a.years, driving: a.driving, about: a.about,
    },
    post: { id: p.id, title: p.title, status: p.status, questions: p.questions, car: p.car, role: p.role, relation: p.relation, pay: payText(p), city: p.city, county: p.county },
    firm: { id: revealed ? p.org_id : null, name: firmLabel(org?.name ?? "", p.county, !revealed), logo: revealed && !!org?.has_logo },
    messages: a.opened_at || a.stage !== "nou" ? await messagesOf(db, a.id) : [],
  };
}

/* ---------- the firm's side: the applications of an ad, a candidate ---------- */

type InboxRow = AppRow & { name: string; anevar_no: string | null; specs: string | null; county: string | null; has_avatar: number; p_years: string | null; p_driving: number | null;
  lat: number | null; lng: number | null; p_city: string | null; stars: number | null; stars_n: number; unread: number };

/** The applications of one ad, with the match computed from the Tablou, the profile and the answers. */
export async function inbox(db: D1Database, c: Ctx, postId: string) {
  const p = await postRow(db, postId);
  if (!p || !canFirm(c, p.org_id)) return null;
  const [rows, views, adm] = await Promise.all([
    db.prepare(`SELECT a.*, COALESCE(NULLIF(u.name, ''), 'Candidat') AS name, u.anevar_no, u.specs, u.county, u.avatar IS NOT NULL AS has_avatar, cp.years AS p_years, cp.driving AS p_driving,
        cp.lat, cp.lng, cp.city AS p_city, (SELECT AVG(stars) FROM job_stars s WHERE s.app_id = a.id) AS stars, (SELECT COUNT(*) FROM job_stars s WHERE s.app_id = a.id) AS stars_n,
        (SELECT COUNT(*) FROM job_messages m WHERE m.app_id = a.id AND m.side = 'cand' AND m.created_at > COALESCE(a.firm_read_at, '')) AS unread
      FROM job_applications a JOIN users u ON u.id = a.user_id LEFT JOIN collab_profiles cp ON cp.user_id = a.user_id WHERE a.post_id = ? ORDER BY a.created_at DESC LIMIT 500`)
      .bind(postId).all<InboxRow>(),
    db.prepare("SELECT COUNT(*) AS n FROM job_views WHERE post_id = ?").bind(postId).first<{ n: number }>(),
    firmAdmins(db, p.org_id),
  ]);
  const apps = rows.results.map((r) => {
    const answers = J<Record<string, string>>(r.answers, {});
    const cand: Cand = { legit: !!r.anevar_no?.trim(), specs: specList(r.specs), years: r.years ?? r.p_years, driving: r.driving != null ? !!r.driving : r.p_driving != null ? !!r.p_driving : null, answers };
    const m = matchOf(p, cand);
    const d = km(r, p);
    return {
      id: r.id, user_id: r.user_id, name: r.name, init: initials(r.name), avatar: !!r.has_avatar, legit: r.anevar_no, specs: specList(r.specs), county: r.county, city: r.p_city,
      stage: r.stage, met: m.met, total: m.total, rows: m.rows, years: cand.years, driving: cand.driving, message: r.stage === "retras" ? null : r.message, answers,
      available: r.available, available_note: r.available_note, expect: r.expect, cv: !!r.cv_key, created_at: r.created_at, seen: !!r.seen_at, opened: !!r.opened_at,
      unread: r.unread, stars: r.stars, stars_n: r.stars_n, dist: d == null ? null : Math.round(d), share_collab: !!r.share_collab, interview_at: r.interview_at,
      hire_kind: r.hire_kind, hire_state: r.hire_state,
    };
  });
  return { post: { ...p, pay: payText(p) }, apps, views: views?.n ?? 0, receivers: adm.filter((x) => p.receivers.includes(x.id)).map((x) => x.name) };
}
export type Inbox = NonNullable<Awaited<ReturnType<typeof inbox>>>;

/** A candidate as the firm sees them: verified data, the application, the history (when sent), the team's notes, the conversation. */
export async function candidate(db: D1Database, c: Ctx, appId: string) {
  const a = await appRow(db, appId);
  if (!a) return null;
  const p = await postRow(db, a.post_id);
  if (!p || !canFirm(c, p.org_id)) return null;
  const t = now();
  // opening an application marks it "Văzută" for the candidate (no notification, only the status)
  if (!a.seen_at && a.stage !== "retras") { await db.prepare("UPDATE job_applications SET seen_at = ?, seen_by = ? WHERE id = ?").bind(t, c.user.id, a.id).run(); a.seen_at = t; a.seen_by = c.user.id; }
  await db.prepare("UPDATE job_applications SET firm_read_at = ? WHERE id = ?").bind(t, a.id).run();
  const u = await db.prepare("SELECT id, COALESCE(NULLIF(name, ''), 'Candidat') AS name, phone, anevar_no, specs, county, avatar IS NOT NULL AS has_avatar FROM users WHERE id = ?").bind(a.user_id)
    .first<{ id: string; name: string; phone: string | null; anevar_no: string | null; specs: string | null; county: string | null; has_avatar: number }>();
  if (!u) return null;
  const adm = await firmAdmins(db, p.org_id);
  const [prof, verified, notes, stars, msgs, others, seenBy, openedBy] = await Promise.all([
    profileOf(db, u.id),
    u.anevar_no ? db.prepare("SELECT 1 AS x FROM anevar_members WHERE legit = ? AND in_current = 1").bind(u.anevar_no).first() : Promise.resolve(null),
    db.prepare(`SELECT n.id, n.text, n.created_at, n.user_id, COALESCE(NULLIF(u.name, ''), 'Un coleg') AS name FROM job_notes n JOIN users u ON u.id = n.user_id WHERE n.app_id = ? ORDER BY n.id`)
      .bind(a.id).all<{ id: number; text: string; created_at: string; user_id: string; name: string }>(),
    db.prepare(`SELECT s.user_id, s.stars, COALESCE(NULLIF(u.name, ''), 'Un coleg') AS name FROM job_stars s JOIN users u ON u.id = s.user_id WHERE s.app_id = ? ORDER BY name`)
      .bind(a.id).all<{ user_id: string; stars: number; name: string }>(),
    messagesOf(db, a.id),
    db.prepare(`SELECT a.id, a.stage, p.title FROM job_applications a JOIN job_posts p ON p.id = a.post_id WHERE a.user_id = ? AND p.org_id = ? AND a.id <> ? AND a.stage <> 'retras' ORDER BY a.created_at DESC LIMIT 10`)
      .bind(u.id, p.org_id, a.id).all<{ id: string; stage: string; title: string }>(),
    a.seen_by ? db.prepare("SELECT COALESCE(NULLIF(name, ''), 'un coleg') AS name FROM users WHERE id = ?").bind(a.seen_by).first<{ name: string }>() : Promise.resolve(null),
    a.opened_by ? db.prepare("SELECT COALESCE(NULLIF(name, ''), 'un coleg') AS name FROM users WHERE id = ?").bind(a.opened_by).first<{ name: string }>() : Promise.resolve(null),
  ]);
  const answers = J<Record<string, string>>(a.answers, {});
  const cand: Cand = { legit: !!u.anevar_no?.trim(), specs: specList(u.specs), years: a.years ?? prof?.years ?? null, driving: a.driving != null ? !!a.driving : prof ? !!prof.driving : null, answers };
  const m = matchOf(p, cand);
  const hist = a.share_collab ? await collabHistory(db, u.id, adm.map((x) => x.id)) : null;
  const d = prof ? km(prof, p) : null;
  // the history of the application, from its own dates and the interview cards
  const log: { at: string; text: string }[] = [{ at: a.created_at, text: "Aplicat" }];
  if (a.seen_at) log.push({ at: a.seen_at, text: `Văzută${seenBy ? ` de ${seenBy.name}` : ""}` });
  if (a.opened_at) log.push({ at: a.opened_at, text: `Conversație deschisă${openedBy ? ` de ${openedBy.name}` : ""}` });
  for (const x of msgs) {
    if (x.kind === "slot" && x.meta) log.push({ at: x.at, text: `Interviu propus · ${interviewText(x.meta as never)}${x.meta.state === "accepted" ? " · acceptat" : x.meta.state === "replaced" ? " · înlocuit" : " · așteaptă răspunsul"}` });
    if (x.kind === "reject") log.push({ at: x.at, text: "Răspuns trimis: cerere închisă" });
    if (x.kind === "hire") log.push({ at: x.at, text: "Invitație în birou trimisă" });
  }
  if (a.stage === "retras") log.push({ at: a.updated_at, text: "Retrasă de candidat" });
  log.sort((x, y) => x.at.localeCompare(y.at));
  const [org, open] = await Promise.all([
    db.prepare("SELECT seats FROM orgs WHERE id = ?").bind(p.org_id).first<{ seats: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM job_applications WHERE post_id = ? AND id <> ? AND stage IN ('nou', 'discutie', 'interviu', 'oferta')").bind(p.id, a.id).first<{ n: number }>(),
  ]);
  return {
    post: { id: p.id, title: p.title, status: p.status, questions: p.questions, car: p.car, org_id: p.org_id, confidential: !!p.confidential, county: p.county },
    seats: { used: await seatsUsed(db, p.org_id), total: org?.seats ?? 0 }, openOthers: open?.n ?? 0,
    app: {
      id: a.id, stage: a.stage, message: a.stage === "retras" ? null : a.message, answers, available: a.available, available_note: a.available_note, expect: a.expect,
      cv: a.cv_key ? { name: a.cv_name || "CV.pdf", size: a.cv_size ?? 0 } : null, created_at: a.created_at, seen_at: a.seen_at, opened_at: a.opened_at,
      interview_at: a.interview_at, interview_place: a.interview_place, hire_kind: a.hire_kind, hire_state: await hireStateOf(db, a), years: cand.years, driving: cand.driving,
      about: a.about, share_collab: !!a.share_collab, share_insp: !!a.share_insp,
    },
    person: {
      id: u.id, name: u.name, init: initials(u.name), avatar: !!u.has_avatar, legit: u.anevar_no, verified: !!verified, specs: specList(u.specs), county: u.county,
      city: prof?.city ?? null, dist: d == null ? null : Math.round(d), phone: a.opened_at ? u.phone : null,
      experience: J<{ firm: string; role: string; period: string }[]>(prof?.experience, []).filter((e) => e && typeof e === "object").slice(0, 8),
      about: prof?.about ?? null, skills: arr(prof?.skills ?? "[]"),
    },
    match: m, history: hist, insp: a.share_insp ? await inspDone(db, u.id) : null,
    team: { stars: stars.results, mine: stars.results.find((s) => s.user_id === c.user.id)?.stars ?? 0, notes: notes.results },
    log, messages: msgs, others: others.results,
  };
}
export type Candidate = NonNullable<Awaited<ReturnType<typeof candidate>>>;
export type PostView = NonNullable<Awaited<ReturnType<typeof postView>>>;
export type MyApp = NonNullable<Awaited<ReturnType<typeof myApplication>>>;

/* ---------- publishing ---------- */

/** The ad's fields from the form (a draft may be incomplete; publish() checks what is required). */
function readPost(b: Record<string, unknown>, cur: JobPost | null, admins: string[]) {
  const v = (k: string) => (b[k] !== undefined ? b[k] : (cur as Record<string, unknown> | null)?.[k]);
  let pmin = int(v("pay_min"), 0, 1_000_000), pmax = int(v("pay_max"), 0, 1_000_000);
  if (pmin != null && pmax != null && pmin > pmax) [pmin, pmax] = [pmax, pmin];
  const qs = (Array.isArray(v("questions")) ? (v("questions") as unknown[]) : []).slice(0, MAX_QUESTIONS).map((q, i) => {
    const o = (q ?? {}) as Record<string, unknown>;
    const type = o.type === "short" ? "short" : "yesno";
    return { id: typeof o.id === "string" && /^[\w-]{1,20}$/.test(o.id) ? o.id : `q${i + 1}`, text: clean(o.text, 160), type,
      expected: type === "yesno" && (o.expected === "da" || o.expected === "nu") ? o.expected : null } as Question;
  }).filter((q) => q.text);
  const ids = new Set<string>();
  for (const q of qs) { while (ids.has(q.id)) q.id = `${q.id}x`; ids.add(q.id); }
  const role = pick(v("role"), Object.keys(JOB_ROLES), "evaluator");
  return {
    title: clean(v("title"), 120), role, relation: pick(v("relation"), Object.keys(RELATIONS), "full"), seats: int(v("seats"), 1, 50) ?? 1,
    county: COUNTIES.includes(String(v("county"))) ? String(v("county")) : null, city: clean(v("city"), 80) || null,
    field_counties: picks(v("field_counties"), COUNTIES, 10), schedule: picks(v("schedule"), Object.keys(SCHEDULES), 3),
    specs_req: picks(v("specs_req"), JOB_SPECS, 8), specs_plus: picks(v("specs_plus"), JOB_SPECS, 8),
    anevar_kind: pick(v("anevar_kind"), Object.keys(ANEVAR_KINDS), role === "inspector" || role === "asistent" ? "fara" : role === "stagiar" ? "stagiar" : "titular"),
    years_min: YEARS_MIN.some(([n]) => n === Number(v("years_min"))) ? Number(v("years_min")) : 0,
    work_types: [...new Set(arr(v("work_types")).map((x) => clean(x, 50)).filter(Boolean))].slice(0, 12), volume: clean(v("volume"), 120) || null,
    car: picks(v("car"), Object.keys(CAR), 3), other_req: clean(v("other_req"), 240) || null,
    pay_kind: pick(v("pay_kind"), Object.keys(PAY_KINDS), "lunar"), pay_min: pmin, pay_max: pmax, pay_net: v("pay_net") === false || v("pay_net") === 0 ? 0 : 1,
    pay_show: v("pay_show") === false || v("pay_show") === 0 ? 0 : 1,
    benefits: [...new Set(arr(v("benefits")).map((x) => clean(x, 60)).filter(Boolean))].slice(0, 12),
    start_kind: v("start_kind") === "date" ? "date" : "asap", start_on: isDay(v("start_on")) ? String(v("start_on")) : null,
    about: text(v("about"), 1500) || null, description: text(v("description"), 5000) || null, questions: qs,
    cv: pick(v("cv"), Object.keys(CV_MODES), "optional"), deadline: isDay(v("deadline")) ? String(v("deadline")) : null,
    receivers: arr(v("receivers")).filter((x) => admins.includes(x)).slice(0, 20), digest: v("digest") === "daily" ? "daily" : "each",
    confidential: v("confidential") === true || v("confidential") === 1 ? 1 : 0,
  };
}
type PostFields = ReturnType<typeof readPost>;
const COLS: (keyof PostFields)[] = ["title", "role", "relation", "seats", "county", "city", "field_counties", "schedule", "specs_req", "specs_plus", "anevar_kind", "years_min",
  "work_types", "volume", "car", "other_req", "pay_kind", "pay_min", "pay_max", "pay_net", "pay_show", "benefits", "start_kind", "start_on", "about", "description", "questions",
  "cv", "deadline", "receivers", "digest", "confidential"];
const dbVal = (x: unknown) => (Array.isArray(x) ? JSON.stringify(x) : x ?? null);

/** Creates or updates a draft ("Salvează ciorna", the form's autosave). A published ad is changed with edit. */
export async function saveDraft(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const acc = await publishAccess(db, c);
  if (!acc.ok || !c.org) return fail(accessText(acc));
  const cur = b.id ? await postRow(db, b.id) : null;
  if (b.id && (!cur || cur.org_id !== c.org.id)) return fail("Anunțul nu mai există.");
  if (cur && cur.status !== "ciorna") return editPost(db, c, b);
  const admins = (await firmAdmins(db, c.org.id)).map((a) => a.id);
  const f = readPost(b, cur, admins);
  const t = now();
  if (cur) {
    await db.prepare(`UPDATE job_posts SET ${COLS.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).bind(...COLS.map((k) => dbVal(f[k])), t, cur.id).run();
    return { ok: true as const, id: cur.id };
  }
  const id = uuid();
  await db.prepare(`INSERT INTO job_posts (id, org_id, created_by, ${COLS.join(", ")}, status, test, created_at, updated_at) VALUES (?, ?, ?, ${marks(COLS.length)}, 'ciorna', ?, ?, ?)`)
    .bind(id, c.org.id, c.user.id, ...COLS.map((k) => dbVal(f[k])), await testFlag(db), t, t).run();
  return { ok: true as const, id };
}

export function accessText(a: PublishAccess) {
  switch (a.kind) {
    case "module": return "Angajarea nu este deschisă pentru contul tău.";
    case "noOrg": return "Contul tău nu face parte dintr-o firmă.";
    case "noOffice": return "Anunțurile de angajare le publică birourile de evaluare (Firma mea). Activează funcția de birou din Contul meu.";
    case "noAdmin": return "Doar titularul și administratorii firmei publică anunțuri de angajare.";
    case "plan": return "Anunțurile de angajare sunt în abonamentul Birou. Scrie-ne la office@uvalo.ro ca să-l activezi.";
    default: return "";
  }
}
const missing = (f: PostFields) => [
  !f.title && "titlul", !f.county && "județul biroului", (!f.description || f.description.length < 40) && "descrierea postului (cel puțin câteva rânduri)",
].filter(Boolean) as string[];

/** "Publică anunțul": checks the ad, the active-ads limit, then tells the valuers whose alerts match. */
export async function publish(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const acc = await publishAccess(db, c);
  if (!acc.ok || !c.org) return fail(accessText(acc));
  const saved = await saveDraft(db, c, b);
  if ("error" in saved) return saved;
  const p = await postRow(db, saved.id);
  if (!p || p.status !== "ciorna") return fail("Anunțul este deja publicat.");
  const lack = missing(p as unknown as PostFields);
  if (lack.length) return fail(`Mai completează: ${lack.join(", ")}.`);
  if (acc.limit && acc.active >= acc.limit) return fail(`Firma are deja ${acc.active} anunțuri active, cât permite abonamentul. Închide sau pune pe pauză unul ca să-l publici pe acesta.`);
  const today = todayRoJ();
  const deadline = p.deadline && p.deadline >= today ? (p.deadline > shiftDay(today, 90) ? shiftDay(today, 90) : p.deadline) : shiftDay(today, 30);
  const where = p.city && p.county ? await placeOf(p.city, p.county).catch(() => null) : null;
  const t = now();
  await db.prepare(`UPDATE job_posts SET status = 'activ', published_at = ?, deadline = ?, receivers = ?, lat = ?, lng = ?, expire_asked_at = NULL, updated_at = ? WHERE id = ?`)
    .bind(t, deadline, JSON.stringify(p.receivers.length ? p.receivers : [c.user.id]), where?.lat ?? null, where?.lng ?? null, t, p.id).run();
  await audit(db, c.user.id, "job.publish", "job", p.id, p.title);
  const notified = await tellAlerts(db, { ...p, deadline, status: "activ" }, c.org.name);
  return { ok: true as const, id: p.id, notified };
}

/** The valuers whose alerts match a new ad (county / field, role, relation), minus the firm's own people. */
async function alertMatches(db: D1Database, p: JobPost) {
  const { results } = await db.prepare(`SELECT a.user_id, a.counties, a.roles, a.relations, a.push, a.email, u.anevar_no FROM job_alerts a JOIN users u ON u.id = a.user_id
    WHERE u.status = 'active' AND a.user_id NOT IN (SELECT user_id FROM memberships WHERE org_id = ? AND status = 'active') LIMIT 5000`).bind(p.org_id)
    .all<{ user_id: string; counties: string; roles: string; relations: string; push: number; email: number; anevar_no: string | null }>();
  return results.filter((r) => visibleTo(p, !!r.anevar_no?.trim()) && inAlerts(p, { counties: arr(r.counties), roles: arr(r.roles), relations: arr(r.relations), push: r.push, email: r.email }));
}
/** How many valuers an ad would reach now ("Cine e anunțat"), counted, not guessed. */
export async function reachOf(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  if (!c.org) return 0;
  const f = readPost(b, null, []);
  return (await alertMatches(db, { ...(f as unknown as JobPost), org_id: c.org.id })).length;
}
async function tellAlerts(db: D1Database, p: JobPost, orgName: string) {
  const list = await alertMatches(db, p);
  const ok = new Set(await allowedIds(db, list.map((r) => r.user_id)));
  const test = (p as JobPost & { test?: number }).test ?? 0;
  const firm = firmLabel(orgName, p.county, !!p.confidential);
  const body = `Post nou: „${p.title}” · ${firm}${p.city ? ` · ${p.city}` : ""}`;
  let n = 0;
  for (const r of list) {
    if (!ok.has(r.user_id)) continue;
    await notif(db, r.user_id, "job_new", body, { view: "jobs", sub: "post", id: p.id }, test);
    n++;
  }
  const pushIds = list.filter((r) => ok.has(r.user_id) && r.push).map((r) => r.user_id);
  if (pushIds.length) await later(push(db, pushIds, { title: "Post nou în alertele tale", body: short(`${p.title} · ${firm}`), url: `/?collab=jobs&job=${p.id}`, tag: `job-${p.id}` }));
  return n;
}

/** Changing a published ad: the text, the benefits, the deadline and the rest; the role and the relation stay (the applications were made on them). */
export async function editPost(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const p = await postRow(db, b.id);
  if (!p || !canFirm(c, p.org_id)) return fail("Anunțul nu mai există.");
  if (p.status === "ocupat" || p.status === "inchis") return fail("Anunțul este închis.");
  const admins = (await firmAdmins(db, p.org_id)).map((a) => a.id);
  const f = readPost({ ...b, role: p.role, relation: p.relation }, p, admins);
  const hasApps = !!(await db.prepare("SELECT 1 AS x FROM job_applications WHERE post_id = ? LIMIT 1").bind(p.id).first());
  if (hasApps) f.questions = p.questions; // the answers already sent were given to these questions
  const lack = missing(f);
  if (lack.length) return fail(`Mai completează: ${lack.join(", ")}.`);
  const today = todayRoJ();
  if (!f.deadline) f.deadline = p.deadline;
  if (f.deadline && f.deadline < today && f.deadline !== p.deadline) return fail("Termenul de aplicare nu poate fi în trecut.");
  if (f.deadline && f.deadline > shiftDay(today, 90)) f.deadline = shiftDay(today, 90);
  const cols = COLS.filter((k) => k !== "role" && k !== "relation");
  const moved = f.deadline !== p.deadline;
  await db.prepare(`UPDATE job_posts SET ${cols.map((k) => `${k} = ?`).join(", ")}${moved ? ", expire_asked_at = NULL" : ""}, updated_at = ? WHERE id = ?`)
    .bind(...cols.map((k) => dbVal(f[k])), now(), p.id).run();
  return { ok: true as const, id: p.id };
}

export async function deleteDraft(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const p = await postRow(db, b.id);
  if (!p || !canFirm(c, p.org_id)) return fail("Anunțul nu mai există.");
  if (p.status !== "ciorna") return fail("Doar ciornele se șterg. Un anunț publicat se închide.");
  await db.prepare("DELETE FROM job_posts WHERE id = ?").bind(p.id).run();
  return { ok: true as const };
}

/** Closes the open applications of an ad with an automatic, polite answer (the ad was filled or closed). */
async function closeOpen(db: D1Database, p: JobPost & { test: number }, orgName: string, why: "ocupat" | "inchis", except?: string) {
  const { results } = await db.prepare(`SELECT * FROM job_applications WHERE post_id = ? AND stage IN ('nou', 'discutie', 'interviu', 'oferta')`).bind(p.id).all<AppRow>();
  const t = now();
  const ok = new Set(await allowedIds(db, results.map((a) => a.user_id)));
  for (const a of results) {
    if (a.id === except) continue;
    const firm = firmLabel(orgName, p.county, !!p.confidential && !a.opened_at);
    const body = why === "ocupat" ? rejectText("ocupat", p.title, firm) : `Mulțumim pentru interesul arătat postului „${p.title}”. ${firm} a închis anunțul fără să mai continue selecția. Îți dorim succes!`;
    await insertMsg(db, a, null, "firm", body, "reject", { auto: 1, why });
    await db.prepare("UPDATE job_applications SET stage = 'inchis', reply_kind = ?, decided_at = ?, updated_at = ? WHERE id = ?").bind(why, t, t, a.id).run();
    if (ok.has(a.user_id)) await notif(db, a.user_id, "job_closed", `Cerere închisă: „${p.title}” · ${why === "ocupat" ? "postul a fost ocupat" : "anunțul a fost închis"}`, { view: "jobs", sub: "app", id: a.id }, a.test);
  }
  const told = results.filter((a) => a.id !== except && ok.has(a.user_id));
  const ids = told.map((a) => a.user_id);
  if (ids.length) await later((async () => {
    await push(db, ids, { title: "Răspuns la cererea ta", body: short(`„${p.title}”: ${why === "ocupat" ? "postul a fost ocupat" : "anunțul a fost închis"}`), url: "/?collab=jobs&tab=mine", tag: `job-${p.id}` });
    await mailAnswers(db, told.map((a) => ({ user_id: a.user_id, app_id: a.id })), p.title, firmLabel(orgName, p.county, !!p.confidential));
  })());
  return ids.length;
}

/** Pune pe pauză / Reia / Postul e ocupat / Închide. Closing answers everyone left on the list. */
export async function setStatus(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const p = await postRow(db, b.id);
  if (!p || !canFirm(c, p.org_id)) return fail("Anunțul nu mai există.");
  const to = String(b.to ?? "");
  const t = now();
  const org = await db.prepare("SELECT name FROM orgs WHERE id = ?").bind(p.org_id).first<{ name: string }>();
  if (to === "pauza") {
    if (p.status !== "activ") return fail("Doar un anunț activ se pune pe pauză.");
    await db.prepare("UPDATE job_posts SET status = 'pauza', updated_at = ? WHERE id = ?").bind(t, p.id).run();
    return { ok: true as const };
  }
  if (to === "activ") {
    if (p.status !== "pauza") return fail("Anunțul nu este pe pauză.");
    const today = todayRoJ();
    const deadline = p.deadline && p.deadline >= today ? p.deadline : shiftDay(today, 30);
    await db.prepare("UPDATE job_posts SET status = 'activ', deadline = ?, expire_asked_at = CASE WHEN ? <> COALESCE(deadline, '') THEN NULL ELSE expire_asked_at END, updated_at = ? WHERE id = ?")
      .bind(deadline, deadline, t, p.id).run();
    return { ok: true as const };
  }
  if (to === "ocupat" || to === "inchis") {
    if (p.status !== "activ" && p.status !== "pauza") return fail("Anunțul nu este deschis.");
    await db.prepare("UPDATE job_posts SET status = ?, close_reason = ?, closed_at = ?, updated_at = ? WHERE id = ?").bind(to, to, t, t, p.id).run();
    const n = await closeOpen(db, p, org?.name ?? "", to);
    await audit(db, c.user.id, `job.${to}`, "job", p.id, p.title);
    return { ok: true as const, answered: n };
  }
  return fail("Acțiune necunoscută.");
}

/** "Prelungește": a new deadline (at most 90 days ahead); the expiry question starts again. */
export async function extendPost(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const p = await postRow(db, b.id);
  if (!p || !canFirm(c, p.org_id)) return fail("Anunțul nu mai există.");
  if (p.status !== "activ" && p.status !== "pauza") return fail("Anunțul nu este deschis.");
  const today = todayRoJ();
  const d = isDay(b.deadline) ? String(b.deadline) : shiftDay(today, 30);
  if (d < today) return fail("Alege o dată din viitor.");
  await db.prepare("UPDATE job_posts SET deadline = ?, expire_asked_at = NULL, updated_at = ? WHERE id = ?").bind(d > shiftDay(today, 90) ? shiftDay(today, 90) : d, now(), p.id).run();
  return { ok: true as const };
}

/* ---------- the candidate: alerts, saved ads, the CV, applying ---------- */

export async function saveAlerts(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const v = { counties: picks(b.counties, COUNTIES, 42), roles: picks(b.roles, Object.keys(JOB_ROLES), 5), relations: picks(b.relations, ["angajat", "colaborator"], 2),
    push: b.push === false ? 0 : 1, email: b.email ? 1 : 0 };
  if (b.off) { await db.prepare("DELETE FROM job_alerts WHERE user_id = ?").bind(c.user.id).run(); return { ok: true as const }; }
  await db.prepare(`INSERT INTO job_alerts (user_id, counties, roles, relations, push, email, test) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET counties = excluded.counties, roles = excluded.roles, relations = excluded.relations, push = excluded.push, email = excluded.email, updated_at = ?`)
    .bind(c.user.id, JSON.stringify(v.counties), JSON.stringify(v.roles), JSON.stringify(v.relations), v.push, v.email, await testFlag(db), now()).run();
  return { ok: true as const };
}

export async function toggleSaved(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const id = String(b.id ?? "");
  if (!id) return fail("Anunțul nu mai există.");
  if (b.on === false) await db.prepare("DELETE FROM job_saved WHERE user_id = ? AND post_id = ?").bind(c.user.id, id).run();
  else await db.prepare("INSERT OR IGNORE INTO job_saved (user_id, post_id) SELECT ?, id FROM job_posts WHERE id = ?").bind(c.user.id, id).run();
  return { ok: true as const };
}

/** A PDF of at most 5 MB (the first bytes say %PDF). */
async function pdfOf(f: File | null): Promise<{ error: string } | { buf: ArrayBuffer; name: string; size: number } | null> {
  if (!f || !f.size) return null;
  if (f.size > CV_MAX) return { error: "CV-ul are mai mult de 5 MB. Trimite un PDF mai mic." };
  const buf = await f.arrayBuffer();
  if (new TextDecoder().decode(new Uint8Array(buf.slice(0, 5))) !== "%PDF-") return { error: "CV-ul trebuie să fie un fișier PDF." };
  const name = (f.name || "CV.pdf").replace(/[\\/:*?"<>|]+/g, " ").slice(0, 120);
  return { buf, name: /\.pdf$/i.test(name) ? name : `${name}.pdf`, size: f.size };
}

/** The CV kept in the account ("Adaugă CV-ul"): every application gets its own copy of it. */
export async function saveCv(db: D1Database, c: Ctx, f: File | null) {
  const bucket = await getFiles();
  if (!bucket) return fail("Stocarea fișierelor nu este disponibilă.");
  const pdf = await pdfOf(f);
  if (!pdf) return fail("Alege un fișier PDF.");
  if ("error" in pdf) return fail(pdf.error);
  const key = `jobs/cv/${c.user.id}.pdf`;
  const prev = await db.prepare("SELECT cv_key FROM job_cv WHERE user_id = ?").bind(c.user.id).first<{ cv_key: string }>();
  await bucket.put(key, pdf.buf, { httpMetadata: { contentType: "application/pdf" } });
  await db.prepare(`INSERT INTO job_cv (user_id, cv_key, name, size, uploaded_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET cv_key = excluded.cv_key, name = excluded.name, size = excluded.size, uploaded_at = excluded.uploaded_at`).bind(c.user.id, key, pdf.name, pdf.size, now()).run();
  // after two accounts were joined the row may point to the other account's file: it is not left behind
  if (prev && prev.cv_key !== key) await bucket.delete(prev.cv_key).catch(() => {});
  return { ok: true as const, cv: { name: pdf.name, size: pdf.size } };
}
export async function deleteCv(db: D1Database, c: Ctx) {
  const r = await db.prepare("SELECT cv_key FROM job_cv WHERE user_id = ?").bind(c.user.id).first<{ cv_key: string }>();
  if (r) { const bucket = await getFiles(); await bucket?.delete(r.cv_key).catch(() => {}); }
  await db.prepare("DELETE FROM job_cv WHERE user_id = ?").bind(c.user.id).run();
  return { ok: true as const };
}

/** The CV file: the account's own (me), or an application's (the candidate, the firm's administrators, UVALO administrators). */
export async function cvFile(db: D1Database, c: Ctx, q: { app?: string | null; me?: boolean }) {
  const bucket = await getFiles();
  if (!bucket) return null;
  let key: string | null = null, name = "CV.pdf";
  if (q.me) {
    const r = await db.prepare("SELECT cv_key, name FROM job_cv WHERE user_id = ?").bind(c.user.id).first<{ cv_key: string; name: string | null }>();
    if (r) { key = r.cv_key; name = r.name || name; }
  } else if (q.app) {
    const a = await appRow(db, q.app);
    if (!a?.cv_key) return null;
    const p = await postRow(db, a.post_id);
    if (!p || !(a.user_id === c.user.id || canFirm(c, p.org_id))) return null;
    key = a.cv_key; name = a.cv_name || name;
  }
  if (!key) return null;
  const obj = await bucket.get(key);
  return obj ? { obj, name } : null;
}

/** "Trimite cererea": the message, the answers, what the candidate declared, the CV (the account's copy or a new file), the availability. */
export async function apply(db: D1Database, c: Ctx, b: Record<string, unknown>, file: File | null) {
  const p = await postRow(db, b.post_id);
  if (!p) return fail("Anunțul nu mai există.");
  const legit = !!c.user.anevar_no?.trim();
  const today = todayRoJ();
  if (p.status !== "activ" || p.hidden_at) return fail("Anunțul nu mai primește cereri.");
  if (p.deadline && p.deadline < today) return fail("Termenul de aplicare a trecut.");
  if (!visibleTo(p, legit)) return fail("Postul cere legitimație ANEVAR de membru titular.");
  if (await db.prepare("SELECT 1 AS x FROM memberships WHERE org_id = ? AND user_id = ? AND status = 'active'").bind(p.org_id, c.user.id).first()) return fail("Faci parte din firma care a publicat anunțul.");
  if (await db.prepare("SELECT 1 AS x FROM job_applications WHERE post_id = ? AND user_id = ? AND stage <> 'retras'").bind(p.id, c.user.id).first()) return fail("Ai aplicat deja la acest post.");
  const s = await jobSettings(db);
  const day = (await db.prepare("SELECT COUNT(*) AS n FROM job_applications WHERE user_id = ? AND created_at > ?").bind(c.user.id, new Date(Date.now() - 864e5).toISOString()).first<{ n: number }>())?.n ?? 0;
  if (day >= s.daily_apps) return fail(`Poți trimite cel mult ${s.daily_apps} cereri pe zi. Încearcă din nou mâine.`);
  // the answers: Da / Nu for the yes-no questions (and "Ai mașină proprie?" when the ad asks for one), a short text for the others
  const raw = (b.answers && typeof b.answers === "object" ? b.answers : J<Record<string, unknown>>(typeof b.answers === "string" ? b.answers : null, {})) as Record<string, unknown>;
  const answers: Record<string, string> = {};
  for (const q of p.questions) {
    const v = raw[q.id];
    if (q.type === "yesno") { if (v !== "da" && v !== "nu") return fail(`Răspunde la întrebarea „${q.text}”.`); answers[q.id] = v; }
    else { const t = clean(v, 240); if (t) answers[q.id] = t; }
  }
  if (p.car.includes("proprie")) { if (raw._car !== "da" && raw._car !== "nu") return fail("Răspunde la întrebarea „Ai mașină proprie?”."); answers._car = String(raw._car); }
  const bool = (x: unknown) => x === true || x === "1" || x === 1 || x === "true";
  const years = YEARS.includes(String(b.years)) ? String(b.years) : null;
  // the CV: a new file, the account's copy, or none
  const bucket = await getFiles();
  const id = uuid();
  let cv: { key: string; name: string; size: number } | null = null;
  const pdf = await pdfOf(file);
  if (pdf && "error" in pdf) return fail(pdf.error);
  if (pdf && bucket) {
    const key = `jobs/${p.id}/${id}.pdf`;
    await bucket.put(key, pdf.buf, { httpMetadata: { contentType: "application/pdf" } });
    cv = { key, name: pdf.name, size: pdf.size };
    if (bool(b.keep_cv)) await saveCv(db, c, file);
  } else if (b.cv === "profile" && bucket) {
    const own = await db.prepare("SELECT cv_key, name, size FROM job_cv WHERE user_id = ?").bind(c.user.id).first<{ cv_key: string; name: string | null; size: number | null }>();
    const obj = own ? await bucket.get(own.cv_key) : null;
    if (obj && own) {
      const key = `jobs/${p.id}/${id}.pdf`;
      await bucket.put(key, await obj.arrayBuffer(), { httpMetadata: { contentType: "application/pdf" } });
      cv = { key, name: own.name || "CV.pdf", size: own.size ?? 0 };
    }
  }
  if (p.cv === "cerut" && !cv) return fail("Firma cere CV-ul: atașează un PDF.");
  const test = p.test || (await testFlag(db));
  await db.prepare(`INSERT INTO job_applications (id, post_id, user_id, message, answers, years, driving, about, cv_key, cv_name, cv_size, share_collab, share_insp, available,
      available_note, expect, stage, last_at, test) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nou', ?, ?)`)
    .bind(id, p.id, c.user.id, text(b.message, 1500) || null, JSON.stringify(answers), years, b.driving === undefined ? null : bool(b.driving) ? 1 : 0, text(b.about, 600) || null,
      cv?.key ?? null, cv?.name ?? null, cv?.size ?? null, bool(b.share_collab) ? 1 : 0, bool(b.share_insp) ? 1 : 0, pick(b.available, Object.keys(AVAIL), "imediat"),
      clean(b.available_note, 80) || null, clean(b.expect, 120) || null, now(), test).run();
  // the receivers: in the app at once; push and email for "La fiecare cerere" (the daily summary goes at 8:00)
  const m = matchOf(p, { legit, specs: specList(c.user.specs), years, driving: b.driving === undefined ? null : bool(b.driving), answers });
  const who = nameOf(c.user);
  const recv = await receiversOf(db, p);
  const ok = new Set(await allowedIds(db, recv.map((r) => r.id)));
  const line = `${who} a aplicat la „${p.title}”${m.total ? ` · îndeplinește ${m.met} din ${m.total} cerințe` : ""}`;
  for (const r of recv) if (ok.has(r.id)) await notif(db, r.id, "job_app", line, { view: "jobs", sub: "cand", id }, test);
  if (p.digest === "each") {
    const to = recv.filter((r) => ok.has(r.id));
    await later((async () => {
      await push(db, to.map((r) => r.id), { title: "Cerere nouă", body: short(line), url: `/?collab=jobs&cand=${id}`, tag: `jobapp-${id}` });
      for (const r of to) await mail(r.email, `Cerere nouă: ${who} · ${p.title}`, `${who} a aplicat la „${p.title}”`,
        P(`Bună ziua, ${esc(greetName(r.name))}!`) + P(`<b>${esc(who)}</b> a aplicat la postul <b>${esc(p.title)}</b>${m.total ? ` și îndeplinește <b>${m.met} din ${m.total}</b> cerințe` : ""}.`)
        + P("Profilul, răspunsurile și CV-ul le vezi în UVALO, la Colaborări → Angajare → Anunțurile firmei."), `/colaborari?view=jobs&cand=${id}`, "Vezi cererea →");
    })());
  }
  return { ok: true as const, id };
}

/** The statements of a withdrawal: the conversation, the team's notes and stars go; the application keeps only its stage ("Retrasă"). */
const withdrawSql = (db: D1Database, id: string, t: string) => [
  db.prepare("DELETE FROM job_messages WHERE app_id = ?").bind(id),
  db.prepare("DELETE FROM job_notes WHERE app_id = ?").bind(id),
  db.prepare("DELETE FROM job_stars WHERE app_id = ?").bind(id),
  db.prepare(`UPDATE job_applications SET stage = 'retras', message = NULL, answers = '{}', about = NULL, expect = NULL, available_note = NULL, cv_key = NULL, cv_name = NULL,
    cv_size = NULL, share_collab = 0, share_insp = 0, decided_at = ?, updated_at = ? WHERE id = ?`).bind(t, t, id),
];

/** "Retrage cererea": the content and the CV are deleted at once; the firm sees "Retrasă"; the person may apply again. */
export async function withdraw(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const a = await appRow(db, b.id);
  if (!a || a.user_id !== c.user.id) return fail("Cererea nu mai există.");
  if (!OPEN_STAGES.includes(a.stage)) return fail(a.stage === "angajat" ? "Răspunde la invitația în birou din cerere." : "Cererea este deja închisă.");
  if (a.cv_key) { const bucket = await getFiles(); await bucket?.delete(a.cv_key).catch(() => {}); }
  await db.batch(withdrawSql(db, a.id, now()));
  return { ok: true as const };
}

/**
 * The account is closed ("Contul meu" → "Închide contul"): the open applications are withdrawn as at "Retrage cererea"
 * (content, conversation and CVs deleted; the firm sees "Retrasă"), the alerts stop, the CV kept in the account is deleted,
 * and the ads the person runs alone (no other administrator left in the firm) close with the polite answer to the candidates.
 */
export async function jobsOnClose(db: D1Database, userId: string) {
  const { results: apps } = await db.prepare(`SELECT id, cv_key FROM job_applications WHERE user_id = ? AND stage IN (${marks(OPEN_STAGES.length)})`)
    .bind(userId, ...OPEN_STAGES).all<{ id: string; cv_key: string | null }>();
  const cv = await db.prepare("SELECT cv_key FROM job_cv WHERE user_id = ?").bind(userId).first<{ cv_key: string }>();
  const keys = [...apps.map((a) => a.cv_key), cv?.cv_key].filter((k): k is string => !!k);
  if (keys.length) { const bucket = await getFiles(); for (const k of keys) await bucket?.delete(k).catch(() => {}); }
  const t = now();
  await db.batch([
    db.prepare("UPDATE job_alerts SET push = 0, email = 0, updated_at = ? WHERE user_id = ?").bind(t, userId),
    db.prepare("DELETE FROM job_cv WHERE user_id = ?").bind(userId),
    ...apps.flatMap((a) => withdrawSql(db, a.id, t)),
  ]);
  const { results: alone } = await db.prepare(`SELECT p.*, o.name AS org_name FROM job_posts p JOIN orgs o ON o.id = p.org_id WHERE p.created_by = ?1 AND p.status IN ('activ', 'pauza')
      AND NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = p.org_id AND m.user_id <> ?1 AND m.status = 'active'
        AND m.role IN ('owner', 'admin') AND u.status = 'active')`).bind(userId).all<PostRow & { org_name: string }>();
  for (const r of alone) {
    await db.prepare("UPDATE job_posts SET status = 'inchis', close_reason = 'inchis', closed_at = ?, updated_at = ? WHERE id = ?").bind(t, t, r.id).run();
    await closeOpen(db, parsePost(r), r.org_name, "inchis");
  }
  return { withdrawn: apps.length, closed: alone.length };
}

/* ---------- the firm: the conversation, stages, answers, interview, notes, hiring ---------- */

async function firmApp(db: D1Database, c: Ctx, id: unknown) {
  const a = await appRow(db, id);
  if (!a) return null;
  const p = await postRow(db, a.post_id);
  if (!p || !canFirm(c, p.org_id)) return null;
  const org = await db.prepare("SELECT name FROM orgs WHERE id = ?").bind(p.org_id).first<{ name: string }>();
  return { a, p, orgName: org?.name ?? "" };
}
const candGo = (id: string) => ({ view: "jobs", sub: "app", id });

/** "Deschide conversația": the candidate is told, sees the firm's name (confidential ads) and the firm sees the phone. */
async function openConv(db: D1Database, c: Ctx, x: NonNullable<Awaited<ReturnType<typeof firmApp>>>, quiet = false) {
  const { a, p, orgName } = x;
  if (a.opened_at) return false;
  const t = now();
  await db.prepare(`UPDATE job_applications SET opened_at = ?, opened_by = ?, seen_at = COALESCE(seen_at, ?), seen_by = COALESCE(seen_by, ?),
      stage = CASE WHEN stage = 'nou' THEN 'discutie' ELSE stage END, updated_at = ? WHERE id = ?`).bind(t, c.user.id, t, c.user.id, t, a.id).run();
  a.opened_at = t;
  if (a.stage === "nou") a.stage = "discutie";
  await insertMsg(db, a, null, "sys", `${orgName} a deschis conversația.`);
  if (!quiet && (await allowedIds(db, [a.user_id])).length) {
    await notif(db, a.user_id, "job_open", `${orgName} ți-a deschis conversația pentru „${p.title}”`, candGo(a.id), a.test);
    await later(push(db, [a.user_id], { title: "Cererea ta e în discuție", body: short(`${orgName} · ${p.title}`), url: `/?collab=jobs&app=${a.id}`, tag: `jobc-${a.id}` }));
  }
  return true;
}

export async function openChat(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const x = await firmApp(db, c, b.app_id);
  if (!x) return fail("Cererea nu mai există.");
  if (x.a.stage === "retras") return fail("Candidatul și-a retras cererea.");
  await openConv(db, c, x);
  const ph = await db.prepare("SELECT phone FROM users WHERE id = ?").bind(x.a.user_id).first<{ phone: string | null }>();
  return { ok: true as const, phone: ph?.phone ?? null };
}

/** A message, from either side (the candidate only after the firm opened the conversation). */
export async function sendMessage(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const body = text(b.body, 3000);
  if (!body) return fail("Scrie mesajul.");
  const a = await appRow(db, b.app_id);
  if (!a || a.stage === "retras") return fail("Cererea nu mai există.");
  const p = await postRow(db, a.post_id);
  if (!p) return fail("Cererea nu mai există.");
  if (a.user_id === c.user.id) {
    if (!a.opened_at) return fail("Poți scrie după ce firma îți deschide conversația.");
    await insertMsg(db, a, c.user.id, "cand", body);
    const recv = await receiversOf(db, p);
    const opener = a.opened_by ? [a.opened_by] : [];
    const ids = await allowedIds(db, [...recv.map((r) => r.id), ...opener]);
    for (const id of ids) await notif(db, id, "job_msg", `${nameOf(c.user)}: ${short(body, 90)}`, { view: "jobs", sub: "cand", id: a.id }, a.test);
    await later(push(db, ids, { title: `Mesaj de la ${nameOf(c.user)}`, body: short(body), url: `/?collab=jobs&cand=${a.id}`, tag: `jobm-${a.id}` }));
    return { ok: true as const };
  }
  const x = await firmApp(db, c, a.id);
  if (!x) return fail("Cererea nu mai există.");
  await openConv(db, c, x, true);
  await insertMsg(db, x.a, c.user.id, "firm", body);
  if ((await allowedIds(db, [a.user_id])).length) {
    await notif(db, a.user_id, "job_msg", `${x.orgName}: ${short(body, 90)}`, candGo(a.id), a.test);
    await later(push(db, [a.user_id], { title: `Mesaj de la ${x.orgName}`, body: short(body), url: `/?collab=jobs&app=${a.id}`, tag: `jobm-${a.id}` }));
  }
  return { ok: true as const };
}

/** "Mută în etapă": În discuție / Interviu / Ofertă (Ofertă is internal: the candidate keeps seeing "În discuție"). */
export async function moveStage(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const to = String(b.to ?? "");
  if (!["discutie", "interviu", "oferta"].includes(to)) return fail("Alege etapa.");
  const ids = arr(b.ids).slice(0, 100);
  let n = 0;
  for (const id of ids) {
    const x = await firmApp(db, c, id);
    if (!x || !OPEN_STAGES.includes(x.a.stage)) continue;
    await openConv(db, c, x);
    await db.prepare("UPDATE job_applications SET stage = ?, updated_at = ? WHERE id = ?").bind(to, now(), x.a.id).run();
    n++;
  }
  return n ? { ok: true as const, n } : fail("Nicio cerere nu a putut fi mutată.");
}

/** "Respinge politicos": the chosen sentence goes to the candidate as a message; the reason is never shown as a label. */
export async function reject(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const kind = pick(b.reason, Object.keys(REJECT) as RejectKind[], "altul");
  const personal = text(b.personal, 400);
  const ids = arr(b.ids).slice(0, 100);
  const t = now();
  const told: string[] = [];
  const mails: { user_id: string; app_id: string }[] = [];
  let title = "", firmName = "";
  for (const id of ids) {
    const x = await firmApp(db, c, id);
    if (!x || !OPEN_STAGES.includes(x.a.stage)) continue;
    const firm = firmLabel(x.orgName, x.p.county, !!x.p.confidential && !x.a.opened_at);
    await insertMsg(db, x.a, c.user.id, "firm", rejectText(kind, x.p.title, firm, ids.length === 1 ? personal : null), "reject", { kind });
    await db.prepare("UPDATE job_applications SET stage = 'respins', reply_kind = ?, decided_at = ?, updated_at = ? WHERE id = ?").bind(kind, t, t, x.a.id).run();
    title = x.p.title;
    firmName = firm;
    if ((await allowedIds(db, [x.a.user_id])).length) {
      await notif(db, x.a.user_id, "job_reject", `Răspuns de la ${firm} la cererea pentru „${x.p.title}”`, candGo(x.a.id), x.a.test);
      told.push(x.a.user_id);
      mails.push({ user_id: x.a.user_id, app_id: x.a.id });
    }
  }
  if (!told.length && !title) return fail("Nicio cerere nu a putut fi închisă.");
  if (told.length) await later((async () => {
    await push(db, told, { title: "Răspuns la cererea ta", body: short(`„${title}”: ai primit un răspuns de la firmă`), url: "/?collab=jobs&tab=mine", tag: "job-reply" });
    await mailAnswers(db, mails, title, firmName);
  })());
  return { ok: true as const, n: ids.length };
}

/** "Invită la interviu" (and "Propun altă oră" from either side): the slot card; a new one replaces the open one. */
export async function proposeInterview(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const a = await appRow(db, b.app_id);
  if (!a || !OPEN_STAGES.includes(a.stage)) return fail("Cererea nu mai este deschisă.");
  const p = await postRow(db, a.post_id);
  if (!p) return fail("Cererea nu mai există.");
  const date = isDay(b.date) ? String(b.date) : "", time = typeof b.time === "string" && /^\d{2}:\d{2}$/.test(b.time) ? b.time : "";
  if (!date || !time) return fail("Alege ziua și ora.");
  if (date < todayRoJ()) return fail("Alege o zi de azi încolo.");
  const own = a.user_id === c.user.id;
  const x = own ? null : await firmApp(db, c, a.id);
  if (!own && !x) return fail("Cererea nu mai există.");
  if (own && !a.opened_at) return fail("Poți propune o oră după ce firma îți deschide conversația.");
  if (x) await openConv(db, c, x, true);
  const prev = (await messagesOf(db, a.id)).filter((m) => m.kind === "slot" && m.meta?.state === "open");
  for (const m of prev) await db.prepare("UPDATE job_messages SET meta = ? WHERE id = ?").bind(JSON.stringify({ ...m.meta, state: "replaced" }), m.id).run();
  const last = prev[prev.length - 1]?.meta ?? null;
  const meta = {
    date, time, dur: int(b.dur, 15, 240) ?? (last?.dur as number | undefined) ?? 45,
    place_kind: pick(b.place_kind, Object.keys(INTERVIEW_PLACES), (last?.place_kind as string | undefined) ?? "birou"),
    place: clean(b.place, 160) || (last?.place as string | undefined) || null, state: "open", by: own ? "cand" : "firm",
  };
  await insertMsg(db, a, c.user.id, own ? "cand" : "firm", clean(b.note, 300) || "Interviu propus", "slot", meta);
  const when = interviewText(meta);
  if (own) {
    const ids = await allowedIds(db, [...(await receiversOf(db, p)).map((r) => r.id), ...(a.opened_by ? [a.opened_by] : [])]);
    for (const id of ids) await notif(db, id, "job_slot", `${nameOf(c.user)} propune altă oră pentru interviu: ${when}`, { view: "jobs", sub: "cand", id: a.id }, a.test);
    await later(push(db, ids, { title: "Altă oră propusă pentru interviu", body: short(`${nameOf(c.user)} · ${when}`), url: `/?collab=jobs&cand=${a.id}`, tag: `jobs-${a.id}` }));
  } else if ((await allowedIds(db, [a.user_id])).length) {
    await notif(db, a.user_id, "job_slot", `${x!.orgName} te invită la interviu: ${when}`, candGo(a.id), a.test);
    const u = await db.prepare("SELECT email, name FROM users WHERE id = ?").bind(a.user_id).first<{ email: string; name: string | null }>();
    await later((async () => {
      await push(db, [a.user_id], { title: "Invitație la interviu", body: short(`${x!.orgName} · ${when}`), url: `/?collab=jobs&app=${a.id}`, tag: `jobs-${a.id}` });
      if (u) await mail(u.email, `Invitație la interviu: ${p.title}`, `${x!.orgName} te invită la interviu`,
        P(`Bună ziua, ${esc(greetName(u.name))}!`) + P(`<b>${esc(x!.orgName)}</b> te invită la un interviu pentru postul <b>${esc(p.title)}</b>: ${esc(when)}.`)
        + P("Accepți sau propui altă oră din cererea ta, în UVALO."), `/colaborari?view=jobs&app=${a.id}`, "Vezi invitația →");
    })());
  }
  return { ok: true as const };
}

/** "Accept": the side that did not propose accepts; the application moves to "Interviu" and both get a reminder an hour before. */
export async function acceptInterview(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const id = Number(b.msg_id);
  const m = await db.prepare("SELECT * FROM job_messages WHERE id = ? AND kind = 'slot'").bind(Number.isFinite(id) ? id : 0).first<MsgRow>();
  if (!m) return fail("Propunerea nu mai există.");
  const a = await appRow(db, m.app_id);
  if (!a || !OPEN_STAGES.includes(a.stage)) return fail("Cererea nu mai este deschisă.");
  const p = await postRow(db, a.post_id);
  if (!p) return fail("Cererea nu mai există.");
  const meta = J<Record<string, unknown>>(m.meta, {});
  if (meta.state !== "open") return fail("Propunerea a fost înlocuită sau acceptată deja.");
  const own = a.user_id === c.user.id;
  if (!own && !canFirm(c, p.org_id)) return fail("Cererea nu mai există.");
  if ((meta.by === "cand") === own) return fail("Așteaptă răspunsul celeilalte părți.");
  const t = now();
  const when = interviewText(meta as never);
  await db.prepare("UPDATE job_messages SET meta = ? WHERE id = ?").bind(JSON.stringify({ ...meta, state: "accepted" }), m.id).run();
  await db.prepare(`UPDATE job_applications SET stage = CASE WHEN stage IN ('nou', 'discutie', 'oferta') THEN 'interviu' ELSE stage END, interview_at = ?, interview_place = ?, reminded_at = NULL,
      updated_at = ? WHERE id = ?`).bind(`${meta.date}T${meta.time}`, [INTERVIEW_PLACES[meta.place_kind as keyof typeof INTERVIEW_PLACES], meta.place].filter(Boolean).join(", ") || null, t, a.id).run();
  await insertMsg(db, a, null, "sys", `Interviu stabilit: ${when}.`);
  const org = await db.prepare("SELECT name FROM orgs WHERE id = ?").bind(p.org_id).first<{ name: string }>();
  if (own) {
    const ids = await allowedIds(db, [...(await receiversOf(db, p)).map((r) => r.id), ...(m.user_id ? [m.user_id] : [])]);
    for (const uid of ids) await notif(db, uid, "job_slot_ok", `${nameOf(c.user)} a acceptat interviul: ${when}`, { view: "jobs", sub: "cand", id: a.id }, a.test);
    await later(push(db, ids, { title: "Interviu acceptat", body: short(`${nameOf(c.user)} · ${when}`), url: `/?collab=jobs&cand=${a.id}`, tag: `jobs-${a.id}` }));
  } else if ((await allowedIds(db, [a.user_id])).length) {
    await notif(db, a.user_id, "job_slot_ok", `${org?.name ?? "Firma"} a acceptat ora propusă: ${when}`, candGo(a.id), a.test);
    await later(push(db, [a.user_id], { title: "Interviu stabilit", body: short(`${org?.name ?? ""} · ${when}`), url: `/?collab=jobs&app=${a.id}`, tag: `jobs-${a.id}` }));
  }
  return { ok: true as const };
}

export async function addNote(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const x = await firmApp(db, c, b.app_id);
  if (!x) return fail("Cererea nu mai există.");
  const t = text(b.text, 1000);
  if (!t) return fail("Scrie nota.");
  await db.prepare("INSERT INTO job_notes (app_id, user_id, text, test) VALUES (?, ?, ?, ?)").bind(x.a.id, c.user.id, t, x.a.test).run();
  return { ok: true as const };
}
export async function deleteNote(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const n = await db.prepare("SELECT app_id, user_id FROM job_notes WHERE id = ?").bind(Number(b.id) || 0).first<{ app_id: string; user_id: string }>();
  if (!n || n.user_id !== c.user.id || !(await firmApp(db, c, n.app_id))) return fail("Nota nu mai există.");
  await db.prepare("DELETE FROM job_notes WHERE id = ?").bind(Number(b.id)).run();
  return { ok: true as const };
}
export async function setStars(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const x = await firmApp(db, c, b.app_id);
  if (!x) return fail("Cererea nu mai există.");
  const s = int(b.stars, 0, 5) ?? 0;
  if (!s) await db.prepare("DELETE FROM job_stars WHERE app_id = ? AND user_id = ?").bind(x.a.id, c.user.id).run();
  else await db.prepare(`INSERT INTO job_stars (app_id, user_id, stars, test) VALUES (?, ?, ?, ?) ON CONFLICT(app_id, user_id) DO UPDATE SET stars = excluded.stars, updated_at = ?`)
    .bind(x.a.id, c.user.id, s, x.a.test, now()).run();
  return { ok: true as const };
}

/**
 * "Angajează": the invitation into the office with the chosen type. Evaluator / membru în birou = a membership, made when the
 * candidate accepts (it takes a seat); angajat / colaborator asociat = an office link invitation (accepted in the application or
 * in "Contul meu"). With `close`, the ad is marked filled and the others get the automatic answer.
 */
export async function hire(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const x = await firmApp(db, c, b.app_id);
  if (!x) return fail("Cererea nu mai există.");
  const { a, p, orgName } = x;
  if (!OPEN_STAGES.includes(a.stage)) return fail("Cererea nu mai este deschisă.");
  if (!c.org || c.org.id !== p.org_id) return fail("Schimbă firma curentă pe cea care a publicat anunțul.");
  const kind = pick(b.kind, Object.keys(HIRE_KINDS) as HireKind[], "angajat");
  const u = await db.prepare("SELECT id, email, name, anevar_no, status FROM users WHERE id = ?").bind(a.user_id).first<{ id: string; email: string; name: string | null; anevar_no: string | null; status: string }>();
  if (!u || u.status !== "active") return fail("Contul candidatului nu mai este activ.");
  if (await db.prepare("SELECT 1 AS x FROM memberships WHERE org_id = ? AND user_id = ? AND status = 'active'").bind(p.org_id, u.id).first()) return fail(`${nameOf(u)} face deja parte din firmă.`);
  let link: string | null = null;
  if (kind === "membru") {
    const org = await db.prepare("SELECT seats FROM orgs WHERE id = ?").bind(p.org_id).first<{ seats: number }>();
    if (org && (await seatsUsed(db, p.org_id)) >= org.seats) return fail(`Toate cele ${org.seats} locuri ale firmei sunt ocupate. Alege angajat sau colaborator asociat, sau scrie-ne pentru locuri în plus.`);
  } else {
    if (!c.org.office_at) return fail("Asocierile sunt pentru birourile de evaluare (Firma mea).");
    if (!u.anevar_no?.trim()) return fail("Se asociază doar evaluatorii (cu legitimație ANEVAR). Invită-l ca membru în birou.");
    const r = await linkAction(db, c, { action: "invite", who: u.email, kind });
    if ("error" in r) return fail(r.error);
    link = (await db.prepare("SELECT id FROM office_links WHERE org_id = ? AND user_id = ? AND status = 'invited' ORDER BY created_at DESC LIMIT 1").bind(p.org_id, u.id).first<{ id: string }>())?.id ?? null;
  }
  const t = now();
  await openConv(db, c, x, true);
  const label = kind === "membru" && !u.anevar_no ? "membru în birou" : HIRE_KINDS[kind].toLowerCase();
  await insertMsg(db, a, c.user.id, "firm", `${orgName} te invită în birou ca ${label}. Accepți invitația din cerere${kind === "membru" ? "" : " sau din Contul meu → Asocieri"}. Contractul se semnează în afara UVALO.`, "hire", { kind });
  await db.prepare("UPDATE job_applications SET stage = 'angajat', hire_kind = ?, hire_state = 'pending', hire_by = ?, hire_link = ?, decided_at = ?, updated_at = ? WHERE id = ?")
    .bind(kind, c.user.id, link, t, t, a.id).run();
  await audit(db, c.user.id, "job.hire", "job", p.id, `${u.email} (${kind})`);
  if ((await allowedIds(db, [u.id])).length) {
    await notif(db, u.id, "job_hire", `${orgName} te invită în birou ca ${label} („${p.title}”)`, candGo(a.id), a.test);
    await later((async () => {
      await push(db, [u.id], { title: "Invitație în birou", body: short(`${orgName} · ${p.title}`), url: `/?collab=jobs&app=${a.id}`, tag: `jobh-${a.id}` });
      // the associations (angajat / colaborator) already got the office's own invitation email from linkAction
      if (kind === "membru") await mail(u.email, `${orgName} te invită în birou`, `Invitație în birou de la ${orgName}`,
        P(`Bună ziua, ${esc(greetName(u.name))}!`) + P(`<b>${esc(orgName)}</b> a răspuns cererii tale pentru <b>${esc(p.title)}</b> și te invită în birou ca <b>${esc(label)}</b>.`)
        + P(kind === "membru" ? "Ca membru lucrezi prin contul firmei. Accepți invitația din cererea ta, în UVALO." : "Contul tău UVALO rămâne al tău, cu lucrările tale. Accepți invitația din cererea ta sau din Contul meu → Asocieri.")
        + P("Contractul de muncă sau de colaborare se semnează în afara platformei."), `/colaborari?view=jobs&app=${a.id}`, "Vezi invitația →");
    })());
  }
  let answered = 0;
  if (b.close === true || b.close === 1) {
    await db.prepare("UPDATE job_posts SET status = 'ocupat', close_reason = 'ocupat', closed_at = ?, updated_at = ? WHERE id = ? AND status IN ('activ', 'pauza')").bind(t, t, p.id).run();
    answered = await closeOpen(db, p, orgName, "ocupat", a.id);
  }
  return { ok: true as const, answered };
}

/** The candidate's answer to the invitation into the office. */
export async function hireAnswer(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const a = await appRow(db, b.app_id);
  if (!a || a.user_id !== c.user.id || a.stage !== "angajat") return fail("Invitația nu mai există.");
  const state = await hireStateOf(db, a);
  if (state !== "pending") return fail("Ai răspuns deja la invitație.");
  const p = await postRow(db, a.post_id);
  if (!p) return fail("Invitația nu mai există.");
  const yes = b.accept === true || b.accept === 1;
  if (a.hire_kind === "membru") {
    if (yes) {
      const by = a.hire_by ? await getUser(db, a.hire_by) : null;
      if (!by) return fail("Invitația nu mai este valabilă: scrie-le în conversație.");
      const r = await inviteMember(db, by, false, "admin", p.org_id, { email: c.user.email, role: "member", name: c.user.name });
      if (!r.ok) return fail(r.error);
    }
  } else if (a.hire_link) {
    const r = await linkAction(db, c, { action: yes ? "accept" : "decline", id: a.hire_link });
    if ("error" in r) return fail(r.error);
  }
  await db.prepare("UPDATE job_applications SET hire_state = ?, updated_at = ? WHERE id = ?").bind(yes ? "accepted" : "declined", now(), a.id).run();
  await insertMsg(db, a, null, "sys", yes ? `${nameOf(c.user)} a acceptat invitația în birou.` : `${nameOf(c.user)} a refuzat invitația în birou.`);
  const ids = await allowedIds(db, [...(await receiversOf(db, p)).map((r) => r.id), ...(a.hire_by ? [a.hire_by] : [])]);
  for (const id of ids) await notif(db, id, "job_hire_ok", `${nameOf(c.user)} ${yes ? "a acceptat" : "a refuzat"} invitația în birou („${p.title}”)`, { view: "jobs", sub: "cand", id: a.id }, a.test);
  await later(push(db, ids, { title: yes ? "Invitație acceptată" : "Invitație refuzată", body: short(`${nameOf(c.user)} · ${p.title}`), url: `/?collab=jobs&cand=${a.id}`, tag: `jobh-${a.id}` }));
  return { ok: true as const };
}

/** "Raportează anunțul": an email to the UVALO team. */
export async function reportPost(db: D1Database, c: Ctx, b: Record<string, unknown>) {
  const p = await postRow(db, b.id);
  if (!p) return fail("Anunțul nu mai există.");
  const note = text(b.note, 600);
  const [admins, org] = await Promise.all([
    db.prepare("SELECT email FROM users WHERE is_superadmin = 1 AND status = 'active'").all<{ email: string }>(),
    db.prepare("SELECT name FROM orgs WHERE id = ?").bind(p.org_id).first<{ name: string }>(),
  ]);
  await later((async () => {
    for (const a of admins.results) await mail(a.email, `Anunț de angajare raportat: ${p.title}`, "Un anunț de angajare a fost raportat",
      P(`<b>${esc(c.user.name || c.user.email)}</b> a raportat anunțul <b>${esc(p.title)}</b> al firmei <b>${esc(org?.name ?? "")}</b>.`) + (note ? P(`„${esc(note)}”`) : "")
      + P("Îl poți ascunde din Admin → Instrumente → Angajare."), "/admin/instrumente/angajare#anunturi", "Vezi anunțurile →", "Moderare");
  })());
  return { ok: true as const };
}

/* ---------- the schedule (every 15 minutes, from /api/m/cron) ---------- */

/**
 * At the deadline the firm is asked „Prelungește / Postul e ocupat / Închide”; without an answer in 7 days the ad closes by
 * itself and the candidates left get the answer. An hour before an accepted interview both sides get a reminder. At 8:00 the
 * daily summaries (new applications for the receivers who chose them, new ads for the alerts by email) and the cleaning:
 * the applications and the CVs of ads closed for 6 months are deleted.
 */
export async function jobsCron(db: D1Database, nowL: string) {
  const today = nowL.slice(0, 10), t = now();
  let asked = 0, closed = 0, reminded = 0, digests = 0, cleaned = 0;
  const { results: due } = await db.prepare("SELECT * FROM job_posts WHERE status IN ('activ', 'pauza') AND deadline IS NOT NULL AND deadline < ? AND expire_asked_at IS NULL LIMIT 50")
    .bind(today).all<PostRow>();
  for (const r of due) {
    const p = parsePost(r);
    await db.prepare("UPDATE job_posts SET expire_asked_at = ? WHERE id = ?").bind(t, p.id).run();
    const recv = await receiversOf(db, p);
    const ids = await allowedIds(db, recv.map((x) => x.id));
    for (const id of ids) await notif(db, id, "job_expire", `Termenul anunțului „${p.title}” a trecut: prelungești, e ocupat sau îl închizi?`, { view: "jobs", sub: "inbox", id: p.id }, p.test);
    await push(db, ids, { title: "Anunțul a ajuns la termen", body: short(`„${p.title}”: prelungești, e ocupat sau îl închizi?`), url: `/?collab=jobs&firm=${p.id}`, tag: `jobx-${p.id}` });
    asked++;
  }
  const week = new Date(Date.now() - 7 * 864e5).toISOString();
  const { results: stale } = await db.prepare("SELECT p.*, o.name AS org_name FROM job_posts p JOIN orgs o ON o.id = p.org_id WHERE p.status IN ('activ', 'pauza') AND p.expire_asked_at IS NOT NULL AND p.expire_asked_at < ? LIMIT 30")
    .bind(week).all<PostRow & { org_name: string }>();
  for (const r of stale) {
    const p = parsePost(r);
    await db.prepare("UPDATE job_posts SET status = 'inchis', close_reason = 'auto', closed_at = ?, updated_at = ? WHERE id = ?").bind(t, t, p.id).run();
    await closeOpen(db, p, r.org_name, "inchis");
    for (const id of await allowedIds(db, (await receiversOf(db, p)).map((x) => x.id)))
      await notif(db, id, "job_auto", `Anunțul „${p.title}” s-a închis singur, la 7 zile după termen. Candidații rămași au primit răspuns.`, { view: "jobs", sub: "inbox", id: p.id }, p.test);
    closed++;
  }
  // an hour before the interview
  const local = (d: Date) => {
    const x = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((v) => [v.type, v.value]));
    return `${x.year}-${x.month}-${x.day}T${x.hour}:${x.minute}`;
  };
  const from = local(new Date(Date.now() + 45 * 60e3)), to = local(new Date(Date.now() + 75 * 60e3));
  const { results: soon } = await db.prepare(`SELECT a.id, a.user_id, a.interview_at, a.interview_place, a.opened_by, p.title, p.org_id, p.receivers, p.created_by, o.name AS org_name, COALESCE(NULLIF(u.name, ''), 'Candidatul') AS cand
    FROM job_applications a JOIN job_posts p ON p.id = a.post_id JOIN orgs o ON o.id = p.org_id JOIN users u ON u.id = a.user_id
    WHERE a.stage = 'interviu' AND a.reminded_at IS NULL AND a.interview_at >= ? AND a.interview_at < ? LIMIT 100`).bind(from, to)
    .all<{ id: string; user_id: string; interview_at: string; interview_place: string | null; opened_by: string | null; title: string; org_id: string; receivers: string; created_by: string; org_name: string; cand: string }>();
  for (const s of soon) {
    await db.prepare("UPDATE job_applications SET reminded_at = ? WHERE id = ?").bind(t, s.id).run();
    const hour = s.interview_at.slice(11, 16);
    await push(db, await allowedIds(db, [s.user_id]), { title: `Interviu la ${hour}`, body: short(`${s.org_name} · ${s.title}${s.interview_place ? ` · ${s.interview_place}` : ""}`), url: `/?collab=jobs&app=${s.id}`, tag: `jobi-${s.id}` });
    const firmIds = (await receiversOf(db, { org_id: s.org_id, receivers: arr(s.receivers), created_by: s.created_by })).map((x) => x.id);
    await push(db, await allowedIds(db, [...firmIds, ...(s.opened_by ? [s.opened_by] : [])]), { title: `Interviu la ${hour}`, body: short(`${s.cand} · ${s.title}`), url: `/?collab=jobs&cand=${s.id}`, tag: `jobi-${s.id}` });
    reminded++;
  }
  // 8:00 – 8:15: the summaries and the cleaning
  const hm = nowL.slice(11, 16);
  if (hm >= "08:00" && hm < "08:15") {
    digests += await firmDigests(db);
    digests += await alertDigests(db);
    cleaned = await retention(db);
  }
  return { asked, closed, reminded, digests, cleaned };
}

/** "Un rezumat pe zi": the new applications since the last summary, one email per receiver and ad. */
async function firmDigests(db: D1Database) {
  const since = new Date(Date.now() - 864e5).toISOString();
  const { results } = await db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM job_applications a WHERE a.post_id = p.id AND a.stage <> 'retras' AND a.created_at > COALESCE(p.digest_at, ?)) AS n
    FROM job_posts p WHERE p.digest = 'daily' AND p.status IN ('activ', 'pauza') AND (p.digest_at IS NULL OR p.digest_at < ?) LIMIT 100`).bind(since, new Date(Date.now() - 20 * 3600e3).toISOString())
    .all<PostRow & { n: number }>();
  let sent = 0;
  for (const r of results) {
    const p = parsePost(r);
    await db.prepare("UPDATE job_posts SET digest_at = ? WHERE id = ?").bind(now(), p.id).run();
    if (!r.n) continue;
    const ok = new Set(await allowedIds(db, (await receiversOf(db, p)).map((x) => x.id)));
    for (const x of await receiversOf(db, p)) {
      if (!ok.has(x.id)) continue;
      await mail(x.email, `${r.n === 1 ? "O cerere nouă" : `${r.n} cereri noi`} la „${p.title}”`, `${r.n === 1 ? "O cerere nouă" : `${r.n} cereri noi`} la „${p.title}”`,
        P(`Bună ziua, ${esc(greetName(x.name))}!`) + P(`De ieri, la postul <b>${esc(p.title)}</b> ${r.n === 1 ? "a venit o cerere nouă" : `au venit <b>${r.n}</b> cereri noi`}.`)
        + P("Le vezi cu profilul, răspunsurile și potrivirea în UVALO."), `/colaborari?view=jobs&firm=${p.id}`, "Vezi cererile →");
      sent++;
    }
  }
  return sent;
}

/** The alerts by email: the ads published in the last day that match, once a day. */
async function alertDigests(db: D1Database) {
  const since = new Date(Date.now() - 864e5).toISOString();
  const { results: fresh } = await db.prepare(`SELECT p.*, o.name AS org_name FROM job_posts p JOIN orgs o ON o.id = p.org_id WHERE p.status = 'activ' AND p.hidden_at IS NULL AND p.published_at > ? LIMIT 100`)
    .bind(since).all<PostRow & { org_name: string }>();
  if (!fresh.length) return 0;
  const posts = fresh.map((r) => ({ ...parsePost(r), org_name: r.org_name }));
  const { results: subs } = await db.prepare(`SELECT a.user_id, a.counties, a.roles, a.relations, u.email, u.name, u.anevar_no FROM job_alerts a JOIN users u ON u.id = a.user_id
    WHERE a.email = 1 AND u.status = 'active' AND (a.mailed_at IS NULL OR a.mailed_at < ?) LIMIT 2000`).bind(new Date(Date.now() - 20 * 3600e3).toISOString())
    .all<{ user_id: string; counties: string; roles: string; relations: string; email: string; name: string | null; anevar_no: string | null }>();
  const ok = new Set(await allowedIds(db, subs.map((s) => s.user_id)));
  const mem = new Map<string, Set<string>>();
  let sent = 0;
  for (const s of subs) {
    if (!ok.has(s.user_id)) continue;
    const al = { counties: arr(s.counties), roles: arr(s.roles), relations: arr(s.relations), push: 0, email: 1 };
    if (!mem.has(s.user_id)) mem.set(s.user_id, new Set((await db.prepare("SELECT org_id FROM memberships WHERE user_id = ? AND status = 'active'").bind(s.user_id).all<{ org_id: string }>()).results.map((r) => r.org_id)));
    const list = posts.filter((p) => !mem.get(s.user_id)!.has(p.org_id) && visibleTo(p, !!s.anevar_no?.trim()) && inAlerts(p, al));
    await db.prepare("UPDATE job_alerts SET mailed_at = ? WHERE user_id = ?").bind(now(), s.user_id).run();
    if (!list.length) continue;
    const items = list.slice(0, 10).map((p) => `<li style="margin:0 0 8px"><b>${esc(p.title)}</b><br>${esc(firmLabel(p.org_name, p.county, !!p.confidential))} · ${esc(p.city || p.county || "")} · ${esc(payText(p))}</li>`).join("");
    await mail(s.email, list.length === 1 ? `Post nou: ${list[0].title}` : `${list.length} posturi noi în alertele tale`, list.length === 1 ? "Un post nou în alertele tale" : `${list.length} posturi noi în alertele tale`,
      P(`Bună ziua, ${esc(greetName(s.name))}!`) + `<ul style="margin:0 0 12px;padding-left:18px;font-size:15px;line-height:1.5;color:#4A4A4A">${items}</ul>`
      + P("Alertele le schimbi sau le oprești din Colaborări → Angajare → Alertele mele."), "/colaborari?view=jobs", "Vezi posturile →");
    sent++;
  }
  return sent;
}

/** The applications and CVs of ads closed for more than 6 months are deleted (the ad stays, without them). */
async function retention(db: D1Database) {
  const cut = new Date(Date.now() - 182 * 864e5).toISOString();
  const { results } = await db.prepare(`SELECT a.id, a.cv_key FROM job_applications a JOIN job_posts p ON p.id = a.post_id WHERE p.status IN ('ocupat', 'inchis') AND p.closed_at < ? LIMIT 200`)
    .bind(cut).all<{ id: string; cv_key: string | null }>();
  if (!results.length) return 0;
  const bucket = await getFiles();
  for (const r of results) if (r.cv_key) await bucket?.delete(r.cv_key).catch(() => {});
  const ids = results.map((r) => r.id);
  await inParts(ids, 90, async (part) => {
    await db.batch([
      db.prepare(`DELETE FROM job_messages WHERE app_id IN (${marks(part.length)})`).bind(...part),
      db.prepare(`DELETE FROM job_notes WHERE app_id IN (${marks(part.length)})`).bind(...part),
      db.prepare(`DELETE FROM job_stars WHERE app_id IN (${marks(part.length)})`).bind(...part),
      db.prepare(`DELETE FROM job_applications WHERE id IN (${marks(part.length)})`).bind(...part),
    ]);
    return [];
  });
  return ids.length;
}

/* ---------- administration ---------- */

const TABLES = ["job_posts", "job_applications", "job_messages", "job_notes", "job_stars", "job_views", "job_alerts"] as const;
export async function jobCounts(db: D1Database) {
  const rows = await Promise.all(TABLES.map((t) => db.prepare(`SELECT COUNT(*) AS n, SUM(test) AS t FROM ${t}`).first<{ n: number; t: number | null }>().catch(() => null)));
  return Object.fromEntries(TABLES.map((t, i) => [t.replace("job_", ""), { all: rows[i]?.n ?? 0, test: rows[i]?.t ?? 0 }])) as Record<string, { all: number; test: number }>;
}

/** Deletes everything written in test mode (children first), with the CVs of those applications. */
export async function purgeJobsTest(db: D1Database) {
  const before = await jobCounts(db);
  const testApps = "SELECT id FROM job_applications WHERE test = 1 OR post_id IN (SELECT id FROM job_posts WHERE test = 1)";
  const { results: cvs } = await db.prepare(`SELECT cv_key FROM job_applications WHERE cv_key IS NOT NULL AND id IN (${testApps})`).all<{ cv_key: string }>();
  const bucket = cvs.length ? await getFiles() : null;
  if (bucket) for (const r of cvs) await bucket.delete(r.cv_key).catch(() => {});
  await db.batch([
    db.prepare(`DELETE FROM job_messages WHERE test = 1 OR app_id IN (${testApps})`),
    db.prepare(`DELETE FROM job_notes WHERE test = 1 OR app_id IN (${testApps})`),
    db.prepare(`DELETE FROM job_stars WHERE test = 1 OR app_id IN (${testApps})`),
    db.prepare(`DELETE FROM job_applications WHERE id IN (${testApps})`),
    db.prepare("DELETE FROM job_views WHERE test = 1 OR post_id IN (SELECT id FROM job_posts WHERE test = 1)"),
    db.prepare("DELETE FROM job_saved WHERE post_id IN (SELECT id FROM job_posts WHERE test = 1)"),
    db.prepare("DELETE FROM collab_notifs WHERE type LIKE 'Angajare%' AND test = 1"),
    db.prepare("DELETE FROM job_posts WHERE test = 1"),
    db.prepare("DELETE FROM job_alerts WHERE test = 1"),
  ]);
  return Object.values(before).reduce((s, x) => s + x.test, 0);
}

/** Admin → Instrumente → Angajare: every ad with its firm and counts (moderation: hide / show). */
export async function adminPosts(db: D1Database) {
  const { results } = await db.prepare(`SELECT p.id, p.title, p.status, p.role, p.relation, p.county, p.city, p.confidential, p.hidden_at, p.published_at, p.created_at, p.test, p.close_reason,
      o.name AS org_name, COALESCE(NULLIF(u.name, ''), u.email) AS author,
      (SELECT COUNT(*) FROM job_applications a WHERE a.post_id = p.id AND a.stage <> 'retras') AS apps,
      (SELECT COUNT(*) FROM job_applications a WHERE a.post_id = p.id AND a.stage = 'angajat') AS hired,
      (SELECT COUNT(*) FROM job_views v WHERE v.post_id = p.id) AS views
    FROM job_posts p JOIN orgs o ON o.id = p.org_id LEFT JOIN users u ON u.id = p.created_by WHERE p.status <> 'ciorna' ORDER BY COALESCE(p.published_at, p.created_at) DESC LIMIT 300`)
    .all<{ id: string; title: string; status: string; role: string; relation: string; county: string | null; city: string | null; confidential: number; hidden_at: string | null;
      published_at: string | null; created_at: string; test: number; close_reason: string | null; org_name: string; author: string | null; apps: number; hired: number; views: number }>();
  return results;
}
export async function hidePost(db: D1Database, actor: string, id: string, on: boolean) {
  const r = await db.prepare(`UPDATE job_posts SET hidden_at = ${on ? "?" : "NULL"}, updated_at = ? WHERE id = ?`).bind(...(on ? [now(), now(), id] : [now(), id])).run();
  await audit(db, actor, on ? "job.hide" : "job.show", "job", id);
  return (r.meta.changes ?? 0) > 0;
}

/** Home ("Necesită atenția ta"): new applications at the firm's ads, the expiry questions; for the candidate the interview proposals and invitations. */
export async function jobsTodo(db: D1Database, c: Ctx) {
  if (!c.modules.includes("angajare")) return null;
  const firm = c.org && canFirm(c, c.org.id) ? await db.prepare(`SELECT p.id, p.title, p.expire_asked_at, p.status,
      (SELECT COUNT(*) FROM job_applications a WHERE a.post_id = p.id AND a.stage = 'nou' AND a.seen_at IS NULL) AS fresh
    FROM job_posts p WHERE p.org_id = ? AND p.status IN ('activ', 'pauza')`).bind(c.org.id).all<{ id: string; title: string; expire_asked_at: string | null; status: string; fresh: number }>()
    .then((r) => r.results).catch(() => []) : [];
  const mine = await db.prepare(`SELECT a.id, a.stage, a.hire_state, a.hire_link, p.title, o.name AS org_name, p.confidential, p.county, a.opened_at,
      (SELECT COUNT(*) FROM job_messages m WHERE m.app_id = a.id AND m.kind = 'slot' AND m.side = 'firm' AND json_extract(m.meta, '$.state') = 'open') AS slots
    FROM job_applications a JOIN job_posts p ON p.id = a.post_id JOIN orgs o ON o.id = p.org_id WHERE a.user_id = ? AND a.stage IN ('discutie', 'interviu', 'oferta', 'angajat') LIMIT 30`)
    .bind(c.user.id).all<{ id: string; stage: string; hire_state: string | null; hire_link: string | null; title: string; org_name: string; confidential: number; county: string | null; opened_at: string | null; slots: number }>()
    .then((r) => r.results).catch(() => []);
  const invites = [];
  for (const a of mine) if (a.stage === "angajat" && (await hireStateOf(db, a)) === "pending") invites.push({ id: a.id, title: a.title, firm: a.org_name });
  return {
    fresh: firm.filter((p) => p.fresh > 0).map((p) => ({ id: p.id, title: p.title, n: p.fresh })),
    expiring: firm.filter((p) => p.expire_asked_at).map((p) => ({ id: p.id, title: p.title })),
    slots: mine.filter((a) => a.slots > 0).map((a) => ({ id: a.id, title: a.title, firm: firmLabel(a.org_name, a.county, !!a.confidential && !a.opened_at) })),
    invites,
  };
}

