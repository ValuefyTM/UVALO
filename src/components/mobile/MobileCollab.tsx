"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CollabState, Person, colleagueProfile } from "@/lib/collab";
import {
  byNeed, COUNTIES, daysTo, distText, dueInfo, givenName, inZoneOf, KINDS, km, kmText, POST_SPECS, PROPS, RATINGS, SEATS, todayRo, YEARS, zoneSummary,
  type CollabMode, type Kind, type Rating,
} from "@/lib/collab-shared";
import { nr } from "@/lib/plural";
import { isJSub, jobsCount, jobsGo, JobsHome, JobsScreen, useJobs, type JCtx, type JSub, type JTab } from "./MobileJobs";
import { shrink } from "./store";

/*
 * Phone app → tab „Colaborări” (the same data as on the web, /api/colaborari): the feed (in my zones / all / the nearest / saved)
 * with compact cards; a post on its own screen, with „Vreau detalii” at the bottom; my posts with the colleagues who asked
 * (Nu de data asta · Deschide conversația · Alege pentru lucrare), my requests as a timeline, the finished jobs with „Cum a mers?”;
 * the conversations (a proposed time, CF / plan, the address); the coverage zone, the notifications and a colleague's profile.
 * The screens inside the tab are part of the app's history (the phone's Back button), through `view` / `nav` from MobileApp.
 */

type State = CollabState & { mode: CollabMode };
type FeedPost = State["feed"][number];
type MinePost = State["mine"][number];
type MyReq = State["myRequests"][number];
type Conv = State["convs"][number];
type Notif = State["notifs"][number];
type Colleague = NonNullable<Awaited<ReturnType<typeof colleagueProfile>>>;

export type CTab = "feed" | "jobs" | "mine" | "chat" | "new";
export type MineTab = "posts" | "req" | "done";
/** An inner screen of the tab: a post, a conversation, the zone, the notifications, editing my post, a colleague's profile; the Angajare screens (JSub, "j…"). */
export type CSub = { s: "post"; id: string; ask?: boolean } | { s: "conv"; id: string } | { s: "zone"; then?: string } | { s: "notifs" } | { s: "edit"; id: string } | { s: "profile"; uid: string }
  | JSub;
export type CView = { tab?: CTab; mt?: MineTab; hl?: string; sub?: CSub; jt?: JTab };

/* ---------- small helpers ---------- */

type Res = Record<string, unknown> & { error?: string };
async function call(body: Record<string, unknown>): Promise<Res> {
  const r = await fetch("/api/colaborari", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!r) return { error: "Fără semnal. Încearcă din nou când ai rețea." };
  const d = ((await r.json().catch(() => ({}))) ?? {}) as Res;
  return r.ok ? d : { error: d.error || "Nu a mers. Încearcă din nou." };
}

const TZ = "Europe/Bucharest";
function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "chiar acum";
  if (m < 60) return `acum ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "acum o oră" : `acum ${h} ore`;
  const d = Math.round(h / 24);
  return d === 1 ? "ieri" : `acum ${d} zile`;
}
const roDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const hm = (iso: string) => new Date(iso).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dm = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" });
const cap = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const weekday = (d: string) => cap(new Date(`${d}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }));
/** "azi, 09:34" · "ieri, 09:10" · "8 dec., 14:20" */
function when(iso: string) {
  const x = daysTo(roDay(iso));
  return `${x === 0 ? "azi" : x === -1 ? "ieri" : dm(roDay(iso))}, ${hm(iso)}`;
}
/** The time in the conversation list: "09:41" today, "ieri", "8 dec.". */
function stamp(iso: string) {
  const x = daysTo(roDay(iso));
  return x === 0 ? hm(iso) : x === -1 ? "ieri" : dm(roDay(iso));
}
const dayLabel = (day: string) => { const x = daysTo(day); return x === 0 ? "Azi" : x === -1 ? "Ieri" : dm(day); };
/** The due date on the post's screen: "Mâine, 16 dec.", "Vineri, 19 dec.", "A trecut pe 12 dec.". */
function dueLong(due: string | null) {
  if (!due) return "Fără termen";
  const n = daysTo(due) ?? 0;
  return n < 0 ? `A trecut pe ${dm(due)}` : n === 0 ? `Azi, ${dm(due)}` : n === 1 ? `Mâine, ${dm(due)}` : n === 2 ? `Poimâine, ${dm(due)}` : weekday(due);
}
/** "Lugoj, Timiș", or just "Arad" when the town and the county share the name. */
const where = (p: { city: string; county: string }) => (p.city.trim().toLowerCase() === p.county.toLowerCase() ? p.city : `${p.city}, ${p.county}`);
const lei = (n: number) => `${n.toLocaleString("ro-RO")} lei`;
const first = givenName;
/** The distance from the phone: under 1 km it is "lângă tine", not "0 km de tine". */
const fromMe = (d: number) => (d < 1 ? "lângă tine" : `${kmText(d)} de tine`);
const jobsText = (n?: number) => (n ? nr(n, "lucrare finalizată", "lucrări finalizate") : "prima lucrare");
/** Under the name: "EPI, EBM · leg. 16880 · 4 lucrări finalizate". */
const authorLine = (p: Person) => [p.specs, p.legit ? `leg. ${p.legit}` : null, jobsText(p.jobs)].filter(Boolean).join(" · ");
const short = (t: string, n = 90) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const maps = (q: { text?: string; lat?: number | null; lng?: number | null }) =>
  q.lat != null && q.lng != null ? `https://www.google.com/maps/search/?api=1&query=${q.lat},${q.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.text ?? "")}`;
const tel = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;
const pickedText = (name: string, r: Res) => `L-ai ales pe ${name}. Lucrarea e „În lucru”; ceilalți colegi au primit răspunsul.${r.inspection_id ? " Inspecția i-a ajuns pe telefon." : ""}`;

const REQ_ST: Record<string, [string, string]> = { nou: ["Nou", "new"], contactat: ["În discuție", "ok"], ales: ["Ales", "ok"], respins: ["Nu de data asta", ""], inchis: ["Închisă", ""] };

function Av({ p, size: s = 32 }: { p: Pick<Person, "id" | "init" | "avatar">; size?: number }) {
  const [bad, setBad] = useState(false);
  const st = { width: s, height: s, fontSize: Math.round(s * 0.36) };
  // eslint-disable-next-line @next/next/no-img-element
  return p.avatar && !bad ? <img className="mcAv" src={`/api/avatar/${p.id}`} alt="" width={s} height={s} style={st} onError={() => setBad(true)} />
    : <span className="mcAv" style={st} aria-hidden="true">{p.init}</span>;
}

const Ico = {
  bell: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></svg>,
  back: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>,
  check: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>,
  mark: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M6 3.5h12v17l-6-4-6 4z" /></svg>,
  pin: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 22s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg>,
  near: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>,
  phone: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>,
  clip: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m21 12-8.5 8.5a5 5 0 0 1-7-7L14 5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 8" /></svg>,
  send: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  cal: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  doc: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>,
};
const Back = ({ onClick }: { onClick: () => void }) => <button type="button" className="mbBack" aria-label="Înapoi" onClick={onClick}>{Ico.back}</button>;

/** "Văzut de N colegi": the cards that were on the screen (at least 60% visible), sent a few at a time. */
const seenSent = new Set<string>();
function useSeen(ids: string) {
  useEffect(() => {
    if (!ids || typeof IntersectionObserver === "undefined") return;
    const q = new Set<string>();
    const flush = () => {
      if (!q.size) return;
      const list = [...q]; q.clear();
      void fetch("/api/colaborari", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "seen", ids: list }), keepalive: true }).catch(() => {});
    };
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        const id = (e.target as HTMLElement).dataset.seen;
        if (e.isIntersecting && id && !seenSent.has(id)) { seenSent.add(id); q.add(id); }
      }
    }, { threshold: 0.6 });
    document.querySelectorAll<HTMLElement>("[data-seen]").forEach((el) => io.observe(el));
    const t = setInterval(flush, 4000);
    return () => { io.disconnect(); clearInterval(t); flush(); };
  }, [ids]);
}

/** The posts saved on this phone (the bookmark on a post's screen). */
function useSaved(): [Set<string>, (id: string) => boolean] {
  const [s, setS] = useState<Set<string>>(new Set());
  useEffect(() => { try { setS(new Set(JSON.parse(localStorage.getItem("collab-saved") || "[]") as string[])); } catch {} }, []);
  const toggle = (id: string) => {
    const n = new Set(s), on = !n.has(id);
    if (on) n.add(id); else n.delete(id);
    setS(n);
    try { localStorage.setItem("collab-saved", JSON.stringify([...n].slice(-200))); } catch {}
    return on;
  };
  return [s, toggle];
}

const CACHE = "collab-state";
const readCache = () => { if (typeof window === "undefined") return null; try { return JSON.parse(localStorage.getItem(CACHE) || "null") as State | null; } catch { return null; } };

type Act = (key: string, body: Record<string, unknown>, ok?: string | ((r: Res) => string | void)) => Promise<Res | null>;
type Ctx = {
  st: State; busy: string; act: Act; say: (m: string) => void; view: CView; nav: (v: CView, replace?: boolean) => void; back: () => void;
  here: [number, number] | null; locate: () => void; app: string; onInsp?: (id: string) => void; load: () => Promise<void>;
};

/* ---------- the tab ---------- */

export function MobileCollab({ on, jobsOn, app, say, pos, onMe, me, view, nav, back, onCount, onInsp }: {
  on: boolean; jobsOn?: boolean; app: string; online?: boolean; say: (m: string) => void; pos: React.RefObject<[number, number] | null>; onMe: () => void; me?: ReactNode;
  view: CView; nav: (v: CView, replace?: boolean) => void; back: () => void; onCount?: (n: number) => void; onInsp?: (id: string) => void;
}) {
  const [st, setSt] = useState<State | null>(readCache);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [saved, toggleSaved] = useSaved();
  // the feed's choices stay while a post is open
  const [flt, setFlt] = useState<"zone" | "all" | "saved" | null>(null);
  const [near, setNear] = useState(false);
  const [only, setOnly] = useState(false);
  // where the phone is now: the distance to each post ("3 km de tine")
  const [here, setHere] = useState<[number, number] | null>(pos.current);
  const locate = useCallback((ask = false) => {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition((p) => setHere([p.coords.latitude, p.coords.longitude]),
      () => { if (ask) say("Locația e blocată: pornește-o din setările telefonului pentru aplicație."); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
  }, [say]);
  useEffect(() => { if (on) locate(); }, [on, locate]);

  const load = useCallback(async () => {
    const r = await fetch("/api/colaborari", { cache: "no-store" }).catch(() => null);
    if (!r) { setErr(navigator.onLine ? "Nu am putut încărca anunțurile." : "Fără semnal: anunțurile se încarcă când revine rețeaua."); return; }
    const j = (await r.json().catch(() => ({}))) as State & { error?: string };
    if (!r.ok) { setErr(j.error || "Nu am putut încărca anunțurile."); return; }
    setErr(""); setSt(j);
    try { localStorage.setItem(CACHE, JSON.stringify(j)); } catch {}
  }, []);
  useEffect(() => {
    if (!on) return;
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30000);
    return () => clearInterval(t);
  }, [on, load]);
  // Colaborări → Posturi (Angajare): its own state; without Colaborări the tab is only Angajare
  const jobs = useJobs(!!jobsOn);
  const reloadJobs = jobs.load;
  // the bottom menu's dot: the unread notifications (the Colaborări ones include the Angajare ones; without Colaborări only these)
  useEffect(() => {
    if (on) { if (st) onCount?.(st.notifs.filter((n) => !n.read).length); }
    else if (jobsOn && jobs.js) onCount?.(jobs.js.notifs.filter((n) => !n.read).length);
  }, [on, st, jobsOn, jobs.js, onCount]);

  // back on the tab's main screen: fresh data, and the list where it was
  const mainY = useRef(0), hadSub = useRef(false);
  useEffect(() => {
    if (view.sub) { hadSub.current = true; return; }
    if (!hadSub.current) return;
    hadSub.current = false;
    const y = mainY.current;
    requestAnimationFrame(() => window.scrollTo(0, y));
    if (on) void load();
    if (jobsOn) void reloadJobs();
  }, [view.sub, load, on, jobsOn, reloadJobs]);
  const go = useCallback((v: CView, replace?: boolean) => { if (!view.sub && v.sub) mainY.current = window.scrollY; nav(v, replace); }, [nav, view.sub]);

  const act: Act = useCallback(async (key, body, ok) => {
    if (!navigator.onLine) { say("Fără semnal: încearcă din nou când ai rețea."); return null; }
    setBusy(key);
    const r = await call(body);
    setBusy("");
    if (r.error) { say(r.error); return null; }
    const m = typeof ok === "function" ? ok(r) : ok;
    if (m) say(m);
    await load();
    return r;
  }, [load, say]);

  const meBtn = <button type="button" className="mbAv" onClick={onMe} aria-label="Contul meu">{me}</button>;
  const head = (sub: string, bell?: ReactNode, title = "Colaborări") => (
    <header className="mbHead mcHead">
      <div className="mbHeadRow"><span><b>{title}</b><small>{sub}</small></span><span className="mbHeadBtns">{bell}{meBtn}</span></div>
    </header>
  );
  const jc: JCtx | null = jobsOn && jobs.js ? {
    s: jobs.js, load: reloadJobs, say, back, app,
    view: { jt: view.jt, sub: isJSub(view.sub) ? view.sub : undefined },
    nav: (v, r) => go({ tab: "jobs", jt: v.jt ?? view.jt, sub: v.sub }, r),
  } : null;
  const jobsWait = <div className="mbBody">{jobs.err ? <p className="mbErr" role="alert">{jobs.err}</p> : <p className="mbEmpty">Se încarcă posturile…</p>}</div>;
  // Angajare without Colaborări: the tab is the posts (Posturi), with its own bell
  if (!on && jobsOn) {
    if (!jc) return <>{head("Posturi în firmele de evaluare", undefined, "Angajare")}{jobsWait}</>;
    if (isJSub(view.sub)) return <JobsScreen c={jc} sub={view.sub} />;
    const jn = jc.s.notifs.filter((n) => !n.read).length;
    const jbell = (
      <button type="button" className="mbBell" onClick={() => go({ tab: "jobs", jt: view.jt, sub: { s: "jnotifs" } })} aria-label={jn ? `Notificări, ${jn} noi` : "Notificări"}>
        {Ico.bell}{jn > 0 && <i>{jn > 9 ? "9+" : jn}</i>}
      </button>
    );
    return <>{head("Posturi în firmele de evaluare", jbell, "Angajare")}<div className="mbBody mcBody">{jobs.err && <p className="mbErr" role="alert">{jobs.err}</p>}<JobsHome c={jc} /></div></>;
  }
  if (!on) return <>{head("Lucrări între evaluatori, în zona ta")}<div className="mbBody"><div className="mbSoon"><b>În curând</b><small>Colaborările nu sunt încă deschise pentru contul tău.</small></div></div></>;
  if (!st) return <>{head("Lucrări între evaluatori, în zona ta")}<div className="mbBody">{err ? <p className="mbErr" role="alert">{err}</p> : <p className="mbEmpty">Se încarcă…</p>}</div></>;

  const c: Ctx = { st, busy, act, say, view, nav: go, back, here, locate: () => locate(true), app, onInsp, load };
  const sub = view.sub;
  if (isJSub(sub)) return jc ? <JobsScreen c={jc} sub={sub} /> : <>{head("Angajare · posturi în firmele de evaluare")}{jobsWait}</>;
  if (sub?.s === "post") return <PostScreen key={sub.id} c={c} id={sub.id} ask={!!sub.ask} saved={saved.has(sub.id)} onSave={() => toggleSaved(sub.id)} />;
  if (sub?.s === "conv") return <ChatScreen key={sub.id} c={c} id={sub.id} />;
  if (sub?.s === "zone") return <ZoneScreen c={c} then={sub.then} />;
  if (sub?.s === "notifs") return <NotifScreen c={c} />;
  if (sub?.s === "edit") return <EditScreen c={c} id={sub.id} />;
  if (sub?.s === "profile") return <ProfileScreen key={sub.uid} c={c} uid={sub.uid} />;

  const tab = view.tab === "jobs" && !jobsOn ? "feed" : view.tab ?? "feed";
  const setTab = (t: CTab) => { nav({ tab: t, mt: view.mt, jt: view.jt }, true); window.scrollTo(0, 0); };
  const jobsN = jobsCount(jobs.js);
  const unreadN = st.notifs.filter((n) => !n.read).length;
  const msgN = st.convs.reduce((n, x) => n + x.unread, 0);
  const mineN = st.mine.reduce((n, p) => n + p.requests.filter((r) => r.status === "nou").length, 0)
    + st.mine.filter((p) => p.expire_asked_at && (p.status === "active" || p.status === "inlucru")).length;
  const subT = tab === "feed" ? (st.profile ? zoneSummary(st.profile) : "Lucrări între evaluatori, în zona ta") : tab === "jobs" ? "Angajare · posturi în firmele de evaluare"
    : tab === "mine" ? "Anunțurile mele" : tab === "chat" ? "Conversațiile cu colegii" : "Anunț nou pentru colegi";
  const bell = (
    <button type="button" className="mbBell" onClick={() => go({ ...view, sub: { s: "notifs" } })} aria-label={unreadN ? `Notificări, ${unreadN} noi` : "Notificări"}>
      {Ico.bell}{unreadN > 0 && <i>{unreadN > 9 ? "9+" : unreadN}</i>}
    </button>
  );
  const canZone = !!st.profile?.available;
  return (
    <>
      {head(subT, bell)}
      <div className="mbBody mcBody">
        {st.mode !== "on" && <small className="mcTest">Colaborările sunt în test: anunțurile de acum se pot șterge la lansare.</small>}
        <div className={`mcTabs${jobsOn ? " five" : ""}`} role="tablist" aria-label="Colaborări">
          <button type="button" role="tab" aria-selected={tab === "feed"} onClick={() => setTab("feed")}>Anunțuri</button>
          {jobsOn && <button type="button" role="tab" aria-selected={tab === "jobs"} onClick={() => setTab("jobs")}>Posturi{jobsN ? <i className="mcBadge gold">{jobsN > 9 ? "9+" : jobsN}</i> : null}</button>}
          <button type="button" role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")}>Ale mele{mineN ? <i>{mineN}</i> : null}</button>
          <button type="button" role="tab" aria-selected={tab === "chat"} onClick={() => setTab("chat")}>Mesaje{msgN ? <i>{msgN}</i> : null}</button>
          <button type="button" role="tab" aria-selected={tab === "new"} className="mcNewTab" aria-label={jobsOn ? "Postează un anunț" : undefined} onClick={() => setTab("new")}>{jobsOn ? "+" : "+ Postează"}</button>
        </div>
        {err && <p className="mbErr" role="alert">{err}</p>}
        {tab === "feed" && <Feed c={c} saved={saved} flt={flt ?? (canZone ? "zone" : "all")} setFlt={setFlt} near={near} setNear={setNear} />}
        {tab === "jobs" && (jc ? <JobsHome c={jc} /> : <p className="mbEmpty">{jobs.err || "Se încarcă posturile…"}</p>)}
        {tab === "mine" && <Mine c={c} />}
        {tab === "chat" && <Convs c={c} only={only} setOnly={setOnly} />}
        {tab === "new" && <PostForm c={c} />}
      </div>
    </>
  );
}

/* ---------- the feed ---------- */

function Feed({ c, saved, flt, setFlt, near, setNear }: {
  c: Ctx; saved: Set<string>; flt: "zone" | "all" | "saved"; setFlt: (f: "zone" | "all" | "saved") => void; near: boolean; setNear: (v: boolean) => void;
}) {
  const { st, here } = c;
  const z = st.profile;
  const canZone = !!z?.available;
  const base = st.feed.filter((p) => !p.own);
  const zoneL = base.filter((p) => p.inZone), savedL = base.filter((p) => saved.has(p.id));
  const show = flt === "zone" && canZone ? zoneL : flt === "saved" ? savedL : base;
  const distOf = (p: FeedPost) => (here ? km({ lat: here[0], lng: here[1] }, p) : null);
  const rows = show.map((p) => ({ p, d: distOf(p) }));
  if (near) rows.sort((a, b) => (a.d ?? a.p.dist ?? 1e9) - (b.d ?? b.p.dist ?? 1e9));
  useSeen(rows.map((r) => r.p.id).join(","));
  const open = (id: string, ask = false) => c.nav({ ...c.view, sub: { s: "post", id, ask } });
  return (
    <>
      {!z && (
        <section className="mbCard mcInfo"><b>Din ce zonă vrei lucrări de la colegi?</b>
          <small>Alegi localitatea și cât de departe mergi: primești anunțurile de acolo și vezi distanțele. Un singur ecran.</small>
          <button type="button" className="mbBtn gold" onClick={() => c.nav({ ...c.view, sub: { s: "zone" } })}>Alege zona</button></section>
      )}
      {z && !z.available && (
        <section className="mbCard mcInfo"><b>Doar te uiți</b>
          <small>Nu primești notificări și nu ceri detalii cât timp nu ești disponibil.</small>
          <button type="button" className="mbBtn" onClick={() => c.nav({ ...c.view, sub: { s: "zone" } })}>Sunt disponibil</button></section>
      )}
      <div className="mbOpts mcChips" role="group" aria-label="Ce anunțuri vezi">
        {canZone && <button type="button" aria-pressed={flt === "zone"} onClick={() => setFlt("zone")}>În zonele mele · {zoneL.length}</button>}
        <button type="button" aria-pressed={flt === "all" || (flt === "zone" && !canZone)} onClick={() => setFlt("all")}>Toate{canZone ? "" : ` · ${base.length}`}</button>
        <button type="button" aria-pressed={near} onClick={() => { if (!here) c.locate(); setNear(!near); }}>{Ico.near}Cele mai apropiate</button>
        {(savedL.length > 0 || flt === "saved") && <button type="button" aria-pressed={flt === "saved"} onClick={() => setFlt(flt === "saved" ? (canZone ? "zone" : "all") : "saved")}>Salvate · {savedL.length}</button>}
      </div>
      {rows.length === 0 && (
        <p className="mbEmpty">{flt === "saved" ? "Niciun anunț salvat. Salvezi un anunț din semnul de sus, când îl deschizi." : flt === "zone" && canZone ? "Niciun anunț în zonele tale acum. Vezi „Toate”." : "Niciun anunț activ acum."}</p>
      )}
      {rows.map(({ p, d }) => <FeedCard key={p.id} p={p} d={d} c={c} hl={c.view.hl === p.id} open={open} />)}
    </>
  );
}

function FeedCard({ p, d, c, hl, open }: { p: FeedPost; d: number | null; c: Ctx; hl: boolean; open: (id: string, ask?: boolean) => void }) {
  const req = c.st.myRequests.find((r) => r.post.id === p.id) ?? null;
  const conv = req?.conv_id ? c.st.convs.find((x) => x.id === req.conv_id) ?? null : null;
  const contacted = (p.myRequest === "contactat" || p.myRequest === "ales") && !!conv;
  const due = dueInfo(p.due);
  // the distance from the phone when it is known, else from the base in the profile
  const dist = d != null ? fromMe(d) : distText(p.dist);
  return (
    <article className={`mbCard mcCard${hl ? " hl" : ""}${contacted ? " ok" : ""}`} data-seen={p.id}>
      <button type="button" className="mcHit" onClick={() => open(p.id)}>
        <span className="mcTop">
          <span className={`mcKind k-${p.kind}`}>{KINDS[p.kind]}</span><small className="mcAgo">{ago(p.created_at)}</small>
          {!p.inZone && c.st.profile?.available ? <small className="mcOut">În afara zonei</small> : null}
          {contacted ? <span className="mcTag ok">{Ico.check}Te-a contactat</span> : <span className={`mcTag${due.tone ? ` ${due.tone}` : ""}`}>{due.tone ? due.label : due.short}</span>}
        </span>
        <b className="mcTitle">{p.title}</b>
        <span className="mcFacts">
          <span><b>{p.city}</b>{dist ? ` · ${dist}` : ""}</span>
          {(p.prop || p.spec) && <span>{[p.prop, p.spec].filter(Boolean).join(" · ")}</span>}
          <span>{p.budget ? <>Buget <b>{lei(p.budget)}</b></> : "Onorariu de stabilit"}</span>
        </span>
        <span className="mcNote clamp">{contacted && conv?.last ? `${conv.last.me ? "Tu: " : ""}${short(conv.last.body, 140)}` : p.note}</span>
      </button>
      <div className="mcFoot">
        <span className="mcWho"><Av p={p.author} size={26} /><span><b>{p.author.name}</b> · {p.author.jobs ? nr(p.author.jobs, "lucrare", "lucrări") : "prima lucrare"}</span></span>
        {contacted ? <button type="button" className="mbBtn sm" onClick={() => c.nav({ ...c.view, sub: { s: "conv", id: conv!.id } })}>Mesaje{conv!.unread ? ` · ${conv!.unread}` : ""}</button>
          : p.myRequest === "nou" || p.myRequest === "contactat" ? <small className="mcDone">{Ico.check}Ai cerut detalii</small>
          : p.myRequest === "respins" || p.myRequest === "inchis" ? <small className="mcMuted">Cerere închisă</small>
          : <button type="button" className="mbBtn gold sm" onClick={() => open(p.id, true)}>Vreau detalii</button>}
      </div>
    </article>
  );
}

/* ---------- a post, on its own screen ---------- */

function PostScreen({ c, id, ask, saved, onSave }: { c: Ctx; id: string; ask: boolean; saved: boolean; onSave: () => boolean }) {
  const { st } = c;
  const fp = st.feed.find((x) => x.id === id) ?? null;
  const req = st.myRequests.find((r) => r.post.id === id) ?? null;
  const p = fp ?? req?.post ?? null;
  const z = st.profile;
  const [msg, setMsg] = useState("");
  const [years, setYears] = useState("");
  const [mode, setMode] = useState<"" | "out">("");
  const [error, setError] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  // my own post opens in "Ale mele"
  useEffect(() => { if (fp?.own) c.nav({ tab: "mine", mt: "posts", hl: id }, true); }, [fp?.own]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ask) setTimeout(() => ta.current?.focus(), 250); }, [ask]);
  const bar = (
    <div className="mcTopBar">
      <button type="button" className="mcBackL" onClick={c.back}>{Ico.back}Anunțuri</button>
      {p && <button type="button" className={`mcSave${saved ? " on" : ""}`} aria-pressed={saved} aria-label={saved ? "Scoate din salvate" : "Salvează anunțul"}
        onClick={() => c.say(onSave() ? "Anunțul a fost salvat: îl găsești la „Salvate”." : "Anunțul a fost scos din salvate.")}>{Ico.mark}</button>}
    </div>
  );
  if (!p) return <>{bar}<div className="mbBody"><p className="mbEmpty">Anunțul nu mai este disponibil: autorul l-a închis, l-a atribuit sau l-a șters.</p></div></>;

  const d = c.here ? km({ lat: c.here[0], lng: c.here[1] }, p) : null;
  const due = dueInfo(p.due);
  const base = distText(p.dist);
  const conv = req?.conv_id ? st.convs.find((x) => x.id === req.conv_id) ?? null : null;
  const canAsk = !!fp && fp.status === "active" && !fp.own && !fp.myRequest;
  const outZone = !!fp && !fp.inZone;
  const send = async (force = false) => {
    if (!z || !z.available) return c.nav({ ...c.view, sub: { s: "zone", then: id } });
    if (!z.years && !years) return setError("Alege experiența ta în evaluare: autorul compară colegii care cer detalii.");
    if (outZone && !force) return setMode("out");
    setError("");
    const r = await c.act(`ask-${id}`, { action: "request", post_id: id, msg, ...(z.years ? {} : { years }) }, "Cererea a fost trimisă. Autorul îți răspunde în Mesaje.");
    if (r) { setMsg(""); setMode(""); window.scrollTo(0, 0); }
  };
  const addCounty = async () => {
    if (!z || !fp) return;
    const r = await c.act("zone-add", { action: "profile", extra: [...new Set([...z.extra, fp.county])] }, `Județul ${fp.county} a fost adăugat în zonele tale.`);
    if (r) await send(true);
  };
  return (
    <>
      {bar}
      <div className="mbBody mcPost">
        <span className="mcTop">
          <span className={`mcKind k-${p.kind}`}>{KINDS[p.kind]}</span><small className="mcAgo">{ago(p.created_at)}</small>
          {outZone && z?.available ? <small className="mcOut">În afara zonei</small> : null}
          {due.tone && <span className={`mcTag ${due.tone}`}>{due.label}</span>}
        </span>
        <h1 className="mcH1">{p.title}</h1>
        <dl className="mcRows">
          <div><dt>Unde</dt><dd>{where(p)}{base ? ` · ${base === "în localitate" ? "în localitatea ta" : `${base} de baza ta`}` : ""}{d != null ? ` · ${fromMe(d)}` : ""}</dd></div>
          <div><dt>Termen</dt><dd>{dueLong(p.due)}</dd></div>
          <div><dt>Buget</dt><dd>{p.budget ? lei(p.budget) : "De stabilit"}</dd></div>
          <div><dt>Lucrare</dt><dd>{[KINDS[p.kind], p.prop?.toLowerCase(), p.spec].filter(Boolean).join(" · ")}</dd></div>
        </dl>
        <p className="mcDesc">{p.note}</p>
        <section className="mbCard mcAuthorCard">
          <Av p={p.author} size={42} />
          <span><b>{p.author.name}</b><small>{authorLine(p.author)}</small></span>
          <button type="button" className="mbBtn sm" onClick={() => c.nav({ ...c.view, sub: { s: "profile", uid: p.author.id } })}>Profil</button>
        </section>
        <a className="mcMapBox" href={maps({ lat: p.lat, lng: p.lng, text: `${p.city}, județul ${p.county}` })} target="_blank" rel="noopener">
          <span className="mcMapPin" aria-hidden="true">{Ico.pin}</span>
          <span className="mcMapLbl">{Ico.pin}{p.city} · deschide în hărți ↗</span>
        </a>
        {req && <section className="mbCard mcReqCard"><ReqSteps r={req} c={c} /></section>}
        {conv && !req && <button type="button" className="mbBtn gold big" onClick={() => c.nav({ ...c.view, sub: { s: "conv", id: conv.id } })}>Deschide conversația</button>}
        {!canAsk && !req && fp?.myRequest && <small className="mbCenterSmall">Autorul a închis cererea ta la acest anunț.</small>}
      </div>
      {canAsk && (
        <footer className="mbFoot mcAskFoot">
          {mode === "out" && fp ? (
            <>
              <small className="mcOutLine">{fp.county} nu e în zonele tale: de acolo nu primești notificări. Ceri detalii oricum?</small>
              <span className="mbGrid2">
                <button type="button" className="mbBtn" disabled={!!c.busy} onClick={addCounty}>Adaug {fp.county}</button>
                <button type="button" className="mbBtn gold" disabled={!!c.busy} onClick={() => send(true)}>Cer detalii oricum</button>
              </span>
              <button type="button" className="mbLink mcCenterLink" onClick={() => setMode("")}>Anulează</button>
            </>
          ) : !z || !z.available ? (
            <>
              <button type="button" className="mbBtn gold big" onClick={() => send()}>{!z ? "Alege zona și cere detalii" : "Sunt disponibil · cer detalii"}</button>
              <small className="mbCenterSmall">{!z ? "Ca să ceri detalii, alege întâi zona în care lucrezi: un singur ecran." : "Acum doar te uiți: devii disponibil, apoi trimiți cererea."}</small>
            </>
          ) : (
            <>
              {!z.years && <><small className="mbCap">EXPERIENȚA TA ÎN EVALUARE</small>
                <span className="mbOpts">{YEARS.map((y) => <button key={y} type="button" aria-pressed={years === y} onClick={() => { setYears(y); setError(""); }}>{y}</button>)}</span></>}
              <textarea ref={ta} className="mbIn" rows={2} value={msg} maxLength={1000} onChange={(e) => setMsg(e.target.value)} placeholder="Mesaj pentru autor (opțional): când poți ajunge, întrebări" aria-label="Mesaj pentru autor" />
              {error && <small className="mbErr" role="alert">{error}</small>}
              <button type="button" className="mbBtn gold big" disabled={!!c.busy} onClick={() => send()}>{c.busy === `ask-${id}` ? "Se trimite…" : "Vreau detalii"}</button>
              <small className="mbCenterSmall">Telefonul și emailul apar după ce autorul deschide conversația.</small>
            </>
          )}
        </footer>
      )}
    </>
  );
}

/** My request, as a timeline: asked → contacted → the author's decision. */
function ReqSteps({ r, c, head = false }: { r: MyReq; c: Ctx; head?: boolean }) {
  const steps: { t: string; d?: string; tone: "done" | "ok" | "no" | "wait" }[] = [{ t: "Ai cerut detalii", d: when(r.created_at), tone: "done" }];
  if (r.contacted_at) steps.push({ t: "Autorul te-a contactat", d: `${when(r.contacted_at)}${r.unread ? ` · ${nr(r.unread, "mesaj nou", "mesaje noi")}` : ""}`, tone: "ok" });
  else if (r.status === "nou") steps.push({ t: "Autorul îți răspunde în Mesaje", tone: "wait" });
  if (r.status === "ales") steps.push({ t: "Ai fost ales pentru lucrare", d: r.decided_at ? when(r.decided_at) : undefined, tone: "ok" });
  else if (r.status === "respins") steps.push({ t: "Nu de data asta", d: r.decided_at ? when(r.decided_at) : undefined, tone: "no" });
  else if (r.status === "inchis") steps.push({ t: r.chosen_other ? "Autorul a ales pe altcineva" : "Lucrarea s-a rezolvat", d: r.decided_at ? when(r.decided_at) : undefined, tone: "no" });
  else steps.push({ t: "Decizia autorului", d: "urmează", tone: "wait" });
  return (
    <>
      {head && <>
        <span className="mcTop"><span className={`mcKind k-${r.post.kind}`}>{KINDS[r.post.kind]}</span><small className="mcAgo">{ago(r.created_at)}</small></span>
        <button type="button" className="mcTitleBtn" onClick={() => c.nav({ ...c.view, sub: { s: "post", id: r.post.id } })}>{r.post.title}</button>
        <small className="mcMeta">{[r.post.author.name, r.post.city, r.post.due ? `termen ${dm(r.post.due)}` : null, distText(r.post.dist)].filter(Boolean).join(" · ")}</small>
      </>}
      <ol className="mcTl">{steps.map((x, i) => <li key={i} className={x.tone}><i /><span><b>{x.t}</b>{x.d && <small>{x.d}</small>}</span></li>)}</ol>
      {r.inspection_id && (c.onInsp
        ? <button type="button" className="mcTied" onClick={() => c.onInsp!(r.inspection_id!)}>Inspecția e la Inspecții, în aplicație →</button>
        : <small className="mcTied">Inspecția îți apare la Inspecții.</small>)}
      {r.msg && head && <q className="mcQuote">{r.msg}</q>}
      {(r.conv_id || r.status === "nou" || r.status === "contactat") && (
        <span className="mcBtns">
          {r.conv_id && <button type="button" className="mbBtn gold" onClick={() => c.nav({ ...c.view, sub: { s: "conv", id: r.conv_id! } })}>Deschide conversația</button>}
          {(r.status === "nou" || r.status === "contactat") && (
            <button type="button" className="mbLink" disabled={!!c.busy} onClick={() => { if (confirm("Îți retragi cererea de detalii?")) void c.act(`w-${r.id}`, { action: "withdraw", id: r.id }, "Cererea a fost retrasă."); }}>Retrage cererea</button>
          )}
        </span>
      )}
    </>
  );
}

/* ---------- mine: my posts, the requests I sent, the finished jobs ---------- */

function Mine({ c }: { c: Ctx }) {
  const { st, view } = c;
  const mt = view.mt ?? "posts";
  const setMt = (t: MineTab) => c.nav({ tab: "mine", mt: t }, true);
  const posts = byNeed(st.mine.filter((p) => p.status !== "finalizat"));
  const done = st.mine.filter((p) => p.status === "finalizat");
  useEffect(() => { if (view.hl) setTimeout(() => document.getElementById(`m-${view.hl}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120); }, [view.hl, mt]);
  return (
    <>
      <div className="mbOpts mcChips" role="group" aria-label="Ale mele">
        <button type="button" aria-pressed={mt === "posts"} onClick={() => setMt("posts")}>Postările mele · {posts.length}</button>
        <button type="button" aria-pressed={mt === "req"} onClick={() => setMt("req")}>Cereri trimise · {st.myRequests.length}</button>
        <button type="button" aria-pressed={mt === "done"} onClick={() => setMt("done")}>Finalizate · {done.length + st.doneForOthers.length}</button>
      </div>
      {mt === "posts" && (posts.length ? posts.map((p) => <MineCard key={p.id} p={p} c={c} hl={view.hl === p.id} />) : (
        <div className="mbSoon"><b>Nu ai niciun anunț activ</b><small>Ceri ajutor la o inspecție sau predai o lucrare: colegii din zonă primesc notificare.</small>
          <button type="button" className="mbBtn gold" onClick={() => c.nav({ tab: "new" }, true)}>+ Postează un anunț</button></div>
      ))}
      {mt === "req" && (st.myRequests.length ? st.myRequests.map((r) => <section key={r.id} className="mbCard mcReqCard"><ReqSteps r={r} c={c} head /></section>)
        : <p className="mbEmpty">Nu ai cerut încă detalii la niciun anunț.</p>)}
      {mt === "done" && <>
        {done.length + st.doneForOthers.length === 0 && <p className="mbEmpty">Nicio lucrare finalizată încă. Când un anunț al tău se încheie, îl marchezi finalizat; aici rămân și lucrările făcute de tine pentru colegi.</p>}
        {done.length > 0 && <small className="mbCap">LUCRĂRILE MELE, FĂCUTE DE COLEGI</small>}
        {done.map((p) => <DoneCard key={p.id} p={p} c={c} hl={view.hl === p.id} />)}
        {st.doneForOthers.length > 0 && <small className="mbCap">FĂCUTE DE MINE PENTRU COLEGI</small>}
        {st.doneForOthers.map((p) => (
          <section key={p.id} className="mbCard mcMine done">
            <span className="mcTop"><span className={`mcKind k-${p.kind}`}>{KINDS[p.kind]}</span><span className="mcSt ok">Finalizată{p.finished_at ? ` · ${dm(roDay(p.finished_at))}` : ""}</span></span>
            <b className="mcTitle">{p.title}</b>
            <small className="mcMeta">{where(p)} · pentru {p.author.name}</small>
            {p.rec && <span className="mcRateTag good">{Ico.check}{first(p.author.name)} ar lucra din nou cu tine</span>}
            {p.note && <q className="mcQuote">{p.note}</q>}
          </section>
        ))}
      </>}
    </>
  );
}

function MineCard({ p, c, hl }: { p: MinePost; c: Ctx; hl: boolean }) {
  const [box, setBox] = useState<"" | "finish" | "extend">("");
  const [due, setDue] = useState("");
  const n = p.requests.length, nNew = p.requests.filter((r) => r.status === "nou").length;
  const chosenReq = p.requests.find((r) => r.status === "ales");
  const asked = !!p.expire_asked_at && (p.status === "active" || p.status === "inlucru");
  const late = (daysTo(p.due) ?? 0) < 0;
  const busy = !!c.busy;
  const chat = (id: string) => c.nav({ ...c.view, sub: { s: "conv", id } });
  const edit = () => c.nav({ ...c.view, sub: { s: "edit", id: p.id } });
  const finish = (rating: Rating | "", note: string) => c.act(`f-${p.id}`, { action: "finish", post_id: p.id, ...(rating ? { rating, note } : {}) }, () => {
    setBox("");
    return rating === "bad" ? "Lucrarea e finalizată. Echipa UVALO a primit nota ta." : `Lucrarea e finalizată${p.chosen ? `; ${first(p.chosen.name)} a primit confirmarea` : ""}.`;
  });
  const status = (archive: boolean) => c.act(`st-${p.id}`, { action: "status", post_id: p.id, archive }, archive ? "Anunțul a fost arhivat." : "Anunțul a fost restaurat.");
  const del = () => {
    const q = `Ștergi anunțul „${p.title}”?${n ? ` ${n === 1 ? "Colegul care a cerut detalii va fi anunțat" : `Cei ${n} colegi care au cerut detalii vor fi anunțați`}; conversațiile rămân.` : ""} Ștergerea nu se poate anula; ca să-l scoți doar din feed, folosește „Arhivează”.`;
    if (confirm(q)) void c.act(`del-${p.id}`, { action: "delete", post_id: p.id }, "Anunțul a fost șters.");
  };
  const insp = () => (c.onInsp ? c.onInsp(p.inspection_id!) : window.open(`${c.app}/inspectii/${p.inspection_id}`, "_blank"));
  const [stL, stC] = p.status === "inlucru" && p.chosen ? [`Atribuit lui ${p.chosen.name}`, "ok"] : p.status === "archived" ? [p.auto_archived ? "Arhivat automat" : "Arhivat", ""]
    : n ? [`În discuție · ${nr(n, "cerere", "cereri")}`, "ok"] : ["Activ", "new"];
  return (
    <section id={`m-${p.id}`} className={`mbCard mcMine${hl ? " hl" : ""}${p.status === "archived" ? " arch" : ""}`}>
      <span className="mcTop"><span className={`mcKind k-${p.kind}`}>{KINDS[p.kind]}</span><span className={`mcSt ${stC}`}>{stL}</span></span>
      <b className="mcTitle">{p.title}</b>
      <small className="mcMeta">{[p.city, p.due ? `termen ${dm(p.due)}` : "fără termen", p.budget ? `buget ${lei(p.budget)}` : "onorariu de stabilit", p.views ? `văzut de ${nr(p.views, "coleg", "colegi")}` : null].filter(Boolean).join(" · ")}</small>

      {asked && box === "" && (
        <div className="mcAsk">
          <b>Lucrarea s-a rezolvat?</b>
          <small>{p.due ? `Termenul a trecut pe ${dm(p.due)}.` : "Anunțul e publicat de o lună."} Fără răspuns, se arhivează singur în 7 zile.</small>
          <button type="button" className="mbBtn gold" onClick={() => setBox("finish")}>Marchează finalizată</button>
          <span className="mbGrid2"><button type="button" className="mbBtn" onClick={() => setBox("extend")}>Prelungește</button><button type="button" className="mbBtn" disabled={busy} onClick={() => status(true)}>Arhivează</button></span>
        </div>
      )}
      {p.status === "archived" && p.auto_archived && box === "" && (
        <div className="mcAsk soft"><small>S-a arhivat singur, la 7 zile după întrebare. Îl poți restaura, prelungi sau marca finalizat.</small>
          <span className="mbGrid2"><button type="button" className="mbBtn" onClick={() => setBox("extend")}>Prelungește</button><button type="button" className="mbBtn" onClick={() => setBox("finish")}>Marchează finalizată</button></span></div>
      )}
      {p.status === "inlucru" && !asked && box === "" && (
        <div className="mcAssigned">
          <small>{late && p.due ? `Termenul a trecut pe ${dm(p.due)}. Lucrarea s-a făcut?` : `Lucrarea e la ${p.chosen?.name ?? "colegul ales"}. Când e gata, marchează-o finalizată.`}</small>
          <span className="mbGrid2">{chosenReq?.conv_id ? <button type="button" className="mbBtn" onClick={() => chat(chosenReq.conv_id!)}>Mesaje</button> : <span />}
            <button type="button" className="mbBtn gold" onClick={() => setBox("finish")}>Marchează finalizată</button></span>
        </div>
      )}
      {box === "finish" && (p.chosen
        ? <Review name={p.chosen.name} busy={c.busy === `f-${p.id}`} onCancel={() => setBox("")} skip label="Marchează finalizată" onSubmit={finish} />
        : (
          <div className="mcReview">
            <b>Marchezi lucrarea finalizată?</b>
            <small className="mcMuted">Nu ai ales niciun coleg prin Colaborări. Anunțul iese din feed{n ? ", iar cererile deschise primesc răspunsul că lucrarea s-a rezolvat" : ""}.</small>
            <button type="button" className="mbBtn gold big" disabled={busy} onClick={() => finish("", "")}>Marchează finalizată</button>
            <button type="button" className="mbLink mcCenterLink" onClick={() => setBox("")}>Anulează</button>
          </div>
        ))}
      {box === "extend" && (
        <div className="mcReview">
          <b>Până când prelungești?</b>
          <input className="mbIn" type="date" min={todayRo()} value={due} onChange={(e) => setDue(e.target.value)} aria-label="Termenul nou" />
          <button type="button" className="mbBtn gold big" disabled={!due || busy} onClick={() => c.act(`x-${p.id}`, { action: "extend", post_id: p.id, due }, () => { setBox(""); return `Termenul e acum ${dm(due)}.`; })}>Salvează termenul</button>
          <button type="button" className="mbLink mcCenterLink" onClick={() => setBox("")}>Anulează</button>
        </div>
      )}

      {p.status !== "inlucru" && (
        <>
          <div className="mcReqHead">
            <b>{n === 0 ? "Încă nu a cerut nimeni detalii" : n === 1 ? "1 coleg a cerut detalii" : `${nr(n, "coleg", "colegi")} au cerut detalii`}{nNew > 0 && <em> · {nNew === 1 ? "1 nouă" : `${nNew} noi`}</em>}</b>
            <button type="button" className="mbLink" onClick={edit}>Editează</button>
          </div>
          {p.requests.map((r) => <Cand key={r.id} r={r} p={p} c={c} chat={chat} />)}
        </>
      )}
      <span className="mcActs">
        {p.status === "inlucru" && <button type="button" className="mbLink" onClick={edit}>Editează</button>}
        {p.inspection_id && <button type="button" className="mbLink" onClick={insp}>Inspecția →</button>}
        {p.status === "archived" ? <button type="button" className="mbLink" disabled={busy} onClick={() => status(false)}>Restaurează</button>
          : <button type="button" className="mbLink" disabled={busy} onClick={() => status(true)}>Arhivează</button>}
        <button type="button" className="mbLink danger" disabled={busy} onClick={del}>Șterge</button>
      </span>
    </section>
  );
}

/** A colleague who asked for details about my post: who, how far, the message, and the next step. */
function Cand({ r, p, c, chat }: { r: MinePost["requests"][number]; p: MinePost; c: Ctx; chat: (id: string) => void }) {
  const [l, cls] = REQ_ST[r.status] ?? [r.status, ""];
  const closed = r.status === "respins" || r.status === "inchis";
  const busy = !!c.busy;
  const refuse = () => { if (confirm(`Închizi cererea lui ${r.user.name}? Primește o notificare politicoasă: „nu de data asta”, fără alt text.`)) void c.act(`r-${r.id}`, { action: "refuse", request_id: r.id }, `Cererea lui ${r.user.name} a fost închisă.`); };
  const open = async () => { const x = await c.act(`c-${r.id}`, { action: "open_chat", request_id: r.id }); if (x?.id) chat(String(x.id)); };
  const pick = () => {
    if (confirm(`Îl alegi pe ${r.user.name} pentru „${p.title}”? Anunțul trece „În lucru” și iese din feed; ceilalți primesc automat răspunsul.${p.inspection_id ? " Inspecția pregătită îi ajunge pe telefon." : ""}`))
      void c.act(`k-${r.id}`, { action: "pick", request_id: r.id }, (x) => pickedText(r.user.name, x));
  };
  return (
    <div className={`mcCand${r.status === "nou" ? " new" : closed ? " closed" : ""}`}>
      <div className="mcCandTop">
        <button type="button" className="mcWhoBtn" onClick={() => c.nav({ ...c.view, sub: { s: "profile", uid: r.user.id } })} aria-label={`Profilul lui ${r.user.name}`}>
          <Av p={r.user} size={34} /><span><b>{r.user.name}</b><small>{[r.base, r.dist != null ? kmText(r.dist) : null, r.years?.toLowerCase(), jobsText(r.user.jobs)].filter(Boolean).join(" · ")}</small></span>
        </button>
        <span className={`mcSt ${cls}`}>{l}</span>
      </div>
      {r.msg && <q className="mcQuote">{r.msg}</q>}
      {r.status === "nou" && <span className="mbGrid2">
        <button type="button" className="mbBtn" disabled={busy} onClick={refuse}>Nu de data asta</button>
        <button type="button" className="mbBtn gold" disabled={busy} onClick={open}>{c.busy === `c-${r.id}` ? "Se deschide…" : "Deschide conversația"}</button>
      </span>}
      {r.status === "contactat" && <span className="mbGrid2">
        {r.conv_id ? <button type="button" className="mbBtn" onClick={() => chat(r.conv_id!)}>Mesaje</button> : <span />}
        {!p.chosen_id && p.status === "active" ? <button type="button" className="mbBtn gold" disabled={busy} onClick={pick}>Alege pentru lucrare</button> : <span />}
      </span>}
      {(r.status === "ales" || closed) && r.conv_id && <button type="button" className="mbBtn" onClick={() => chat(r.conv_id!)}>Mesaje</button>}
    </div>
  );
}

function DoneCard({ p, c, hl }: { p: MinePost; c: Ctx; hl: boolean }) {
  return (
    <section id={`m-${p.id}`} className={`mbCard mcMine done${hl ? " hl" : ""}`}>
      <span className="mcTop"><span className={`mcKind k-${p.kind}`}>{KINDS[p.kind]}</span><span className="mcSt ok">Finalizată{p.finished_at ? ` · ${dm(roDay(p.finished_at))}` : ""}</span></span>
      <b className="mcTitle">{p.title}</b>
      <small className="mcMeta">{where(p)}{p.chosen ? ` · făcută de ${p.chosen.name}` : ""}</small>
      {p.review && <span className={`mcRateTag ${p.review.rating}`}>{RATINGS[p.review.rating]}</span>}
      {p.review?.note && <q className="mcQuote">{p.review.note}</q>}
      {!p.review && p.chosen && <Review name={p.chosen.name} busy={c.busy === `v-${p.id}`} label="Trimite nota" onSubmit={(rating, note) => { if (rating) void c.act(`v-${p.id}`, { action: "review", post_id: p.id, rating, note }, "Mulțumim pentru notă."); }} />}
      {p.inspection_id && <button type="button" className="mbLink" onClick={() => (c.onInsp ? c.onInsp(p.inspection_id!) : window.open(`${c.app}/inspectii/${p.inspection_id}`, "_blank"))}>Inspecția →</button>}
    </section>
  );
}

/** "Cum a mers cu X?": three answers and an optional phrase; the bad one reaches only the UVALO team. */
function Review({ name, busy, onCancel, onSubmit, label, skip }: { name: string; busy: boolean; onCancel?: () => void; onSubmit: (rating: Rating | "", note: string) => void; label: string; skip?: boolean }) {
  const [rating, setRating] = useState<Rating | "">("");
  const [note, setNote] = useState("");
  return (
    <div className="mcReview">
      <b>Cum a mers cu {first(name)}?</b>
      <span className="mcRates">{(Object.keys(RATINGS) as Rating[]).map((k) => <button key={k} type="button" className={`mcRate ${k}`} aria-pressed={rating === k} onClick={() => setRating(k)}>{RATINGS[k]}</button>)}</span>
      <input className="mbIn" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)}
        placeholder={rating === "bad" ? "Ce s-a întâmplat? O citește doar echipa UVALO." : "O frază pentru colegi (opțional)"} aria-label="Nota ta" />
      <small className="mcMuted">Pe profilul colegului apar doar recomandările; „Au fost probleme” ajunge doar la echipa UVALO.</small>
      <button type="button" className="mbBtn gold big" disabled={busy || !rating} onClick={() => onSubmit(rating, note)}>{busy ? "Se salvează…" : label}</button>
      {(onCancel || skip) && <span className="mcLinks">
        {onCancel && <button type="button" className="mbLink" onClick={onCancel}>Anulează</button>}
        {skip && <button type="button" className="mbLink" disabled={busy} onClick={() => onSubmit("", "")}>Finalizează fără notă</button>}
      </span>}
    </div>
  );
}

/* ---------- the conversations ---------- */

function Convs({ c, only, setOnly }: { c: Ctx; only: boolean; setOnly: (v: boolean) => void }) {
  const all = c.st.convs;
  const list = all.filter((x) => !only || x.unread > 0);
  if (!all.length) return <p className="mbEmpty">Nicio conversație încă. Conversația se deschide când autorul unui anunț îți răspunde la cererea de detalii.</p>;
  return (
    <>
      <div className="mcListHead"><small className="mbCap">CONVERSAȚII · {all.length}</small>
        <button type="button" className="mcOnly" aria-pressed={only} onClick={() => setOnly(!only)}>Doar necitite</button></div>
      {list.length === 0 && <p className="mbEmpty">Nicio conversație necitită.</p>}
      {list.map((x) => (
        <button key={x.id} type="button" className={`mbCard mcConv${x.unread ? " unread" : ""}`} onClick={() => c.nav({ ...c.view, sub: { s: "conv", id: x.id } })}>
          <Av p={x.peer} size={42} />
          <span className="mcConvTxt">
            <span className="mcConvTop"><b>{x.peer.name}</b><small>{stamp(x.last_at)}</small></span>
            <em className={x.role === "author" ? "mine" : ""}>{x.post.title} · {x.role === "author" ? "anunțul tău" : "ai cerut detalii"}</em>
            <small className="mcLast">{x.last ? `${x.last.me ? "Tu: " : ""}${x.last.body}` : "—"}</small>
          </span>
          {x.unread > 0 && <i className="mcBadge">{x.unread}</i>}
        </button>
      ))}
    </>
  );
}

type Msg = { id: number; body: string; sys: boolean; me: boolean; at: string; kind: "slot" | "file" | "addr" | null; meta: Record<string, unknown> | null };
type SlotMeta = { date: string; time: string; note?: string; state?: "open" | "accepted" | "replaced" };
type FileMeta = { name: string; size: number; type: string; doc: string; insp_file: string | null };
type AddrMeta = { text: string; lat: number | null; lng: number | null };
const DOCS: [string, string][] = [["cf", "Extras CF"], ["releveu", "Plan sau releveu"], ["doc", "Alt document"]];

function convState(x: Conv): [string, string] {
  if (x.state === "ales") return [x.role === "author" ? "Atribuit · în lucru" : "Ai fost ales · în lucru", "ok"];
  if (x.state === "finalizat") return ["Finalizată", "ok"];
  if (x.state === "altul") return ["Atribuit altui coleg", ""];
  if (x.state === "arhivat") return ["Anunț arhivat", ""];
  if (x.state === "sters") return ["Anunț șters de autor", ""];
  return ["În discuție", "ok"];
}

function ChatScreen({ c, id }: { c: Ctx; id: string }) {
  const conv = c.st.convs.find((x) => x.id === id) ?? null;
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [seen, setSeen] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<"" | "slot" | "file" | "addr">("");
  const [slot, setSlot] = useState({ date: "", time: "10:00", note: "" });
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState("cf");
  const [addr, setAddr] = useState("");
  const [tie, setTie] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const { load: reload, say } = c;
  const load = useCallback(async () => {
    const r = await fetch(`/api/colaborari?conv=${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
    if (!r) return;
    if (r.status === 404) { setGone(true); return; }
    if (!r.ok) return;
    const d = (await r.json()) as { messages: Msg[]; seen: string | null };
    setMsgs(d.messages); setSeen(d.seen);
  }, [id]);
  useEffect(() => {
    // opening marks the conversation read: the counters are refreshed after it
    void load().then(reload);
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 8000);
    return () => clearInterval(t);
  }, [load, reload]);
  const n = msgs?.length ?? 0;
  useEffect(() => { if (n) requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight)); }, [n, panel]);

  const run = async (body: Record<string, unknown>, ok?: () => void) => {
    if (!navigator.onLine) { say("Fără semnal: mesajul nu a plecat."); return; }
    setBusy(true);
    const r = await call({ conv_id: id, ...body });
    setBusy(false);
    if (r.error) { say(r.error); return; }
    ok?.();
    await load();
    void reload();
  };
  const send = () => { const t = draft.trim(); if (t) void run({ action: "message", body: t }, () => setDraft("")); };
  const pick = async () => {
    if (!conv || !confirm(`Îl alegi pe ${conv.peer.name} pentru „${conv.post.title}”? Anunțul trece „În lucru” și iese din feed; ceilalți primesc automat răspunsul.${conv.post.inspection_id ? " Inspecția pregătită îi ajunge pe telefon." : ""}`)) return;
    setBusy(true);
    const r = await call({ action: "pick", request_id: conv.request_id });
    setBusy(false);
    if (r.error) { say(r.error); return; }
    say(pickedText(conv.peer.name, r));
    await reload(); await load();
  };
  const choose = async (f: File | undefined) => {
    if (!f) return;
    let x = f;
    // a photo of the CF / plan: made smaller on the phone (JPEG), a PDF goes as it is
    if (f.type.startsWith("image/")) {
      const b = await shrink(f, 2400);
      if (b !== f) x = new File([b], `${f.name.replace(/\.\w+$/, "") || "document"}.jpg`, { type: "image/jpeg" });
    }
    if (x.size > 15 * 1024 * 1024) { say("Fișierul are peste 15 MB."); return; }
    setFile(x); setPanel("file");
  };
  const upload = async () => {
    if (!file) return;
    if (!navigator.onLine) { say("Fără semnal: documentul nu a plecat."); return; }
    setBusy(true);
    const fd = new FormData();
    fd.append("conv_id", id); fd.append("doc", doc); fd.append("file", file);
    const r = await fetch("/api/colaborari/file", { method: "POST", body: fd }).catch(() => null);
    const d = ((await r?.json().catch(() => ({}))) ?? {}) as Res;
    setBusy(false);
    if (!r?.ok) { say(d.error || "Documentul nu s-a putut trimite."); return; }
    setFile(null); setPanel("");
    if (d.attached) say("Documentul a fost trimis și atașat la inspecția din spatele anunțului.");
    await load();
  };
  const invite = async () => {
    if (!conv) return;
    setTie(true);
    const r = await fetch("/api/inspectii/colegi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "invite", user_id: conv.peer.id }) }).catch(() => null);
    const d = ((await r?.json().catch(() => ({}))) ?? {}) as Res;
    setTie(false);
    if (!r?.ok) { say(d.error || "Invitația nu s-a putut trimite."); return; }
    say(`Invitația a fost trimisă. Când ${first(conv.peer.name)} acceptă, vă puteți da inspecții direct, din Inspecții.`);
    void reload();
  };

  // day separators, the time once under a series of messages from the same person, "Văzut" under my last message
  const rows = useMemo(() => {
    const out: ({ k: "day"; label: string; id: string } | { k: "msg"; m: Msg; end: boolean })[] = [];
    let day = "";
    (msgs ?? []).forEach((m, i, all) => {
      const d = roDay(m.at);
      if (d !== day) { out.push({ k: "day", label: dayLabel(d), id: `d-${d}` }); day = d; }
      const nx = all[i + 1];
      const end = !nx || nx.sys || m.sys || nx.me !== m.me || roDay(nx.at) !== d || Date.parse(nx.at) - Date.parse(m.at) > 10 * 60e3 || !!nx.kind || !!m.kind;
      out.push({ k: "msg", m, end });
    });
    return out;
  }, [msgs]);
  const lastMine = [...(msgs ?? [])].reverse().find((m) => m.me && !m.sys);
  const [stL, stC] = conv ? convState(conv) : ["", ""];
  const closed = conv?.state === "sters";
  return (
    <>
      <header className="mbBar mcChatBar">
        <Back onClick={c.back} />
        {conv && <Av p={conv.peer} size={34} />}
        <span><b>{conv?.peer.name ?? "Conversație"}</b><small>{conv?.post.title ?? ""}</small></span>
        {conv?.peer.phone && <a className="mcCall" href={tel(conv.peer.phone)} aria-label={`Sună-l pe ${conv.peer.name}`}>{Ico.phone}</a>}
      </header>
      <div className="mbBody mcChat">
        {conv && (
          <div className="mcCtx">
            <span className="mcTop"><span className={`mcSt ${stC}`}>{stL}</span>
              <small>{[conv.post.due ? `termen ${dm(conv.post.due)}` : null, conv.post.budget ? `buget ${lei(conv.post.budget)}` : "onorariu de stabilit", conv.role === "author" ? "anunțul tău" : null].filter(Boolean).join(" · ")}</small></span>
            <span className="mcLinks">
              <button type="button" className="mbLink" onClick={() => c.nav({ ...c.view, sub: { s: "profile", uid: conv.peer.id } })}>Vezi profilul</button>
              {conv.peer.email && <a className="mbLink" href={`mailto:${conv.peer.email}`}>Email</a>}
              {conv.role === "author" && conv.post.inspection_id && <button type="button" className="mbLink" onClick={() => (c.onInsp ? c.onInsp(conv.post.inspection_id!) : window.open(`${c.app}/inspectii/${conv.post.inspection_id}`, "_blank"))}>Inspecția →</button>}
            </span>
          </div>
        )}
        {conv && conv.together > 0 && conv.peerLink !== "active" && (
          <div className="mcTie">
            <small>{conv.together === 1 ? "Ați finalizat o lucrare împreună." : `Ați finalizat ${conv.together} lucrări împreună.`} {conv.peerLink === "invited" ? "Invitația de colegi asociați e în așteptare." : `Asociază-te cu ${first(conv.peer.name)}: vă puteți da inspecții direct, fără anunț.`}</small>
            {conv.peerLink !== "invited" && <button type="button" className="mbBtn gold" disabled={tie} onClick={invite}>{tie ? "Se trimite…" : `Asociază-te cu ${first(conv.peer.name)}`}</button>}
          </div>
        )}
        {gone && <p className="mbEmpty">Conversația nu mai există.</p>}
        {!msgs && !gone && <p className="mbEmpty">Se încarcă…</p>}
        <div className="mcMsgs">
          {rows.map((x) => x.k === "day" ? <div key={x.id} className="mcDay"><i />{x.label}<i /></div> : (
            <MsgView key={x.m.id} m={x.m} end={x.end} peer={conv?.peer.name ?? ""} busy={busy} seen={lastMine?.id === x.m.id && seen && Date.parse(seen) >= Date.parse(x.m.at) ? seen : null}
              onAccept={(mid) => run({ action: "accept_slot", msg_id: mid }, () => say("Ora a fost acceptată."))}
              onOther={() => { setPanel("slot"); setSlot({ date: "", time: "10:00", note: "" }); }} />
          ))}
        </div>
      </div>
      {conv && !closed && (
        <footer className="mbFoot mcComposer">
          {panel === "slot" && (
            <div className="mcPanel">
              <b>Propune o oră pentru inspecție</b>
              <span className="mbGrid2">
                <label className="mbField">Ziua<input className="mbIn" type="date" min={todayRo()} value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} /></label>
                <label className="mbField">Ora<input className="mbIn" type="time" step={900} value={slot.time} onChange={(e) => setSlot({ ...slot, time: e.target.value })} /></label>
              </span>
              <input className="mbIn" value={slot.note} maxLength={140} onChange={(e) => setSlot({ ...slot, note: e.target.value })} placeholder="Notă (opțional), ex. proprietarul confirmă" aria-label="Notă" />
              <span className="mbGrid2"><button type="button" className="mbBtn" onClick={() => setPanel("")}>Anulează</button>
                <button type="button" className="mbBtn gold" disabled={busy || !slot.date || !slot.time} onClick={() => run({ action: "slot", ...slot }, () => setPanel(""))}>Trimite propunerea</button></span>
            </div>
          )}
          {panel === "file" && file && (
            <div className="mcPanel">
              <b>Trimite un document</b>
              <span className="mcFileLine"><span className="mcFileIco">{file.type === "application/pdf" ? "PDF" : "IMG"}</span><span><b>{file.name}</b><small>{size(file.size)}{conv.post.inspection_id ? " · se atașează și la inspecție" : ""}</small></span></span>
              <span className="mbOpts">{DOCS.map(([k, l]) => <button key={k} type="button" aria-pressed={doc === k} onClick={() => setDoc(k)}>{l}</button>)}</span>
              <span className="mbGrid2"><button type="button" className="mbBtn" onClick={() => { setPanel(""); setFile(null); }}>Anulează</button>
                <button type="button" className="mbBtn gold" disabled={busy} onClick={upload}>{busy ? "Se trimite…" : "Trimite"}</button></span>
            </div>
          )}
          {panel === "addr" && (
            <div className="mcPanel">
              <b>Trimite adresa</b>
              <input className="mbIn" value={addr} maxLength={200} onChange={(e) => setAddr(e.target.value)} placeholder="Strada, numărul, localitatea" aria-label="Adresa" />
              <small className="mcMuted">Colegul primește adresa cu un link spre hartă.</small>
              <span className="mbGrid2"><button type="button" className="mbBtn" onClick={() => setPanel("")}>Anulează</button>
                <button type="button" className="mbBtn gold" disabled={busy || addr.trim().length < 4}
                  onClick={() => run({ action: "addr", text: addr, ...(conv.addr && addr.trim() === conv.addr.text ? { lat: conv.addr.lat, lng: conv.addr.lng } : {}) }, () => setPanel(""))}>Trimite adresa</button></span>
            </div>
          )}
          {!panel && (
            <div className="mcQuick">
              <button type="button" onClick={() => { setPanel("slot"); setSlot({ date: "", time: "10:00", note: "" }); }}>{Ico.cal}Propune o oră</button>
              <button type="button" onClick={() => picker.current?.click()}>{Ico.doc}Trimite CF / plan</button>
              <button type="button" onClick={() => { setPanel("addr"); setAddr(conv.addr?.text ?? ""); }}>{Ico.pin}Trimite adresa</button>
              {conv.canPick && <button type="button" className="gold" disabled={busy} onClick={pick}>{Ico.check}Alege pentru lucrare</button>}
            </div>
          )}
          <form className="mcSend" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input ref={picker} type="file" accept="application/pdf,image/*" hidden onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" className="mcAttach" aria-label="Trimite un document" onClick={() => picker.current?.click()}>{Ico.clip}</button>
            <textarea className="mbIn" rows={1} value={draft} maxLength={2000} onChange={(e) => setDraft(e.target.value)} placeholder="Scrie un mesaj" aria-label="Mesaj" />
            <button type="submit" className="mcSendBtn" aria-label="Trimite" disabled={busy || !draft.trim()}>{Ico.send}</button>
          </form>
        </footer>
      )}
    </>
  );
}

function MsgView({ m, end, peer, busy, seen, onAccept, onOther }: { m: Msg; end: boolean; peer: string; busy: boolean; seen: string | null; onAccept: (id: number) => void; onOther: () => void }) {
  if (m.sys) return <div className="mcSys">{m.body} <small>{hm(m.at)}</small></div>;
  const side = m.me ? "isMe" : "them"; // not "me": that is the sidebar's profile block
  let body: ReactNode = <div className={`mcB ${side}`}>{m.body}</div>;
  if (m.kind === "slot" && m.meta) {
    const x = m.meta as unknown as SlotMeta;
    const d = cap(new Date(`${x.date}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }));
    body = (
      <div className={`mcB slotC ${side}`}>
        <small className="mcBHead">PROPUNERE DE ORĂ</small>
        <b className={x.state === "replaced" ? "old" : ""}>{d} · {x.time}</b>
        {x.note && <span>{x.note}</span>}
        {x.state === "open" && !m.me && <span className="mbGrid2"><button type="button" className="mbBtn" onClick={onOther}>Altă oră</button><button type="button" className="mbBtn gold" disabled={busy} onClick={() => onAccept(m.id)}>Acceptă</button></span>}
        {x.state === "open" && m.me && <small>Așteaptă răspunsul lui {first(peer)}</small>}
        {x.state === "accepted" && <small className="okT">{Ico.check}Acceptată</small>}
        {x.state === "replaced" && <small>Înlocuită de o propunere nouă</small>}
      </div>
    );
  } else if (m.kind === "file" && m.meta) {
    const x = m.meta as unknown as FileMeta;
    body = (
      <a className={`mcB file ${side}`} href={`/api/colaborari/file/${m.id}`} target="_blank" rel="noopener">
        <span className="mcFileIco">{x.type === "application/pdf" ? "PDF" : "IMG"}</span>
        <span><b>{x.name}</b><small>{DOCS.find(([k]) => k === x.doc)?.[1] ?? "Document"} · {size(x.size)}{x.insp_file ? " · atașat la inspecție" : ""}</small></span>
      </a>
    );
  } else if (m.kind === "addr" && m.meta) {
    const x = m.meta as unknown as AddrMeta;
    body = (
      <a className={`mcB file ${side}`} href={maps(x)} target="_blank" rel="noopener">
        <span className="mcFileIco pin">{Ico.pin}</span>
        <span><b>{x.text}</b><small>Deschide în hărți ↗</small></span>
      </a>
    );
  }
  return (
    <>
      {body}
      {end && <div className={`mcTm ${side}`}>{seen ? <>{Ico.check}Văzut · {hm(seen)}</> : hm(m.at)}</div>}
    </>
  );
}

/* ---------- the coverage zone ---------- */

type ZoneF = { city: string; county: string; zone_mode: "raza" | "judet"; radius: number; extra: string[]; available: boolean; email_notif: boolean; push_notif: boolean; kinds: Kind[] };
function zoneInit(s: State, avail: boolean): ZoneF {
  const z = s.profile;
  const county = z?.county ?? (s.me.county && COUNTIES.includes(s.me.county) ? s.me.county : "Timiș");
  return {
    city: z?.city ?? SEATS[county] ?? "", county, zone_mode: z?.zone_mode === "judet" ? "judet" : "raza", radius: z?.radius ?? 50, extra: z?.extra ?? [],
    available: avail || !z || !!z.available, email_notif: z ? z.email_notif !== 0 : true, push_notif: z ? z.push_notif !== 0 : true,
    kinds: z?.kinds?.length ? z.kinds : ["inspectie", "raport"],
  };
}

function ZoneScreen({ c, then }: { c: Ctx; then?: string }) {
  const z = c.st.profile;
  const [f, setF] = useState<ZoneF>(() => zoneInit(c.st, !!then));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(z?.lat != null && z?.lng != null ? { lat: z.lat, lng: z.lng } : null);
  // the base locality as coordinates (after a pause in typing): how many posts are in the chosen zone, live
  const zc = z?.city ?? "", zk = z?.county ?? "", zlat = z?.lat ?? null, zlng = z?.lng ?? null;
  useEffect(() => {
    const city = f.city.trim();
    if (zk && city === zc && f.county === zk && zlat != null && zlng != null) { setGeo({ lat: zlat, lng: zlng }); return; }
    if (!city) { setGeo(null); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/colaborari?geo=${encodeURIComponent(city)}&county=${encodeURIComponent(f.county)}`, { cache: "no-store" }).catch(() => null);
      const d = r?.ok ? ((await r.json().catch(() => null)) as { place: { lat: number; lng: number } | null } | null) : null;
      setGeo(d?.place ?? null);
    }, 600);
    return () => clearTimeout(t);
  }, [f.city, f.county, zc, zk, zlat, zlng]);
  const inZone = c.st.feed.filter((p) => !p.own && inZoneOf(p, { available: true, kinds: f.kinds, county: f.county, zone_mode: f.zone_mode, lat: geo?.lat ?? null, lng: geo?.lng ?? null, radius: f.radius, extra: f.extra })).length;
  const save = async () => {
    if (!f.city.trim()) return setError("Scrie localitatea de bază: de aici se calculează distanțele.");
    if (!f.kinds.length) return setError("Alege cel puțin un tip de lucrare.");
    if (!navigator.onLine) return setError("Fără semnal: zona se salvează când revine rețeaua.");
    setBusy(true); setError("");
    const r = await call({ action: "profile", ...f });
    setBusy(false);
    if (r.error) return setError(r.error);
    await c.load();
    c.say(then ? "Zona a fost salvată: acum poți cere detalii." : z ? "Zona a fost salvată." : "Gata: primești anunțurile din zona ta.");
    // back to the post (it was opened from there) or to the feed
    c.back();
  };
  const cta = then ? "Salvează și cere detalii" : z ? "Salvează zona" : inZone === 0 ? "Salvează și vezi anunțurile" : inZone === 1 ? "Vezi anunțul din zonă" : `Vezi cele ${nr(inZone, "anunț", "anunțuri")} din zonă`;
  return (
    <>
      <header className="mbBar"><Back onClick={c.back} /><span><b>{z ? "Zona mea de lucru" : "Din ce zonă vrei lucrări?"}</b><small>{z ? zoneSummary(z) : "Localitatea, cât de departe mergi și gata"}</small></span></header>
      <div className="mbBody mcZone">
        <span className="mbGrid2">
          <label className="mbField">Localitatea de bază<input className="mbIn" value={f.city} maxLength={80} onChange={(e) => setF({ ...f, city: e.target.value })} placeholder="ex. Timișoara" /></label>
          <label className="mbField">Județul<select className="mbIn" value={f.county} onChange={(e) => { const k = e.target.value; setF({ ...f, county: k, city: !f.city.trim() || f.city === SEATS[f.county] ? SEATS[k] ?? "" : f.city, extra: f.extra.filter((x) => x !== k) }); }}>
            {COUNTIES.map((k) => <option key={k}>{k}</option>)}</select></label>
        </span>
        <span className="mbOpts mcSeg">
          <button type="button" aria-pressed={f.zone_mode === "raza"} onClick={() => setF({ ...f, zone_mode: "raza" })}>Rază în jurul localității</button>
          <button type="button" aria-pressed={f.zone_mode === "judet"} onClick={() => setF({ ...f, zone_mode: "judet" })}>Tot județul {f.county}</button>
        </span>
        {f.zone_mode === "raza" && (
          <label className="mcRange"><span>Cât de departe mergi <b>{f.radius} km</b></span>
            <input type="range" min={10} max={150} step={5} value={Math.min(150, f.radius)} onChange={(e) => setF({ ...f, radius: Number(e.target.value) })} /></label>
        )}
        <div className="mcCount"><b>{nr(inZone, "anunț activ", "anunțuri active")}</b> în zona aleasă, acum{f.zone_mode === "raza" && !geo && f.city.trim() ? " (fără coordonatele localității se numără tot județul)" : ""}</div>
        <small className="mbCap">TIPURILE DE LUCRĂRI</small>
        <span className="mbOpts">{(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} type="button" aria-pressed={f.kinds.includes(k)} onClick={() => setF({ ...f, kinds: f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k] })}>{KINDS[k]}</button>)}</span>
        <small className="mbCap">ALTE JUDEȚE</small>
        <span className="mcExtra">
          {f.extra.map((j) => <button key={j} type="button" className="mcChipX" aria-label={`Scoate ${j}`} onClick={() => setF({ ...f, extra: f.extra.filter((x) => x !== j) })}>{j} ×</button>)}
          <select className="mbIn mcAddCounty" value="" aria-label="Adaugă un județ" onChange={(e) => { if (e.target.value) setF({ ...f, extra: [...f.extra, e.target.value] }); }}>
            <option value="">+ Adaugă un județ</option>
            {COUNTIES.filter((k) => k !== f.county && !f.extra.includes(k)).map((k) => <option key={k}>{k}</option>)}
          </select>
        </span>
        <small className="mbCap">CUM AFLI</small>
        <div className="mbCard mcSwitches">
          <Toggle on={f.available} onChange={(v) => setF({ ...f, available: v })} label="Sunt disponibil pentru lucrări" sub={f.available ? "Primești anunțurile din zonă și poți cere detalii." : "Doar te uiți: fără notificări și fără cereri."} />
          <Toggle on={f.push_notif} onChange={(v) => setF({ ...f, push_notif: v })} label="Notificări pe telefon" sub={c.st.pushReady ? "Anunțurile noi din zonă, cererile și mesajele." : "Pornește-le și din Contul meu → Notificări pe telefon."} />
          <Toggle on={f.email_notif} onChange={(v) => setF({ ...f, email_notif: v })} label="Email la anunțurile noi" sub="Cu un buton care te duce direct la anunț." />
        </div>
      </div>
      <footer className="mbFoot">
        {error && <small className="mbErr" role="alert">{error}</small>}
        <button type="button" className="mbBtn gold big" disabled={busy} onClick={save}>{busy ? "Se salvează…" : cta}</button>
      </footer>
    </>
  );
}

function Toggle({ on, onChange, label, sub }: { on: boolean; onChange: (v: boolean) => void; label: string; sub: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="mcToggle" onClick={() => onChange(!on)}>
      <span><b>{label}</b><small>{sub}</small></span><i aria-hidden="true" />
    </button>
  );
}

/* ---------- notifications ---------- */

function NotifScreen({ c }: { c: Ctx }) {
  const list = c.st.notifs;
  const unread = list.filter((n) => !n.read).length;
  const open = (n: Notif) => {
    if (!n.read) void call({ action: "read", id: n.id });
    const g = n.go as { view?: string; hl?: string; tab?: string; conv?: string };
    if (g.view === "jobs") return c.nav({ tab: "jobs", ...jobsGo(n.go as Record<string, unknown>) }, true);
    if (g.view === "chat" && g.conv) return c.nav({ tab: "chat", sub: { s: "conv", id: g.conv } }, true);
    if (g.view === "mine") return c.nav({ tab: "mine", mt: g.tab === "req" ? "req" : g.tab === "done" ? "done" : "posts", hl: g.hl }, true);
    if (g.view === "settings") return c.nav({ tab: "feed", sub: { s: "zone" } }, true);
    if (g.hl && c.st.feed.some((p) => p.id === g.hl && !p.own)) return c.nav({ tab: "feed", sub: { s: "post", id: g.hl } }, true);
    c.nav({ tab: "feed" }, true);
  };
  return (
    <>
      <header className="mbBar"><Back onClick={c.back} /><span><b>Notificări</b><small>{unread ? nr(unread, "necitită", "necitite") : "Totul e citit"}</small></span>
        {unread > 0 && <button type="button" className="mcBarBtn" disabled={!!c.busy} onClick={() => void c.act("read-all", { action: "read" })}>Marchează citite</button>}</header>
      <div className="mbBody">
        {list.length === 0 && <p className="mbEmpty">Nicio notificare încă. Aici apar anunțurile noi din zona ta, cererile de detalii și răspunsurile colegilor.</p>}
        {list.map((n) => (
          <button key={n.id} type="button" className={`mbCard mcNotif${n.read ? "" : " unread"}`} onClick={() => open(n)}>
            <span className="mcNotifTop"><b>{n.type}</b><small>{ago(n.created_at)}</small></span>
            <span className="mcNotifT">{n.text}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/* ---------- a colleague's profile ---------- */

function ProfileScreen({ c, uid }: { c: Ctx; uid: string }) {
  const [p, setP] = useState<Colleague | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch(`/api/colaborari?profile=${encodeURIComponent(uid)}`, { cache: "no-store" }).then(async (r) => {
      const d = (await r.json().catch(() => ({}))) as { profile?: Colleague; error?: string };
      if (r.ok && d.profile) setP(d.profile); else setError(d.error || "Profilul nu este disponibil.");
    }).catch(() => setError("Profilul nu se poate încărca fără semnal."));
  }, [uid]);
  const invite = async () => {
    if (!p) return;
    setBusy(true);
    const r = await fetch("/api/inspectii/colegi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "invite", user_id: p.id }) }).catch(() => null);
    const d = ((await r?.json().catch(() => ({}))) ?? {}) as Res;
    setBusy(false);
    if (!r?.ok) { c.say(d.error || "Invitația nu s-a putut trimite."); return; }
    setP({ ...p, peerLink: "invited" });
    c.say(`Invitația a fost trimisă. Când ${first(p.name)} acceptă, vă puteți da inspecții direct.`);
  };
  return (
    <>
      <header className="mbBar"><Back onClick={c.back} /><span><b>{p?.name ?? "Profilul colegului"}</b><small>{p ? [p.specs, p.legit ? `leg. ANEVAR ${p.legit}` : null].filter(Boolean).join(" · ") : error || "Se încarcă…"}</small></span></header>
      <div className="mbBody mcProfile">
        {error && !p && <p className="mbEmpty">{error}</p>}
        {p && <>
          <section className="mbCard mcProfTop"><Av p={p} size={56} />
            <span><b>{p.name}</b><small>{[p.base ?? p.county, p.since ? `în Colaborări din ${new Date(p.since).toLocaleDateString("ro-RO", { month: "long", year: "numeric", timeZone: TZ })}` : null].filter(Boolean).join(" · ")}</small></span></section>
          <div className="mcStats">
            <span><b>{p.jobs}</b><small>{p.jobs === 1 ? "lucrare finalizată" : "lucrări finalizate"}</small></span>
            <span><b>{p.recs}</b><small>{p.recs === 1 ? "recomandare" : "recomandări"}</small></span>
            <span><b>{p.years ?? "—"}</b><small>experiență</small></span>
          </div>
          {p.about && <p className="mcAbout">„{p.about}”</p>}
          {p.skills.length > 0 && <span className="mcSkills">{p.skills.map((k) => <span key={k}>{k}</span>)}</span>}
          {p.experience.length > 0 && (
            <section className="mbCard"><small className="mbCap">EXPERIENȚĂ PROFESIONALĂ</small>
              {p.experience.map((e, i) => <span key={i} className="mcRow2"><span><b>{e.firm}</b>{e.role ? ` · ${e.role}` : ""}</span><small>{e.period}</small></span>)}</section>
          )}
          {p.notes.length > 0 && (
            <section className="mbCard"><small className="mbCap">CE SPUN COLEGII</small>
              {p.notes.map((n, i) => <span key={i} className="mcRow2 col"><q className="mcQuote">{n.text}</q><small>{n.by}</small></span>)}</section>
          )}
          {p.together.length > 0 && (
            <section className="mbCard"><small className="mbCap">LUCRĂRI ÎMPREUNĂ</small>
              {p.together.map((t) => <span key={t.id} className="mcRow2"><span><b>{t.title}</b> · {t.city}</span><small>{t.who === "eu" ? "anunțul tău" : "anunțul lui"}{t.finished_at ? ` · ${dm(roDay(t.finished_at))}` : ""}</small></span>)}</section>
          )}
          {(p.driving || p.travel) && <small className="mbCenterSmall">{[p.driving ? "Permis categoria B" : null, p.travel ? "disponibil pentru deplasări" : null].filter(Boolean).join(" · ")}</small>}
          {p.together.length > 0 && p.peerLink && <small className="mbCenterSmall">{p.peerLink === "active" ? "Sunteți colegi asociați: vă puteți da inspecții direct, din Inspecții." : "Invitația de colegi asociați e în așteptare."}</small>}
        </>}
      </div>
      {p && p.together.length > 0 && !p.peerLink && (
        <footer className="mbFoot">
          <button type="button" className="mbBtn gold big" disabled={busy} onClick={invite}>{busy ? "Se trimite…" : `Asociază-te cu ${first(p.name)}`}</button>
          <small className="mbCenterSmall">Colegii asociați își dau inspecții direct, fără anunț și fără cereri.</small>
        </footer>
      )}
    </>
  );
}

/* ---------- a new post, editing my post ---------- */

type PF = { kind: Kind | ""; prop: string; city: string; county: string; spec: string; due: string; budget: string; tbd: boolean; note: string; title: string };

function EditScreen({ c, id }: { c: Ctx; id: string }) {
  const p = c.st.mine.find((x) => x.id === id);
  if (!p || p.status === "finalizat") return <><header className="mbBar"><Back onClick={c.back} /><span><b>Editează anunțul</b></span></header><div className="mbBody"><p className="mbEmpty">Anunțul nu se mai poate modifica.</p></div></>;
  return <PostForm c={c} edit={p} />;
}

function PostForm({ c, edit }: { c: Ctx; edit?: MinePost }) {
  const z = c.st.profile;
  const init = (): PF => (edit
    ? { kind: edit.kind, prop: edit.prop ?? "", city: edit.city, county: edit.county, spec: edit.spec ?? "EPI", due: edit.due ?? "", budget: edit.budget ? String(edit.budget) : "", tbd: !edit.budget, note: edit.note, title: edit.title }
    : { kind: "", prop: "", city: z?.city ?? "", county: z?.county ?? c.st.me.county ?? "", spec: "EPI", due: "", budget: "", tbd: true, note: "", title: "" });
  const [f, setF] = useState<PF>(init);
  const [error, setError] = useState("");
  const set = <K extends keyof PF>(k: K, v: PF[K]) => { setF((o) => ({ ...o, [k]: v })); setError(""); };
  const ok = !!f.kind && f.note.trim().length >= 10 && !!f.city.trim() && !!f.county;
  const hint = !f.kind ? "Alege tipul anunțului." : f.note.trim().length < 10 ? "Descrie lucrarea: proprietatea, accesul, ce trebuie făcut (cel puțin 10 caractere)."
    : !f.city.trim() || !f.county ? "Alege localitatea și județul, ca anunțul să ajungă la colegii din zonă."
    : edit ? (edit.requests.length ? "Colegii care au cerut detalii primesc o notificare că anunțul s-a schimbat." : "Modificările apar imediat în feed.") : "Colegii din zonă primesc notificare în aplicație, pe email și pe telefon.";
  const key = edit ? `edit-${edit.id}` : "post";
  const submit = async () => {
    if (!ok) return setError(hint);
    const body = { kind: f.kind, prop: f.prop, city: f.city, county: f.county, spec: f.spec, note: f.note, title: f.title, budget: f.tbd || !f.budget ? null : Number(f.budget), due: f.due || null };
    if (edit) {
      const r = await c.act(key, { action: "edit", post_id: edit.id, ...body }, (x) => {
        const n = Number(x.notified) || 0;
        return `Anunțul a fost modificat.${n ? ` ${n === 1 ? "Colegul care a cerut detalii a fost anunțat." : `Cei ${n} colegi care au cerut detalii au fost anunțați.`}` : ""}`;
      });
      if (r) c.back();
      return;
    }
    const r = await c.act(key, { action: "post", ...body }, (x) => {
      const n = Number(x.notified) || 0;
      return `Anunțul a fost publicat. ${n === 0 ? "Deocamdată niciun coleg nu are zona aici." : n === 1 ? "Un coleg din zonă a primit notificare." : `${nr(n, "coleg", "colegi")} din zonă au primit notificare.`}`;
    });
    if (r) { setF(init()); c.nav({ tab: "mine", mt: "posts", hl: typeof r.id === "string" ? r.id : undefined }, true); }
  };
  const fields = (
    <div className="mcForm">
      <small className="mbCap">CE CAUȚI</small>
      <span className="mbOpts">{(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} type="button" aria-pressed={f.kind === k} onClick={() => set("kind", k)}>{KINDS[k]}</button>)}</span>
      <label className="mbField">Descrierea lucrării<textarea className="mbIn" rows={4} maxLength={2000} value={f.note} onChange={(e) => set("note", e.target.value)} placeholder="Proprietatea, accesul, ce trebuie făcut, când e disponibil proprietarul" /></label>
      <small className="mcMuted">Fără adresa exactă și fără date de contact: le dai colegului în conversație.</small>
      <small className="mbCap">PROPRIETATEA</small>
      <span className="mbOpts">{PROPS.map((p) => <button key={p} type="button" aria-pressed={f.prop === p} onClick={() => set("prop", f.prop === p ? "" : p)}>{p}</button>)}</span>
      <span className="mbGrid2">
        <label className="mbField">Localitatea<input className="mbIn" value={f.city} maxLength={80} onChange={(e) => set("city", e.target.value)} placeholder="ex. Lugoj" /></label>
        <label className="mbField">Județul<select className="mbIn" value={f.county} onChange={(e) => set("county", e.target.value)}><option value="">Alege</option>{COUNTIES.map((k) => <option key={k}>{k}</option>)}</select></label>
      </span>
      <small className="mbCap">SPECIALIZAREA</small>
      <span className="mbOpts">{POST_SPECS.map((s) => <button key={s} type="button" aria-pressed={f.spec === s} onClick={() => set("spec", s)}>{s}</button>)}</span>
      <span className="mbGrid2">
        <label className="mbField">Termen<input className="mbIn" type="date" min={edit ? undefined : todayRo()} value={f.due} onChange={(e) => set("due", e.target.value)} /></label>
        <div className="mbField">Onorariu
          {f.tbd ? <button type="button" className="mbIn mcTbd" onClick={() => set("tbd", false)}>De stabilit · pune un buget</button>
            : <input className="mbIn" inputMode="numeric" value={f.budget} onChange={(e) => set("budget", e.target.value.replace(/\D/g, "").slice(0, 7))} placeholder="Buget în lei" aria-label="Buget în lei" />}
          {!f.tbd && <button type="button" className="mbLink" onClick={() => setF((o) => ({ ...o, tbd: true, budget: "" }))}>De stabilit</button>}
        </div>
      </span>
      <label className="mbField"><span>Titlu <small>(opțional; implicit tipul proprietății și localitatea)</small></span><input className="mbIn" value={f.title} maxLength={120} onChange={(e) => set("title", e.target.value)} placeholder={`${f.prop || "Proprietate"}, ${f.city || "localitate"}`} /></label>
    </div>
  );
  const btn = <button type="button" className="mbBtn gold big" disabled={c.busy === key} onClick={submit}>{c.busy === key ? (edit ? "Se salvează…" : "Se publică…") : edit ? "Salvează modificările" : "Publică anunțul"}</button>;
  const note = <small className={error ? "mbErr" : "mbCenterSmall"} role={error ? "alert" : undefined}>{error || hint}</small>;
  if (!edit) return <>{fields}{btn}{note}</>;
  return (
    <>
      <header className="mbBar"><Back onClick={c.back} /><span><b>Editează anunțul</b><small>{edit.title}</small></span></header>
      <div className="mbBody">{fields}</div>
      <footer className="mbFoot">{note}{btn}</footer>
    </>
  );
}
