// Server-only: two accounts of the same person become one (e.g. an administrator account made with the work email and the
// account from the ANEVAR list). The kept account keeps its email; it takes the profile of the other (name, card number,
// county, specializations, phone, picture) where the other has one, plus its firms, sessions, activity and data. The other
// account is then deleted; a copy of its profile stays in the audit log.
import { getFiles, now } from "./db";
import { audit, type User } from "./auth";
import { jobsOnClose } from "./jobs";

type Row = {
  id: string; email: string; name: string; phone: string | null; status: string; is_superadmin: number; anevar_no: string | null; county: string | null; specs: string | null;
  avatar: string | null; is_office: number; office_allowed: number; terms_at: string | null; loc_ack_at: string | null; created_at: string; activated_at: string | null; last_login_at: string | null;
  last_seen_at: string | null; notes: string | null;
};
const RANK: Record<string, number> = { owner: 3, admin: 2, member: 1 };
const filled = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v : null);
const minIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const maxIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

export async function mergeUsers(db: D1Database, by: User, keepId: string, fromId: string) {
  if (!keepId || !fromId || keepId === fromId) return { error: "Alege două conturi diferite." };
  if (fromId === by.id) return { error: "Nu poți șterge contul cu care ești conectat: alege-l drept contul care rămâne." };
  const [keep, from] = await Promise.all([keepId, fromId].map((id) => db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<Row>()));
  if (!keep || !from) return { error: "Unul dintre conturi nu mai există." };

  // the profile: the other account's values where it has them
  const v = {
    name: filled(from.name) ?? keep.name, phone: filled(from.phone) ?? keep.phone, anevar_no: filled(from.anevar_no) ?? keep.anevar_no,
    county: filled(from.county) ?? keep.county, specs: filled(from.specs) ?? keep.specs, avatar: filled(from.avatar) ?? keep.avatar,
    is_superadmin: Math.max(keep.is_superadmin, from.is_superadmin), is_office: Math.max(keep.is_office, from.is_office), office_allowed: Math.max(keep.office_allowed ?? 0, from.office_allowed ?? 0),
    status: keep.status === "active" || from.status === "active" ? "active" : keep.status,
    terms_at: minIso(keep.terms_at, from.terms_at), loc_ack_at: maxIso(keep.loc_ack_at, from.loc_ack_at), created_at: minIso(keep.created_at, from.created_at)!,
    activated_at: minIso(keep.activated_at, from.activated_at), last_login_at: maxIso(keep.last_login_at, from.last_login_at), last_seen_at: maxIso(keep.last_seen_at, from.last_seen_at),
    notes: [filled(keep.notes), filled(from.notes), `Unit cu contul ${from.email} pe ${now().slice(0, 10)}.`].filter(Boolean).join("\n"),
  };

  // firms: one membership per firm, with the higher role
  const { results: ms } = await db.prepare("SELECT org_id, user_id, role, status FROM memberships WHERE user_id IN (?, ?)").bind(keepId, fromId)
    .all<{ org_id: string; user_id: string; role: string; status: string }>();
  const st: D1PreparedStatement[] = [];
  for (const m of ms.filter((x) => x.user_id === fromId)) {
    const k = ms.find((x) => x.user_id === keepId && x.org_id === m.org_id);
    if (!k) { st.push(db.prepare("UPDATE memberships SET user_id = ? WHERE org_id = ? AND user_id = ?").bind(keepId, m.org_id, fromId)); continue; }
    const role = (RANK[m.role] ?? 0) > (RANK[k.role] ?? 0) ? m.role : k.role, active = k.status === "active" || m.status === "active";
    st.push(db.prepare("UPDATE memberships SET role = ?, status = ?, removed_at = CASE WHEN ? THEN NULL ELSE removed_at END WHERE org_id = ? AND user_id = ?")
      .bind(role, active ? "active" : k.status, active ? 1 : 0, m.org_id, keepId));
    st.push(db.prepare("DELETE FROM memberships WHERE org_id = ? AND user_id = ?").bind(m.org_id, fromId));
  }

  // Angajare: the CVs of the old account's rows dropped below (an open application to an ad the kept account also applied to,
  // the CV kept in the account when the kept one has its own); the files go from storage once the batch went through
  const { results: dropCvs } = await db.prepare(`SELECT f.cv_key FROM job_applications f WHERE f.user_id = ?1 AND f.stage <> 'retras' AND f.cv_key IS NOT NULL
      AND EXISTS (SELECT 1 FROM job_applications k WHERE k.user_id = ?2 AND k.post_id = f.post_id AND k.stage <> 'retras')
    UNION ALL SELECT c.cv_key FROM job_cv c WHERE c.user_id = ?1 AND EXISTS (SELECT 1 FROM job_cv k WHERE k.user_id = ?2)`).bind(fromId, keepId).all<{ cv_key: string }>();

  const move = (sql: string) => db.prepare(sql).bind(keepId, fromId);
  st.push(
    move("UPDATE sessions SET user_id = ? WHERE user_id = ?"),
    move("UPDATE events SET user_id = ? WHERE user_id = ?"),
    move("UPDATE audit_log SET actor_id = ? WHERE actor_id = ?"),
    move("UPDATE orgs SET created_by = ? WHERE created_by = ?"),
    move("UPDATE invites SET invited_by = ? WHERE invited_by = ?"),
    move("UPDATE account_requests SET decided_by = ? WHERE decided_by = ?"),
    move("UPDATE account_requests SET user_id = ? WHERE user_id = ?"),
    move("UPDATE referrals SET by_user = ? WHERE by_user = ?"),
    move("UPDATE plan_uploads SET created_by = ? WHERE created_by = ?"),
    move("UPDATE users SET created_by = ? WHERE created_by = ?"),
    move("UPDATE chrome_batches SET user_id = ? WHERE user_id = ?"),
    move("UPDATE oauth_tokens SET user_id = ? WHERE user_id = ?"),
    move("UPDATE oauth_codes SET user_id = ? WHERE user_id = ?"),
    move("UPDATE inspections SET created_by = ? WHERE created_by = ?"),
    move("UPDATE inspections SET assignee_id = ? WHERE assignee_id = ?"),
    move("UPDATE insp_sheets SET assignee_id = ? WHERE assignee_id = ?"),
    move("UPDATE insp_sheets SET deleted_by = ? WHERE deleted_by = ?"),
    move("UPDATE insp_templates SET created_by = ? WHERE created_by = ?"),
    move("UPDATE insp_templates SET owner_id = ? WHERE owner_type = 'user' AND owner_id = ?"),
    move("UPDATE insp_devices SET user_id = ? WHERE user_id = ?"),
    move("UPDATE insp_push SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM insp_pair_codes WHERE user_id = ?").bind(fromId),
    move("UPDATE feedback SET user_id = ? WHERE user_id = ?"),
    move("UPDATE feedback_replies SET user_id = ? WHERE user_id = ?"),
    // the questionnaire: the kept account's answer wins; the old one's is dropped if both answered the same survey
    db.prepare("DELETE FROM survey_answers WHERE user_id = ?1 AND survey_id IN (SELECT survey_id FROM survey_answers WHERE user_id = ?2)").bind(fromId, keepId),
    move("UPDATE survey_answers SET user_id = ? WHERE user_id = ?"),
    move("UPDATE office_leaves SET user_id = ? WHERE user_id = ?"),
    move("UPDATE office_leaves SET decided_by = ? WHERE decided_by = ?"),
    // asocieri: an open link of the old account to an office the kept one is already linked with is dropped
    db.prepare("DELETE FROM office_links WHERE user_id = ?1 AND status IN ('invited', 'requested', 'active') AND org_id IN (SELECT org_id FROM office_links WHERE user_id = ?2 AND status IN ('invited', 'requested', 'active'))").bind(fromId, keepId),
    move("UPDATE office_links SET user_id = ? WHERE user_id = ?"),
    move("UPDATE office_links SET created_by = ? WHERE created_by = ?"),
    move("UPDATE office_links SET decided_by = ? WHERE decided_by = ?"),
    move("UPDATE office_links SET ended_by = ? WHERE ended_by = ?"),
    // colegi asociați (peer_links): a link between the two accounts goes; an open link of the old account with someone the kept
    // account is already linked with goes; the rest move (the pair stays sorted a_id < b_id, as the unique index expects)
    db.prepare("DELETE FROM peer_links WHERE (a_id = ?1 AND b_id = ?2) OR (a_id = ?2 AND b_id = ?1)").bind(fromId, keepId),
    db.prepare(`DELETE FROM peer_links WHERE id IN (SELECT o.id FROM peer_links o WHERE (o.a_id = ?1 OR o.b_id = ?1) AND o.status IN ('invited', 'active')
      AND EXISTS (SELECT 1 FROM peer_links k WHERE (k.a_id = ?2 OR k.b_id = ?2) AND k.status IN ('invited', 'active')
        AND (CASE WHEN o.a_id = ?1 THEN o.b_id ELSE o.a_id END) = (CASE WHEN k.a_id = ?2 THEN k.b_id ELSE k.a_id END)))`).bind(fromId, keepId),
    move("UPDATE peer_links SET a_id = ? WHERE a_id = ?"),
    move("UPDATE peer_links SET b_id = ? WHERE b_id = ?"),
    db.prepare("UPDATE peer_links SET a_id = b_id, b_id = a_id WHERE a_id > b_id"),
    move("UPDATE peer_links SET by_id = ? WHERE by_id = ?"),
    move("UPDATE peer_links SET ended_by = ? WHERE ended_by = ?"),
    db.prepare("DELETE FROM email_changes WHERE user_id = ?").bind(fromId),
    // Colaborări: one profile (the kept one, if it has one); a request twice on the same post keeps the kept account's
    move("UPDATE OR IGNORE collab_profiles SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM collab_profiles WHERE user_id = ?").bind(fromId),
    move("UPDATE collab_posts SET user_id = ? WHERE user_id = ?"),
    move("UPDATE collab_posts SET chosen_id = ? WHERE chosen_id = ?"),
    move("UPDATE OR IGNORE collab_requests SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM collab_messages WHERE conv_id IN (SELECT c.id FROM collab_convs c JOIN collab_requests r ON r.id = c.request_id WHERE r.user_id = ?)").bind(fromId),
    db.prepare("DELETE FROM collab_convs WHERE request_id IN (SELECT id FROM collab_requests WHERE user_id = ?)").bind(fromId),
    db.prepare("DELETE FROM collab_requests WHERE user_id = ?").bind(fromId),
    move("UPDATE collab_convs SET author_id = ? WHERE author_id = ?"),
    move("UPDATE collab_convs SET peer_id = ? WHERE peer_id = ?"),
    move("UPDATE collab_messages SET user_id = ? WHERE user_id = ?"),
    move("UPDATE collab_notifs SET user_id = ? WHERE user_id = ?"),
    // „văzut de N colegi” (one row per person and post) and the notes at the end of a job (given and received)
    move("UPDATE OR IGNORE collab_views SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM collab_views WHERE user_id = ?").bind(fromId),
    move("UPDATE collab_reviews SET by_id = ? WHERE by_id = ?"),
    move("UPDATE collab_reviews SET user_id = ? WHERE user_id = ?"),
    // Angajare: the firm's ads (author, the receivers chosen on them); the applications (one open application per ad and person:
    // the kept account's wins, the old one's goes with its conversation, notes and stars); who saw / opened / hired; the team's
    // notes and stars; views, saved ads, alerts and the account CV (the kept account's when both have them)
    move("UPDATE job_posts SET created_by = ? WHERE created_by = ?"),
    db.prepare(`UPDATE job_posts SET receivers = REPLACE(receivers, '"' || ?2 || '"', '"' || ?1 || '"') WHERE instr(receivers, ?2) > 0`).bind(keepId, fromId),
    move("UPDATE OR IGNORE job_applications SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM job_messages WHERE app_id IN (SELECT id FROM job_applications WHERE user_id = ?)").bind(fromId),
    db.prepare("DELETE FROM job_notes WHERE app_id IN (SELECT id FROM job_applications WHERE user_id = ?)").bind(fromId),
    db.prepare("DELETE FROM job_stars WHERE app_id IN (SELECT id FROM job_applications WHERE user_id = ?)").bind(fromId),
    db.prepare("DELETE FROM job_applications WHERE user_id = ?").bind(fromId),
    move("UPDATE job_applications SET seen_by = ? WHERE seen_by = ?"),
    move("UPDATE job_applications SET opened_by = ? WHERE opened_by = ?"),
    move("UPDATE job_applications SET hire_by = ? WHERE hire_by = ?"),
    move("UPDATE job_messages SET user_id = ? WHERE user_id = ?"),
    move("UPDATE job_notes SET user_id = ? WHERE user_id = ?"),
    move("UPDATE OR IGNORE job_stars SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM job_stars WHERE user_id = ?").bind(fromId),
    move("UPDATE OR IGNORE job_views SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM job_views WHERE user_id = ?").bind(fromId),
    move("UPDATE OR IGNORE job_saved SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM job_saved WHERE user_id = ?").bind(fromId),
    move("UPDATE OR IGNORE job_alerts SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM job_alerts WHERE user_id = ?").bind(fromId),
    move("UPDATE OR IGNORE job_cv SET user_id = ? WHERE user_id = ?"),
    db.prepare("DELETE FROM job_cv WHERE user_id = ?").bind(fromId),
    // the newsletter: on if either account had agreed (the most recent choice date kept)
    db.prepare(`UPDATE users SET newsletter = MAX(newsletter, (SELECT newsletter FROM users WHERE id = ?)),
      newsletter_at = NULLIF(MAX(COALESCE(newsletter_at, ''), COALESCE((SELECT newsletter_at FROM users WHERE id = ?), '')), '') WHERE id = ?`).bind(fromId, fromId, keepId),
    db.prepare("DELETE FROM users WHERE id = ?").bind(fromId),
    db.prepare(`UPDATE users SET name = ?, phone = ?, anevar_no = ?, county = ?, specs = ?, avatar = ?, is_superadmin = ?, is_office = ?, office_allowed = ?, status = ?, terms_at = ?,
      loc_ack_at = ?, created_at = ?, activated_at = ?, last_login_at = ?, last_seen_at = ?, notes = ?, disabled_at = CASE WHEN ? = 'active' THEN NULL ELSE disabled_at END WHERE id = ?`)
      .bind(v.name, v.phone, v.anevar_no, v.county, v.specs, v.avatar, v.is_superadmin, v.is_office, v.office_allowed, v.status, v.terms_at, v.loc_ack_at, v.created_at, v.activated_at,
        v.last_login_at, v.last_seen_at, v.notes, v.status, keepId),
  );
  await db.batch(st); // one transaction: all or nothing
  if (dropCvs.length) { const bucket = await getFiles(); for (const r of dropCvs) await bucket?.delete(r.cv_key).catch(() => {}); }

  // settings that name people: the test groups of Colaborări and Angajare, AI limit exceptions
  for (const key of ["collab", "angajare_mode", "limits:users"]) {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(key).first<{ value: string }>().catch(() => null);
    if (!row || !row.value.includes(fromId)) continue;
    const d = JSON.parse(row.value) as Record<string, unknown>;
    if (key !== "limits:users" && Array.isArray(d.users)) d.users = [...new Set((d.users as string[]).map((x) => (x === fromId ? keepId : x)))];
    if (key === "limits:users" && d[fromId]) { if (!d[keepId]) d[keepId] = d[fromId]; delete d[fromId]; }
    await db.prepare("UPDATE app_settings SET value = ?, updated_at = ?, updated_by = ? WHERE key = ?").bind(JSON.stringify(d), now(), by.id, key).run();
  }

  const { avatar: _a, ...snapshot } = from;
  await audit(db, by.id, "user.merge", "user", keepId, JSON.stringify({ kept: keep.email, removed: snapshot }).slice(0, 4000));
  return { ok: true, name: v.name, email: keep.email };
}

/**
 * Deletes an account (e.g. made with a mistyped email), so the person can ask for an account again with the right address.
 * Removes its sessions, sign-in codes, firm memberships, open invitations, Chrome captures, Colaborări and Angajare data
 * (applications, CVs; the firm's ads pass to another administrator); a firm made only for this person (no other members
 * or invitations) goes too. Activity stays in `events`; a copy stays in the audit log.
 */
export async function deleteUser(db: D1Database, by: User, id: string) {
  if (id === by.id) return { error: "Nu îți poți șterge propriul cont." };
  const u = await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<Row>();
  if (!u) return { error: "Contul nu mai există." };
  if (u.is_superadmin) return { error: "Scoate întâi drepturile de administrator UVALO." };
  const email = u.email.toLowerCase();

  // firms where this person is the only one (an individual account): deleted with it
  const { results: lone } = await db.prepare(`SELECT m.org_id AS id FROM memberships m WHERE m.user_id = ?
      AND NOT EXISTS (SELECT 1 FROM memberships o WHERE o.org_id = m.org_id AND o.user_id <> ?)
      AND NOT EXISTS (SELECT 1 FROM invites i WHERE i.org_id = m.org_id AND lower(i.email) <> ?)
      AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.org_id = m.org_id AND s.user_id <> ?)`)
    .bind(id, id, email, id).all<{ id: string }>();

  // Angajare: an ad the person published passes to another administrator of the firm (the owner first); with none left it goes,
  // with its applications. The CVs of the applications that go and the CV kept in the account leave storage after the batch.
  const heir = `(SELECT m.user_id FROM memberships m WHERE m.org_id = job_posts.org_id AND m.user_id <> ?1 AND m.status = 'active' AND m.role IN ('owner', 'admin')
    ORDER BY m.role = 'owner' DESC LIMIT 1)`;
  const gone = "SELECT id FROM job_posts WHERE created_by = ?1", apps = `SELECT id FROM job_applications WHERE user_id = ?1 OR post_id IN (${gone})`;
  const { results: cvs } = await db.prepare(`SELECT cv_key FROM job_applications WHERE cv_key IS NOT NULL
      AND (user_id = ?1 OR post_id IN (SELECT id FROM job_posts WHERE created_by = ?1 AND ${heir} IS NULL))
    UNION ALL SELECT cv_key FROM job_cv WHERE user_id = ?1`).bind(id).all<{ cv_key: string }>();

  const one = (sql: string) => db.prepare(sql).bind(id);
  const st: D1PreparedStatement[] = [
    one("DELETE FROM sessions WHERE user_id = ?"),
    one("DELETE FROM email_changes WHERE user_id = ?"),
    db.prepare("DELETE FROM auth_codes WHERE lower(email) = ?").bind(email),
    db.prepare("UPDATE invites SET cancelled_at = ? WHERE lower(email) = ? AND accepted_at IS NULL AND cancelled_at IS NULL").bind(now(), email),
    one("DELETE FROM memberships WHERE user_id = ?"),
    one("DELETE FROM chrome_slices WHERE batch_id IN (SELECT id FROM chrome_batches WHERE user_id = ?)"),
    one("DELETE FROM chrome_batches WHERE user_id = ?"),
    one("DELETE FROM insp_files WHERE inspection_id IN (SELECT id FROM inspections WHERE created_by = ?)"),
    one("DELETE FROM insp_log WHERE inspection_id IN (SELECT id FROM inspections WHERE created_by = ?)"),
    one("DELETE FROM insp_sheets WHERE inspection_id IN (SELECT id FROM inspections WHERE created_by = ?)"),
    one("UPDATE insp_sheets SET assignee_id = NULL WHERE assignee_id = ?"),
    one("UPDATE insp_sheets SET deleted_by = NULL WHERE deleted_by = ?"),
    // Colaborări posts tied to the person's inspections lose the tie first (FK)
    one("UPDATE collab_posts SET inspection_id = NULL WHERE inspection_id IN (SELECT id FROM inspections WHERE created_by = ?)"),
    one("DELETE FROM inspections WHERE created_by = ?"),
    one("UPDATE inspections SET assignee_id = NULL WHERE assignee_id = ?"),
    one("DELETE FROM insp_templates WHERE created_by = ?"),
    one("DELETE FROM insp_devices WHERE user_id = ?"),
    one("DELETE FROM oauth_tokens WHERE user_id = ?"),
    one("DELETE FROM oauth_codes WHERE user_id = ?"),
    one("DELETE FROM insp_push WHERE user_id = ?"),
    one("DELETE FROM insp_pair_codes WHERE user_id = ?"),
    one("UPDATE feedback SET user_id = NULL WHERE user_id = ?"),
    one("UPDATE feedback_replies SET user_id = NULL WHERE user_id = ?"),
    one("DELETE FROM survey_answers WHERE user_id = ?"),
    one("DELETE FROM office_leaves WHERE user_id = ?"),
    one("UPDATE office_leaves SET decided_by = NULL WHERE decided_by = ?"),
    one("DELETE FROM office_links WHERE user_id = ?"),
    one("UPDATE office_links SET created_by = NULL WHERE created_by = ?"),
    one("UPDATE office_links SET decided_by = NULL WHERE decided_by = ?"),
    one("UPDATE office_links SET ended_by = NULL WHERE ended_by = ?"),
    db.prepare("DELETE FROM peer_links WHERE a_id = ?1 OR b_id = ?1").bind(id),
    one("UPDATE peer_links SET ended_by = NULL WHERE ended_by = ?"),
    one("DELETE FROM referrals WHERE by_user = ?"),
    one("UPDATE account_requests SET user_id = NULL WHERE user_id = ?"),
    one("UPDATE account_requests SET decided_by = NULL WHERE decided_by = ?"),
    one("UPDATE orgs SET created_by = NULL WHERE created_by = ?"),
    one("UPDATE invites SET invited_by = NULL WHERE invited_by = ?"),
    one("UPDATE users SET created_by = NULL WHERE created_by = ?"),
    // Colaborări: the person's posts (with everything on them), requests, conversations, messages, notifications, profile
    db.prepare(`DELETE FROM collab_messages WHERE user_id = ?1 OR conv_id IN (SELECT id FROM collab_convs WHERE author_id = ?1 OR peer_id = ?1
      OR post_id IN (SELECT id FROM collab_posts WHERE user_id = ?1))`).bind(id),
    db.prepare("DELETE FROM collab_convs WHERE author_id = ?1 OR peer_id = ?1 OR post_id IN (SELECT id FROM collab_posts WHERE user_id = ?1)").bind(id),
    db.prepare("DELETE FROM collab_requests WHERE user_id = ?1 OR post_id IN (SELECT id FROM collab_posts WHERE user_id = ?1)").bind(id),
    db.prepare("DELETE FROM collab_views WHERE user_id = ?1 OR post_id IN (SELECT id FROM collab_posts WHERE user_id = ?1)").bind(id),
    db.prepare("DELETE FROM collab_reviews WHERE by_id = ?1 OR user_id = ?1 OR post_id IN (SELECT id FROM collab_posts WHERE user_id = ?1)").bind(id),
    one("UPDATE collab_posts SET chosen_id = NULL WHERE chosen_id = ?"),
    one("DELETE FROM collab_notifs WHERE user_id = ?"),
    one("DELETE FROM collab_posts WHERE user_id = ?"),
    one("DELETE FROM collab_profiles WHERE user_id = ?"),
    // Angajare: the ads pass to an heir or go (above); the person's applications go with their conversation; what the person
    // wrote for a firm in other conversations stays without the author; the team's notes and stars, views, saved ads, alerts, CV go
    db.prepare(`UPDATE job_posts SET created_by = ${heir} WHERE created_by = ?1 AND ${heir} IS NOT NULL`).bind(id),
    db.prepare(`DELETE FROM job_messages WHERE app_id IN (${apps})`).bind(id),
    one("UPDATE job_messages SET user_id = NULL WHERE user_id = ?"),
    db.prepare(`DELETE FROM job_notes WHERE user_id = ?1 OR app_id IN (${apps})`).bind(id),
    db.prepare(`DELETE FROM job_stars WHERE user_id = ?1 OR app_id IN (${apps})`).bind(id),
    db.prepare(`DELETE FROM job_applications WHERE id IN (${apps})`).bind(id),
    db.prepare(`UPDATE job_applications SET seen_by = NULLIF(seen_by, ?1), opened_by = NULLIF(opened_by, ?1), hire_by = NULLIF(hire_by, ?1)
      WHERE ?1 IN (seen_by, opened_by, hire_by)`).bind(id),
    db.prepare(`DELETE FROM job_views WHERE user_id = ?1 OR post_id IN (${gone})`).bind(id),
    db.prepare(`DELETE FROM job_saved WHERE user_id = ?1 OR post_id IN (${gone})`).bind(id),
    one("DELETE FROM job_posts WHERE created_by = ?"),
    db.prepare(`UPDATE job_posts SET receivers = COALESCE((SELECT json_group_array(value) FROM json_each(job_posts.receivers) WHERE value <> ?1), '[]')
      WHERE instr(receivers, ?1) > 0`).bind(id),
    one("DELETE FROM job_alerts WHERE user_id = ?"),
    one("DELETE FROM job_cv WHERE user_id = ?"),
  ];
  for (const o of lone) {
    st.push(db.prepare("DELETE FROM invites WHERE org_id = ?").bind(o.id), db.prepare("UPDATE sessions SET org_id = NULL WHERE org_id = ?").bind(o.id),
      db.prepare("DELETE FROM orgs WHERE id = ?").bind(o.id));
  }
  st.push(one("DELETE FROM users WHERE id = ?"));
  await db.batch(st); // one transaction: all or nothing
  if (cvs.length) { const bucket = await getFiles(); for (const r of cvs) await bucket?.delete(r.cv_key).catch(() => {}); }

  // the test groups of Colaborări and Angajare
  for (const key of ["collab", "angajare_mode"]) {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(key).first<{ value: string }>().catch(() => null);
    if (!row?.value.includes(id)) continue;
    const d = JSON.parse(row.value) as { users?: string[] };
    d.users = (d.users ?? []).filter((x) => x !== id);
    await db.prepare("UPDATE app_settings SET value = ?, updated_at = ?, updated_by = ? WHERE key = ?").bind(JSON.stringify(d), now(), by.id, key).run();
  }
  const { avatar: _a, ...snapshot } = u;
  await audit(db, by.id, "user.delete", "user", id, JSON.stringify({ removed: snapshot, orgs: lone.map((o) => o.id) }).slice(0, 4000));
  return { ok: true, email: u.email, orgs: lone.length };
}

export const CLOSE_REASONS: [string, string][] = [
  ["nu_folosesc", "Nu folosesc platforma"], ["lipsa_functii", "Lipsesc funcții de care am nevoie"], ["alt_instrument", "Folosesc alt instrument"],
  ["nu_mai_evaluez", "Nu mai lucrez ca evaluator"], ["alt_cont", "Am alt cont"], ["altceva", "Alt motiv"],
];

/**
 * The person closes their own account ("Contul meu" → "Închide contul"): nothing is deleted. The account gets status
 * 'closed' (Admin → Utilizatori → "Au renunțat"), its sessions are signed out but kept, history stays, the seat in a firm
 * is freed; in Colaborări the profile stops receiving notifications and the active posts are archived. In Angajare the
 * open applications are withdrawn and the CVs deleted (jobsOnClose). Asking for an account again (same email) makes it active again.
 */
export async function closeAccount(db: D1Database, u: User, reason: string, note: string) {
  if (u.is_superadmin) return { error: "Contul de administrator UVALO nu se poate închide singur. Cere altui administrator să-ți scoată drepturile." };
  // the person runs a firm that has colleagues: the firm must not be left without someone to run it
  const firm = await db.prepare(`SELECT o.name FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ?1 AND m.status = 'active' AND m.role IN ('owner', 'admin')
      AND NOT EXISTS (SELECT 1 FROM memberships x JOIN users xu ON xu.id = x.user_id WHERE x.org_id = m.org_id AND x.user_id <> ?1 AND x.status = 'active' AND x.role IN ('owner', 'admin') AND xu.status = 'active')
      AND EXISTS (SELECT 1 FROM memberships y JOIN users yu ON yu.id = y.user_id WHERE y.org_id = m.org_id AND y.user_id <> ?1 AND y.status = 'active' AND yu.status IN ('active', 'invited')) LIMIT 1`)
    .bind(u.id).first<{ name: string }>();
  if (firm) return { error: `Administrezi firma ${firm.name}, care mai are colegi. Fă întâi pe altcineva administrator din „Firma mea” sau scrie-ne la office@uvalo.ro.` };
  const why = CLOSE_REASONS.find(([k]) => k === reason)?.[1] ?? null;
  const text = [why, note.trim().slice(0, 500) || null].filter(Boolean).join(" — ") || null;
  const t = now();
  await db.batch([
    db.prepare("UPDATE users SET status = 'closed', closed_at = ?, close_reason = ? WHERE id = ?").bind(t, text, u.id),
    db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(t, u.id),
    db.prepare("UPDATE collab_profiles SET available = 0 WHERE user_id = ?").bind(u.id),
    db.prepare("UPDATE collab_posts SET status = 'archived' WHERE user_id = ? AND status = 'active'").bind(u.id),
    // colegi asociați: the open links end (the colleagues no longer see the person at "Cine o face")
    db.prepare("UPDATE peer_links SET status = CASE WHEN status = 'active' THEN 'ended' ELSE 'cancelled' END, ended_by = ?1, ended_at = ?2 WHERE (a_id = ?1 OR b_id = ?1) AND status IN ('invited', 'active')").bind(u.id, t),
  ]);
  // Angajare: the open applications are withdrawn (content and CVs deleted), the alerts stop, the account CV goes, the ads run alone close
  await jobsOnClose(db, u.id).catch(() => null);
  await audit(db, u.id, "user.close", "user", u.id, text ?? undefined);
  return { ok: true };
}
