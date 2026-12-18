"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CollabState, Person, Profile, colleagueProfile } from "@/lib/collab";
import { NotifyButton } from "./NotifyButton";
import { CollabArt } from "./CollabArt";
import { Referral } from "./Referral";
import {
  byNeed, COUNTIES, daysTo, distText, dueInfo, givenName, inZoneOf, KINDS, km, kmText, openMine, POST_SPECS, PROPS, RATINGS, SEATS, SKILL_SUGGESTIONS, todayRo, YEARS, zoneSummary,
  type CollabMode, type Kind, type Rating, type ZoneLike,
} from "@/lib/collab-shared";
import { nr } from "@/lib/plural";
import type { JobsState } from "@/lib/jobs";
import { Angajare, goJob, jobsBadge, PublishChoice } from "./Angajare";
import { useNav } from "./AngajareBits";

type State = CollabState & { mode: CollabMode };
type FeedPost = State["feed"][number];
type MinePost = State["mine"][number];
type MyReq = State["myRequests"][number];
type Conv = State["convs"][number];
type Colleague = NonNullable<Awaited<ReturnType<typeof colleagueProfile>>>;
export type View = "feed" | "mine" | "chat" | "settings";
/** The tabs: the views above + "Angajare" (job ads from firms), which lives in the address (?view=jobs&…) so Back and the links work. */
type Tab = View | "jobs";
type MineTab = "posts" | "req" | "done";
/** `?insp=<id>`: the composer starts from an inspection I prepared (the post is tied to it; the chosen colleague gets it on the phone). */
export type Prefill = { inspection_id: string; note: string; city: string; county: string; prop: string; prop_type: string };

/* ---------- small helpers ---------- */

type Res = Record<string, unknown> & { error?: string };
async function call(body: Record<string, unknown>): Promise<Res> {
  const r = await fetch("/api/colaborari", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const d = ((await r?.json().catch(() => ({}))) ?? {}) as Res;
  if (!r?.ok) return { error: d.error || "Nu am putut salva. Verifică conexiunea și încearcă din nou." };
  return d;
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
/** Relative time; the server and the browser render it a few seconds apart, so a different minute is not an error. */
const Ago = ({ iso }: { iso: string }) => <span suppressHydrationWarning>{ago(iso)}</span>;
const T = ({ children }: { children: ReactNode }) => <span suppressHydrationWarning>{children}</span>;
const roDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const hm = (iso: string) => new Date(iso).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dm = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" });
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
/** "Marți, 17 dec. · 10:00" */
function slotLabel(date: string, time: string) {
  const d = new Date(`${date}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  return `${d.charAt(0).toUpperCase()}${d.slice(1)} · ${time}`;
}
/** "Lugoj, Timiș", or just "Arad" when the town and the county share the name. */
const where = (p: { city: string; county: string }) => (p.city.trim().toLowerCase() === p.county.toLowerCase() ? p.city : `${p.city}, ${p.county}`);
const lei = (n: number) => `${n.toLocaleString("ro-RO")} lei`;
const first = givenName;
const jobsText = (n?: number) => (n ? nr(n, "lucrare finalizată", "lucrări finalizate") : "prima lucrare");
/** Under the name: "EPI, EBM · leg. 16880 · 4 lucrări finalizate". */
const authorLine = (p: Person) => [p.specs, p.legit ? `leg. ${p.legit}` : null, jobsText(p.jobs)].filter(Boolean).join(" · ");
const short = (t: string, n = 90) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const maps = (q: { text?: string; lat?: number | null; lng?: number | null }) =>
  q.lat != null && q.lng != null ? `https://www.google.com/maps/search/?api=1&query=${q.lat},${q.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.text ?? "")}`;

function Av({ p, size = 36 }: { p: Pick<Person, "id" | "init" | "avatar">; size?: number }) {
  const style = { width: size, height: size, borderRadius: 999, fontSize: size < 30 ? 10 : size > 40 ? 14 : 12 };
  // eslint-disable-next-line @next/next/no-img-element
  return p.avatar ? <img className="cbAv" src={`/api/avatar/${p.id}`} alt="" style={style} /> : <span className="cbAv" style={style} aria-hidden="true">{p.init}</span>;
}
const Kind = ({ k, light = false }: { k: Kind; light?: boolean }) => <span className={`cbKind${light ? " light" : ""}`}>{KINDS[k]}</span>;
const Dot = () => <i className="cbDot" aria-hidden="true" />;
/** A fact after a dot: the dot and the fact wrap together, so a line never ends in a dot. */
const F = ({ children }: { children: ReactNode }) => <span className="cbF"><Dot /><span>{children}</span></span>;
const Bell = () => <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>;
const Caret = () => <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m6 9 6 6 6-6" /></svg>;
const Check = () => <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m5 12 5 5L20 7" /></svg>;
function useEscape(fn: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") fn(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [fn]);
}

/** "Văzut de N colegi": the posts that were on screen, sent a few at a time (the server counts each colleague once). */
const seenSent = new Set<string>();
function useSeen(ids: string) {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !ids) return;
    const pending = new Set<string>();
    const flush = () => {
      if (!pending.size) return;
      const list = [...pending];
      pending.clear();
      list.forEach((id) => seenSent.add(id));
      fetch("/api/colaborari", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "seen", ids: list }), keepalive: true }).catch(() => {});
    };
    const io = new IntersectionObserver((es) => {
      for (const e of es) { const id = (e.target as HTMLElement).dataset.seen; if (e.isIntersecting && id && !seenSent.has(id)) pending.add(id); }
    }, { threshold: 0.6 });
    document.querySelectorAll<HTMLElement>("[data-seen]").forEach((el) => io.observe(el));
    const t = setInterval(flush, 4000);
    return () => { io.disconnect(); clearInterval(t); flush(); };
  }, [ids]);
}

/* ---------- the module ---------- */

export function Colaborari({ initial, firmsAsked = false, post, start, startConv, compose = false, prefill, jobsOn = false, jobsInitial = null }: {
  initial: State; firmsAsked?: boolean; post?: string; start?: View; startConv?: string; compose?: boolean; prefill?: Prefill;
  jobsOn?: boolean; jobsInitial?: JobsState | null;
}) {
  const [s, setS] = useState(initial);
  // Angajare: shown while the address says ?view=jobs; its last state stays here for the badge and the next visit to the tab
  const { q, nav } = useNav();
  const inJobs = jobsOn && q.get("view") === "jobs";
  const [jobs, setJobs] = useState<JobsState | null>(jobsInitial);
  const jobsFresh = useRef(inJobs); // the page came with the state of this very screen
  useEffect(() => { if (!inJobs) jobsFresh.current = false; }, [inJobs]);
  const [choiceOpen, setChoiceOpen] = useState(false);
  const jobsN = jobs ? jobsBadge(jobs) : 0;
  /** From Angajare back to a Colaborări tab: a new entry in the history, so Back returns to the job screen. */
  const leaveJobs = () => { if (inJobs) window.history.pushState(null, "", "/colaborari"); };
  const toJobs = () => { if (q.toString() !== "view=jobs") nav(null); };
  const [view, setView] = useState<View>(start ?? "feed"); // ?view= from the home page
  // ?view=mine&post=<id> (from the home page, a notification or an email): my post — or the post I asked about — in its sub-tab
  const startMine = start === "mine" && post ? (initial.mine.find((p) => p.id === post) ? (initial.mine.find((p) => p.id === post)!.status === "finalizat" ? "done" : "posts")
    : initial.myRequests.some((r) => r.post.id === post) ? "req" : "posts") : "posts";
  const [mineTab, setMineTab] = useState<MineTab>(startMine);
  const [mineHl, setMineHl] = useState<string | null>(start === "mine" && post && startMine !== "req" ? post : null);
  const [conv, setConv] = useState<string | null>(startConv ?? initial.convs[0]?.id ?? null);
  const [hl, setHl] = useState<string | null>(start === "mine" ? null : post ?? null); // ?post= (link from the email) highlights that post
  const [toast, setToast] = useState<ReactNode>("");
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [colleague, setColleague] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(compose);
  // the header actions (bell, profile, publish) sit in the page header, next to the title
  const [head, setHead] = useState<HTMLElement | null | undefined>(undefined);
  useEffect(() => { setHead(document.getElementById("cbHead")); }, []);

  const reload = useCallback(async () => {
    const r = await fetch("/api/colaborari", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setS(await r.json());
  }, []);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") reload(); }, 30000);
    return () => clearInterval(t);
  }, [reload]);

  const go = (g: { view?: string; conv?: string; hl?: string; tab?: string; sub?: string; id?: string }) => {
    setNotifOpen(false);
    if (g.view === "jobs") { if (jobsOn) goJob(nav, g as Record<string, string>); return; }
    leaveJobs();
    if (g.view === "chat") { setView("chat"); if (g.conv) setConv(g.conv); }
    else if (g.view === "mine") { setView("mine"); setMineTab(g.tab === "req" ? "req" : g.tab === "done" ? "done" : "posts"); setMineHl(g.hl ?? null); }
    else { setView("feed"); setHl(g.hl ?? null); }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const flash = useCallback((m: ReactNode) => { setToast(m); setTimeout(() => setToast((t) => (t === m ? "" : t)), 8000); }, []);
  const openChat = (id: string) => { setConv(id); setView("chat"); window.scrollTo({ top: 0 }); };

  const unreadMsg = s.convs.reduce((n, c) => n + c.unread, 0);
  const newReqs = s.mine.reduce((n, p) => n + p.requests.filter((r) => r.status === "nou").length, 0);
  const inZoneCount = s.feed.filter((p) => p.inZone && !p.own && !p.myRequest).length;

  if (!s.profile) {
    const setup = (
      <>
        {s.mode !== "on" && <TestStrip mode={s.mode} />}
        <Setup s={s} onDone={async (m, v) => { await reload(); if (v) setView(v); flash(m); }} />
      </>
    );
    if (!jobsOn) return setup;
    // no Colaborări profile yet: the job ads are one tab away, without choosing a zone first
    return (
      <div className="cb">
        <div className="cbBar">
          <nav className="cbTabs" aria-label="Colaborări">
            <button type="button" className="cbTab" aria-current={inJobs ? undefined : "page"} onClick={leaveJobs}>Lucrări de la colegi</button>
            <button type="button" className="cbTab" aria-current={inJobs ? "page" : undefined} onClick={toJobs}>Angajare{jobsN > 0 && <span className="cbBadge">{jobsN}</span>}</button>
          </nav>
        </div>
        {inJobs ? <Angajare acts initial={jobs} fresh={jobsFresh.current} onState={setJobs} /> : setup}
      </div>
    );
  }

  const actions = (
    <HeadActions s={s} notifOpen={notifOpen} setNotifOpen={setNotifOpen}
      onNotif={async (n) => { go(n.go as never); if (!n.read) { await call({ action: "read", id: n.id }); reload(); } }}
      onReadAll={async () => { await call({ action: "read" }); reload(); }} onZones={() => { leaveJobs(); setView("settings"); setNotifOpen(false); }}
      onProfile={() => setProfileOpen(true)} onPublish={() => (jobsOn && jobs ? setChoiceOpen(true) : setComposeOpen(true))} />
  );
  const tabs: [Tab, string, number, boolean][] = [["feed", "Anunțuri", inZoneCount, true], ["mine", "Anunțurile mele", newReqs, false], ["chat", "Mesaje", unreadMsg, false],
    ...(jobsOn ? [["jobs", "Angajare", jobsN, false] as [Tab, string, number, boolean]] : []), ["settings", "Zone de acoperire", 0, false]];
  const isOn = (v: Tab) => (v === "jobs" ? inJobs : !inJobs && view === v);
  return (
    <div className="cb">
      {head ? createPortal(actions, head) : head === null ? actions : null}
      {s.mode !== "on" && !inJobs && <TestStrip mode={s.mode} />}
      <div className="cbBar">
        <nav className="cbTabs" aria-label="Colaborări">
          {tabs.map(([v, l, n, gold]) => (
            <button key={v} type="button" className="cbTab" aria-current={isOn(v) ? "page" : undefined}
              onClick={() => { setNotifOpen(false); if (v === "jobs") toJobs(); else { leaveJobs(); setView(v); } }}>
              {l}{n > 0 && <span className={`cbBadge${gold ? " gold" : ""}`}>{n}</span>}
            </button>
          ))}
        </nav>
        {!jobsOn && <FirmsSoon asked={firmsAsked} />}
      </div>
      <RecommendSplash activated={s.activated} />
      {toast && <div className="cbToast" role="status"><span>{toast}</span><button type="button" className="linkBtn" onClick={() => setToast("")}>Închide</button></div>}

      {inJobs && <Angajare initial={jobs} fresh={jobsFresh.current} onState={setJobs} />}
      {!inJobs && view === "feed" && <Feed s={s} hl={hl} reload={reload} flash={flash} openChat={openChat} toSettings={() => setView("settings")}
        toMine={(tab, id) => { setView("mine"); setMineTab(tab); setMineHl(id ?? null); }} publish={() => setComposeOpen(true)} />}
      {!inJobs && view === "mine" && <Mine s={s} tab={mineTab} setTab={setMineTab} hl={mineHl} reload={reload} flash={flash} openChat={openChat} openProfile={setColleague} />}
      {!inJobs && view === "chat" && <Chat s={s} active={conv} setActive={setConv} reload={reload} flash={flash} openProfile={setColleague}
        toPost={(c) => (c.role === "author" ? (setView("mine"), setMineTab(c.post.status === "finalizat" ? "done" : "posts"), setMineHl(c.post.id))
          : c.post.status === "active" ? (setView("feed"), setHl(c.post.id)) : (setView("mine"), setMineTab("req"), setMineHl(null)))} />}
      {!inJobs && view === "settings" && <Zones s={s} onSaved={async (m) => { await reload(); flash(m); }} toFeed={() => setView("feed")} />}
      {profileOpen && <ProfileModal s={s} onClose={() => setProfileOpen(false)} onSaved={async () => { setProfileOpen(false); await reload(); flash("Profilul a fost salvat."); }} />}
      {colleague && <ColleagueModal uid={colleague} onClose={() => setColleague(null)} flash={flash} onChange={reload} />}
      {composeOpen && <ComposeModal s={s} prefill={prefill} onClose={() => setComposeOpen(false)}
        onDone={async (m) => { setComposeOpen(false); await reload(); leaveJobs(); setView("feed"); flash(m); }} />}
      {choiceOpen && jobs && <PublishChoice access={jobs.access} onCollab={() => setComposeOpen(true)} onClose={() => setChoiceOpen(false)} />}
    </div>
  );
}

function TestStrip({ mode }: { mode: CollabMode }) {
  return (
    <div className="cbTest" role="note">
      <b>{mode === "test" ? "Mod test" : "Dezactivat pentru utilizatori"}</b>
      <span>{mode === "test" ? "Colaborările sunt deschise doar unui grup de test. Anunțurile, cererile și mesajele de acum se pot șterge de administratori." : "Doar administratorii UVALO văd modulul. Datele introduse acum sunt date de test."}</span>
    </div>
  );
}

/** Bell, "Profilul meu" and the only gold action of the header: "+ Publică anunț". */
function HeadActions({ s, notifOpen, setNotifOpen, onNotif, onReadAll, onZones, onProfile, onPublish }: {
  s: State; notifOpen: boolean; setNotifOpen: (b: boolean) => void; onNotif: (n: State["notifs"][number]) => void; onReadAll: () => void; onZones: () => void;
  onProfile: () => void; onPublish: () => void;
}) {
  const unread = s.notifs.filter((n) => !n.read).length;
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!notifOpen) return;
    const k = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setNotifOpen(false); };
    document.addEventListener("mousedown", k);
    return () => document.removeEventListener("mousedown", k);
  }, [notifOpen, setNotifOpen]);
  return (
    <div className="cbHeadActs">
      <div className="cbNotifWrap" ref={wrap}>
        <button type="button" className="btn btnGhost cbBell" aria-label={`Notificări${unread ? `, ${unread} noi` : ""}`} aria-expanded={notifOpen} onClick={() => setNotifOpen(!notifOpen)}>
          <Bell />{unread > 0 && <span className="cbBadge">{unread}</span>}
        </button>
        {notifOpen && <Notifs s={s} onGo={onNotif} onReadAll={onReadAll} onZones={onZones} />}
      </div>
      <button type="button" className="btn btnGhost cbMeBtn" onClick={onProfile}><Av p={s.me} size={28} /><span className="cbLbl">Profilul meu</span></button>
      <button type="button" className="btn btnGold" onClick={onPublish}>+ Publică anunț</button>
    </div>
  );
}

/** "De la firme · angajare în curând": a quiet pill instead of a whole card for a function that does not exist yet. */
function FirmsSoon({ asked }: { asked: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const k = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", k);
    return () => document.removeEventListener("mousedown", k);
  }, [open]);
  return (
    <div className="cbSoonWrap" ref={box}>
      <button type="button" className="cbSoonPill" aria-expanded={open} onClick={() => setOpen(!open)}>De la firme · angajare <b>în curând</b></button>
      {open && (
        <div className="cbSoonPop" role="dialog" aria-label="Anunțuri de angajare">
          <b>Anunțuri de angajare de la firme</b>
          <p>Angajări și colaborări pe termen lung publicate de firmele de evaluare. Te anunțăm când se deschide.</p>
          <NotifyButton k="angajare" done={asked} label="Anunță-mă, vreau să postez" />
        </div>
      )}
    </div>
  );
}

/* ---------- notifications ---------- */

function Notifs({ s, onGo, onReadAll, onZones }: { s: State; onGo: (n: State["notifs"][number]) => void; onReadAll: () => void; onZones: () => void }) {
  return (
    <div className="cbNotifs">
      <div className="cbNotifsHead"><b>Notificări</b>{s.notifs.some((n) => !n.read) && <button type="button" className="linkBtn" onClick={onReadAll}>Marchează toate ca citite</button>}</div>
      <div className="cbNotifsList">
        {s.notifs.length === 0 && <p className="cbEmptySmall">Nicio notificare încă.</p>}
        {s.notifs.map((n) => (
          <button key={n.id} type="button" className={`cbNotif${n.read ? "" : " unread"}`} onClick={() => onGo(n)}>
            <span className="cbNotifText">{n.text}</span>
            <span className="cbNotifMeta">{n.type} · <Ago iso={n.created_at} /></span>
          </button>
        ))}
      </div>
      <div className="cbNotifsFoot">Notificările vin în aplicație, pe email și pe telefon (dacă le-ai pornit) pentru anunțurile din <button type="button" className="linkBtn" onClick={onZones}>zonele tale de acoperire</button>.</div>
    </div>
  );
}

/* ---------- feed ---------- */

const kindsText = (z: Profile) => (z.kinds.length === 2 ? "Inspecții și rapoarte + inspecție" : z.kinds[0] === "inspectie" ? "Doar inspecții" : z.kinds[0] === "raport" ? "Doar rapoarte + inspecție" : "Niciun tip de lucrare");

/** A select that looks like a chip ("Tip proprietate ▾"); the native list opens on it. */
function ChipSelect({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  const cur = options.find(([v]) => v === value);
  return (
    <label className={`cbChip cbChipSel${value ? " on" : ""}`}>
      <span>{value && cur ? cur[1] : label}</span><Caret />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

function Feed({ s, hl, reload, flash, openChat, toSettings, toMine, publish }: {
  s: State; hl: string | null; reload: () => Promise<void>; flash: (m: ReactNode) => void; openChat: (id: string) => void; toSettings: () => void;
  toMine: (tab: MineTab, id?: string) => void; publish: () => void;
}) {
  const z = s.profile!;
  const [scope, setScope] = useState<"zone" | "all">(z.available ? "zone" : "all");
  const [kinds, setKinds] = useState<Kind[]>([]);
  const [prop, setProp] = useState("");
  const [spec, setSpec] = useState("");
  const [sort, setSort] = useState("noi");
  const others = s.feed.filter((p) => !p.own);
  const list = others.filter((p) => (scope === "all" || p.inZone) && (!kinds.length || kinds.includes(p.kind)) && (!prop || p.prop === prop) && (!spec || p.spec === spec))
    .sort((a, b) => sort === "aproape" ? (a.dist ?? 1e9) - (b.dist ?? 1e9) : sort === "termen" ? (a.due ?? "9999").localeCompare(b.due ?? "9999") : b.created_at.localeCompare(a.created_at));
  useEffect(() => { if (hl) setTimeout(() => document.getElementById(`p-${hl}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }, [hl]);
  useSeen(list.map((p) => p.id).join(","));
  const uniq = (a: (string | null)[]) => [...new Set(a.filter((x): x is string => !!x))].sort((x, y) => x.localeCompare(y, "ro"));
  const filtered = !!(kinds.length || prop || spec);
  const mineActive = openMine(s.mine).slice(0, 2); // those with new requests first
  const toggleKind = (k: Kind) => setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]);

  return (
    <div className="cbFeed">
      <div className="cbFilters">
        <div className="cbChips">
          <button type="button" className="cbChip" aria-pressed={scope === "zone"} onClick={() => setScope("zone")}>Zonele mele · {zoneSummary(z)}</button>
          <button type="button" className="cbChip" aria-pressed={scope === "all"} onClick={() => setScope("all")}>Toate zonele</button>
          <span className="cbSep" aria-hidden="true" />
          {(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} type="button" className="cbChip" aria-pressed={kinds.includes(k)} onClick={() => toggleKind(k)}>{KINDS[k]}</button>)}
          <ChipSelect label="Tip proprietate" value={prop} onChange={setProp} options={[["", "Orice proprietate"], ...uniq(others.map((p) => p.prop)).map((x): [string, string] => [x, x])]} />
          <ChipSelect label="Specializare" value={spec} onChange={setSpec} options={[["", "Orice specializare"], ...uniq(others.map((p) => p.spec)).map((x): [string, string] => [x, x])]} />
          {filtered && <button type="button" className="linkBtn" onClick={() => { setKinds([]); setProp(""); setSpec(""); }}>Resetează</button>}
        </div>
        <div className="cbChips cbSort">
          <span className="cbMeta">{nr(list.length, "anunț", "anunțuri")}</span>
          <ChipSelect label="Cele mai noi" value={sort === "noi" ? "" : sort} onChange={(v) => setSort(v || "noi")} options={[["", "Cele mai noi"], ["aproape", "Cele mai apropiate"], ["termen", "Termen cel mai apropiat"]]} />
        </div>
      </div>
      <div className="cbFeedGrid">
        <div className="cbCol">
          {mineActive.map((p) => {
            const n = p.requests.filter((r) => r.status !== "retras").length, nNew = p.requests.filter((r) => r.status === "nou").length;
            return (
              <div key={p.id} className="cbYours">
                <span className="cbYoursL"><span className="cbEyebrow">Anunțul tău</span><b>{p.title}</b>
                  <span className="cbMeta">{p.status === "inlucru" ? `În lucru${p.chosen ? ` · ${p.chosen.name}` : ""}` : "Activ"}{p.due ? ` · termen ${dm(p.due)}` : ""}</span></span>
                <span className="cbYoursR">
                  {p.status === "active" && <span className="cbYoursN">{n ? <><b>{nr(n, "cerere", "cereri")}</b>{nNew > 0 && <> · <b className="red">{nNew === 1 ? "1 nouă" : `${nNew} noi`}</b></>}</> : "Încă nicio cerere"}</span>}
                  <button type="button" className="btn btnGhost btnSm" onClick={() => toMine("posts", p.id)}>{p.status === "active" ? "Vezi cererile" : "Vezi anunțul"}</button>
                </span>
              </div>
            );
          })}
          {list.length === 0 && (
            <div className="cbEmpty">
              <b>{scope === "zone" ? (z.available ? (filtered ? "Niciun anunț în zonele tale pentru filtrele alese" : "Niciun anunț nou în zonele tale") : "Ai ales „doar mă uit”: nu ai zone setate") : "Niciun anunț pentru filtrele alese"}</b>
              <span className="cbMuted">{scope === "zone" && !filtered ? "Când un coleg publică o lucrare în zona ta, primești notificare." : ""}</span>
              {scope === "zone" ? <button type="button" className="linkBtn" onClick={() => setScope("all")}>Vezi anunțurile din toate zonele</button>
                : filtered && <button type="button" className="linkBtn" onClick={() => { setKinds([]); setProp(""); setSpec(""); }}>Resetează filtrele</button>}
            </div>
          )}
          {list.map((p) => <PostCard key={p.id} p={p} s={s} hl={hl === p.id} outZone={!p.inZone} reload={reload} flash={flash} openChat={openChat} />)}
        </div>
        <aside className="cbSide">
          <Summary s={s} toMine={toMine} openChat={openChat} />
          <div className="cbSideCard">
            <h2>Zona ta</h2>
            <ZoneMap z={z} />
            <div className="cbSideRow"><span>{kindsText(z)}</span><button type="button" className="linkBtn" onClick={toSettings}>Modifică</button></div>
          </div>
          <div className="cbSideCard dark">
            <h2>Ai o lucrare de dat?</h2>
            <p>Colegii din zonă primesc anunțul în aplicație, pe email și pe telefon.{s.firstReplyHours ? ` Prima cerere vine, de obicei, în ${s.firstReplyHours === 1 ? "o oră" : `${s.firstReplyHours} ore`}.` : ""}</p>
            <button type="button" className="btn btnGhost btnSm" onClick={publish}>+ Publică anunț</button>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** "Rezumatul tău": what waits for me, in one place. */
function Summary({ s, toMine, openChat }: { s: State; toMine: (tab: MineTab, id?: string) => void; openChat: (id: string) => void }) {
  const newReqs = s.mine.flatMap((p) => p.requests.filter((r) => r.status === "nou").map(() => p.id));
  const unread = s.convs.filter((c) => c.unread > 0);
  const nUnread = unread.reduce((n, c) => n + c.unread, 0);
  const waiting = s.myRequests.filter((r) => r.status === "nou" || r.status === "contactat");
  return (
    <div className="cbSideCard">
      <h2>Rezumatul tău</h2>
      {newReqs.length > 0 && <div className="cbSideRow"><span><b className="red">{newReqs.length === 1 ? "1 cerere nouă" : `${newReqs.length} cereri noi`}</b> la {new Set(newReqs).size === 1 ? "anunțul tău" : "anunțurile tale"}</span><button type="button" className="linkBtn" onClick={() => toMine("posts", newReqs[0])}>Vezi</button></div>}
      {nUnread > 0 && <div className="cbSideRow"><span><b>{nr(nUnread, "mesaj necitit", "mesaje necitite")}</b> · {[...new Set(unread.map((c) => c.peer.name))].slice(0, 2).join(", ")}</span><button type="button" className="linkBtn" onClick={() => openChat(unread[0].id)}>Deschide</button></div>}
      {waiting.length > 0 && <div className="cbSideRow"><span><b>{waiting.length === 1 ? "1 cerere trimisă" : `${waiting.length} cereri trimise`}</b> · {waiting.some((r) => r.status === "contactat") ? "în discuție" : "așteaptă răspuns"}</span><button type="button" className="linkBtn" onClick={() => toMine("req")}>Detalii</button></div>}
      {!newReqs.length && !nUnread && !waiting.length && <div className="cbSideRow"><span className="cbMuted">Nimic nou. Cererile și mesajele noi apar aici.</span></div>}
    </div>
  );
}

/** A small drawing of the zone: the base with its radius, plus the extra counties. */
function ZoneMap({ z }: { z: Pick<Profile, "available" | "zone_mode" | "radius" | "city" | "county" | "extra"> }) {
  const d = Math.round(48 + (Math.min(150, Math.max(10, z.radius)) - 10) * (84 / 140));
  return (
    <div className={`cbZoneMap${z.zone_mode === "judet" ? " all" : ""}`} aria-hidden="true">
      {z.available ? (
        <>
          {z.zone_mode === "judet" ? <i className="cbZoneArea" /> : <i className="cbZoneDisc" style={{ width: d, height: d }} />}
          <i className="cbZonePin" />
          <span className="cbZoneLab">{z.zone_mode === "judet" ? `Tot județul ${z.county ?? ""}` : `${z.city || z.county || "Bază nesetată"} · ${z.radius} km`}</span>
          {z.extra.length > 0 && <span className="cbZoneExtra">+ {z.extra.join(", ")}, tot județul</span>}
        </>
      ) : <span className="cbZoneLab">Doar mă uit · fără notificări</span>}
    </div>
  );
}

function PostCard({ p, s, hl, outZone, reload, flash, openChat }: {
  p: FeedPost; s: State; hl: boolean; outZone: boolean; reload: () => Promise<void>; flash: (m: ReactNode) => void; openChat: (id: string) => void;
}) {
  const z = s.profile!;
  const req = s.myRequests.find((r) => r.post.id === p.id) ?? null;
  const conv = req?.conv_id ? s.convs.find((c) => c.id === req.conv_id) ?? null : null;
  const contacted = (p.myRequest === "contactat" || p.myRequest === "ales") && !!conv;
  const due = dueInfo(p.due);
  const [mode, setMode] = useState<"" | "out" | "apply">("");
  const [askAvail, setAskAvail] = useState(false);
  const [more, setMore] = useState(false);
  const [clamped, setClamped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const note = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => { const el = note.current; if (el) setClamped(el.scrollHeight > el.clientHeight + 2); }, [p.note]);
  const want = () => (!z.available ? setAskAvail(true) : outZone ? setMode("out") : setMode("apply"));
  // outside the zones: one line in the card, and the county can be added to the zones from there
  const addCounty = async () => {
    setBusy(true); setError("");
    const r = await call({ action: "profile", extra: [...new Set([...(z.extra ?? []), p.county])] });
    setBusy(false);
    if (r.error) return setError(r.error);
    setMode("apply"); await reload(); flash(`Județul ${p.county} a fost adăugat în zonele tale. Primești notificări și de acolo.`);
  };
  return (
    <article id={`p-${p.id}`} data-seen={p.id} className={`cbPost${hl ? " hl" : ""}${contacted ? " ok" : ""}`}>
      <div className="cbPTop">
        <span className="cbPTopL"><Kind k={p.kind} /><span className="cbMeta"><Ago iso={p.created_at} /></span>{outZone && <span className="cbOutTag" title="Pentru anunțurile din afara zonelor tale nu primești notificări">În afara zonei</span>}</span>
        {contacted ? <span className="cbOkTag"><Check />Autorul te-a contactat</span> : due.tone ? <span className={`cbUrg ${due.tone}`}>{due.label}</span> : <span className="cbMeta">{due.label}</span>}
      </div>
      <h3 className="cbPTitle">{p.title}</h3>
      <div className="cbPFacts">
        <span><b>{where(p)}</b>{distText(p.dist) ? ` · ${distText(p.dist)}` : ""}</span>
        {(p.prop || p.spec) && <F>{[p.prop, p.spec].filter(Boolean).join(" · ")}</F>}
        <F>{p.budget ? <>Buget <b>{lei(p.budget)}</b></> : <>Onorariu <b>de stabilit</b></>}</F>
        {contacted && p.due && <F>{due.label}</F>}
      </div>
      {!contacted && <p ref={note} className={`cbPNote${more ? " open" : ""}`}>{p.note}</p>}
      {mode === "out" && (
        <div className="cbOutLine">
          <span>{p.county} nu e în zonele tale. Ceri detalii oricum?</span>
          {error && <span role="alert" className="error">{error}</span>}
          <span className="cbOutActs">
            <button type="button" className="btn btnGhost btnSm" disabled={busy} onClick={addCounty}>{busy ? "Se salvează…" : `Adaug ${p.county}`}</button>
            <button type="button" className="btn btnGold btnSm" onClick={() => setMode("apply")}>Cer detalii oricum</button>
          </span>
        </div>
      )}
      {askAvail && <AvailModal s={s} onClose={() => setAskAvail(false)} onDone={async () => { setAskAvail(false); await reload(); setMode("apply"); flash("Ești disponibil pentru colaborări. Acum poți cere detalii."); }} />}
      {mode === "apply" && <Apply s={s} p={p} onCancel={() => setMode("")} onSent={async () => { setMode(""); await reload(); flash("Cererea a fost trimisă. Autorul îți vede profilul și te contactează în Mesaje."); }} />}
      <div className="cbPFoot">
        <span className="cbPWho"><Av p={p.author} size={28} />
          <span><b>{p.author.name}</b><small>{contacted && conv?.last ? <>Ultimul mesaj: „{short(conv.last.body)}” · <Ago iso={conv.last_at} /></> : authorLine(p.author)}</small></span>
        </span>
        <span className="cbPActs">
          {!contacted && (clamped || more) && <button type="button" className="linkBtn" onClick={() => setMore(!more)}>{more ? "mai puțin" : "mai mult"}</button>}
          {contacted ? <button type="button" className="btn btnGhost btnSm" onClick={() => openChat(conv!.id)}>Deschide mesajul</button>
            : p.myRequest === "nou" || p.myRequest === "contactat" ? <span className="cbAsked"><Check />Ai cerut detalii · autorul îți răspunde în Mesaje</span>
            : p.myRequest === "respins" ? <span className="cbMeta">Autorul a închis cererea ta</span>
            : mode === "" && <button type="button" className="btn btnGold btnSm" onClick={want}>Vreau detalii</button>}
        </span>
      </div>
    </article>
  );
}

/**
 * The request: the message for the author and, at the first request, the experience and a phrase about me (the profile is
 * completed when it is used, not at the first opening).
 */
function Apply({ s, p, onCancel, onSent }: { s: State; p: FeedPost; onCancel: () => void; onSent: () => Promise<void> }) {
  const z = s.profile!;
  const [msg, setMsg] = useState("");
  const [years, setYears] = useState(z.years ?? "");
  const [about, setAbout] = useState("");
  const askYears = !z.years, askAbout = !z.about;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    if (askYears && !years) return setError("Alege experiența ta în evaluare: autorul compară colegii care cer detalii.");
    setBusy(true); setError("");
    const r = await call({ action: "request", post_id: p.id, msg, ...(askYears ? { years } : {}), ...(askAbout && about.trim() ? { about } : {}) });
    setBusy(false);
    if (r.error) return setError(r.error);
    await onSent();
  };
  return (
    <div className="cbApply">
      <ProfilePreview s={s} z={z} years={years} about={askAbout ? about : z.about} />
      {(askYears || askAbout) && (
        <div className="cbGrid2">
          {askYears && <label className="field">Experiența ta în evaluare<select className="select" value={years} onChange={(e) => setYears(e.target.value)}><option value="">Alege…</option>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></label>}
          {askAbout && <label className="field">O frază despre tine <small>(opțional)</small><input className="input" value={about} maxLength={300} onChange={(e) => setAbout(e.target.value)} placeholder="ex. Inspecții rezidențiale în Timiș, rapoarte pentru bănci" /></label>}
        </div>
      )}
      <label className="field">Mesaj pentru autor <small>(opțional)</small>
        <textarea className="textarea" rows={2} value={msg} maxLength={1000} onChange={(e) => setMsg(e.target.value)} placeholder="Când poți face inspecția, de ce te interesează lucrarea…" />
      </label>
      {error && <div role="alert" className="error">{error}</div>}
      <div className="cbApplyFoot">
        <span className="cbMuted">Telefonul și emailul apar după ce autorul deschide conversația.{askYears || askAbout ? " Experiența și fraza rămân în profilul tău." : ""}</span>
        <button type="button" className="linkBtn" onClick={onCancel}>Anulează</button>
        <button type="button" className="btn btnGold btnSm" disabled={busy} onClick={send}>{busy ? "Se trimite…" : "Trimite cererea"}</button>
      </div>
    </div>
  );
}

/** "Doar mă uit" profiles: asking for details first turns on the availability and sets the zone. */
function AvailModal({ s, onClose, onDone }: { s: State; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useZoneForm(s);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEscape(onClose);
  const save = async () => {
    if (!f.city.trim()) return setError("Scrie localitatea de bază, ca să-ți calculăm zona.");
    setBusy(true); setError("");
    const r = await call({ action: "profile", ...f, available: true, kinds: f.kinds.length ? f.kinds : ["inspectie", "raport"] });
    setBusy(false);
    if (r.error) return setError(r.error);
    await onDone();
  };
  return (
    <div className="cbModal" role="dialog" aria-modal="true" aria-labelledby="cbAvailT" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cbModalBox" style={{ maxWidth: 620 }}>
        <div className="cbModalHead"><span className="cbWho"><b id="cbAvailT">Activează-ți disponibilitatea</b><small>Ca să ceri detalii, ai nevoie de o zonă de lucru: de aici se calculează distanțele.</small></span><button type="button" className="cbX" aria-label="Închide" onClick={onClose}>×</button></div>
        <div className="cbModalBody">
          <div className="cbGrid2">
            <label className="field">Localitatea de bază<input className="input" value={f.city} maxLength={80} onChange={(e) => setF({ ...f, city: e.target.value })} placeholder="ex. Timișoara" /></label>
            <label className="field">Județ<select className="select" value={f.county} onChange={(e) => setF({ ...f, county: e.target.value, extra: f.extra.filter((x) => x !== e.target.value) })}>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          </div>
          <div className="cbSeg">
            <button type="button" aria-pressed={f.zone_mode === "raza"} onClick={() => setF({ ...f, zone_mode: "raza" })}>Rază în jurul localității</button>
            <button type="button" aria-pressed={f.zone_mode === "judet"} onClick={() => setF({ ...f, zone_mode: "judet" })}>Tot județul {f.county}</button>
          </div>
          {f.zone_mode === "raza" && <Radius value={f.radius} onChange={(v) => setF({ ...f, radius: v })} />}
        </div>
        <div className="cbModalFoot">
          <span className={error ? "error" : "cbMuted"}>{error || "Le poți schimba oricând din „Zone de acoperire”."}</span>
          <button type="button" className="linkBtn" onClick={onClose}>Anulează</button>
          <button type="button" className="btn btnGold btnSm" disabled={busy} onClick={save}>{busy ? "Se salvează…" : "Activează și cere detalii"}</button>
        </div>
      </div>
    </div>
  );
}

/** "Așa te văd colegii când ceri detalii". */
function ProfilePreview({ s, z, years, about }: { s: State; z: Profile; years?: string | null; about?: string | null }) {
  const y = years ?? z.years;
  return (
    <div className="cbPreview">
      <div className="cbPreviewHead"><small className="cbLabel">AȘA TE VĂD COLEGII</small><small className="cbMuted">se modifică din Profilul meu</small></div>
      <div className="cbPreviewWho"><Av p={s.me} size={34} /><span><b>{s.me.name}</b><small>{[s.me.specs.join(", "), s.me.anevar ? `leg. ANEVAR ${s.me.anevar}` : null, s.me.county, y ? `${y} experiență` : null, jobsText(s.me.jobs)].filter(Boolean).join(" · ")}</small></span></div>
      {about && <small className="cbMuted">„{about}”</small>}
      {z.skills.length > 0 && <div className="cbChips">{z.skills.slice(0, 8).map((k) => <span key={k} className="cbSkill">{k}</span>)}</div>}
    </div>
  );
}

/* ---------- publishing (a button, then a window) ---------- */

function ComposeModal({ s, prefill, onClose, onDone }: { s: State; prefill?: Prefill; onClose: () => void; onDone: (m: ReactNode) => Promise<void> }) {
  const blank = (p?: Prefill) => ({ note: p?.note ?? "", kind: (p ? "inspectie" : "") as Kind | "", title: "", city: p?.city || (s.profile?.city ?? ""), county: p?.county || (s.profile?.county ?? s.me.county ?? ""),
    prop: p?.prop ?? "", spec: "EPI", due: "", budget: "", tbd: true, inspection_id: p?.inspection_id ?? null });
  const [f, setF] = useState(() => blank(prefill));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEscape(onClose);
  const ok = f.note.trim().length >= 10 && f.kind && f.city.trim() && f.county;
  const hint = !f.kind ? "Alege tipul anunțului." : f.note.trim().length < 10 ? "Descrie lucrarea: proprietatea, accesul, ce trebuie făcut." : !f.city.trim() || !f.county ? "Alege localitatea și județul, ca anunțul să ajungă la colegii din zonă." : "Gata de publicat. Colegii din zonă primesc notificare în aplicație, pe email și pe telefon.";
  const publish = async () => {
    if (!ok) return setError(hint);
    setBusy(true); setError("");
    const r = await call({ action: "post", ...f, budget: f.tbd ? null : f.budget, due: f.due || null });
    setBusy(false);
    if (r.error) return setError(r.error);
    const n = Number(r.notified) || 0, tied = f.inspection_id;
    await onDone(<>Anunțul a fost publicat{tied ? " și legat de inspecția ta" : ""}. {n === 0 ? "Deocamdată niciun coleg nu are zona aici." : n === 1 ? "Un coleg din zonă a primit notificare." : `${n} colegi din zonă au primit notificare.`}
      {tied && <> Când alegi un coleg, inspecția îi ajunge pe telefon. <a href={`/inspectii/${tied}`}>Inspecția →</a></>}</>);
  };
  return (
    <div className="cbModal" role="dialog" aria-modal="true" aria-labelledby="cbComposeT" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cbModalBox" style={{ maxWidth: 720 }}>
        <div className="cbModalHead"><Av p={s.me} size={36} /><span className="cbWho"><b id="cbComposeT">Publică un anunț</b><small>Colegii din zona lucrării primesc notificare. În anunț nu pune adresa exactă și datele de contact.</small></span><button type="button" className="cbX" aria-label="Închide" onClick={onClose}>×</button></div>
        <div className="cbModalBody">
          {f.inspection_id && (
            <div className="cbInspTie">
              <b>Anunț pentru inspecția pregătită{prefill?.prop_type ? ` · ${prefill.prop_type}` : ""}</b>
              <small>Colegul pe care îl alegi primește inspecția pe telefon, cu adresa și contactul din pregătire.</small>
              <button type="button" className="linkBtn" onClick={() => setF({ ...f, inspection_id: null })}>Fără legătura cu inspecția</button>
            </div>
          )}
          <div className="cbChips">{(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} type="button" className="cbChip" aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{KINDS[k]}</button>)}</div>
          <label className="field">Descrierea lucrării<textarea className="textarea" rows={4} value={f.note} maxLength={2000} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Proprietatea, accesul, ce trebuie făcut, când e disponibil proprietarul…" /></label>
          <div className="cbComposeGrid">
            <label className="field cbWide">Titlu <small>(opțional; implicit tipul proprietății și localitatea)</small><input className="input" value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="ex. Apartament 3 camere, bloc 1985" /></label>
            <label className="field">Localitate<input className="input" value={f.city} maxLength={80} onChange={(e) => setF({ ...f, city: e.target.value })} placeholder="ex. Lugoj" /></label>
            <label className="field">Județ<select className="select" value={f.county} onChange={(e) => setF({ ...f, county: e.target.value })}><option value="">Alege…</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="field">Tip proprietate<select className="select" value={f.prop} onChange={(e) => setF({ ...f, prop: e.target.value })}><option value="">Alege…</option>{PROPS.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="field">Specializare<select className="select" value={f.spec} onChange={(e) => setF({ ...f, spec: e.target.value })}>{POST_SPECS.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="field">Termen<input className="input" type="date" min={todayRo()} value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
            <div className="field">Onorariu
              {!f.tbd && <input className="input" inputMode="numeric" aria-label="Buget în lei" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value.replace(/\D/g, "").slice(0, 7) })} placeholder="Buget, ex. 300 (lei)" />}
              <label className="check"><input type="checkbox" checked={f.tbd} onChange={(e) => setF({ ...f, tbd: e.target.checked })} />De stabilit</label>
            </div>
          </div>
        </div>
        <div className="cbModalFoot">
          <span className={error ? "error" : "cbMuted"}>{error || hint}</span>
          <button type="button" className="linkBtn" onClick={onClose}>Renunță</button>
          <button type="button" className="btn btnGold btnSm" disabled={busy} onClick={publish}>{busy ? "Se publică…" : "Publică anunțul"}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- my posts, my requests, finished ---------- */

/** "Editează": the author changes the post; those who asked for details are told in the app. */
function EditPost({ p, onClose, onDone }: { p: MinePost; onClose: () => void; onDone: (m: string) => Promise<void> }) {
  const [f, setF] = useState({ note: p.note, kind: p.kind as Kind, title: p.title, city: p.city, county: p.county, prop: p.prop ?? "", spec: p.spec ?? "EPI", due: p.due ?? "", budget: p.budget ? String(p.budget) : "", tbd: !p.budget });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEscape(onClose);
  const save = async () => {
    setBusy(true); setError("");
    const r = await call({ action: "edit", post_id: p.id, ...f, budget: f.tbd ? null : f.budget, due: f.due || null });
    setBusy(false);
    if (r.error) return setError(r.error);
    const n = Number(r.notified) || 0;
    await onDone(`Anunțul a fost modificat.${n ? ` ${n === 1 ? "Colegul care a cerut detalii a fost anunțat." : `Cei ${n} colegi care au cerut detalii au fost anunțați.`}` : ""}`);
  };
  return (
    <div className="cbModal" role="dialog" aria-modal="true" aria-labelledby="cbEditT" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cbModalBox" style={{ maxWidth: 680 }}>
        <div className="cbModalHead"><span className="cbWho"><b id="cbEditT">Editează anunțul</b><small>{p.requests.length ? "Colegii care au cerut detalii primesc o notificare că anunțul s-a schimbat." : "Modificările apar imediat în feed."}</small></span><button type="button" className="cbX" aria-label="Închide" onClick={onClose}>×</button></div>
        <div className="cbModalBody">
          <div className="cbChips">{(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} type="button" className="cbChip" aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{KINDS[k]}</button>)}</div>
          <label className="field">Descriere<textarea className="textarea" rows={5} maxLength={2000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          <div className="cbComposeGrid">
            <label className="field cbWide">Titlu<input className="input" value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
            <label className="field">Localitate<input className="input" value={f.city} maxLength={80} onChange={(e) => setF({ ...f, city: e.target.value })} /></label>
            <label className="field">Județ<select className="select" value={f.county} onChange={(e) => setF({ ...f, county: e.target.value })}>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="field">Tip proprietate<select className="select" value={f.prop} onChange={(e) => setF({ ...f, prop: e.target.value })}><option value="">Alege…</option>{PROPS.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="field">Specializare<select className="select" value={f.spec} onChange={(e) => setF({ ...f, spec: e.target.value })}>{POST_SPECS.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="field">Termen<input className="input" type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
            <div className="field">Onorariu
              {!f.tbd && <input className="input" inputMode="numeric" aria-label="Buget în lei" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value.replace(/\D/g, "").slice(0, 7) })} placeholder="Buget, ex. 300 (lei)" />}
              <label className="check"><input type="checkbox" checked={f.tbd} onChange={(e) => setF({ ...f, tbd: e.target.checked })} />De stabilit</label>
            </div>
          </div>
        </div>
        <div className="cbModalFoot">
          <span className={error ? "error" : "cbMuted"}>{error}</span>
          <button type="button" className="linkBtn" onClick={onClose}>Renunță</button>
          <button type="button" className="btn btnGold btnSm" disabled={busy} onClick={save}>{busy ? "Se salvează…" : "Salvează modificările"}</button>
        </div>
      </div>
    </div>
  );
}

const REQ_ST: Record<string, [string, string]> = { nou: ["Nou", "new"], contactat: ["În discuție", "ok"], ales: ["Ales", "ok"], respins: ["Nu de data asta", ""], inchis: ["Închisă", ""] };

/** After "Alege pentru lucrare": the inspection behind the post went to the colleague's phone (or was created from the post). */
const pickedMsg = (name: string, r: Res) => (
  <>L-ai ales pe {name}. Lucrarea e „În lucru”; ceilalți colegi au primit răspunsul.{r.inspection_id
    ? <> Inspecția i-a ajuns pe telefon; verifică adresa și contactul în <a href={`/inspectii/${String(r.inspection_id)}`}>fișa inspecției →</a></>
    : " Când e gata, o marchezi finalizată."}</>
);

/** Publicat → În discuție · N cereri → Atribuit → Finalizat. */
function Steps({ p }: { p: MinePost }) {
  const n = p.requests.length;
  const at = p.status === "finalizat" ? 3 : p.chosen_id ? 2 : n ? 1 : 0;
  const labels = ["Publicat", at === 1 ? `În discuție · ${nr(n, "cerere", "cereri")}` : "În discuție", "Atribuit", "Finalizat"];
  return (
    <div className="cbSteps" aria-label="Starea lucrării">
      {labels.map((l, i) => (
        <span key={l} className="cbStepWrap">
          {i > 0 && <i className="cbStepSep" aria-hidden="true" />}
          <span className={`cbStepI${i < at || (i === 3 && at === 3) ? " done" : i === at ? " now" : ""}`} aria-current={i === at ? "step" : undefined}><i />{l}</span>
        </span>
      ))}
    </div>
  );
}

/** "Cum a mers cu X?": three answers and an optional phrase; the bad one reaches only the UVALO team. */
function ReviewBox({ name, busy, onCancel, onSubmit, submitLabel, skip }: {
  name: string; busy: boolean; onCancel?: () => void; onSubmit: (rating: Rating | "", note: string) => void; submitLabel: string; skip?: boolean;
}) {
  const [rating, setRating] = useState<Rating | "">("");
  const [note, setNote] = useState("");
  return (
    <div className="cbReview">
      <b>Cum a mers cu {first(name)}?</b>
      <div className="cbChips">{(Object.keys(RATINGS) as Rating[]).map((k) => <button key={k} type="button" className={`cbRate ${k}`} aria-pressed={rating === k} onClick={() => setRating(k)}>{RATINGS[k]}</button>)}</div>
      {rating !== "bad" && <label className="field">O frază pentru colegi <small>(opțional)</small><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="ex. Punctual, poze bune, raport la timp." /></label>}
      {rating === "bad" && <label className="field">Ce s-a întâmplat? <small>(o citește doar echipa UVALO)</small><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>}
      <small className="cbMuted">Nota apare agregat pe profilul colegului („5 lucrări · 4 recomandări”), niciodată ca text public negativ. „Au fost probleme” ajunge doar la echipa UVALO.</small>
      <div className="cbActs">
        {onCancel && <button type="button" className="linkBtn" onClick={onCancel}>Anulează</button>}
        {skip && <button type="button" className="linkBtn" disabled={busy} onClick={() => onSubmit("", "")}>Fără notă</button>}
        <button type="button" className="btn btnGold btnSm" disabled={busy || (!rating && !skip)} onClick={() => onSubmit(rating, note)}>{busy ? "Se salvează…" : submitLabel}</button>
      </div>
    </div>
  );
}

function Mine({ s, tab, setTab, hl, reload, flash, openChat, openProfile }: {
  s: State; tab: MineTab; setTab: (t: MineTab) => void; hl: string | null; reload: () => Promise<void>; flash: (m: ReactNode) => void; openChat: (id: string) => void; openProfile: (uid: string) => void;
}) {
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<MinePost | null>(null);
  const act = useCallback(async (key: string, body: Record<string, unknown>, done?: (r: Res) => void | Promise<void>) => {
    setBusy(key);
    const r = await call(body);
    setBusy("");
    if (r.error) { flash(r.error); return false; }
    await reload();
    await done?.(r);
    return true;
  }, [flash, reload]);
  useEffect(() => { if (hl) setTimeout(() => document.getElementById(`m-${hl}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }, [hl, tab]);
  const posts = byNeed(s.mine.filter((p) => p.status !== "finalizat"));
  const done = s.mine.filter((p) => p.status === "finalizat");
  const open = s.myRequests.filter((r) => r.status === "nou" || r.status === "contactat" || r.status === "ales");
  return (
    <div className="cbPage">
      {editing && <EditPost p={editing} onClose={() => setEditing(null)} onDone={async (m) => { setEditing(null); await reload(); flash(m); }} />}
      <div className="cbTabs cbSubTabs" role="tablist">
        <button type="button" role="tab" className="cbTab sm" aria-selected={tab === "posts"} onClick={() => setTab("posts")}>Postările mele · {posts.length}</button>
        <button type="button" role="tab" className="cbTab sm" aria-selected={tab === "req"} onClick={() => setTab("req")}>Detalii cerute · {s.myRequests.length}</button>
        <button type="button" role="tab" className="cbTab sm" aria-selected={tab === "done"} onClick={() => setTab("done")}>Finalizate · {done.length + s.doneForOthers.length}</button>
      </div>
      {tab === "posts" && (
        <div className="cbFeedGrid">
          <div className="cbCol">
            {posts.length === 0 && <div className="cbEmpty"><b>Nu ai niciun anunț activ</b><span className="cbMuted">Din „+ Publică anunț” ceri ajutor la o inspecție sau predai o lucrare.</span></div>}
            {posts.map((p) => <MineCard key={p.id} p={p} hl={hl === p.id} busy={busy} act={act} flash={flash} openChat={openChat} openProfile={openProfile} onEdit={() => setEditing(p)} />)}
          </div>
          <aside className="cbSide">
            <div className="cbSideCard">
              <h2>Detalii cerute de tine · {open.length}</h2>
              {open.length === 0 ? <span className="cbMuted">Nu aștepți răspuns la nicio cerere.</span> : <ReqTimeline r={open[0]} compact busy={busy} act={act} flash={flash} openChat={openChat} />}
              {open.length > 1 && <button type="button" className="linkBtn" style={{ alignSelf: "flex-start" }} onClick={() => setTab("req")}>Toate cererile ({open.length}) →</button>}
            </div>
          </aside>
        </div>
      )}
      {tab === "req" && (
        <div className="cbCol cbNarrow">
          {s.myRequests.length === 0 && <div className="cbEmpty"><b>Nu ai cerut încă detalii la niciun anunț</b></div>}
          {s.myRequests.map((r) => <div key={r.id} className="cbCard2"><ReqTimeline r={r} busy={busy} act={act} flash={flash} openChat={openChat} /></div>)}
        </div>
      )}
      {tab === "done" && (
        <div className="cbCol cbNarrow">
          {done.length + s.doneForOthers.length === 0 && <div className="cbEmpty"><b>Nicio lucrare finalizată încă</b><span className="cbMuted">Când un anunț al tău se încheie, îl marchezi „finalizat”; aici rămân și lucrările făcute de tine pentru colegi.</span></div>}
          {done.length > 0 && <small className="cbLabel">LUCRĂRILE MELE, FĂCUTE DE COLEGI</small>}
          {done.map((p) => <DoneCard key={p.id} p={p} hl={hl === p.id} busy={busy} act={act} flash={flash} openProfile={openProfile} />)}
          {s.doneForOthers.length > 0 && <small className="cbLabel">FĂCUTE DE MINE PENTRU COLEGI</small>}
          {s.doneForOthers.map((p) => (
            <div key={p.id} className="cbCard2 cbDone">
              <div className="cbPTop"><span className="cbPTopL"><Kind k={p.kind} /><span className="cbMeta">Finalizată {p.finished_at ? <T>{dm(roDay(p.finished_at))}</T> : ""}</span></span>
                {p.rec && <span className="cbOkTag"><Check />{first(p.author.name)} ar lucra din nou cu tine</span>}</div>
              <h3 className="cbPTitle">{p.title}</h3>
              <div className="cbPFacts"><span><b>{where(p)}</b></span><F>pentru {p.author.name}</F></div>
              {p.note && <q className="cbQuote">{p.note}</q>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type Act = (key: string, body: Record<string, unknown>, done?: (r: Res) => void | Promise<void>) => Promise<boolean>;

function MineCard({ p, hl, busy, act, flash, openChat, openProfile, onEdit }: {
  p: MinePost; hl: boolean; busy: string; act: Act; flash: (m: ReactNode) => void; openChat: (id: string) => void; openProfile: (uid: string) => void; onEdit: () => void;
}) {
  const [box, setBox] = useState<"" | "finish" | "extend">("");
  const [due, setDue] = useState("");
  const n = p.requests.length, nNew = p.requests.filter((r) => r.status === "nou").length;
  const chosenReq = p.requests.find((r) => r.status === "ales");
  const chosenConv = chosenReq?.conv_id ?? null;
  const late = (daysTo(p.due) ?? 0) < 0;
  const asked = !!p.expire_asked_at && (p.status === "active" || p.status === "inlucru");
  const finish = (rating: Rating | "", note: string) => act(`f-${p.id}`, { action: "finish", post_id: p.id, ...(rating ? { rating, note } : {}) }, () => {
    setBox(""); flash(rating === "bad" ? "Lucrarea e finalizată. Mulțumim, echipa UVALO a primit nota ta." : `Lucrarea e finalizată${p.chosen ? `; ${first(p.chosen.name)} a primit confirmarea` : ""}.`);
  });
  const del = () => {
    const q = `Ștergi anunțul „${p.title}”?\n\nDispare din feed și din „Postările mele”.${n ? ` ${n === 1 ? "Colegul care a cerut detalii va fi anunțat" : `Cei ${n} colegi care au cerut detalii vor fi anunțați`}; conversațiile rămân.` : ""}\nȘtergerea nu se poate anula. Dacă vrei doar să-l scoți din feed, folosește „Arhivează”.`;
    if (confirm(q)) act(`del-${p.id}`, { action: "delete", post_id: p.id }, () => flash("Anunțul a fost șters."));
  };
  const status = (archive: boolean) => act(`st-${p.id}`, { action: "status", post_id: p.id, archive }, () => flash(archive ? "Anunțul a fost arhivat." : "Anunțul a fost restaurat."));
  return (
    <section id={`m-${p.id}`} className={`cbCard2 cbMine${hl ? " hl" : ""}${p.status === "inlucru" ? " ok" : ""}`}>
      <div className="cbMineHead">
        <div className="cbMineMain">
          <div className="cbPTopL">
            <Kind k={p.kind} />
            {p.status === "inlucru" && p.chosen ? <span className="cbSt ok">Atribuit lui {p.chosen.name}{chosenReq?.decided_at ? <> · <T>{dm(roDay(chosenReq.decided_at))}</T></> : ""}</span>
              : p.status === "archived" ? <span className="cbSt">{p.auto_archived ? "Arhivat automat" : "Arhivat"}</span>
              : <span className="cbMeta">Publicat <Ago iso={p.created_at} />{p.views > 0 ? ` · văzut de ${nr(p.views, "coleg", "colegi")}` : ""}</span>}
          </div>
          <h2>{p.title}</h2>
          <div className="cbPFacts">
            <span><b>{p.city}</b>{p.city.toLowerCase() !== p.county.toLowerCase() ? `, ${p.county}` : ""}</span>
            {(p.prop || p.spec) && <F>{[p.prop, p.spec].filter(Boolean).join(" · ")}</F>}
            <F>{p.due ? <>Termen <b>{dm(p.due)}</b></> : "Fără termen"}</F>
            <F>{p.budget ? <>Buget <b>{lei(p.budget)}</b></> : <>Onorariu <b>de stabilit</b></>}</F>
            {p.inspection_id && <F><a href={`/inspectii/${p.inspection_id}`}>Inspecția →</a></F>}
          </div>
        </div>
        <div className="cbMineActs">
          <button type="button" className="linkBtn" disabled={!!busy} onClick={onEdit}>Editează</button>
          {p.status === "archived" ? <button type="button" className="linkBtn" disabled={!!busy} onClick={() => status(false)}>Restaurează</button>
            : <button type="button" className="linkBtn" disabled={!!busy} onClick={() => status(true)}>Arhivează</button>}
          <button type="button" className="linkBtn danger" disabled={!!busy} onClick={del}>Șterge</button>
        </div>
      </div>

      {asked && box === "" && (
        <div className="cbAsk">
          <span><b>Lucrarea s-a rezolvat?</b> {p.due ? <>Termenul a trecut pe {dm(p.due)}.</> : "Anunțul e publicat de o lună."} Fără răspuns, anunțul se arhivează singur în 7 zile.</span>
          <span className="cbActs">
            <button type="button" className="btn btnGold btnSm" onClick={() => setBox("finish")}>Marchează finalizată</button>
            <button type="button" className="btn btnGhost btnSm" onClick={() => setBox("extend")}>Prelungește</button>
            <button type="button" className="btn btnGhost btnSm" disabled={!!busy} onClick={() => status(true)}>Arhivează</button>
          </span>
        </div>
      )}
      {p.status === "archived" && p.auto_archived && box === "" && (
        <div className="cbAsk soft"><span>S-a arhivat singur, la 7 zile după întrebare. Îl poți restaura, prelungi sau marca finalizat.</span>
          <span className="cbActs"><button type="button" className="btn btnGhost btnSm" onClick={() => setBox("extend")}>Prelungește</button><button type="button" className="btn btnGhost btnSm" onClick={() => setBox("finish")}>Marchează finalizată</button></span></div>
      )}

      <Steps p={p} />

      {p.status === "inlucru" && !asked && box === "" && (
        <div className="cbAssigned">
          <span className="cbMeta">{late && p.due ? <>Termenul a trecut pe {dm(p.due)}. Lucrarea s-a făcut?</> : <>Lucrarea e la {p.chosen?.name ?? "colegul ales"}. Când e gata, marchează-o finalizată.</>}</span>
          <span className="cbActs">
            {chosenConv && <button type="button" className="btn btnGhost btnSm" onClick={() => openChat(chosenConv)}>Mesaje</button>}
            <button type="button" className="btn btnGold btnSm" onClick={() => setBox("finish")}>Marchează finalizată</button>
          </span>
        </div>
      )}
      {box === "finish" && (p.chosen
        ? <ReviewBox name={p.chosen.name} busy={busy === `f-${p.id}`} onCancel={() => setBox("")} skip submitLabel="Marchează finalizată" onSubmit={finish} />
        : (
          <div className="cbReview">
            <b>Marchezi lucrarea finalizată?</b>
            <small className="cbMuted">Nu ai ales niciun coleg prin Colaborări. Anunțul iese din feed{n ? ", iar cererile deschise primesc răspunsul că lucrarea s-a rezolvat" : ""}.</small>
            <div className="cbActs"><button type="button" className="linkBtn" onClick={() => setBox("")}>Anulează</button><button type="button" className="btn btnGold btnSm" disabled={!!busy} onClick={() => finish("", "")}>Marchează finalizată</button></div>
          </div>
        ))}
      {box === "extend" && (
        <div className="cbReview">
          <b>Până când prelungești?</b>
          <div className="cbInline"><input className="input" type="date" min={todayRo()} value={due} onChange={(e) => setDue(e.target.value)} aria-label="Termenul nou" style={{ maxWidth: 220 }} /></div>
          <div className="cbActs"><button type="button" className="linkBtn" onClick={() => setBox("")}>Anulează</button>
            <button type="button" className="btn btnGold btnSm" disabled={!due || !!busy} onClick={() => act(`x-${p.id}`, { action: "extend", post_id: p.id, due }, () => { setBox(""); flash(`Termenul e acum ${dm(due)}.`); })}>Salvează termenul</button></div>
        </div>
      )}

      {p.status !== "inlucru" && (
        <>
          <div className="cbReqHead">
            <b>{n === 0 ? "Încă nu a cerut nimeni detalii" : n === 1 ? "1 coleg a cerut detalii" : `${nr(n, "coleg", "colegi")} au cerut detalii`}{nNew > 0 && <span className="red"> · {nNew === 1 ? "1 nouă" : `${nNew} noi`}</span>}</b>
            {n > 0 && <span className="cbMeta">„Alege” apare după ce ai vorbit cu colegul. Ceilalți primesc automat răspunsul când alegi.</span>}
          </div>
          {n > 0 && (
            <div className="cbTableWrap">
              <table className="cbCands">
                <thead><tr><th scope="col">Coleg</th><th scope="col">Distanță</th><th scope="col">Experiență</th><th scope="col">Mesajul lui</th><th scope="col">Stare</th><th scope="col"><span className="cbSr">Acțiuni</span></th></tr></thead>
                <tbody>
                  {p.requests.map((r) => {
                    const [l, cls] = REQ_ST[r.status] ?? [r.status, ""];
                    const closed = r.status === "respins" || r.status === "inchis";
                    return (
                      <tr key={r.id} className={r.status === "nou" ? "new" : closed ? "closed" : ""}>
                        <td data-l="Coleg"><button type="button" className="cbWhoBtn" onClick={() => openProfile(r.user.id)} title="Vezi profilul"><Av p={r.user} size={30} /><span><b>{r.user.name}</b><small>{[r.user.specs, r.user.legit ? `leg. ${r.user.legit}` : null].filter(Boolean).join(" · ")}</small></span></button></td>
                        <td data-l="Distanță">{r.dist != null ? <><b>{kmText(r.dist)}</b>{r.base && <small>{r.base}</small>}</> : r.base ? <small>{r.base}</small> : "—"}</td>
                        <td data-l="Experiență">{r.years ?? "—"}<small>{jobsText(r.user.jobs)}</small></td>
                        <td data-l="Mesajul lui" className={`cbMsgCell${r.msg ? "" : " none"}`}>{r.msg ? <q className="cbQuote">{r.msg}</q> : <span className="cbMuted">—</span>}</td>
                        <td data-l="Stare"><span className={`cbSt ${cls}`}>{l}</span></td>
                        <td className="cbCandActs">
                          {r.status === "nou" && <>
                            <button type="button" className="linkBtn" disabled={!!busy} onClick={() => confirm(`Închizi cererea lui ${r.user.name}? Primește o notificare politicoasă: „nu de data asta”, fără alt text.`) && act(`r-${r.id}`, { action: "refuse", request_id: r.id }, () => flash(`Cererea lui ${r.user.name} a fost închisă.`))}>Nu de data asta</button>
                            <button type="button" className="btn btnGold btnSm" disabled={!!busy} onClick={() => act(`c-${r.id}`, { action: "open_chat", request_id: r.id }, (x) => openChat(String(x.id)))}>{busy === `c-${r.id}` ? "…" : "Deschide conversația"}</button>
                          </>}
                          {r.status === "contactat" && <>
                            {r.conv_id && <button type="button" className="btn btnGhost btnSm" onClick={() => openChat(r.conv_id!)}>Mesaje</button>}
                            {!p.chosen_id && p.status === "active" && <button type="button" className="btn btnGold btnSm" disabled={!!busy}
                              onClick={() => confirm(`Îl alegi pe ${r.user.name} pentru „${p.title}”? Anunțul trece „În lucru” și iese din feed; ceilalți primesc automat răspunsul.${p.inspection_id ? " Inspecția pregătită îi ajunge pe telefon." : ""}`) && act(`k-${r.id}`, { action: "pick", request_id: r.id }, (x) => flash(pickedMsg(r.user.name, x)))}>Alege</button>}
                            {!p.chosen_id && p.status === "active" && <button type="button" className="linkBtn" disabled={!!busy} onClick={() => confirm(`Închizi cererea lui ${r.user.name}? Primește o notificare politicoasă: „nu de data asta”.`) && act(`r-${r.id}`, { action: "refuse", request_id: r.id }, () => flash(`Cererea lui ${r.user.name} a fost închisă.`))}>Nu de data asta</button>}
                          </>}
                          {(r.status === "ales" || closed) && r.conv_id && <button type="button" className="btn btnGhost btnSm" onClick={() => openChat(r.conv_id!)}>Mesaje</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function DoneCard({ p, hl, busy, act, flash, openProfile }: { p: MinePost; hl: boolean; busy: string; act: Act; flash: (m: ReactNode) => void; openProfile: (uid: string) => void }) {
  return (
    <section id={`m-${p.id}`} className={`cbCard2 cbDone${hl ? " hl" : ""}`}>
      <div className="cbPTop"><span className="cbPTopL"><Kind k={p.kind} /><span className="cbSt ok">Finalizată{p.finished_at ? <> · <T>{dm(roDay(p.finished_at))}</T></> : ""}</span></span>
        {p.review && <span className={`cbRateTag ${p.review.rating}`}>{RATINGS[p.review.rating]}</span>}</div>
      <h3 className="cbPTitle">{p.title}</h3>
      <div className="cbPFacts"><span><b>{where(p)}</b></span>{p.chosen && <F>făcută de <button type="button" className="linkBtn" onClick={() => openProfile(p.chosen!.id)}>{p.chosen.name}</button></F>}
        {p.inspection_id && <F><a href={`/inspectii/${p.inspection_id}`}>Inspecția →</a></F>}</div>
      {p.review?.note && <q className="cbQuote">{p.review.note}</q>}
      {!p.review && p.chosen && <ReviewBox name={p.chosen.name} busy={busy === `v-${p.id}`} submitLabel="Trimite" onSubmit={(rating, note) => rating && act(`v-${p.id}`, { action: "review", post_id: p.id, rating, note }, () => flash("Mulțumim pentru notă."))} />}
    </section>
  );
}

/** My request, as a timeline: asked → contacted → the author's decision. */
function ReqTimeline({ r, compact = false, busy, act, flash, openChat }: { r: MyReq; compact?: boolean; busy: string; act: Act; flash: (m: ReactNode) => void; openChat: (id: string) => void }) {
  const steps: { t: string; d?: ReactNode; tone: "done" | "ok" | "no" | "wait" }[] = [{ t: "Ai cerut detalii", d: <T>{when(r.created_at)}</T>, tone: "done" }];
  if (r.contacted_at) steps.push({ t: "Autorul te-a contactat", d: <><T>{when(r.contacted_at)}</T>{r.unread ? ` · ${nr(r.unread, "mesaj nou", "mesaje noi")}` : ""}</>, tone: "ok" });
  else if (r.status === "nou") steps.push({ t: "Autorul îți răspunde în Mesaje", tone: "wait" });
  if (r.status === "ales") steps.push({ t: "Ai fost ales pentru lucrare", d: r.decided_at ? <T>{when(r.decided_at)}</T> : undefined, tone: "ok" });
  else if (r.status === "respins") steps.push({ t: "Nu de data asta", d: r.decided_at ? <T>{when(r.decided_at)}</T> : undefined, tone: "no" });
  else if (r.status === "inchis") steps.push({ t: r.chosen_other ? "Autorul a ales pe altcineva" : "Lucrarea s-a rezolvat", d: r.decided_at ? <T>{when(r.decided_at)}</T> : undefined, tone: "no" });
  else steps.push({ t: "Decizia autorului", d: "urmează", tone: "wait" });
  return (
    <div className="cbReqTl">
      <div className="cbReqTlHead">
        {!compact && <Kind k={r.post.kind} />}
        <b>{r.post.title}</b>
        <span className="cbMeta">{r.post.author.name} · {r.post.city}{r.post.due ? ` · termen ${dm(r.post.due)}` : ""}{distText(r.post.dist) ? ` · ${distText(r.post.dist)}` : ""}</span>
      </div>
      <ol className="cbTl">
        {steps.map((x, i) => <li key={i} className={x.tone}><i /><span><b>{x.t}</b>{x.d && <small>{x.d}</small>}</span></li>)}
      </ol>
      {r.inspection_id && <small className="cbTied">Inspecția îți apare în aplicația de telefon · <a href={`/inspectii/${r.inspection_id}`}>vezi pe web →</a></small>}
      {r.msg && !compact && <q className="cbQuote">{r.msg}</q>}
      <div className="cbActs">
        {r.conv_id && <button type="button" className="btn btnGold btnSm" onClick={() => openChat(r.conv_id!)}>Deschide conversația</button>}
        {(r.status === "nou" || r.status === "contactat") && <button type="button" className="linkBtn" disabled={!!busy} onClick={() => confirm("Îți retragi cererea?") && act(`w-${r.id}`, { action: "withdraw", id: r.id }, () => flash("Cererea a fost retrasă."))}>Retrage cererea</button>}
      </div>
    </div>
  );
}

/* ---------- messages ---------- */

type Msg = { id: number; body: string; sys: boolean; me: boolean; at: string; kind: "slot" | "file" | "addr" | null; meta: Record<string, unknown> | null };
type SlotMeta = { date: string; time: string; note?: string; state?: "open" | "accepted" | "replaced" };
type FileMeta = { name: string; size: number; type: string; doc: string; insp_file: string | null };
type AddrMeta = { text: string; lat: number | null; lng: number | null };
const DOCS: [string, string][] = [["cf", "Extras CF"], ["releveu", "Plan sau releveu"], ["doc", "Alt document"]];

function convState(c: Conv) {
  if (c.state === "ales") return [c.role === "author" ? "Atribuit · în lucru" : "Ai fost ales · în lucru", "ok"];
  if (c.state === "finalizat") return ["Finalizată", "ok"];
  if (c.state === "altul") return ["Atribuit altui coleg", ""];
  if (c.state === "arhivat") return ["Anunț arhivat", ""];
  if (c.state === "sters") return ["Anunț șters de autor", ""];
  return ["În discuție", "ok"];
}

function Chat({ s, active, setActive, reload, flash, openProfile, toPost }: {
  s: State; active: string | null; setActive: (id: string) => void; reload: () => Promise<void>; flash: (m: ReactNode) => void; openProfile: (uid: string) => void; toPost: (c: Conv) => void;
}) {
  const c = s.convs.find((x) => x.id === active) ?? null;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [seen, setSeen] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [panel, setPanel] = useState<"" | "slot" | "file" | "addr">("");
  const [slot, setSlot] = useState({ date: "", time: "10:00", note: "" });
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState("cf");
  const [addr, setAddr] = useState("");
  const [tieBusy, setTieBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const load = useCallback(async (id: string) => {
    const r = await fetch(`/api/colaborari?conv=${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const d = (await r.json()) as { messages: Msg[]; seen: string | null };
    setMsgs(d.messages); setSeen(d.seen);
  }, []);
  useEffect(() => {
    if (!active) return;
    setMsgs([]); setPanel(""); setFile(null);
    load(active).then(reload);
    const t = setInterval(() => { if (document.visibilityState === "visible") load(active); }, 6000);
    return () => clearInterval(t);
  }, [active, load, reload]);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [msgs.length, panel]);

  const run = async (body: Record<string, unknown>, ok?: () => void) => {
    if (!c) return;
    setBusy(true);
    const r = await call({ conv_id: c.id, ...body });
    setBusy(false);
    if (r.error) { flash(r.error); return; }
    ok?.();
    await load(c.id);
    reload();
  };
  const send = () => { const t = draft.trim(); if (t) run({ action: "message", body: t }, () => setDraft("")); };
  const pick = async () => {
    if (!c || !confirm(`Îl alegi pe ${c.peer.name} pentru „${c.post.title}”? Anunțul trece „În lucru” și iese din feed; ceilalți primesc automat răspunsul.${c.post.inspection_id ? " Inspecția pregătită îi ajunge pe telefon." : ""}`)) return;
    const r = await call({ action: "pick", request_id: c.request_id });
    if (r.error) return flash(r.error);
    await reload(); await load(c.id);
    flash(pickedMsg(c.peer.name, r));
  };
  const upload = async () => {
    if (!c || !file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("conv_id", c.id); fd.append("doc", doc); fd.append("file", file);
    const r = await fetch("/api/colaborari/file", { method: "POST", body: fd }).catch(() => null);
    const d = ((await r?.json().catch(() => ({}))) ?? {}) as Res;
    setBusy(false);
    if (!r?.ok) return flash(d.error || "Fișierul nu s-a putut trimite.");
    setFile(null); setPanel("");
    if (d.attached) flash("Documentul a fost trimis și atașat la inspecția din spatele anunțului.");
    await load(c.id);
  };
  const choose = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) return flash("Fișierul are peste 15 MB.");
    setFile(f); setPanel("file");
  };
  const invite = async () => {
    if (!c) return;
    setTieBusy(true);
    const r = await fetch("/api/inspectii/colegi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "invite", user_id: c.peer.id }) }).catch(() => null);
    const d = ((await r?.json().catch(() => ({}))) ?? {}) as Res;
    setTieBusy(false);
    if (!r?.ok) return flash(d.error || "Invitația nu s-a putut trimite.");
    flash(`Invitația a fost trimisă. Când ${first(c.peer.name)} acceptă, vă puteți da inspecții direct, din Inspecții.`);
    reload();
  };

  const list = s.convs.filter((x) => !unreadOnly || x.unread > 0 || x.id === active);
  // day separators, the time once under a series of messages from the same person, "Văzut" under my last message
  const rows = useMemo(() => {
    const out: ({ k: "day"; label: string; id: string } | { k: "msg"; m: Msg; end: boolean })[] = [];
    let day = "";
    msgs.forEach((m, i) => {
      const d = roDay(m.at);
      if (d !== day) { out.push({ k: "day", label: dayLabel(d), id: `d-${d}` }); day = d; }
      const n = msgs[i + 1];
      const end = !n || n.sys || m.sys || n.me !== m.me || roDay(n.at) !== d || Date.parse(n.at) - Date.parse(m.at) > 10 * 60e3 || !!n.kind || !!m.kind;
      out.push({ k: "msg", m, end });
    });
    return out;
  }, [msgs]);
  const lastMine = [...msgs].reverse().find((m) => m.me && !m.sys);

  if (s.convs.length === 0) return <div className="cbPage"><div className="cbEmpty"><b>Nicio conversație încă</b><span className="cbMuted">Conversațiile încep când autorul unui anunț răspunde la o cerere de detalii.</span></div></div>;
  const [stL, stC] = c ? convState(c) : ["", ""];
  const closed = c?.state === "sters";
  return (
    <div className={`cbChat${c ? " hasActive" : ""}`}>
      <div className="cbConvs">
        <div className="cbConvsHead"><span className="cbLabel">CONVERSAȚII · {s.convs.length}</span><label className="cbMeta cbOnly"><input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />Doar necitite</label></div>
        {list.length === 0 && <p className="cbEmptySmall">Nicio conversație necitită.</p>}
        {list.map((x) => (
          <button key={x.id} type="button" className={`cbConv${x.unread ? " unread" : ""}`} aria-current={x.id === active ? "true" : undefined} onClick={() => setActive(x.id)}>
            <Av p={x.peer} size={30} />
            <span className="cbConvText">
              <span className="cbConvTop"><b>{x.peer.name}</b><span className="cbMeta">{x.unread > 0 && <i className="cbRedDot" aria-label="necitit" />}<T>{stamp(x.last_at)}</T></span></span>
              <em className={x.role === "author" ? "mine" : ""}>{x.post.title} · {x.role === "author" ? "anunțul tău" : "ai cerut detalii"}</em>
              <small>{x.last ? `${x.last.me ? "Tu: " : ""}${x.last.body}` : ""}</small>
            </span>
          </button>
        ))}
      </div>
      {c ? (
        <div className="cbThread">
          <div className="cbThreadHead">
            <button type="button" className="linkBtn cbBack" aria-label="Înapoi la conversații" onClick={() => setActive("")}>←</button>
            <Av p={c.peer} size={38} />
            <span className="cbWho"><b className="big">{c.peer.name}</b>
              <small>{[c.peer.specs, c.peer.legit ? `leg. ${c.peer.legit}` : null].filter(Boolean).join(" · ")}
                {c.peer.phone && <> · <a href={`tel:${c.peer.phone.replace(/\s/g, "")}`}>{c.peer.phone}</a></>}{c.peer.email && <> · <a href={`mailto:${c.peer.email}`}>{c.peer.email}</a></>}</small></span>
            <span className="cbActs">
              {c.peer.phone && <a className="btn btnGhost btnSm" href={`tel:${c.peer.phone.replace(/\s/g, "")}`}>Sună</a>}
              <button type="button" className="btn btnGhost btnSm" onClick={() => openProfile(c.peer.id)}>Vezi profilul</button>
              {c.canPick && <button type="button" className="btn btnGold btnSm" onClick={pick}>Alege pentru lucrare</button>}
            </span>
          </div>
          <div className="cbThreadPost">
            <span className="cbPTopL"><Kind k={c.post.kind} light /><b>{c.post.title}</b>
              <span className="cbMeta">{[c.post.due ? `termen ${dm(c.post.due)}` : null, c.post.budget ? `buget ${lei(c.post.budget)}` : "onorariu de stabilit", c.role === "author" ? "anunțul tău" : null].filter(Boolean).join(" · ")}</span></span>
            <span className="cbActs"><span className={`cbSt ${stC}`}>{stL}</span>{c.state !== "sters" && <button type="button" className="linkBtn" onClick={() => toPost(c)}>Vezi anunțul</button>}</span>
          </div>
          {c.together > 0 && c.peerLink !== "active" && (
            <div className="cbTie">
              <span>{c.together === 1 ? "Ați finalizat o lucrare împreună." : `Ați finalizat ${c.together} lucrări împreună.`} {c.peerLink === "invited" ? "Invitația de colegi asociați e în așteptare." : <>Asociază-te cu {first(c.peer.name)}: vă puteți da inspecții direct, fără anunț.</>}</span>
              {c.peerLink !== "invited" && <button type="button" className="btn btnGold btnSm" disabled={tieBusy} onClick={invite}>{tieBusy ? "Se trimite…" : `Asociază-te cu ${first(c.peer.name)}`}</button>}
            </div>
          )}
          <div className="cbMsgs" ref={box}>
            {rows.map((x) => x.k === "day" ? <div key={x.id} className="cbDay"><i />{x.label}<i /></div> : (
              <MsgView key={x.m.id} m={x.m} end={x.end} c={c} busy={busy} seen={lastMine?.id === x.m.id && seen && Date.parse(seen) >= Date.parse(x.m.at) ? seen : null}
                onAccept={(id) => run({ action: "accept_slot", msg_id: id }, () => flash("Ora a fost acceptată."))}
                onOther={() => { setPanel("slot"); setSlot({ date: "", time: "10:00", note: "" }); }} />
            ))}
          </div>
          {!closed && (
            <>
              {panel === "slot" && (
                <div className="cbPanel">
                  <b>Propune o oră pentru inspecție</b>
                  <div className="cbPanelRow">
                    <label className="field">Ziua<input className="input" type="date" min={todayRo()} value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} /></label>
                    <label className="field">Ora<input className="input" type="time" step={900} value={slot.time} onChange={(e) => setSlot({ ...slot, time: e.target.value })} /></label>
                    <label className="field cbGrow">Notă <small>(opțional)</small><input className="input" value={slot.note} maxLength={140} onChange={(e) => setSlot({ ...slot, note: e.target.value })} placeholder="ex. proprietarul confirmă" /></label>
                  </div>
                  <div className="cbActs"><button type="button" className="linkBtn" onClick={() => setPanel("")}>Anulează</button>
                    <button type="button" className="btn btnGold btnSm" disabled={busy || !slot.date || !slot.time} onClick={() => run({ action: "slot", ...slot }, () => setPanel(""))}>Trimite propunerea</button></div>
                </div>
              )}
              {panel === "file" && file && (
                <div className="cbPanel">
                  <b>Trimite un document</b>
                  <span className="cbFileLine"><span className="cbFileIco">{file.type === "application/pdf" ? "PDF" : "IMG"}</span><span><b>{file.name}</b><small>{size(file.size)}{c.post.inspection_id ? " · se atașează și la inspecție" : ""}</small></span></span>
                  <div className="cbSeg">{DOCS.map(([k, l]) => <button key={k} type="button" aria-pressed={doc === k} onClick={() => setDoc(k)}>{l}</button>)}</div>
                  <div className="cbActs"><button type="button" className="linkBtn" onClick={() => { setPanel(""); setFile(null); }}>Anulează</button>
                    <button type="button" className="btn btnGold btnSm" disabled={busy} onClick={upload}>{busy ? "Se trimite…" : "Trimite"}</button></div>
                </div>
              )}
              {panel === "addr" && (
                <div className="cbPanel">
                  <b>Trimite adresa</b>
                  <input className="input" value={addr} maxLength={200} onChange={(e) => setAddr(e.target.value)} placeholder="Strada, numărul, localitatea" aria-label="Adresa" />
                  <small className="cbMuted">Colegul primește adresa cu un link spre hartă.</small>
                  <div className="cbActs"><button type="button" className="linkBtn" onClick={() => setPanel("")}>Anulează</button>
                    <button type="button" className="btn btnGold btnSm" disabled={busy || addr.trim().length < 4}
                      onClick={() => run({ action: "addr", text: addr, ...(c.addr && addr.trim() === c.addr.text ? { lat: c.addr.lat, lng: c.addr.lng } : {}) }, () => setPanel(""))}>Trimite adresa</button></div>
                </div>
              )}
              <div className="cbQuick">
                <button type="button" className="cbQa" onClick={() => { setPanel(panel === "slot" ? "" : "slot"); setSlot({ date: "", time: "10:00", note: "" }); }}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>Propune o oră</button>
                <button type="button" className="cbQa" onClick={() => picker.current?.click()}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>Trimite CF / plan</button>
                <button type="button" className="cbQa" onClick={() => { setPanel(panel === "addr" ? "" : "addr"); setAddr(c.addr?.text ?? ""); }}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg>Trimite adresa</button>
                {c.canPick && <button type="button" className="cbQa" onClick={pick}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6 9 17l-5-5" /></svg>Alege pentru lucrare</button>}
              </div>
              <form className="cbSend" onSubmit={(e) => { e.preventDefault(); send(); }}>
                <input ref={picker} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
                <button type="button" className="btn btnGhost cbAttach" aria-label="Atașează un fișier" onClick={() => picker.current?.click()}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m21 12-8.5 8.5a5 5 0 0 1-7-7L14 5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 8" /></svg></button>
                <input className="input" aria-label="Mesaj" value={draft} maxLength={2000} onChange={(e) => setDraft(e.target.value)} placeholder="Scrie un mesaj…" />
                <button type="submit" className="btn btnGold cbSendBtn" aria-label="Trimite" disabled={busy || !draft.trim()}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
              </form>
            </>
          )}
        </div>
      ) : <div className="cbThread cbThreadEmpty"><span className="cbMuted">Alege o conversație.</span></div>}
    </div>
  );
}

function MsgView({ m, end, c, busy, seen, onAccept, onOther }: { m: Msg; end: boolean; c: Conv; busy: boolean; seen: string | null; onAccept: (id: number) => void; onOther: () => void }) {
  if (m.sys) return <div className="cbSys">{m.body} <small><T>{hm(m.at)}</T></small></div>;
  const side = m.me ? "isMe" : "them"; // not "me": that is the sidebar's profile block
  let body: ReactNode = <div className={`cbB ${side}`}>{m.body}</div>;
  if (m.kind === "slot" && m.meta) {
    const x = m.meta as unknown as SlotMeta;
    body = (
      <div className={`cbB slotC ${side}`}>
        <div className="cbBHead">Propunere de oră</div>
        <div className="cbBBody">
          <b className={x.state === "replaced" ? "old" : ""}>{slotLabel(x.date, x.time)}</b>
          {x.note && <span>{x.note}</span>}
          {x.state === "open" && !m.me && <span className="cbActs"><button type="button" className="btn btnGold btnSm" disabled={busy} onClick={() => onAccept(m.id)}>Acceptă</button><button type="button" className="btn btnGhost btnSm" onClick={onOther}>Propune altă oră</button></span>}
          {x.state === "open" && m.me && <small>Așteaptă răspunsul lui {first(c.peer.name)}</small>}
          {x.state === "accepted" && <small className="okT"><Check />Acceptată</small>}
          {x.state === "replaced" && <small>Înlocuită de o propunere nouă</small>}
        </div>
      </div>
    );
  } else if (m.kind === "file" && m.meta) {
    const x = m.meta as unknown as FileMeta;
    body = (
      <a className={`cbB file ${side}`} href={`/api/colaborari/file/${m.id}`} target="_blank" rel="noopener">
        <span className="cbFileIco">{x.type === "application/pdf" ? "PDF" : "IMG"}</span>
        <span><b>{x.name}</b><small>{DOCS.find(([k]) => k === x.doc)?.[1] ?? "Document"} · {size(x.size)}{x.insp_file ? " · atașat la inspecție" : ""}</small></span>
      </a>
    );
  } else if (m.kind === "addr" && m.meta) {
    const x = m.meta as unknown as AddrMeta;
    body = (
      <div className={`cbB file ${side}`}>
        <span className="cbFileIco pin"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg></span>
        <span><b>{x.text}</b><a href={maps(x)} target="_blank" rel="noopener">Deschide în hărți ↗</a></span>
      </div>
    );
  }
  return (
    <>
      {body}
      {end && <div className={`cbTm ${side}`}>{seen ? <><Check /><T>Văzut · {hm(seen)}</T></> : <T>{hm(m.at)}</T>}</div>}
    </>
  );
}

/* ---------- a colleague's profile ---------- */

function ColleagueModal({ uid, onClose, flash, onChange }: { uid: string; onClose: () => void; flash: (m: ReactNode) => void; onChange: () => void }) {
  const [p, setP] = useState<Colleague | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEscape(onClose);
  useEffect(() => {
    fetch(`/api/colaborari?profile=${encodeURIComponent(uid)}`, { cache: "no-store" }).then(async (r) => {
      const d = (await r.json().catch(() => ({}))) as { profile?: Colleague; error?: string };
      if (r.ok && d.profile) setP(d.profile); else setError(d.error || "Profilul nu este disponibil.");
    }).catch(() => setError("Profilul nu se poate încărca acum."));
  }, [uid]);
  const invite = async () => {
    if (!p) return;
    setBusy(true);
    const r = await fetch("/api/inspectii/colegi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "invite", user_id: p.id }) }).catch(() => null);
    const d = ((await r?.json().catch(() => ({}))) ?? {}) as Res;
    setBusy(false);
    if (!r?.ok) return flash(d.error || "Invitația nu s-a putut trimite.");
    setP({ ...p, peerLink: "invited" }); onChange();
    flash(`Invitația a fost trimisă. Când ${first(p.name)} acceptă, vă puteți da inspecții direct.`);
  };
  return (
    <div className="cbModal" role="dialog" aria-modal="true" aria-labelledby="cbColT" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cbModalBox" style={{ maxWidth: 640 }}>
        <div className="cbModalHead">
          {p ? <Av p={p} size={46} /> : <span className="cbAv" style={{ width: 46, height: 46, borderRadius: 999 }} />}
          <span className="cbWho"><b id="cbColT">{p?.name ?? "Profilul colegului"}</b><small>{p ? [p.specs, p.legit ? `leg. ANEVAR ${p.legit}` : null, p.base ?? p.county].filter(Boolean).join(" · ") : error || "Se încarcă…"}</small></span>
          <button type="button" className="cbX" aria-label="Închide" onClick={onClose}>×</button>
        </div>
        {p && (
          <div className="cbModalBody">
            <div className="cbColStats">
              <span><b>{p.jobs}</b><small>{p.jobs === 1 ? "lucrare finalizată" : "lucrări finalizate"}</small></span>
              <span><b>{p.recs}</b><small>{p.recs === 1 ? "recomandare" : "recomandări"}</small></span>
              <span><b>{p.years ?? "—"}</b><small>experiență în evaluare</small></span>
            </div>
            {p.about && <p className="cbNote">„{p.about}”</p>}
            {p.skills.length > 0 && <div className="cbChips">{p.skills.map((k) => <span key={k} className="cbSkill">{k}</span>)}</div>}
            {p.experience.length > 0 && (
              <div className="field">Experiență profesională
                {p.experience.map((e, i) => <span key={i} className="cbSideRow"><span><b>{e.firm}</b>{e.role ? ` · ${e.role}` : ""}</span><span className="cbMeta">{e.period}</span></span>)}
              </div>
            )}
            {p.notes.length > 0 && (
              <div className="field">Ce spun colegii
                {p.notes.map((n, i) => <span key={i} className="cbQuoteRow"><q className="cbQuote">{n.text}</q><small className="cbMeta">{n.by}</small></span>)}
              </div>
            )}
            {p.together.length > 0 && (
              <div className="field">Lucrări împreună
                {p.together.map((t) => <span key={t.id} className="cbSideRow"><span><b>{t.title}</b> · {t.city}</span><span className="cbMeta">{t.who === "eu" ? "anunțul tău" : "anunțul lui"}{t.finished_at ? <> · <T>{dm(roDay(t.finished_at))}</T></> : ""}</span></span>)}
              </div>
            )}
            <small className="cbMuted">{[p.driving ? "Permis categoria B" : null, p.travel ? "disponibil pentru deplasări" : null, p.since ? `în Colaborări din ${new Date(p.since).toLocaleDateString("ro-RO", { month: "long", year: "numeric", timeZone: TZ })}` : null].filter(Boolean).join(" · ")}</small>
          </div>
        )}
        {p && p.together.length > 0 && (
          <div className="cbModalFoot">
            <span className="cbMuted">{p.peerLink === "active" ? "Sunteți colegi asociați: vă puteți da inspecții direct, din Inspecții." : p.peerLink === "invited" ? "Invitația de colegi asociați e în așteptare." : "Colegii asociați își dau inspecții direct, fără anunț și fără cereri."}</span>
            {!p.peerLink && <button type="button" className="btn btnGold btnSm" disabled={busy} onClick={invite}>{busy ? "Se trimite…" : `Asociază-te cu ${first(p.name)}`}</button>}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- coverage zone ---------- */

function useZoneForm(s: State) {
  const z = s.profile;
  return useState(() => ({
    available: z?.available !== 0, email_notif: z?.email_notif !== 0, push_notif: z?.push_notif !== 0, address: z?.address ?? "", city: z?.city ?? SEATS[s.me.county ?? ""] ?? "",
    county: z?.county ?? s.me.county ?? "Timiș", zone_mode: (z?.zone_mode ?? "raza") as "raza" | "judet", radius: z?.radius ?? 50, extra: z?.extra ?? [],
    kinds: z?.kinds ?? (["inspectie", "raport"] as Kind[]),
  }));
}

function Zones({ s, onSaved, toFeed }: { s: State; onSaved: (m: string) => Promise<void>; toFeed: () => void }) {
  const [f, setF] = useZoneForm(s);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    const r = await call({ action: "profile", ...f });
    setBusy(false);
    if (r.error) return setError(r.error);
    await onSaved(r.located ? "Zonele au fost salvate." : "Zonele au fost salvate, dar nu am putut localiza adresa: distanțele nu se calculează. Verifică localitatea.");
  };
  return (
    <div className="cbPage">
      <div className="cbFeedGrid">
        <div className="cbCol">
          <section className="cbCard cbRow">
            <span className="cbCardText"><b>Disponibil pentru colaborări</b><small>Zonele stabilesc ce vezi implicit în Anunțuri și din ce zone primești notificări. Oprit = nu primești notificări, dar vezi în continuare toate anunțurile.</small></span>
            <Switch on={f.available} label="Disponibil pentru colaborări" onChange={(v) => setF({ ...f, available: v })} />
          </section>
          {f.available && (
            <>
              <section className="cbCard cbRow">
                <span className="cbCardText"><b>Anunțurile noi și pe email</b><small>Când un coleg postează o lucrare în zonele tale, primești un email cu un link care te duce direct la anunț.</small></span>
                <Switch on={f.email_notif} label="Anunțurile noi și pe email" onChange={(v) => setF({ ...f, email_notif: v })} />
              </section>
              <section className="cbCard cbRow">
                <span className="cbCardText"><b>Notificări pe telefon</b>
                  <small>{s.pushReady ? "Anunțurile noi din zonă, cererile la anunțurile tale și mesajele noi îți apar ca notificări în aplicația UVALO de pe telefon."
                    : "Ai nevoie de aplicația UVALO pe telefon, cu notificările pornite: Inspecții → Setări → Conectează telefonul, apoi în aplicație: Contul meu → Notificări pe telefon."}</small></span>
                <Switch on={f.push_notif} label="Notificări pe telefon" onChange={(v) => setF({ ...f, push_notif: v })} />
              </section>
            </>
          )}
          <section className="cbCard">
            <small className="cbStep">1 · LOCAȚIE DE BAZĂ</small><b className="cbCardTitle">De aici se calculează distanțele</b>
            <div className="cbGrid3">
              <label className="field">Adresă <small>(opțional)</small><input className="input" value={f.address} maxLength={160} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="ex. Str. Paris 12" /></label>
              <label className="field">Localitate<input className="input" value={f.city} maxLength={80} onChange={(e) => setF({ ...f, city: e.target.value })} placeholder="ex. Timișoara" /></label>
              <label className="field">Județ<select className="select" value={f.county} onChange={(e) => setF({ ...f, county: e.target.value, extra: f.extra.filter((x) => x !== e.target.value) })}>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            </div>
            <div className="cbSeg">
              <button type="button" aria-pressed={f.zone_mode === "raza"} onClick={() => setF({ ...f, zone_mode: "raza" })}>Rază în jurul localității</button>
              <button type="button" aria-pressed={f.zone_mode === "judet"} onClick={() => setF({ ...f, zone_mode: "judet" })}>Tot județul {f.county}</button>
            </div>
            {f.zone_mode === "raza" && <Radius value={f.radius} onChange={(v) => setF({ ...f, radius: v })} />}
          </section>
          <section className="cbCard">
            <small className="cbStep">2 · JUDEȚE SUPLIMENTARE</small><b className="cbCardTitle">Alte județe în care accepți lucrări</b>
            <small className="cbMuted">Pentru fiecare județ adăugat se iau în calcul toate anunțurile din județ.</small>
            <ExtraCounties home={f.county} value={f.extra} onChange={(extra) => setF({ ...f, extra })} />
          </section>
          <section className="cbCard">
            <small className="cbStep">3 · TIPURI DE LUCRĂRI</small><b className="cbCardTitle">Ce fel de solicitări vrei să primești</b>
            {([["inspectie", "Colegul are nevoie doar de vizita la proprietate"], ["raport", "Preiei dosarul complet: vizita și raportul"]] as [Kind, string][]).map(([k, sub]) => (
              <label key={k} className="cbKindOpt"><input type="checkbox" checked={f.kinds.includes(k)} onChange={(e) => setF({ ...f, kinds: e.target.checked ? [...f.kinds, k] : f.kinds.filter((x) => x !== k) })} /><span><b>{KINDS[k]}</b><small>{sub}</small></span></label>
            ))}
          </section>
        </div>
        <aside className="cbSide">
          <div className="cbSideCard">
            <h2>Zona ta</h2>
            <ZoneMap z={{ ...f, available: f.available ? 1 : 0 }} />
            <span className="cbMeta">{zoneSummary({ ...f, available: f.available })}</span>
          </div>
          {error && <div role="alert" className="error">{error}</div>}
          <div className="cbSideCard dark">
            <h2>{nr(s.feed.filter((p) => p.inZone && !p.own).length, "lucrare activă", "lucrări active")} în zonele tale</h2>
            <p>Salvează ca să vezi lucrările după noile zone.</p>
            <div className="cbActs"><button type="button" className="btn btnGold btnSm" disabled={busy} onClick={save}>{busy ? "Se salvează…" : "Salvează"}</button><button type="button" className="linkBtn onDark" onClick={toFeed}>Vezi lucrările →</button></div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="cbSwitch" onClick={() => onChange(!on)}><i /></button>;
}
function Radius({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="cbRadius">
      <div><span>Rază acoperită</span><b>{value} km</b></div>
      <input type="range" min={10} max={150} step={5} value={value} aria-label="Raza în kilometri" onChange={(e) => onChange(Number(e.target.value))} />
      <div className="cbMuted"><span>10 km</span><span>150 km</span></div>
    </div>
  );
}
function ExtraCounties({ home, value, onChange }: { home: string; value: string[]; onChange: (v: string[]) => void }) {
  const opts = COUNTIES.filter((j) => j !== home && !value.includes(j));
  return (
    <div className="cbChips">
      {value.map((j) => <span key={j} className="cbPick">{j}<button type="button" aria-label={`Scoate județul ${j}`} onClick={() => onChange(value.filter((x) => x !== j))}>×</button></span>)}
      {value.length === 0 && <span className="cbMuted">Niciun județ suplimentar.</span>}
      <label className="cbAdd">+<select value="" aria-label="Adaugă județ" onChange={(e) => e.target.value && onChange([...value, e.target.value])}><option value="">Adaugă județ</option>{opts.map((j) => <option key={j}>{j}</option>)}</select></label>
    </div>
  );
}

/* ---------- my profile ---------- */

function Specs({ s }: { s: State }) {
  return (
    <div className="field">Specializări
      <div className="cbChips">
        {s.me.specs.length ? s.me.specs.map((x) => <span key={x} className="cbPick dark">{x}</span>) : <span className="cbMuted">—</span>}
        <small className="cbMuted">preluate din Tabloul ANEVAR · nu se modifică aici</small>
      </div>
    </div>
  );
}

function Skills({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [d, setD] = useState("");
  const add = (t: string) => { t = t.trim(); if (t && !value.includes(t)) onChange([...value, t]); setD(""); };
  const sugg = SKILL_SUGGESTIONS.filter((x) => !value.includes(x)).slice(0, 5);
  return (
    <div className="field">Competențe
      <div className="cbChips">{value.map((k) => <span key={k} className="cbPick dark">{k}<button type="button" aria-label={`Elimină ${k}`} onClick={() => onChange(value.filter((x) => x !== k))}>×</button></span>)}</div>
      <div className="cbInline">
        <input className="input" value={d} maxLength={60} onChange={(e) => setD(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(d); } }} placeholder="Scrie o competență și apasă Enter" aria-label="Competență nouă" />
        <button type="button" className="btn btnGhost btnSm" onClick={() => add(d)}>+ Adaugă competență</button>
      </div>
      {sugg.length > 0 && <div className="cbChips"><small className="cbMuted">Sugestii:</small>{sugg.map((x) => <button key={x} type="button" className="cbSugg" onClick={() => add(x)}>+ {x}</button>)}</div>}
    </div>
  );
}

function ProfileModal({ s, onClose, onSaved }: { s: State; onClose: () => void; onSaved: () => void }) {
  const z = s.profile!;
  const [f, setF] = useState({ years: z.years ?? "", skills: z.skills, experience: z.experience.length ? z.experience : [{ firm: "", role: "", period: "" }], about: z.about ?? "", driving: !!z.driving, travel: !!z.travel });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEscape(onClose);
  const save = async () => {
    setBusy(true); setError("");
    const r = await call({ action: "profile", ...f });
    setBusy(false);
    if (r.error) return setError(r.error);
    onSaved();
  };
  const exp = (i: number, k: "firm" | "role" | "period", v: string) => setF({ ...f, experience: f.experience.map((e, j) => (j === i ? { ...e, [k]: v } : e)) });
  return (
    <div className="cbModal" role="dialog" aria-modal="true" aria-labelledby="cbProfT" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cbModalBox">
        <div className="cbModalHead"><Av p={s.me} size={40} /><span className="cbWho"><b id="cbProfT">Profilul meu de evaluator</b><small>{jobsText(s.me.jobs)}{s.me.recs ? ` · ${nr(s.me.recs, "recomandare", "recomandări")}` : ""} · îl văd autorii anunțurilor la care ceri detalii</small></span><button type="button" className="cbX" aria-label="Închide" onClick={onClose}>×</button></div>
        <div className="cbModalBody">
          <div className="cbGrid3">
            <div className="field">Nume<span className="cbRO">{s.me.name}</span></div>
            <div className="field">Legitimație ANEVAR<span className="cbRO">{s.me.anevar ? `${s.me.anevar} · titular` : "—"}</span></div>
            <label className="field">Experiență în evaluare<select className="select" value={f.years} onChange={(e) => setF({ ...f, years: e.target.value })}><option value="">Alege…</option>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></label>
          </div>
          <Specs s={s} />
          <label className="field">O frază despre tine <small>(o văd autorii anunțurilor)</small><textarea className="textarea" rows={3} maxLength={1200} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} placeholder="Tipuri de lucrări, bănci cu care lucrezi, zone…" /></label>
          <div className="field">Experiență profesională
            {f.experience.map((e, i) => (
              <div key={i} className="cbExp">
                <input className="input" aria-label="Firmă" placeholder="Firmă" value={e.firm} maxLength={100} onChange={(x) => exp(i, "firm", x.target.value)} />
                <input className="input" aria-label="Rol" placeholder="Rol" value={e.role} maxLength={100} onChange={(x) => exp(i, "role", x.target.value)} />
                <input className="input" aria-label="Perioadă" placeholder="2019 – prezent" value={e.period} maxLength={40} onChange={(x) => exp(i, "period", x.target.value)} />
                <button type="button" className="cbX" aria-label="Șterge experiența" onClick={() => setF({ ...f, experience: f.experience.filter((_, j) => j !== i) })}>×</button>
              </div>
            ))}
            <button type="button" className="linkBtn" style={{ alignSelf: "flex-start" }} onClick={() => setF({ ...f, experience: [...f.experience, { firm: "", role: "", period: "" }] })}>+ Adaugă experiență</button>
          </div>
          <Skills value={f.skills} onChange={(skills) => setF({ ...f, skills })} />
          <div className="cbGrid2">
            <div className="cbCard cbRow small"><b>Permis categoria B</b><Switch on={f.driving} label="Permis categoria B" onChange={(v) => setF({ ...f, driving: v })} /></div>
            <div className="cbCard cbRow small"><b>Disponibil pentru deplasări</b><Switch on={f.travel} label="Disponibil pentru deplasări" onChange={(v) => setF({ ...f, travel: v })} /></div>
          </div>
        </div>
        <div className="cbModalFoot">
          <span className={error ? "error" : "cbMuted"}>{error || "Profilul se salvează în contul tău și îl folosești la toate cererile."}</span>
          <button type="button" className="linkBtn" onClick={onClose}>Anulează</button>
          <button type="button" className="btn btnGold btnSm" disabled={busy} onClick={save}>{busy ? "Se salvează…" : "Salvează profilul"}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- first opening: one screen (where, how far, available or not) ---------- */

function Setup({ s, onDone }: { s: State; onDone: (m: string, view?: View) => Promise<void> }) {
  const [f, setF] = useState({ city: SEATS[s.me.county ?? ""] ?? "", county: s.me.county && COUNTIES.includes(s.me.county) ? s.me.county : "Timiș", zone_mode: "raza" as "raza" | "judet", radius: 50, available: true, email_notif: true });
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // the base locality as coordinates, to count the posts in the zone while the radius is chosen
  useEffect(() => {
    if (!f.city.trim()) { setGeo(null); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/colaborari?geo=${encodeURIComponent(f.city.trim())}&county=${encodeURIComponent(f.county)}`, { cache: "no-store" }).catch(() => null);
      if (r?.ok) setGeo(((await r.json()) as { place: { lat: number; lng: number } | null }).place);
    }, 450);
    return () => clearTimeout(t);
  }, [f.city, f.county]);
  const zone: ZoneLike = { available: true, kinds: ["inspectie", "raport"], county: f.county, zone_mode: f.zone_mode, lat: geo?.lat ?? null, lng: geo?.lng ?? null, radius: f.radius, extra: [] };
  const inz = s.feed.filter((p) => !p.own && inZoneOf(p, zone)).map((p) => ({ ...p, d: km(zone, p) })).sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
  const save = async (view?: View) => {
    if (!f.city.trim()) return setError("Scrie localitatea de bază, ca să-ți calculăm zona.");
    setBusy(true); setError("");
    const r = await call({ action: "profile", ...f, kinds: ["inspectie", "raport"] });
    setBusy(false);
    if (r.error) return setError(r.error);
    await onDone(f.available ? "Gata. Primești notificări pentru lucrările din zona ta." : "Gata. Vezi toate anunțurile, fără notificări; zona o poți porni oricând din „Zone de acoperire”.", view);
  };
  const n = inz.length;
  return (
    <div className="cbSetup">
      <div className="cbSetupHead">
        <div>
          <small className="cbStep">PRIMA DESCHIDERE · UN SINGUR PAS</small>
          <h2>Din ce zonă vrei lucrări de la colegi?</h2>
          <p>Atât ne trebuie ca să-ți arătăm anunțurile potrivite. Județul și specializările le avem din Tabloul ANEVAR; experiența și restul profilului le completezi când ceri detalii prima dată.</p>
        </div>
        <span className="cbActivated"><b>{s.activated}</b> colegi folosesc deja Colaborările</span>
      </div>
      <div className="cbSetupGrid">
        <form className="cbSetupForm" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="cbGrid2">
            <label className="field">Localitatea de bază<input className="input" value={f.city} maxLength={80} onChange={(e) => setF({ ...f, city: e.target.value })} placeholder="ex. Timișoara" />
              <small className="cbMuted">{s.me.county && f.city === SEATS[s.me.county] ? "precompletată din județul tău; o poți schimba" : "de aici se calculează distanțele"}</small></label>
            <label className="field">Județ<select className="select" value={f.county} onChange={(e) => setF({ ...f, county: e.target.value, city: f.city === SEATS[f.county] ? SEATS[e.target.value] ?? "" : f.city })}>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          </div>
          <div className="cbSeg wide">
            <button type="button" aria-pressed={f.zone_mode === "raza"} onClick={() => setF({ ...f, zone_mode: "raza" })}>Rază în jurul localității</button>
            <button type="button" aria-pressed={f.zone_mode === "judet"} onClick={() => setF({ ...f, zone_mode: "judet" })}>Tot județul</button>
          </div>
          {f.zone_mode === "raza" && <Radius value={f.radius} onChange={(v) => setF({ ...f, radius: v })} />}
          <label className="cbChk"><input type="checkbox" checked={f.available} onChange={(e) => setF({ ...f, available: e.target.checked })} /><span><b>Sunt disponibil pentru colaborări.</b><small>Primesc notificări pentru lucrările din zonă. Debifat = văd anunțurile, fără notificări.</small></span></label>
          {f.available && <label className="cbChk"><input type="checkbox" checked={f.email_notif} onChange={(e) => setF({ ...f, email_notif: e.target.checked })} /><span><b>Primesc anunțurile noi și pe email.</b><small>Un email cu link direct la anunț, când un coleg postează în zona ta.</small></span></label>}
          {error && <div role="alert" className="error">{error}</div>}
          <div className="cbSetupFoot">
            <button type="submit" className="btn btnGold cbBig" disabled={busy}>{busy ? "Se salvează…" : !f.available ? "Vezi anunțurile" : n === 0 ? "Salvează și vezi anunțurile" : n === 1 ? "Vezi anunțul din zonă" : `Vezi cele ${n} anunțuri din zonă`}</button>
            <button type="button" className="linkBtn" disabled={busy} onClick={() => save("settings")}>Alte județe și tipurile de lucrări le setez acum</button>
          </div>
        </form>
        <aside className="cbSide">
          <div className="cbSideCard">
            <h2>În zona asta, acum</h2>
            <b className="cbBigNum">{nr(n, "lucrare activă", "lucrări active")}</b>
            {inz.slice(0, 3).map((p) => (
              <div key={p.id} className="cbSideRow"><span><b>{p.title}</b><small>{p.city} · {dueInfo(p.due).short.toLowerCase()}</small></span><span className="cbMeta">{distText(p.d) ?? ""}</span></div>
            ))}
            <span className="cbMeta">{f.zone_mode === "raza" ? "Cifra se schimbă cu raza aleasă." : `Toate anunțurile din județul ${f.county}.`}</span>
          </div>
          <div className="cbSideCard">
            <h2>Așa te văd colegii când ceri detalii</h2>
            <div className="cbPreviewWho"><Av p={s.me} size={40} /><span><b>{s.me.name}</b><small>{[s.me.specs.join(", "), s.me.anevar ? `leg. ANEVAR ${s.me.anevar}` : null, s.me.county].filter(Boolean).join(" · ")}</small></span></div>
            <span className="cbMeta cbTopLine">Experiența și o frază despre tine se cer la prima cerere de detalii, nu acum.</span>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ---------- after activation: recommend colleagues ---------- */

const REF_KEY = "uvalo-colaborari-recomanda";

/** Shown once (per browser) at the first opening after activation: the more colleagues in the area, the better it works. */
function RecommendSplash({ activated }: { activated: number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try { if (!localStorage.getItem(REF_KEY)) { setOpen(true); localStorage.setItem(REF_KEY, new Date().toISOString()); } } catch {}
  }, []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) setOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  if (!open) return null;
  return (
    <div className="cbModal cbSplash" role="dialog" aria-modal="true" aria-labelledby="cbRefT" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="cbModalBox">
        <div className="cbSplashArt">
          <CollabArt />
          <span className="cbSplashTag">{activated} COLEGI ÎL FOLOSESC</span>
          <button type="button" className="cbSplashX" aria-label="Închide" onClick={() => setOpen(false)}>×</button>
        </div>
        <div className="cbSplashBody">
          <h2 id="cbRefT">Colaborările merg mai bine cu mai mulți colegi în zonă</h2>
          <p>Cu cât sunt mai mulți evaluatori în UVALO, cu atât găsești mai repede pe cineva pentru o inspecție și primești mai multe lucrări din zona ta. Invită colegii cu care lucrezi: primesc pe email linkul și își solicită cont cu legitimația ANEVAR.</p>
          <div className="cbSplashFeats">
            <span><b>Mai multe anunțuri</b><small>Fiecare coleg nou poate publica lucrări în zona ta.</small></span>
            <span><b>Răspuns mai rapid</b><small>Mai mulți colegi disponibili pentru inspecțiile tale.</small></span>
            <span><b>Durează un minut</b><small>Scrii emailul colegului, noi îi trimitem invitația.</small></span>
          </div>
          <div className="cbSplashActs">
            <button type="button" className="btn btnGhost" onClick={() => setOpen(false)}>Mai târziu</button>
            <Referral variant="button" label="Recomandă unui coleg" />
          </div>
        </div>
      </div>
    </div>
  );
}
