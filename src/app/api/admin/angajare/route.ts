import { NextResponse } from "next/server";
import { api, err, json, str } from "@/lib/api";
import { audit } from "@/lib/auth";
import { track } from "@/lib/track";
import { modeSettings, setModeSettings } from "@/lib/modmode";
import { hidePost, jobCounts, jobSettings, purgeJobsTest, setJobSettings } from "@/lib/jobs";

/**
 * Angajare in the administration: the mode (Dezactivat / Test / Activ) and the test group, deleting the test data, the gate for
 * publishing (free now; „plan” = only the firms whose plan has the module, up to plans.limits.jobs_active ads) and hiding an ad.
 */
export async function POST(req: Request) {
  const a = await api("super");
  if ("res" in a) return a.res;
  const b = await json(req);
  const cur = await modeSettings(a.db, "angajare");
  const actor = a.c.user.id;
  switch (b.action) {
    case "mode": {
      const mode = b.mode === "on" || b.mode === "test" || b.mode === "off" ? b.mode : null;
      if (!mode) return err("Alege modul.");
      await setModeSettings(a.db, "angajare", actor, { ...cur, mode });
      await audit(a.db, actor, "job.mode", "angajare", undefined, mode);
      await track(a.db, a.c, "admin", "jobs_mode", mode);
      return NextResponse.json({ ok: true, mode });
    }
    case "add_many": {
      const ids = Array.isArray(b.user_ids) ? [...new Set((b.user_ids as unknown[]).filter((x): x is string => typeof x === "string"))].slice(0, 200) : [];
      if (!ids.length) return err("Alege cel puțin o persoană.");
      const { results } = await a.db.prepare(`SELECT id, name, email, anevar_no FROM users WHERE status = 'active' AND id IN (${ids.map(() => "?").join(",")})`).bind(...ids)
        .all<{ id: string; name: string; email: string; anevar_no: string | null }>();
      const add = results.filter((u) => !cur.users.includes(u.id));
      if (add.length) await setModeSettings(a.db, "angajare", actor, { ...cur, users: [...cur.users, ...add.map((u) => u.id)] });
      for (const u of add) await audit(a.db, actor, "job.test_add", "user", u.id, u.email);
      return NextResponse.json({ ok: true, users: add.map((u) => ({ id: u.id, name: u.name || u.email, email: u.email, anevar: u.anevar_no })) });
    }
    case "remove": {
      const id = str(b.user_id, 60);
      await setModeSettings(a.db, "angajare", actor, { ...cur, users: cur.users.filter((x) => x !== id) });
      await audit(a.db, actor, "job.test_remove", "user", id);
      return NextResponse.json({ ok: true });
    }
    case "purge": {
      const n = await purgeJobsTest(a.db);
      await audit(a.db, actor, "job.purge_test", "angajare", undefined, String(n));
      await track(a.db, a.c, "admin", "jobs_purge", null, { rows: n });
      return NextResponse.json({ ok: true, deleted: n, counts: await jobCounts(a.db) });
    }
    case "settings": {
      const s = await jobSettings(a.db);
      const num = (x: unknown, max: number) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.min(max, Math.round(x))) : null);
      const v = {
        access: b.access === "plan" ? ("plan" as const) : b.access === "free" ? ("free" as const) : s.access,
        max_active: num(b.max_active, 100) ?? s.max_active,
        daily_apps: num(b.daily_apps, 200) || s.daily_apps,
      };
      await setJobSettings(a.db, actor, v);
      await audit(a.db, actor, "job.settings", "angajare", undefined, JSON.stringify(v));
      return NextResponse.json({ ok: true, settings: v });
    }
    case "hide": {
      const id = str(b.id, 60);
      if (!id) return err("Alege anunțul.");
      if (!(await hidePost(a.db, actor, id, b.on !== false))) return err("Anunțul nu mai există.");
      return NextResponse.json({ ok: true });
    }
  }
  return err("Acțiune necunoscută.");
}
