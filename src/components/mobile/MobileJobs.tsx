"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Candidate, FirmPost, Inbox, JobCard, JobsState, MyApp, PostView } from "@/lib/jobs";
import {
  AVAIL, AVAIL_OPTS, CAND_STEPS, candStatus, CV_MAX, CV_MODES, firmLabel, HIRE_KINDS, INTERVIEW_PLACES, interviewText, JOB_ROLES, placeText, POST_STATUS, REJECT, rejectText,
  RELATIONS, SCHEDULES, STAGE_ONE, STAGES, stageTab, startText, todayRoJ, type HireKind, type RejectKind,
} from "@/lib/jobs-shared";
import { COUNTIES, YEARS } from "@/lib/collab-shared";
import { nr } from "@/lib/plural";

/*
 * Phone app → Colaborări → „Posturi” (Angajare; the same data as on the web, /api/angajare): the open posts with the match,
 * a post on its own screen, applying, my applications with the conversation and the interview; for the firm's administrators
 * the applications of an ad on stages (the polite answer for several at once), a candidate with the team's notes and stars,
 * the interview, the invitation into the office, „Postul e ocupat”. Publishing and editing an ad stay on the web (5 steps).
 * The screens are entries of the app's history (the phone's Back), through `view` / `nav` from MobileCollab.
 */

export type JTab = "alerts" | "all" | "saved" | "mine" | "firm";
export type JSub = { s: "jpost"; id: string } | { s: "japply"; id: string } | { s: "japp"; id: string } | { s: "jinbox"; id: string } | { s: "jcand"; id: string }
  | { s: "jalerts" } | { s: "jnotifs" };
export type JView = { jt?: JTab; sub?: JSub };
export type JCtx = { s: JobsState; load: () => Promise<void>; say: (m: string) => void; view: JView; nav: (v: JView, replace?: boolean) => void; back: () => void; app: string };
/** The Angajare screens are the ones whose name starts with "j" (jpost, japp…), next to the Colaborări ones (post, conv…). */
export const isJSub = (x: { s: string } | undefined): x is JSub => !!x && x.s.charAt(0) === "j";

/* ---------- the data ---------- */

type Res = Record<string, unknown> & { error?: string };
const NO_NET = "Fără semnal. Încearcă din nou când ai rețea.";
async function jcall(body: Record<string, unknown> | FormData): Promise<Res> {
  if (!navigator.onLine) return { error: NO_NET };
  const form = body instanceof FormData;
  const r = await fetch("/api/angajare", { method: "POST", headers: form ? undefined : { "Content-Type": "application/json" }, body: form ? body : JSON.stringify(body) }).catch(() => null);
  if (!r) return { error: NO_NET };
  const d = ((await r.json().catch(() => ({}))) ?? {}) as Res;
  return r.ok ? d : { error: d.error || "Nu a mers. Încearcă din nou." };
}
async function jget<T>(q: string): Promise<T | { error: string }> {
  const r = await fetch(`/api/angajare${q}`, { cache: "no-store" }).catch(() => null);
  if (!r) return { error: "Fără semnal: se încarcă când revine rețeaua." };
  const d = ((await r.json().catch(() => ({}))) ?? {}) as T & { error?: string };
  return r.ok ? d : { error: d.error || "Nu am putut încărca." };
}

const CACHE = "jobs-state";
const readCache = () => { if (typeof window === "undefined") return null; try { return JSON.parse(localStorage.getItem(CACHE) || "null") as JobsState | null; } catch { return null; } };

/** The page's state (/api/angajare), kept on the phone: it shows at once, then refreshes (every 30 s while visible). */
export function useJobs(on: boolean) {
  const [js, setJs] = useState<JobsState | null>(readCache);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/angajare", { cache: "no-store" }).catch(() => null);
    if (!r) { setErr(navigator.onLine ? "Nu am putut încărca posturile." : "Fără semnal: posturile se încarcă când revine rețeaua."); return; }
    const j = (await r.json().catch(() => ({}))) as JobsState & { error?: string };
    if (!r.ok) { setErr(j.error || "Nu am putut încărca posturile."); return; }
    setErr(""); setJs(j);
    try { localStorage.setItem(CACHE, JSON.stringify(j)); } catch {}
  }, []);
  useEffect(() => {
    if (!on) return;
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30000);
    return () => clearInterval(t);
  }, [on, load]);
  return { js: on ? js : null, err, load };
}

/** The number on the „Posturi” tab: new messages in my applications, new applications and messages at the firm's ads. */
export const jobsCount = (s: JobsState | null) =>
  !s ? 0 : s.apps.reduce((n, a) => n + a.unread, 0) + (s.firm?.posts.reduce((n, p) => n + p.fresh + p.unread, 0) ?? 0);

/** Where an Angajare notification opens (its `go` = {view: "jobs", sub, id}). */
export function jobsGo(g: Record<string, unknown>): JView {
  const id = typeof g.id === "string" ? g.id : "";
  if (!id) return {};
  if (g.sub === "post") return { sub: { s: "jpost", id } };
  if (g.sub === "app") return { jt: "mine", sub: { s: "japp", id } };
  if (g.sub === "cand") return { jt: "firm", sub: { s: "jcand", id } };
  if (g.sub === "inbox") return { jt: "firm", sub: { s: "jinbox", id } };
  return {};
}

/* ---------- small helpers ---------- */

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
const dayDiff = (day: string) => Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${todayRoJ()}T12:00:00Z`)) / 864e5);
/** "azi" · "ieri" · "8 dec." */
const dayText = (iso: string) => { const d = roDay(iso); const x = dayDiff(d); return x === 0 ? "azi" : x === -1 ? "ieri" : dm(d); };
const dayLabel = (day: string) => { const x = dayDiff(day); return x === 0 ? "Azi" : x === -1 ? "Ieri" : dm(day); };
/** A calendar day (YYYY-MM-DD, Romania): "azi" · "mâine" · "luni 8 dec." */
function dayWord(day: string) {
  const x = dayDiff(day.slice(0, 10));
  if (x === 0) return "azi";
  if (x === 1) return "mâine";
  if (x === -1) return "ieri";
  return new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: x > 0 && x < 7 ? "long" : undefined, day: "numeric", month: "short", timeZone: "UTC" });
}
/** interview_at is the local "YYYY-MM-DDTHH:MM": "mâine, 11:00". */
const interviewWhen = (at: string) => `${dayWord(at)}, ${at.slice(11, 16)}`;
/** "azi, 09:34" · "8 dec., 14:20" */
const when = (iso: string) => `${dayText(iso)}, ${hm(iso)}`;
const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const initials = (name: string) => (name.trim() ? name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("") : "?").toUpperCase();
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const rel = (r: string) => RELATIONS[r as keyof typeof RELATIONS] ?? r;
const tel = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;
const yn = (v: string | undefined) => (v === "da" ? "Da" : v === "nu" ? "Nu" : v ?? "");
const short = (t: string, n = 90) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const toneOf = (t: string) => (t === "ok" ? " ok" : t === "gold" ? " gold" : "");
const hireLow = (k: string | null) => HIRE_KINDS[k as HireKind]?.toLowerCase() ?? "membru";
const OPEN = ["nou", "discutie", "interviu", "oferta"];
const applied = (p: JobCard) => !!p.app && p.app.stage !== "retras";
const web = (c: JCtx, path: string) => `${c.app}${path}`;

const REASON: Record<string, string> = {
  own: "Este un post al firmei tale.", applied: "Ai aplicat deja la acest post.", closed: "Anunțul nu mai primește cereri.", late: "Termenul de aplicare a trecut.",
  legit: "Postul cere legitimație ANEVAR de membru titular. Dacă ai legitimație, adaug-o în Contul meu.",
};
const HIRE_TEXT: Record<string, string> = {
  membru: "Lucrezi prin contul firmei și ocupi un loc în birou.",
  angajat: "Îți păstrezi contul și lucrările proprii. Primești inspecțiile firmei direct.",
  colaborator: "Îți păstrezi contul. Primești o solicitare pentru fiecare inspecție și o accepți.",
};
const HIRE_DESC: Record<HireKind, string> = {
  membru: "Lucrează doar prin firmă.",
  angajat: "Își păstrează contul și lucrările proprii. Primește inspecțiile firmei direct.",
  colaborator: "Primește o solicitare pentru fiecare inspecție și o acceptă.",
};
const HIRE_GROUP: Record<HireKind, string> = { membru: "Evaluatori", angajat: "Angajați asociați", colaborator: "Colaboratori asociați" };

const Ico = {
  back: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>,
  mark: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M6 3.5h12v17l-6-4-6 4z" /></svg>,
  check: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>,
  phone: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>,
  send: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
};
const Star = ({ on }: { on: boolean }) => (
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill={on ? "#E0AD4F" : "none"} stroke={on ? "#E0AD4F" : "#b5ae9f"} strokeWidth="2"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></svg>
);
const Back = ({ onClick }: { onClick: () => void }) => <button type="button" className="mbBack" aria-label="Înapoi" onClick={onClick}>{Ico.back}</button>;

/** The firm's logo (Firma mea), or its initials; a confidential ad shows a neutral mark. */
function FirmLogo({ firm, size: px = 36 }: { firm: { id: string | null; name: string; logo: boolean }; size?: number }) {
  const [bad, setBad] = useState(false);
  const style = { width: px, height: px, borderRadius: 10, fontSize: px < 34 ? 11 : 13 };
  // eslint-disable-next-line @next/next/no-img-element
  if (firm.id && firm.logo && !bad) return <img className="jbLogo img" src={`/api/org/logo/${firm.id}`} alt="" style={style} onError={() => setBad(true)} />;
  return <span className={`jbLogo${firm.id ? "" : " anon"}`} style={style} aria-hidden="true">{firm.id ? initials(firm.name.replace(/\b(S\.?R\.?L\.?|S\.?A\.?|PFA)\b/gi, "")) : "?"}</span>;
}
function Av({ p, size: s = 36 }: { p: { id: string; init: string; avatar: boolean }; size?: number }) {
  const [bad, setBad] = useState(false);
  const st = { width: s, height: s, fontSize: Math.round(s * 0.36) };
  // eslint-disable-next-line @next/next/no-img-element
  return p.avatar && !bad ? <img className="mcAv" src={`/api/avatar/${p.id}`} alt="" width={s} height={s} style={st} onError={() => setBad(true)} />
    : <span className="mcAv" style={st} aria-hidden="true">{p.init}</span>;
}

/** Trimisă › Văzută › În discuție › Interviu › Răspuns, as five bars (the current one gold). */
function Steps({ now }: { now: number }) {
  return <div className="mjSteps" aria-label="Pașii cererii">{CAND_STEPS.map((l, i) => <span key={l} className={i < now ? "done" : i === now ? "now" : ""}>{l}</span>)}</div>;
}
function Toggle({ on, onChange, label, sub }: { on: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="mcToggle" onClick={() => onChange(!on)}>
      <span><b>{label}</b>{sub && <small>{sub}</small>}</span><i aria-hidden="true" />
    </button>
  );
}
function Opts<T extends string>({ options, value, onChange, label }: { options: [T, string][]; value: T | ""; onChange: (v: T) => void; label: string }) {
  return (
    <span className="mbOpts" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </span>
  );
}
/** A sheet from the bottom of the screen (the backdrop and Escape close it). */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="mbSheetBg" onClick={onClose}>
      <div className="mbSheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <span className="mbSheetGrip" aria-hidden="true" />
        <b className="mbSheetT">{title}</b>
        {children}
      </div>
    </div>
  );
}
const Loading = ({ bar, error, text }: { bar: ReactNode; error: string; text: string }) => <>{bar}<div className="mbBody"><p className="mbEmpty">{error || text}</p></div></>;

/* ---------- the conversation of an application ---------- */

type JMsg = { id: number; side: string; body: string; kind: string | null; meta: Record<string, unknown> | null; at: string; name: string | null; user_id: string | null };
type SlotMeta = { date: string; time: string; dur?: number; place_kind?: string; place?: string | null; state?: string; by?: string };

/** The messages between the firm and the candidate: the interview cards (Acceptă / Altă oră), the answer, the invitation, the system lines. */
function Thread({ msgs, me, busy, onAccept, onCounter }: { msgs: JMsg[]; me: "firm" | "cand"; busy: boolean; onAccept: (id: number) => void; onCounter: (m: SlotMeta) => void }) {
  let day = "";
  return (
    <div className="mcMsgs">
      {msgs.map((m) => {
        const d = roDay(m.at);
        const sep = d !== day ? <div className="mcDay"><i />{dayLabel(d)}<i /></div> : null;
        day = d;
        if (m.side === "sys") return <Fragment key={m.id}>{sep}<div className="mcSys">{m.body} <small>{hm(m.at)}</small></div></Fragment>;
        const mine = m.side === me;
        const side = mine ? "isMe" : "them";
        let body: ReactNode;
        if (m.kind === "slot" && m.meta) {
          const x = m.meta as unknown as SlotMeta;
          const open = x.state === "open", mineSlot = (x.by === "cand") === (me === "cand");
          body = (
            <div className={`mcB slotC ${side}`}>
              <small className="mcBHead">INTERVIU PROPUS</small>
              <b className={x.state === "replaced" ? "old" : ""}>{cap(interviewText(x))}</b>
              {m.body && m.body !== "Interviu propus" && <span>{m.body}</span>}
              {open && !mineSlot && (
                <span className="mbGrid2">
                  <button type="button" className="mbBtn" onClick={() => onCounter(x)}>Altă oră</button>
                  <button type="button" className="mbBtn gold" disabled={busy} onClick={() => onAccept(m.id)}>Acceptă</button>
                </span>
              )}
              {open && mineSlot && <small>Așteaptă răspunsul {me === "firm" ? "candidatului" : "firmei"}</small>}
              {x.state === "accepted" && <small className="okT">{Ico.check}Acceptat</small>}
              {x.state === "replaced" && <small>Înlocuit de altă propunere</small>}
            </div>
          );
        } else {
          body = (
            <div className={`mcB ${side}`}>
              {m.kind === "hire" && <small className="mcBHead">INVITAȚIE ÎN BIROU</small>}
              {m.kind === "reject" && <small className="mcBHead">RĂSPUNS LA CERERE</small>}
              {m.body}
            </div>
          );
        }
        // the firm's side sees who wrote each message; the candidate sees the name of the person from the firm
        const who = m.name && ((me === "firm" && mine) || (me === "cand" && !mine)) ? `${m.name} · ` : "";
        return <Fragment key={m.id}>{sep}{body}<div className={`mcTm ${side}`}>{who}{hm(m.at)}</div></Fragment>;
      })}
    </div>
  );
}

function Composer({ busy, onSend }: { busy: boolean; onSend: (t: string) => Promise<boolean> }) {
  const [t, setT] = useState("");
  return (
    <footer className="mbFoot mcComposer">
      <form className="mcSend" onSubmit={async (e) => { e.preventDefault(); const x = t.trim(); if (!x || busy) return; if (await onSend(x)) setT(""); }}>
        <textarea className="mbIn" rows={1} value={t} maxLength={3000} onChange={(e) => setT(e.target.value)} placeholder="Scrie un mesaj" aria-label="Mesaj" />
        <button type="submit" className="mcSendBtn" aria-label="Trimite" disabled={busy || !t.trim()}>{Ico.send}</button>
      </form>
    </footer>
  );
}
const toBottom = () => requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight));

/* ---------- the main screen of the tab: the posts, my applications, the firm's ads ---------- */

export function JobsHome({ c }: { c: JCtx }) {
  const { s } = c;
  const firmTab = !["noAdmin", "noOrg", "module"].includes(s.access.kind);
  const jt: JTab = c.view.jt === "firm" && !firmTab ? "all" : c.view.jt ?? (s.alerts ? "alerts" : "all");
  const set = (t: JTab) => { c.nav({ jt: t }, true); window.scrollTo(0, 0); };
  const inAl = s.posts.filter((p) => p.inAlerts || !!p.app || p.own);
  const saved = s.posts.filter((p) => p.saved);
  const openApps = s.apps.filter((a) => OPEN.includes(a.stage) || (a.stage === "angajat" && a.hire_state === "pending"));
  const unread = s.apps.reduce((n, a) => n + a.unread, 0);
  const fresh = s.firm?.posts.reduce((n, p) => n + p.fresh + p.unread, 0) ?? 0;
  const list = jt === "alerts" && s.alerts ? inAl : jt === "saved" ? saved : s.posts;
  const open = (p: JobCard) => c.nav({ jt, sub: applied(p) ? { s: "japp", id: p.app!.id } : { s: "jpost", id: p.id } });
  const alerts = () => c.nav({ jt, sub: { s: "jalerts" } });
  return (
    <>
      {s.mode !== "on" && <small className="mcTest">Angajarea e în test: anunțurile de acum se pot șterge la lansare.</small>}
      <div className="mbOpts mcChips" role="group" aria-label="Ce vezi">
        {s.alerts ? <button type="button" aria-pressed={jt === "alerts"} onClick={() => set("alerts")}>Alertele mele · {inAl.length}</button>
          : <button type="button" onClick={alerts}>+ Alertele mele</button>}
        <button type="button" aria-pressed={jt === "all" || (jt === "alerts" && !s.alerts)} onClick={() => set("all")}>Toată țara · {s.posts.length}</button>
        <button type="button" aria-pressed={jt === "mine"} onClick={() => set("mine")}>Cererile mele · {openApps.length}{unread > 0 && <i className="mcBadge">{unread}</i>}</button>
        {(saved.length > 0 || jt === "saved") && <button type="button" aria-pressed={jt === "saved"} onClick={() => set("saved")}>Salvate · {saved.length}</button>}
        {firmTab && <button type="button" aria-pressed={jt === "firm"} onClick={() => set("firm")}>Anunțurile firmei{fresh > 0 && <i className="mcBadge gold">{fresh}</i>}</button>}
      </div>
      {(jt === "alerts" || jt === "all" || jt === "saved") && <>
        {!s.alerts && jt !== "saved" && (
          <section className="mbCard mcInfo"><b>Alertele mele</b>
            <small>Primești posturile noi din județele și rolurile alese de tine: în aplicație, pe telefon sau pe email, o dată pe zi.</small>
            <button type="button" className="mbBtn gold" onClick={alerts}>Setează alertele</button></section>
        )}
        {s.alerts && jt === "alerts" && (
          <div className="mcListHead">
            <small className="mcMuted">{[s.alerts.counties.length ? s.alerts.counties.slice(0, 3).join(", ") + (s.alerts.counties.length > 3 ? ` +${s.alerts.counties.length - 3}` : "") : "Toată țara",
              s.alerts.roles.length ? s.alerts.roles.map((r) => JOB_ROLES[r as keyof typeof JOB_ROLES] ?? r).join(", ") : "orice rol"].join(" · ")}</small>
            <button type="button" className="mbLink" onClick={alerts}>Schimbă</button>
          </div>
        )}
        {list.length === 0 && (
          jt === "alerts" && s.alerts ? <div className="mbSoon"><b>Niciun post în alertele tale acum</b><small>Te anunțăm când apare unul. Între timp, vezi posturile din toată țara.</small>
            <button type="button" className="mbBtn sm" onClick={() => set("all")}>Toată țara</button></div>
            : jt === "saved" ? <p className="mbEmpty">Niciun post salvat. Salvezi un post din semnul de sus, când îl deschizi.</p>
            : <div className="mbSoon"><b>Încă nu sunt posturi deschise</b><small>Firmele de evaluare publică aici anunțurile de angajare și de colaborare pe termen lung. Setează-ți alertele și te anunțăm când apare unul.</small></div>
        )}
        {list.map((p) => <JobCardM key={p.id} p={p} out={!!s.alerts && !p.inAlerts} onOpen={() => open(p)} />)}
      </>}
      {jt === "mine" && <MyApps c={c} />}
      {jt === "firm" && <FirmList c={c} />}
    </>
  );
}

function JobCardM({ p, out, onOpen }: { p: JobCard; out: boolean; onOpen: () => void }) {
  const ap = applied(p);
  const st = ap ? candStatus({ stage: p.app!.stage, seen_at: p.app!.seen_at }) : null;
  const [tag, tone] = p.own ? ["Postul firmei tale", ""] : ap ? [`Ai aplicat · ${st!.label.toLowerCase()}`, " ok"] : out ? ["În afara alertelor", ""] : [null, ""];
  return (
    <article className={`mbCard mcCard${ap ? " ok" : ""}`}>
      <button type="button" className="mcHit" onClick={onOpen}>
        <span className="mjFirm">
          <FirmLogo firm={p.firm} size={34} />
          <span><b>{p.firm.name}</b><small>{p.firm.confidential && !p.firm.id ? "confidențial · numele apare în conversație" : p.firm.corp ? "membru corporativ ANEVAR" : p.city || p.county || ""}</small></span>
          {tag && <span className={`mcTag${tone}`}>{tag}</span>}
        </span>
        <b className="mcTitle">{p.title}</b>
        <span className="mcFacts"><span>{rel(p.relation)}</span>{placeText(p) && <span>{placeText(p)}</span>}</span>
        <span className="mjPay">{p.pay}</span>
      </button>
      <div className="mcFoot">
        <small className="mcMuted">{ap ? `Cererea ta · ultima schimbare ${ago(p.app!.at)}` : [p.published_at ? cap(ago(p.published_at)) : null, p.deadline ? `aplici până pe ${dm(p.deadline)}` : null].filter(Boolean).join(" · ")}</small>
        {ap ? <button type="button" className="mbBtn sm" onClick={onOpen}>Vezi cererea</button>
          : p.total > 0 ? <span className={`mjMatch${p.met === p.total ? " ok" : ""}`}>{p.met} din {p.total} cerințe</span> : null}
      </div>
    </article>
  );
}

function MyApps({ c }: { c: JCtx }) {
  const { s } = c;
  const closedSt = ["retras", "respins", "inchis"];
  const open = s.apps.filter((a) => !closedSt.includes(a.stage)), closed = s.apps.filter((a) => closedSt.includes(a.stage));
  const row = (a: JobsState["apps"][number]) => {
    const st = candStatus(a);
    const label = st.label === "Interviu" && a.interview_at ? `Interviu ${interviewWhen(a.interview_at)}` : st.label;
    return (
      <button key={a.id} type="button" className={`mbCard mjApp${a.unread ? " unread" : ""}`} onClick={() => c.nav({ jt: "mine", sub: { s: "japp", id: a.id } })}>
        <span className="mjFirm">
          <FirmLogo firm={a.firm} size={34} />
          <span><b>{a.title}</b><small>{a.firm.name}{a.place ? ` · ${a.place}` : ""}</small></span>
          <span className={`mcSt${toneOf(st.tone)}`}>{label}</span>
        </span>
        {st.step >= 0 && <Steps now={st.step} />}
        <small className="mcMuted">Trimisă pe {dm(a.created_at)} · ultima schimbare {ago(a.updated_at)}{a.post_status !== "activ" && a.post_status !== "pauza" ? " · anunțul s-a închis" : ""}</small>
        {a.unread > 0 && <small className="mjNew">{nr(a.unread, "mesaj nou", "mesaje noi")}</small>}
      </button>
    );
  };
  return (
    <>
      {!s.apps.length && (
        <div className="mbSoon"><b>Încă nu ai aplicat la niciun post</b>
          <small>Când aplici, cererea apare aici: vezi când a văzut-o firma, mesajele, interviul și răspunsul. O poți retrage oricând.</small>
          <button type="button" className="mbBtn sm" onClick={() => c.nav({ jt: "all" }, true)}>Vezi posturile</button></div>
      )}
      {open.map(row)}
      {closed.length > 0 && <small className="mbCap">ÎNCHISE ȘI RETRASE</small>}
      {closed.map(row)}
      <CvCard c={c} />
    </>
  );
}

/** The CV kept in the account: every application gets its own copy of it. */
function CvCard({ c }: { c: JCtx }) {
  const cv = c.s.me.cv;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (f: File) => {
    if (f.size > CV_MAX) return c.say("CV-ul are mai mult de 5 MB. Trimite un PDF mai mic.");
    setBusy(true);
    const fd = new FormData();
    fd.set("action", "cv"); fd.set("file", f);
    const r = await jcall(fd);
    setBusy(false);
    if (r.error) return c.say(r.error);
    await c.load();
    c.say("CV-ul a fost salvat în cont.");
  };
  const del = async () => {
    if (!confirm("Ștergi CV-ul din cont? Cererile trimise deja își păstrează copia lor.")) return;
    const r = await jcall({ action: "cv_delete" });
    if (r.error) return c.say(r.error);
    await c.load();
    c.say("CV-ul a fost șters din cont.");
  };
  return (
    <section className="mbCard">
      <b>CV-ul din cont</b>
      {cv ? <a className="mjFile" href="/api/angajare/cv?me=1" target="_blank" rel="noopener"><span className="mcFileIco">PDF</span><span><b>{cv.name}</b><small>{size(cv.size)} · îl alegi la aplicare</small></span></a>
        : <small className="mcMuted">Îl păstrezi aici și îl trimiți cu o atingere la fiecare cerere. Firmele îl văd doar la cererile trimise lor.</small>}
      <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
      <span className="mcBtns">
        <button type="button" className="mbBtn sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Se încarcă…" : cv ? "Schimbă CV-ul" : "Adaugă CV-ul (PDF)"}</button>
        {cv && <button type="button" className="mbLink danger" onClick={del}>Șterge</button>}
      </span>
    </section>
  );
}

function FirmList({ c }: { c: JCtx }) {
  const { s } = c;
  const acc = s.access;
  if (!acc.ok) return (
    <div className="mbSoon">
      {acc.kind === "plan" ? <><b>Anunțurile de angajare sunt în abonamentul pentru birouri</b><small>Scrie-ne la office@uvalo.ro ca să-l activezi pentru {acc.org?.name ?? "firma ta"}.</small></>
        : <><b>Anunțurile de angajare le publică birourile de evaluare</b>
          <small>{acc.officeAllowed ? "Activează funcția de birou din Contul meu, pe web: denumirea, logo-ul și descrierea firmei apar pe anunțuri." : "Funcția de birou e în testare. O poți cere din Contul meu și te anunțăm când e disponibilă pentru contul tău."}</small>
          <a className="mbBtn sm" href={web(c, "/cont")} target="_blank" rel="noopener">Contul meu pe web ↗</a></>}
    </div>
  );
  const posts = s.firm?.posts ?? [];
  return (
    <>
      <section className="mbCard mcInfo">
        <b>{s.firm?.org?.name ?? acc.org?.name ?? "Firma ta"}</b>
        <small>Pe telefon vezi cererile, scrii candidaților, îi inviți la interviu și le răspunzi. Postul nou și editarea anunțului se fac pe web, în 5 pași.{acc.limit ? ` Anunțuri active: ${acc.active} din ${acc.limit}.` : ""}</small>
        <a className="mbBtn gold" href={web(c, "/colaborari?view=jobs&edit=new")} target="_blank" rel="noopener">+ Post nou, pe web ↗</a>
      </section>
      {!posts.length && <p className="mbEmpty">Niciun anunț de angajare încă.</p>}
      {posts.map((p) => <FirmPostM key={p.id} p={p} c={c} />)}
    </>
  );
}

function FirmPostM({ p, c }: { p: FirmPost; c: JCtx }) {
  const draft = p.status === "ciorna";
  const open = p.status === "activ" || p.status === "pauza";
  const n = (k: string) => p.counts[k] ?? 0;
  const counts: [string, number][] = [["Noi", n("nou")], ["Discuție", n("discutie")], ["Interviu", n("interviu")], ["Ofertă", n("oferta")], ["Angajați", n("angajat")]];
  const go = () => (draft ? window.open(web(c, `/colaborari?view=jobs&edit=${p.id}`), "_blank", "noopener") : c.nav({ jt: "firm", sub: { s: "jinbox", id: p.id } }));
  return (
    <button type="button" className={`mbCard mjApp${p.fresh || p.unread ? " unread" : ""}`} onClick={go}>
      <span className="mcTop"><b className="mjT">{p.title || "Anunț fără titlu"}</b><span className={`mcSt${p.status === "activ" ? " ok" : ""}`}>{POST_STATUS[p.status] ?? p.status}</span></span>
      <small className="mcMuted">{[JOB_ROLES[p.role as keyof typeof JOB_ROLES], rel(p.relation), p.city || p.county].filter(Boolean).join(" · ")}</small>
      {!draft && <span className="mjCounts">{counts.map(([l, v]) => <span key={l} className={v ? "on" : ""}><b>{v}</b>{l}</span>)}</span>}
      {p.expire_asked_at && open && <small className="mjWarn">Termenul a trecut: prelungești, e ocupat sau îl închizi?</small>}
      <small className="mcMuted">
        {draft ? `Ciornă · ultima modificare ${ago(p.updated_at)} · se continuă pe web ↗`
          : open ? [p.deadline ? `aplici până pe ${dm(p.deadline)}` : null, `văzut de ${nr(p.views, "evaluator", "evaluatori")}`, nr(p.total, "cerere", "cereri")].filter(Boolean).join(" · ")
          : `${POST_STATUS[p.status] ?? p.status} pe ${dm(p.closed_at ?? p.updated_at)} · ${nr(p.total, "cerere", "cereri")}`}
      </small>
      {(p.fresh > 0 || p.unread > 0) && <small className="mjNew">{[p.fresh ? `${p.fresh} ${p.fresh === 1 ? "cerere nouă" : "cereri noi"}` : null, p.unread ? nr(p.unread, "mesaj nou", "mesaje noi") : null].filter(Boolean).join(" · ")}</small>}
    </button>
  );
}

/* ---------- the inner screens ---------- */

export function JobsScreen({ c, sub }: { c: JCtx; sub: JSub }) {
  if (sub.s === "jpost") return <JobScreen key={sub.id} c={c} id={sub.id} />;
  if (sub.s === "japply") return <ApplyScreen key={sub.id} c={c} id={sub.id} />;
  if (sub.s === "japp") return <AppScreen key={sub.id} c={c} id={sub.id} />;
  if (sub.s === "jinbox") return <InboxScreen key={sub.id} c={c} id={sub.id} />;
  if (sub.s === "jcand") return <CandScreen key={sub.id} c={c} id={sub.id} />;
  if (sub.s === "jalerts") return <AlertsScreen c={c} />;
  return <NotifsScreen c={c} />;
}

/* ---------- a post ---------- */

function JobScreen({ c, id }: { c: JCtx; id: string }) {
  const [d, setD] = useState<PostView | null>(null);
  const [error, setError] = useState("");
  const [report, setReport] = useState(false);
  useEffect(() => { void jget<PostView>(`?post=${encodeURIComponent(id)}`).then((r) => { if ("error" in r) setError(r.error); else setD(r); }); }, [id]);
  const toggleSave = async () => {
    if (!d) return;
    const on = !d.saved;
    const r = await jcall({ action: "save", id, on });
    if (r.error) return c.say(r.error);
    setD({ ...d, saved: on });
    void c.load();
    c.say(on ? "Postul a fost salvat: îl găsești la „Salvate”." : "Postul a fost scos din salvate.");
  };
  const bar = (
    <div className="mcTopBar">
      <button type="button" className="mcBackL" onClick={c.back}>{Ico.back}Posturi</button>
      {d && !d.own && <button type="button" className={`mcSave${d.saved ? " on" : ""}`} aria-pressed={d.saved} aria-label={d.saved ? "Scoate din salvate" : "Salvează postul"} onClick={toggleSave}>{Ico.mark}</button>}
    </div>
  );
  if (!d) return <Loading bar={bar} error={error} text="Se încarcă postul…" />;
  const p = d.post;
  const facts: [string, string][] = [
    ["Relația", rel(p.relation)],
    ["Remunerația", p.pay],
    ["Program", p.schedule.length ? p.schedule.map((x) => SCHEDULES[x as keyof typeof SCHEDULES] ?? x).join(", ") : "De discutat"],
    ["Teren", p.field_counties.length ? p.field_counties.join(", ") : p.county ?? "—"],
    ...(p.volume ? [["Volum", p.volume] as [string, string]] : []),
    ["Începere", startText(p)],
    ...(p.deadline ? [["Termen", `aplici până pe ${dm(p.deadline)}`] as [string, string]] : []),
    ...(p.seats > 1 ? [["Persoane", String(p.seats)] as [string, string]] : []),
  ];
  const firmSub = [d.firm.corp ? "membru corporativ ANEVAR" : null, d.firm.city, d.firm.members ? nr(d.firm.members, "evaluator în UVALO", "evaluatori în UVALO") : null,
    p.confidential && !d.firm.id ? "confidențial · numele apare în conversație" : null].filter(Boolean).join(" · ");
  return (
    <>
      {bar}
      <div className="mbBody mcPost">
        <span className="mjFirm big"><FirmLogo firm={d.firm} size={46} /><span><b>{d.firm.name}</b>{firmSub && <small>{firmSub}</small>}</span></span>
        <h1 className="mcH1">{p.title}</h1>
        <dl className="mcRows mjRows">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <section className="mbCard">
          <span className="mcTop"><b>Cerințele și profilul tău</b>{d.match.total > 0 && <span className={`mjMatch${d.match.met === d.match.total ? " ok" : ""}`}>{d.match.met} din {d.match.total}</span>}</span>
          {d.match.rows.length === 0 ? <small className="mcMuted">Anunțul nu are cerințe care se pot verifica. Detaliile sunt în descriere.</small> : (
            <ul className="jbReqs mjReqs">
              {d.match.rows.map((r) => (
                <li key={r.label} className={r.ok === null ? "ask" : r.ok ? "ok" : r.plus ? "plus" : "no"}>
                  <i aria-hidden="true">{r.ok === null ? "?" : r.ok ? "✓" : r.plus ? "+" : "×"}</i>
                  <span>{r.label}</span>
                  <small>{r.note ?? (r.plus ? (r.ok ? "o ai · un plus" : "nu contează la potrivire") : r.src === "Tablou" ? "din Tablou" : r.src === "Profil" ? "în profil" : "răspunsul tău")}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
        {p.description && <section className="mbCard"><b>Despre post</b><p className="mcDesc">{p.description}</p></section>}
        {(p.work_types.length > 0 || p.benefits.length > 0 || p.other_req) && (
          <section className="mbCard">
            {p.work_types.length > 0 && <div className="mjTagRow"><small className="mbCap">LUCRĂRI</small><span className="mjTags">{p.work_types.map((w) => <span key={w}>{w}</span>)}</span></div>}
            {p.benefits.length > 0 && <div className="mjTagRow"><small className="mbCap">BENEFICII</small><span className="mjTags">{p.benefits.map((w) => <span key={w}>{w}</span>)}</span></div>}
            {p.other_req && <div className="mjTagRow"><small className="mbCap">ALTE CERINȚE</small><span className="mcDesc">{p.other_req}</span></div>}
          </section>
        )}
        {p.about && <section className="mbCard"><b>Despre firmă</b><p className="mcDesc">{p.about}</p></section>}
        <span className="mcListHead">
          <small className="mcMuted">{p.published_at ? `Publicat ${dayText(p.published_at)}` : "Ciornă"}{d.author ? ` de ${d.author.name}, ${d.author.role}` : ""}</small>
          {!d.own && <button type="button" className="mbLink" onClick={() => setReport(true)}>Raportează</button>}
        </span>
      </div>
      <footer className="mbFoot">
        {d.canApply ? <button type="button" className="mbBtn gold big" onClick={() => c.nav({ ...c.view, sub: { s: "japply", id } })}>Aplică la post</button>
          : d.why === "applied" && d.app ? <>
            <small className="mbCenterSmall">Ai aplicat pe {dm(d.app.created_at)} · {candStatus(d.app).label.toLowerCase()}</small>
            <button type="button" className="mbBtn gold big" onClick={() => c.nav({ ...c.view, sub: { s: "japp", id: d.app!.id } }, true)}>Vezi cererea</button>
          </> : <>
            <small className="mbCenterSmall">{REASON[d.why ?? ""] ?? "Nu poți aplica la acest post."}</small>
            {d.why === "own" && d.firmSide && <button type="button" className="mbBtn gold big" onClick={() => c.nav({ jt: "firm", sub: { s: "jinbox", id } }, true)}>Vezi cererile primite</button>}
            {d.why === "legit" && <a className="mbBtn big" href={web(c, "/cont")} target="_blank" rel="noopener">Contul meu pe web ↗</a>}
          </>}
      </footer>
      {report && <ReportSheet id={id} c={c} onClose={() => setReport(false)} />}
    </>
  );
}

function ReportSheet({ id, c, onClose }: { id: string; c: JCtx; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    const r = await jcall({ action: "report", id, note });
    setBusy(false);
    if (r.error) return setError(r.error);
    onClose();
    c.say("Mulțumim! Echipa UVALO verifică anunțul.");
  };
  return (
    <Sheet title="Raportează anunțul" onClose={onClose}>
      <small className="mcMuted">Anunțul ajunge la echipa UVALO, care îl verifică. Firma nu află cine l-a raportat.</small>
      <textarea className="mbIn" rows={3} value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} placeholder="Ce nu e în regulă? (opțional) ex. anunț înșelător, date de contact în text" aria-label="Ce nu e în regulă" />
      {error && <small className="mbErr" role="alert">{error}</small>}
      <span className="mbGrid2"><button type="button" className="mbBtn" onClick={onClose}>Renunță</button><button type="button" className="mbBtn gold" disabled={busy} onClick={send}>Trimite</button></span>
    </Sheet>
  );
}

/* ---------- applying ---------- */

function ApplyScreen({ c, id }: { c: JCtx; id: string }) {
  const [d, setD] = useState<PostView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void jget<PostView>(`?post=${encodeURIComponent(id)}`).then((r) => { if ("error" in r) setError(r.error); else setD(r); }); }, [id]);
  const bar = <header className="mbBar"><Back onClick={c.back} /><span><b>Aplică la post</b><small>{d?.post.title ?? ""}</small></span></header>;
  if (!d) return <Loading bar={bar} error={error} text="Se încarcă…" />;
  if (!d.canApply) return <Loading bar={bar} error={REASON[d.why ?? ""] ?? "Nu poți aplica la acest post."} text="" />;
  return <ApplyForm c={c} d={d} bar={bar} />;
}

function ApplyForm({ c, d, bar }: { c: JCtx; d: PostView; bar: ReactNode }) {
  const p = d.post, pf = d.prefill;
  const [msg, setMsg] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [years, setYears] = useState(pf.years ?? "");
  const [driving, setDriving] = useState(!!pf.driving);
  const [about, setAbout] = useState(pf.about ?? "");
  const [shareCollab, setShareCollab] = useState(pf.collab.jobs > 0);
  const [shareInsp, setShareInsp] = useState(pf.insp > 0);
  const [cvMode, setCvMode] = useState<"profile" | "new" | "none">(p.cv === "nu" ? "none" : pf.cv ? "profile" : p.cv === "cerut" ? "new" : "none");
  const [file, setFile] = useState<File | null>(null);
  const [keep, setKeep] = useState(!pf.cv);
  const [avail, setAvail] = useState<keyof typeof AVAIL>("imediat");
  const [availNote, setAvailNote] = useState("");
  const [expect, setExpect] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  const askYears = p.years_min > 0 || !pf.years;
  const askCar = p.car.includes("proprie"), askDriving = p.car.includes("permis");
  const yesNo: ["da" | "nu", string][] = [["da", "Da"], ["nu", "Nu"]];
  const send = async () => {
    setError("");
    for (const q of p.questions) if (q.type === "yesno" && !answers[q.id]) return setError(`Răspunde la întrebarea „${q.text}”.`);
    if (askCar && !answers._car) return setError("Răspunde la întrebarea „Ai mașină proprie?”.");
    if (p.cv === "cerut" && (cvMode === "none" || (cvMode === "new" && !file))) return setError("Firma cere CV-ul: atașează un PDF.");
    if (cvMode === "new" && file && file.size > CV_MAX) return setError("CV-ul are mai mult de 5 MB. Trimite un PDF mai mic.");
    setBusy(true);
    const fd = new FormData();
    const set = (k: string, v: string) => fd.set(k, v);
    set("action", "apply"); set("post_id", p.id); set("message", msg); set("answers", JSON.stringify(answers)); set("about", about);
    if (years) set("years", years);
    if (askDriving) set("driving", driving ? "1" : "0");
    set("share_collab", shareCollab ? "1" : "0"); set("share_insp", shareInsp ? "1" : "0");
    set("cv", cvMode);
    if (cvMode === "new" && file) { fd.set("file", file); set("keep_cv", keep ? "1" : "0"); }
    set("available", avail); if (avail === "alta") set("available_note", availNote); set("expect", expect);
    const r = await jcall(fd);
    setBusy(false);
    if (r.error) return setError(r.error);
    await c.load();
    c.say("Cererea a fost trimisă. Te anunțăm când firma o vede și când îți scrie.");
    c.nav({ ...c.view, sub: { s: "japp", id: String(r.id) } }, true);
  };
  return (
    <>
      {bar}
      <div className="mbBody">
        <section className="mbCard">
          <small className="mbCap">CE PRIMEȘTE FIRMA</small>
          <b>{pf.name}</b>
          <small className="mcMuted">{pf.legit ? `Evaluator autorizat · leg. ${pf.legit} · verificată în Tablou` : "Fără legitimație ANEVAR în cont"}</small>
          <small className="mcMuted">{[pf.specs.join(", ") || null, years || pf.years, pf.experience ? nr(pf.experience, "firmă în experiență", "firme în experiență") : null,
            driving && askDriving ? "permis B" : null, pf.county].filter(Boolean).join(" · ")}</small>
          <Toggle on={shareCollab} onChange={setShareCollab} label="Istoricul din Colaborări"
            sub={pf.collab.jobs ? `${nr(pf.collab.jobs, "lucrare finalizată", "lucrări finalizate")}${pf.collab.good ? `, ${nr(pf.collab.good, "recomandare de la colegi", "recomandări de la colegi")}` : ""}` : "Încă nicio lucrare finalizată."} />
          <Toggle on={shareInsp} onChange={setShareInsp} label="Inspecțiile din aplicație"
            sub={pf.insp ? `${nr(pf.insp, "inspecție finalizată", "inspecții finalizate")} în ultimele 12 luni` : "Câte ai finalizat în ultimele 12 luni."} />
        </section>
        <label className="mbField">Mesaj pentru firmă<textarea className="mbIn" rows={4} value={msg} maxLength={1500} onChange={(e) => setMsg(e.target.value)} placeholder="Câteva rânduri: ce faci acum, de ce te interesează postul." /></label>
        {askCar && <div className="mbField"><span>Ai mașină proprie?</span><Opts label="Ai mașină proprie?" options={yesNo} value={(answers._car ?? "") as "da" | "nu" | ""} onChange={(v) => setAnswers({ ...answers, _car: v })} /></div>}
        {p.questions.map((q) => (
          <div key={q.id} className="mbField"><span>{q.text}</span>
            {q.type === "yesno" ? <Opts label={q.text} options={yesNo} value={(answers[q.id] ?? "") as "da" | "nu" | ""} onChange={(v) => setAnswers({ ...answers, [q.id]: v })} />
              : <input className="mbIn" value={answers[q.id] ?? ""} maxLength={240} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} aria-label={q.text} />}
          </div>
        ))}
        {askYears && <div className="mbField"><span>Experiența ta în evaluare</span><Opts label="Experiența ta în evaluare" options={YEARS.map((y) => [y, y] as [string, string])} value={years} onChange={setYears} /></div>}
        {askDriving && <div className="mbCard mcSwitches"><Toggle on={driving} onChange={setDriving} label="Am permis de conducere categoria B" /></div>}
        {!pf.about && <label className="mbField">O frază despre tine (opțional)<input className="mbIn" value={about} maxLength={300} onChange={(e) => setAbout(e.target.value)} placeholder="ex. Garantări rezidențiale și spații comerciale în Timiș" /></label>}
        {p.cv !== "nu" && (
          <div className="mbField"><span>CV ({CV_MODES[p.cv as keyof typeof CV_MODES]?.toLowerCase() ?? p.cv})</span>
            <span className="mjOptList">
              {pf.cv && <button type="button" className="mjOpt" aria-pressed={cvMode === "profile"} onClick={() => setCvMode("profile")}><b>CV-ul din cont</b><small>{pf.cv.name} · {size(pf.cv.size)}</small></button>}
              <button type="button" className="mjOpt" aria-pressed={cvMode === "new"} onClick={() => setCvMode("new")}><b>{pf.cv ? "Alt fișier" : "Atașez un PDF"}</b>{file && <small>{file.name} · {size(file.size)}</small>}</button>
              {p.cv === "optional" && <button type="button" className="mjOpt" aria-pressed={cvMode === "none"} onClick={() => setCvMode("none")}><b>Fără CV</b></button>}
            </span>
            {cvMode === "new" && <>
              <input ref={pick} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; if (f) setFile(f); }} />
              <button type="button" className="mbBtn" onClick={() => pick.current?.click()}>{file ? "Alege alt PDF" : "Alege PDF-ul"}</button>
              <div className="mbCard mcSwitches"><Toggle on={keep} onChange={setKeep} label="Păstrează-l în cont" sub="Îl folosești și la alte cereri." /></div>
            </>}
          </div>
        )}
        <div className="mbField"><span>Disponibil</span>
          <Opts label="Disponibil" options={AVAIL_OPTS} value={avail} onChange={setAvail} />
          {avail === "alta" && <input className="mbIn" value={availNote} maxLength={80} onChange={(e) => setAvailNote(e.target.value)} placeholder="ex. din martie" aria-label="De când" />}
        </div>
        <label className="mbField">Ce aștepți (opțional, doar firma vede)<input className="mbIn" value={expect} maxLength={120} onChange={(e) => setExpect(e.target.value)} placeholder="ex. 7.500 lei net" /></label>
        <small className="mcMuted">Firma vede ce e mai sus. Telefonul îl vede după ce îți deschide conversația, emailul nu apare. Firma la care lucrezi acum nu află. Cererea se șterge la 6 luni după închiderea anunțului.</small>
      </div>
      <footer className="mbFoot">
        {error && <small className="mbErr" role="alert">{error}</small>}
        <button type="button" className="mbBtn gold big" disabled={busy} onClick={send}>{busy ? "Se trimite…" : "Trimite cererea"}</button>
      </footer>
    </>
  );
}

/* ---------- my application ---------- */

function AppScreen({ c, id }: { c: JCtx; id: string }) {
  const [d, setD] = useState<MyApp | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [counter, setCounter] = useState<SlotMeta | null>(null);
  const { load: reload, say } = c;
  const load = useCallback(async () => { const r = await jget<MyApp>(`?app=${encodeURIComponent(id)}`); if ("error" in r) setError(r.error); else { setD(r); setError(""); } }, [id]);
  useEffect(() => {
    // opening marks the firm's messages read: the counters are refreshed after it
    void load().then(reload);
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 10000);
    return () => clearInterval(t);
  }, [load, reload]);
  const bar = <header className="mbBar"><Back onClick={c.back} /><span><b>{d?.post.title ?? "Cererea mea"}</b><small>{d?.firm.name ?? ""}</small></span></header>;
  if (!d) return <Loading bar={bar} error={error} text="Se încarcă cererea…" />;
  const a = d.app;
  const st = candStatus(a);
  const open = OPEN.includes(a.stage);
  const canWrite = !!a.opened_at && (open || a.stage === "angajat");
  const act = async (b: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    const r = await jcall(b);
    setBusy(false);
    if (r.error) { say(r.error); return false; }
    await load(); void reload();
    if (ok) say(ok);
    return true;
  };
  const answers = Object.entries(a.answers).filter(([, v]) => v)
    .map(([k, v]) => [k === "_car" ? "Ai mașină proprie?" : d.post.questions.find((q) => q.id === k)?.text ?? k, yn(v)] as [string, string]);
  const label = st.label === "Interviu" && a.interview_at ? `Interviu ${interviewWhen(a.interview_at)}` : st.label;
  const withdraw = async () => {
    if (!confirm("Retragi cererea? Mesajul, răspunsurile și CV-ul se șterg imediat, iar firma vede „Retrasă”. Poți aplica din nou cât timp anunțul e deschis.")) return;
    if (await act({ action: "withdraw", id: a.id }, "Cererea a fost retrasă.")) c.back();
  };
  return (
    <>
      {bar}
      <div className="mbBody">
        <section className="mbCard">
          <span className="mjFirm">
            <FirmLogo firm={d.firm} size={40} />
            <span><b>{d.firm.name}</b><small>{[d.post.city || d.post.county, rel(d.post.relation)].filter(Boolean).join(" · ")}</small></span>
            <span className={`mcSt${toneOf(st.tone)}`}>{label}</span>
          </span>
          <span className="mjPay">{d.post.pay}</span>
          {st.step >= 0 && <Steps now={st.step} />}
        </section>
        {a.interview_at && open && <div className="mcAsk"><b>Interviu: {interviewWhen(a.interview_at)}</b><small>{a.interview_place ? `${a.interview_place}. ` : ""}Primești un memento pe telefon cu o oră înainte.</small></div>}
        {a.stage === "angajat" && (a.hire_state === "pending" ? (
          <div className="mcAsk">
            <b>{d.firm.name} te invită în birou ca {hireLow(a.hire_kind)}.</b>
            <small>{HIRE_TEXT[a.hire_kind ?? ""] ?? ""} Contractul se semnează în afara UVALO.</small>
            <span className="mbGrid2">
              <button type="button" className="mbBtn" disabled={busy} onClick={() => act({ action: "hire_answer", app_id: a.id, accept: false }, "Ai refuzat invitația. Firma a fost anunțată.")}>Refuz</button>
              <button type="button" className="mbBtn gold" disabled={busy} onClick={() => act({ action: "hire_answer", app_id: a.id, accept: true }, "Ai acceptat invitația. Bun venit în birou!")}>Accept</button>
            </span>
          </div>
        ) : a.hire_state === "accepted" ? <small className="mcTied">Ai intrat în birou ca {hireLow(a.hire_kind)}. Inspecțiile de la firmă îți apar la Inspecții.</small>
          : <div className="mcAsk soft"><small>Ai refuzat invitația în birou.</small></div>)}
        {a.stage === "retras" && (
          <div className="mcAsk soft"><small>Ai retras cererea: mesajul, răspunsurile și CV-ul au fost șterse. Poți aplica din nou cât timp anunțul e deschis.</small>
            {d.post.status === "activ" && <button type="button" className="mbBtn sm" onClick={() => c.nav({ ...c.view, sub: { s: "jpost", id: d.post.id } })}>Vezi postul</button>}</div>
        )}
        {(a.stage === "respins" || a.stage === "inchis") && <div className="mcAsk soft"><small>Cererea s-a închis. Răspunsul firmei e mai jos, în conversație.</small></div>}
        {a.stage !== "retras" && (
          <details className="mbCard mjDetails">
            <summary>Ce ai trimis</summary>
            {a.message && <q className="mcQuote">{a.message}</q>}
            {answers.length > 0 && <div className="mjQa">{answers.map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}</div>}
            <div className="mjKv">
              {a.years && <div className="mcRow2"><span>Experiența</span><b>{a.years}</b></div>}
              <div className="mcRow2"><span>Disponibil</span><b>{AVAIL[a.available as keyof typeof AVAIL] ?? "—"}{a.available_note ? ` · ${a.available_note}` : ""}</b></div>
              {a.expect && <div className="mcRow2"><span>Ce aștepți</span><b>{a.expect}</b></div>}
              <div className="mcRow2"><span>Istoricul din Colaborări</span><b>{a.share_collab ? "trimis" : "nu"}</b></div>
              <div className="mcRow2"><span>Inspecțiile din aplicație</span><b>{a.share_insp ? "trimise" : "nu"}</b></div>
            </div>
            {a.cv ? <a className="mjFile" href={`/api/angajare/cv?app=${a.id}`} target="_blank" rel="noopener"><span className="mcFileIco">PDF</span><span><b>{a.cv.name}</b><small>{size(a.cv.size)} · trimis cu cererea</small></span></a>
              : <small className="mcMuted">Fără CV.</small>}
            <small className="mcMuted">Trimisă {when(a.created_at)}. Cererea se șterge la 6 luni după închiderea anunțului.</small>
          </details>
        )}
        <span className="mcLinks">
          <button type="button" className="mbLink" onClick={() => c.nav({ ...c.view, sub: { s: "jpost", id: d.post.id } })}>Vezi anunțul</button>
          {open && <button type="button" className="mbLink danger" disabled={busy} onClick={withdraw}>Retrage cererea</button>}
        </span>
        {a.stage !== "retras" && <>
          <small className="mbCap">CONVERSAȚIA CU FIRMA</small>
          {d.messages.length > 0 ? <Thread msgs={d.messages} me="cand" busy={busy} onCounter={setCounter}
            onAccept={(mid) => void act({ action: "accept_slot", msg_id: mid }, "Interviul a fost stabilit. Primești un memento cu o oră înainte.")} />
            : <p className="mbEmpty">{open ? "Firma nu ți-a scris încă. Te anunțăm când îți deschide conversația; atunci îi poți răspunde." : "Niciun mesaj."}</p>}
          {!canWrite && open && d.messages.length > 0 && <small className="mbCenterSmall mcMuted">Poți scrie după ce firma îți deschide conversația.</small>}
        </>}
      </div>
      {canWrite && <Composer busy={busy} onSend={async (t) => { const ok = await act({ action: "message", app_id: a.id, body: t }); if (ok) toBottom(); return ok; }} />}
      {counter && (
        <InterviewSheet who={d.firm.name} init={counter} onClose={() => setCounter(null)}
          onSend={async (m) => { const r = await jcall({ action: "slot", app_id: a.id, ...m }); if (r.error) return r.error; setCounter(null); await load(); say("Ai propus altă oră. Firma e anunțată."); return null; }} />
      )}
    </>
  );
}

/* ---------- the firm: the applications of an ad ---------- */

type App = Inbox["apps"][number];
function answersLine(a: App, qs: Inbox["post"]["questions"]) {
  const out: string[] = [];
  if (a.answers._car) out.push(`Mașină: ${yn(a.answers._car)}`);
  for (const q of qs) {
    const v = a.answers[q.id];
    if (v) out.push(q.type === "yesno" ? `${short(q.text, 26)}: ${yn(v)}` : short(v, 34));
  }
  return out;
}

function InboxScreen({ c, id }: { c: JCtx; id: string }) {
  const [d, setD] = useState<Inbox | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<keyof typeof STAGES | null>(null);
  const [fAll, setFAll] = useState(false), [fCv, setFCv] = useState(false);
  const [selMode, setSelMode] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [sheet, setSheet] = useState<{ k: "reject"; ids: string[] } | { k: "close"; to: "ocupat" | "inchis" } | { k: "extend" } | null>(null);
  const [busy, setBusy] = useState(false);
  const { load: reload, say } = c;
  const load = useCallback(async () => { const r = await jget<Inbox>(`?inbox=${encodeURIComponent(id)}`); if ("error" in r) setError(r.error); else { setD(r); setError(""); } }, [id]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30000);
    return () => clearInterval(t);
  }, [load]);
  const by = useMemo(() => {
    const m: Partial<Record<keyof typeof STAGES, App[]>> = {};
    for (const a of d?.apps ?? []) (m[stageTab(a.stage)] ??= []).push(a);
    return m;
  }, [d]);
  // the first stage with applications (Noi first)
  useEffect(() => { if (d && !tab) setTab((Object.keys(STAGES) as (keyof typeof STAGES)[]).find((k) => by[k]?.length) ?? "nou"); }, [d, tab, by]);
  const bar = <header className="mbBar"><Back onClick={c.back} /><span><b>{d?.post.title ?? "Cererile primite"}</b><small>{d ? `${POST_STATUS[d.post.status] ?? d.post.status} · ${nr(d.apps.filter((a) => a.stage !== "retras").length, "cerere", "cereri")}` : ""}</small></span></header>;
  if (!d || !tab) return <Loading bar={bar} error={error} text="Se încarcă cererile…" />;
  const p = d.post;
  const open = p.status === "activ" || p.status === "pauza";
  const list = (by[tab] ?? [])
    .filter((a) => (!fAll || (a.total > 0 && a.met === a.total)) && (!fCv || a.cv))
    .sort((x, y) => (y.total ? y.met / y.total : 1) - (x.total ? x.met / x.total : 1) || y.created_at.localeCompare(x.created_at));
  const selOpen = sel.filter((x) => d.apps.some((a) => a.id === x && OPEN.includes(a.stage)));
  const openCount = d.apps.filter((a) => OPEN.includes(a.stage)).length;
  const firmName = c.s.firm?.org?.name ?? "";
  const act = async (b: Record<string, unknown>, ok: string) => {
    setBusy(true);
    const r = await jcall(b);
    setBusy(false);
    if (r.error) { say(r.error); return null; }
    await load(); void reload();
    say(ok);
    return r;
  };
  const cand = (aid: string) => c.nav({ jt: "firm", sub: { s: "jcand", id: aid } });
  const endSel = () => { setSelMode(false); setSel([]); };
  return (
    <>
      {bar}
      <div className="mbBody">
        <section className="mbCard">
          <small className="mcMuted">{[p.published_at ? `Publicat pe ${dm(p.published_at)}` : null, open && p.deadline ? `aplici până pe ${dm(p.deadline)}` : null,
            !open && p.closed_at ? `${POST_STATUS[p.status]} pe ${dm(p.closed_at)}` : null, `văzut de ${nr(d.views, "evaluator", "evaluatori")}`,
            d.receivers.length ? `cererile ajung la ${d.receivers.join(", ")}` : null].filter(Boolean).join(" · ")}</small>
          {open && (
            <span className="mcBtns mjActs">
              {p.status === "activ" ? <button type="button" className="mbBtn sm" disabled={busy} onClick={() => act({ action: "status", id, to: "pauza" }, "Anunțul e pe pauză: nu mai apare în listă și nu primește cereri.")}>Pune pe pauză</button>
                : <button type="button" className="mbBtn sm" disabled={busy} onClick={() => act({ action: "status", id, to: "activ" }, "Anunțul e din nou activ.")}>Reia anunțul</button>}
              <button type="button" className="mbBtn sm" onClick={() => setSheet({ k: "extend" })}>Prelungește</button>
              <button type="button" className="mbBtn sm gold" onClick={() => setSheet({ k: "close", to: "ocupat" })}>Postul e ocupat</button>
            </span>
          )}
          <span className="mcLinks mjLinksL">
            {open && <button type="button" className="mbLink" onClick={() => setSheet({ k: "close", to: "inchis" })}>Închide anunțul</button>}
            <a className="mbLink" href={web(c, `/colaborari?view=jobs&edit=${id}`)} target="_blank" rel="noopener">Editează pe web ↗</a>
          </span>
          {p.expire_asked_at && open && (
            <div className="mcAsk"><b>Termenul de aplicare a trecut.</b>
              <small>Prelungești, e ocupat sau îl închizi? Fără răspuns, anunțul se închide singur pe {dm(addDays(p.expire_asked_at.slice(0, 10), 7))}, iar candidații rămași primesc răspuns automat.</small></div>
          )}
        </section>
        <div className="mbOpts mcChips" role="group" aria-label="Etapele">
          {(Object.entries(STAGES) as [keyof typeof STAGES, string][]).map(([k, l]) => {
            const unseen = k === "nou" ? (by.nou ?? []).filter((a) => !a.seen).length : 0;
            return <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setSel([]); window.scrollTo(0, 0); }}>{l} · {by[k]?.length ?? 0}{unseen > 0 && <i className="mcBadge gold">{unseen}</i>}</button>;
          })}
        </div>
        <div className="mcListHead">
          <span className="mbOpts mjMini">
            <button type="button" aria-pressed={fAll} onClick={() => setFAll(!fAll)}>Îndeplinesc tot</button>
            <button type="button" aria-pressed={fCv} onClick={() => setFCv(!fCv)}>Cu CV</button>
          </span>
          {list.some((a) => OPEN.includes(a.stage)) && <button type="button" className="mbLink" onClick={() => (selMode ? endSel() : setSelMode(true))}>{selMode ? "Gata" : "Selectează"}</button>}
        </div>
        {list.length === 0 && (
          <p className="mbEmpty">{(by[tab]?.length ?? 0) ? "Nicio cerere cu filtrele alese." : tab === "nou" ? `Nicio cerere nouă.${d.apps.length ? "" : " Când aplică cineva, cererea apare aici și primești o notificare."}` : `Nicio cerere în „${STAGES[tab]}”.`}</p>
        )}
        {list.map((a) => {
          const canSel = selMode && OPEN.includes(a.stage);
          const lines = answersLine(a, p.questions);
          return (
            <article key={a.id} className={`mcCand mjCand${a.seen ? "" : " new"}${OPEN.includes(a.stage) || a.stage === "angajat" ? "" : " closed"}`}>
              <div className="mcCandTop">
                {canSel && <input type="checkbox" className="mjCk" aria-label={`Bifează: ${a.name}`} checked={sel.includes(a.id)} onChange={(e) => setSel(e.target.checked ? [...sel, a.id] : sel.filter((x) => x !== a.id))} />}
                <button type="button" className="mcWhoBtn" onClick={() => cand(a.id)}>
                  <Av p={{ id: a.user_id, init: a.init, avatar: a.avatar }} size={38} />
                  <span><b>{a.name}</b><small>{[a.legit ? `leg. ${a.legit} · Tablou ✓` : "fără legitimație", a.cv ? "CV" : null, a.dist != null ? `${a.dist} km` : null].filter(Boolean).join(" · ")}</small></span>
                </button>
                {OPEN.includes(a.stage) ? <span className={`mjMatch${a.total && a.met === a.total ? " ok" : ""}`}>{a.total ? `${a.met} din ${a.total}` : "—"}</span>
                  : <span className="mcSt">{a.stage === "angajat" ? (a.hire_state === "accepted" ? "A acceptat" : a.hire_state === "declined" ? "A refuzat" : "Invitat") : STAGE_ONE[a.stage] ?? a.stage}</span>}
              </div>
              <small className="mcMuted">{[a.years, a.specs.join(", ") || null, `aplicat ${when(a.created_at)}`].filter(Boolean).join(" · ")}{a.stars ? <span className="mjStarTxt"> {"★".repeat(Math.round(a.stars))}</span> : null}</small>
              {a.interview_at && OPEN.includes(a.stage) && <small className="mjGold">Interviu {interviewWhen(a.interview_at)}</small>}
              {a.message && <q className="mcQuote">{short(a.message, 220)}</q>}
              {lines.length > 0 && <small className="mcMuted">{lines.join(" · ")}</small>}
              {a.unread > 0 && <small className="mjNew">{nr(a.unread, "mesaj nou", "mesaje noi")}</small>}
              {!selMode && (
                <span className="mcBtns">
                  <button type="button" className="mbBtn sm" onClick={() => cand(a.id)}>Profilul</button>
                  {OPEN.includes(a.stage) && !a.opened && <button type="button" className="mbBtn sm gold" disabled={busy}
                    onClick={async () => { if (await act({ action: "open_chat", app_id: a.id }, "Conversația e deschisă: candidatul a fost anunțat.")) cand(a.id); }}>Deschide conversația</button>}
                  {OPEN.includes(a.stage) && <button type="button" className="mbLink danger" onClick={() => setSheet({ k: "reject", ids: [a.id] })}>Respinge</button>}
                </span>
              )}
            </article>
          );
        })}
        <small className="mcMuted mbCenterSmall">Deschiderea profilului marchează cererea „Văzută” pentru candidat. Telefonul apare după ce deschizi conversația; emailul candidatului nu apare.</small>
      </div>
      {selMode && (
        <footer className="mbFoot">
          <b>{selOpen.length ? nr(selOpen.length, "cerere bifată", "cereri bifate") : "Bifează cererile"}</b>
          <span className="mbGrid2">
            <select className="mbIn" value="" aria-label="Mută în etapă" disabled={busy || !selOpen.length} onChange={async (e) => {
              const to = e.target.value; if (!to) return;
              if (await act({ action: "stage", ids: selOpen, to }, `${nr(selOpen.length, "cerere mutată", "cereri mutate")} în „${STAGE_ONE[to]}”.`)) endSel();
            }}>
              <option value="">Mută în etapă…</option><option value="discutie">În discuție</option><option value="interviu">Interviu</option><option value="oferta">Ofertă</option>
            </select>
            <button type="button" className="mbBtn" disabled={busy || !selOpen.length} onClick={() => setSheet({ k: "reject", ids: selOpen })}>Respinge politicos</button>
          </span>
        </footer>
      )}
      {sheet?.k === "reject" && (
        <RejectSheet ids={sheet.ids} names={d.apps.filter((a) => sheet.ids.includes(a.id)).map((a) => a.name)} title={p.title}
          firm={firmLabel(firmName, p.county, !!p.confidential && !d.apps.find((a) => a.id === sheet.ids[0])?.opened)} onClose={() => setSheet(null)}
          onDone={async (n) => { setSheet(null); endSel(); await load(); void reload(); say(`${n === 1 ? "Răspunsul a fost trimis" : `${n} răspunsuri au fost trimise`}. Candidații îl primesc în aplicație și pe email.`); }} />
      )}
      {sheet?.k === "close" && (
        <CloseSheet to={sheet.to} id={id} title={p.title} open={openCount} onClose={() => setSheet(null)}
          onDone={async (n) => { setSheet(null); await load(); void reload(); say(`Anunțul a fost închis${n ? `; ${nr(n, "candidat a primit", "candidați au primit")} răspunsul automat` : ""}.`); }} />
      )}
      {sheet?.k === "extend" && <ExtendSheet id={id} cur={p.deadline} onClose={() => setSheet(null)} onDone={async () => { setSheet(null); await load(); void reload(); say("Termenul a fost prelungit."); }} />}
    </>
  );
}

/* ---------- the firm: a candidate ---------- */

function CandScreen({ c, id }: { c: JCtx; id: string }) {
  const [d, setD] = useState<Candidate | null>(null);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<"reject" | "hire" | "interview" | null>(null);
  const [counter, setCounter] = useState<SlotMeta | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { load: reload, say } = c;
  const load = useCallback(async () => { const r = await jget<Candidate>(`?cand=${encodeURIComponent(id)}`); if ("error" in r) setError(r.error); else { setD(r); setError(""); } }, [id]);
  useEffect(() => {
    // opening marks the application "Văzută" and the candidate's messages read: the counters are refreshed after it
    void load().then(reload);
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 10000);
    return () => clearInterval(t);
  }, [load, reload]);
  const u0 = d?.person;
  const bar = (
    <header className="mbBar mcChatBar">
      <Back onClick={c.back} />
      {u0 && <Av p={{ id: u0.id, init: u0.init, avatar: u0.avatar }} size={34} />}
      <span><b>{u0?.name ?? "Candidat"}</b><small>{d?.post.title ?? ""}</small></span>
      {u0?.phone && <a className="mcCall" href={tel(u0.phone)} aria-label={`Telefon: ${u0.name}`}>{Ico.phone}</a>}
    </header>
  );
  if (!d || !u0) return <Loading bar={bar} error={error} text="Se încarcă profilul…" />;
  const a = d.app, u = u0;
  const open = OPEN.includes(a.stage);
  const firm = firmLabel(c.s.firm?.org?.name ?? "", d.post.county, d.post.confidential && !a.opened_at);
  const act = async (b: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    const r = await jcall(b);
    setBusy(false);
    if (r.error) { say(r.error); return false; }
    await load(); void reload();
    if (ok) say(ok);
    return true;
  };
  const answers = [
    ...(a.answers._car ? [["Ai mașină proprie?", yn(a.answers._car)]] : []),
    ...d.post.questions.filter((q) => a.answers[q.id]).map((q) => [q.text, yn(a.answers[q.id])]),
  ] as [string, string][];
  const reqValue = (r: Candidate["match"]["rows"][number]) => (r.src === "Profil" && /Experiență/.test(r.label) ? a.years ?? "nu e în profil" : r.ok === null ? "—" : r.ok ? "Da" : "Nu");
  const toChat = () => document.getElementById("mjConv")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const interview = (m: SlotMeta & { note: string }, ok: string) => jcall({ action: "slot", app_id: a.id, ...m }).then(async (r) => {
    if (r.error) return r.error;
    setSheet(null); setCounter(null); await load(); void reload(); say(ok); return null;
  });
  return (
    <>
      {bar}
      <div className="mbBody">
        <section className="mbCard">
          <span className="mjFirm big">
            <Av p={{ id: u.id, init: u.init, avatar: u.avatar }} size={48} />
            <span><b>{u.name}</b><small>{[u.legit ? `Evaluator autorizat · leg. ${u.legit}` : "Fără legitimație ANEVAR", u.specs.join(", ") || null].filter(Boolean).join(" · ")}</small></span>
          </span>
          {u.verified && <small className="mjOk">{Ico.check}Legitimație verificată în Tablou</small>}
          <small className="mcMuted">{[u.city || u.county, u.dist != null ? `${u.dist} km de birou` : null, `aplicat ${when(a.created_at)}`].filter(Boolean).join(" · ")}</small>
          {u.phone ? <span className="mjPhone"><span>Telefon <b>{u.phone}</b></span><a className="mbBtn sm gold" href={tel(u.phone)}>Sună</a></span>
            : a.opened_at ? <small className="mcMuted">Candidatul nu are telefon în cont. Îi poți scrie în conversație.</small>
            : <>
              <small className="mcMuted">Telefonul apare după ce deschizi conversația. Emailul candidatului nu apare.</small>
              {open && <button type="button" className="mbBtn" disabled={busy}
                onClick={() => act({ action: "open_chat", app_id: a.id }, `Conversația e deschisă: candidatul a fost anunțat${d.post.confidential ? " și vede numele firmei" : ""}.`)}>Deschide conversația</button>}
            </>}
        </section>
        {open && (
          <section className="mbCard">
            <small className="mbCap">ETAPA</small>
            <span className="mbOpts mcSeg" role="radiogroup" aria-label="Etapa">
              {(["discutie", "interviu", "oferta"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={a.stage === k} aria-pressed={a.stage === k} disabled={busy || a.stage === k}
                  onClick={() => act({ action: "stage", ids: [a.id], to: k }, `Cererea e acum în „${STAGE_ONE[k]}”.`)}>{STAGE_ONE[k]}</button>
              ))}
            </span>
            <span className="mbGrid2">
              <button type="button" className="mbBtn" onClick={() => setSheet("interview")}>Invită la interviu</button>
              <button type="button" className="mbBtn gold" onClick={() => setSheet("hire")}>Angajează</button>
            </span>
            <span className="mcLinks"><button type="button" className="mbLink" onClick={toChat}>Scrie un mesaj ↓</button><button type="button" className="mbLink danger" onClick={() => setSheet("reject")}>Respinge</button></span>
          </section>
        )}
        {a.interview_at && open && <div className="mcAsk"><b>Interviu: {interviewWhen(a.interview_at)}</b><small>{a.interview_place ? `${a.interview_place}. ` : ""}Amândoi primiți un memento cu o oră înainte.</small></div>}
        {a.stage === "retras" && <div className="mcAsk soft"><small>Candidatul și-a retras cererea: mesajul, răspunsurile și CV-ul au fost șterse.</small></div>}
        {(a.stage === "respins" || a.stage === "inchis") && <div className="mcAsk soft"><small>Cererea e închisă: candidatul a primit răspunsul din conversație.</small></div>}
        {a.stage === "angajat" && (
          <div className={`mcAsk${a.hire_state === "pending" ? "" : " soft"}`}>
            <small>{a.hire_state === "pending" ? <><b>Invitație în birou trimisă</b> ca {hireLow(a.hire_kind)}. Așteaptă răspunsul candidatului.</>
              : a.hire_state === "accepted" ? <><b>A acceptat invitația</b> și apare în Firma mea → Utilizatori, ca {hireLow(a.hire_kind)}.</>
              : <b>A refuzat invitația în birou.</b>}</small>
          </div>
        )}
        <section className="mbCard">
          <span className="mcTop"><b>Pentru acest post</b>{d.match.total > 0 && <span className={`mjMatch${d.match.met === d.match.total ? " ok" : ""}`}>{d.match.met} din {d.match.total}</span>}</span>
          {d.match.rows.length === 0 ? <small className="mcMuted">Anunțul nu are cerințe care se pot verifica.</small> : (
            <ul className="jbReqs mjReqs">
              {d.match.rows.map((r) => (
                <li key={r.label} className={r.ok === null ? "ask" : r.ok ? "ok" : r.plus ? "plus" : "no"}>
                  <i aria-hidden="true">{r.ok === null ? "?" : r.ok ? "✓" : r.plus ? "+" : "×"}</i>
                  <span>{r.label.replace(/^Specializarea /, "")}</span>
                  <small>{reqValue(r)} · {r.src}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
        {a.stage !== "retras" && (
          <section className="mbCard">
            <b>Mesajul și răspunsurile</b>
            {a.message ? <q className="mcQuote">{a.message}</q> : <small className="mcMuted">Fără mesaj.</small>}
            {answers.length > 0 && <div className="mjQa">{answers.map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}</div>}
            <small className="mcMuted">{[`Disponibil: ${(AVAIL[a.available as keyof typeof AVAIL] ?? "—").toLowerCase()}${a.available_note ? ` (${a.available_note})` : ""}`, a.expect ? `așteaptă ${a.expect}` : null].filter(Boolean).join(" · ")}</small>
            {a.cv ? <a className="mjFile" href={`/api/angajare/cv?app=${a.id}`} target="_blank" rel="noopener"><span className="mcFileIco">PDF</span><span><b>{a.cv.name}</b><small>{size(a.cv.size)} · deschide CV-ul</small></span></a>
              : <small className="mcMuted">Candidatul nu a trimis CV.</small>}
          </section>
        )}
        {(u.experience.length > 0 || u.about) && (
          <section className="mbCard">
            <b>Experiența</b>
            <div className="mjKv">{u.experience.map((e, i) => <div key={i} className="mcRow2"><span><b>{e.role || "Evaluator"}</b>{e.firm ? ` · ${e.firm}` : ""}</span><small>{e.period}</small></div>)}</div>
            {u.about && <q className="mcQuote">{u.about}</q>}
            <small className="mcMuted">Din profilul din Colaborări.</small>
          </section>
        )}
        {(d.history || d.insp != null) && (
          <section className="mbCard">
            <span className="mcTop"><b>Istoricul în UVALO</b><small className="mcAgo">trimis la cerere</small></span>
            <div className="mjStats">
              {d.history && <>
                <div><b>{d.history.jobs}</b><span>Lucrări finalizate în Colaborări</span></div>
                <div><b>{d.history.good}</b><span>„Excelent, aș lucra din nou”</span></div>
                <div><b>{d.history.ok}</b><span>„Bine”</span></div>
                <div><b>{d.history.withFirm}</b><span>Lucrări cu firma ta</span></div>
              </>}
              {d.insp != null && <div><b>{d.insp}</b><span>Inspecții finalizate în aplicație, în 12 luni</span></div>}
            </div>
            {d.history?.phrases.map((x, i) => <q key={i} className="mcQuote">{x.text} <small>· {x.by}</small></q>)}
          </section>
        )}
        <section className="mbCard">
          <span className="mcTop"><b>Echipa ta</b><small className="mcAgo">doar firma vede</small></span>
          <span className="mjStars" role="group" aria-label="Steluțele tale">
            <small className="mcMuted">Steluțele tale</small>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" aria-label={`${n} ${n === 1 ? "steluță" : "steluțe"}`} aria-pressed={d.team.mine >= n} disabled={busy}
                onClick={() => act({ action: "stars", app_id: a.id, stars: d.team.mine === n ? 0 : n })}><Star on={d.team.mine >= n} /></button>
            ))}
          </span>
          {d.team.stars.filter((x) => x.user_id !== c.s.me.id).map((x) => (
            <div key={x.user_id} className="mcRow2"><span>{x.name}</span><span className="mjStarTxt" aria-label={`${x.stars} din 5`}>{"★".repeat(x.stars)}<i>{"★".repeat(Math.max(0, 5 - x.stars))}</i></span></div>
          ))}
          {d.team.notes.map((n) => (
            <div key={n.id} className="mjNoteI">
              <small>{n.name} · {dm(n.created_at)}{n.user_id === c.s.me.id && <button type="button" className="mbLink danger" onClick={() => act({ action: "note_delete", id: n.id })}>Șterge</button>}</small>
              <p>{n.text}</p>
            </div>
          ))}
          <textarea className="mbIn" rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Notă pentru echipă" aria-label="Notă pentru echipă" />
          <button type="button" className="mbBtn sm" disabled={busy || !note.trim()} onClick={async () => { if (await act({ action: "note", app_id: a.id, text: note })) setNote(""); }}>Adaugă nota</button>
          <small className="mcMuted">Notele și steluțele nu le vede candidatul.</small>
        </section>
        <details className="mbCard mjDetails">
          <summary>Istoricul cererii</summary>
          <ul className="mjLog">{d.log.map((x, i) => <li key={i}><span>{x.text}</span><small>{when(x.at)}</small></li>)}</ul>
          {d.others.length > 0 && <>
            <small className="mbCap">ALTE CERERI LA FIRMA TA</small>
            {d.others.map((o) => <button key={o.id} type="button" className="mjMiniRow" onClick={() => c.nav({ jt: "firm", sub: { s: "jcand", id: o.id } })}><span>{o.title}</span><span className="mcSt">{STAGE_ONE[o.stage] ?? o.stage}</span></button>)}
          </>}
        </details>
        {a.stage !== "retras" && <>
          <small className="mbCap mjAnchor" id="mjConv">CONVERSAȚIA</small>
          {d.messages.length > 0 ? <Thread msgs={d.messages} me="firm" busy={busy} onCounter={setCounter}
            onAccept={(mid) => void act({ action: "accept_slot", msg_id: mid }, "Interviul a fost stabilit. Amândoi primiți un memento cu o oră înainte.")} />
            : <p className="mbEmpty">Niciun mesaj încă. Primul mesaj deschide conversația: candidatul e anunțat{d.post.confidential ? ", vede numele firmei" : ""} și îți poate răspunde.</p>}
        </>}
      </div>
      {a.stage !== "retras" && <Composer busy={busy} onSend={async (t) => { const ok = await act({ action: "message", app_id: a.id, body: t }); if (ok) toBottom(); return ok; }} />}
      {sheet === "reject" && (
        <RejectSheet ids={[a.id]} names={[u.name]} title={d.post.title} firm={firm} onClose={() => setSheet(null)}
          onDone={async () => { setSheet(null); await load(); void reload(); say("Răspunsul a fost trimis. Candidatul îl primește în aplicație și pe email."); }} />
      )}
      {sheet === "hire" && (
        <HireSheet appId={a.id} name={u.name} legit={!!u.legit} seats={d.seats} others={d.openOthers} onClose={() => setSheet(null)}
          onDone={async (n) => { setSheet(null); await load(); void reload(); say(`Invitația în birou a fost trimisă.${n ? ` Anunțul s-a închis, iar ${nr(n, "candidat a primit", "candidați au primit")} răspunsul automat.` : ""}`); }} />
      )}
      {sheet === "interview" && <InterviewSheet who={u.name} onClose={() => setSheet(null)} onSend={(m) => interview(m, "Invitația la interviu a fost trimisă.")} />}
      {counter && <InterviewSheet who={u.name} init={counter} onClose={() => setCounter(null)} onSend={(m) => interview(m, "Ai propus altă oră.")} />}
    </>
  );
}

/* ---------- the sheets ---------- */

/** "Invită la interviu" / "Propun altă oră": the day (the next two working days or another), the hour, the length, where. */
function InterviewSheet({ who, init, onClose, onSend }: { who: string; init?: SlotMeta | null; onClose: () => void; onSend: (m: SlotMeta & { note: string }) => Promise<string | null> }) {
  const today = todayRoJ();
  const days = useMemo(() => {
    const out: string[] = [];
    let d = new Date(`${today}T12:00:00Z`);
    while (out.length < 2) { d = new Date(d.getTime() + 864e5); const w = d.getUTCDay(); if (w !== 0 && w !== 6) out.push(d.toISOString().slice(0, 10)); }
    return out;
  }, [today]);
  const dayChip = (d: string) => cap(new Date(`${d}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }));
  const startDay = init?.date && init.date >= today ? init.date : days[0];
  const [date, setDate] = useState(startDay);
  const [other, setOther] = useState(!days.includes(startDay));
  const [time, setTime] = useState(init?.time ?? "11:00");
  const [dur, setDur] = useState(init?.dur ?? 45);
  const [kind, setKind] = useState(init?.place_kind ?? "birou");
  const [place, setPlace] = useState(init?.place ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    const e = await onSend({ date, time, dur, place_kind: kind, place: place.trim() || null, note: note.trim() });
    setBusy(false);
    if (e) setError(e);
  };
  return (
    <Sheet title={init ? "Propun altă oră" : `Invită la interviu · ${who}`} onClose={onClose}>
      <small className="mbCap">ZIUA</small>
      <span className="mbOpts">
        {days.map((d) => <button key={d} type="button" aria-pressed={!other && date === d} onClick={() => { setOther(false); setDate(d); }}>{dayChip(d)}</button>)}
        <button type="button" aria-pressed={other} onClick={() => setOther(true)}>Altă zi</button>
      </span>
      {other && <input className="mbIn" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Altă zi" />}
      <span className="mbGrid2">
        <label className="mbField">Ora<input className="mbIn" type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="mbField">Durata<select className="mbIn" value={dur} onChange={(e) => setDur(Number(e.target.value))}>{[30, 45, 60, 90].map((n) => <option key={n} value={n}>{n} de minute</option>)}</select></label>
      </span>
      <small className="mbCap">UNDE</small>
      <Opts label="Unde" options={Object.entries(INTERVIEW_PLACES) as [string, string][]} value={kind} onChange={setKind} />
      <input className="mbIn" value={place} maxLength={160} onChange={(e) => setPlace(e.target.value)} aria-label={kind === "birou" ? "Adresa" : kind === "online" ? "Linkul" : "Detalii"}
        placeholder={kind === "birou" ? "Adresa: Str. …, nr. …" : kind === "online" ? "Linkul (opțional): Google Meet, Teams, Zoom…" : "Detalii (opțional): te sun eu la ora stabilită"} />
      <input className="mbIn" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Un rând (opțional)" aria-label="Un rând" />
      <small className="mcMuted">Acceptat → etapa „Interviu” și memento pe telefon cu o oră înainte, la amândoi.</small>
      {error && <small className="mbErr" role="alert">{error}</small>}
      <span className="mbGrid2">
        <button type="button" className="mbBtn" onClick={onClose}>Renunță</button>
        <button type="button" className="mbBtn gold" disabled={busy || !date || !time} onClick={send}>{busy ? "Se trimite…" : init ? "Trimite propunerea" : "Trimite invitația"}</button>
      </span>
    </Sheet>
  );
}

function RejectSheet({ ids, names, title, firm, onClose, onDone }: { ids: string[]; names: string[]; title: string; firm: string; onClose: () => void; onDone: (n: number) => void }) {
  const [kind, setKind] = useState<RejectKind>("altul");
  const [personal, setPersonal] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const one = ids.length === 1;
  const send = async () => {
    setBusy(true); setError("");
    const r = await jcall({ action: "reject", ids, reason: kind, personal: one ? personal : "" });
    setBusy(false);
    if (r.error) setError(r.error); else onDone(Number(r.n) || ids.length);
  };
  return (
    <Sheet title={one ? `Respinge · ${names[0] ?? ""}` : `Respinge ${ids.length} cereri`} onClose={onClose}>
      {!one && <small className="mcMuted">{names.slice(0, 4).join(", ")}{names.length > 4 ? ` și încă ${names.length - 4}` : ""}</small>}
      <small className="mbCap">CE ÎI TRIMITEM?</small>
      <span className="mjOptList" role="radiogroup" aria-label="Ce îi trimitem">
        {(Object.entries(REJECT) as [RejectKind, string][]).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={kind === k} className="mjOpt" aria-pressed={kind === k} onClick={() => setKind(k)}><b>{l}</b></button>)}
      </span>
      {one && <input className="mbIn" value={personal} maxLength={400} onChange={(e) => setPersonal(e.target.value)} placeholder="Un rând personal (opțional)" aria-label="Un rând personal" />}
      <small className="mbCap">{one ? "CE PRIMEȘTE CANDIDATUL" : "CE PRIMEȘTE FIECARE"}</small>
      <div className="mcB isMe mjPrev"><small className="mcBHead">RĂSPUNS LA CERERE</small>{rejectText(kind, title, firm, one ? personal : null)}</div>
      <small className="mcMuted">Motivul ales nu se arată ca etichetă. Notele echipei nu pleacă niciodată la candidat.</small>
      {error && <small className="mbErr" role="alert">{error}</small>}
      <span className="mbGrid2">
        <button type="button" className="mbBtn" onClick={onClose}>Renunță</button>
        <button type="button" className="mbBtn gold" disabled={busy} onClick={send}>{busy ? "Se trimite…" : one ? "Trimite răspunsul" : "Trimite răspunsurile"}</button>
      </span>
    </Sheet>
  );
}

function HireSheet({ appId, name, legit, seats, others, onClose, onDone }: {
  appId: string; name: string; legit: boolean; seats: { used: number; total: number }; others: number; onClose: () => void; onDone: (answered: number) => void;
}) {
  const full = seats.used >= seats.total;
  const [kind, setKind] = useState<HireKind>(legit ? "angajat" : "membru");
  const [close, setClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const can = (k: HireKind) => (k === "membru" ? !full : legit);
  const send = async () => {
    setBusy(true); setError("");
    const r = await jcall({ action: "hire", app_id: appId, kind, close });
    setBusy(false);
    if (r.error) setError(r.error); else onDone(Number(r.answered) || 0);
  };
  return (
    <Sheet title={`Angajează · ${name}`} onClose={onClose}>
      <small className="mbCap">CUM LUCREAZĂ CU FIRMA?</small>
      <span className="mjOptList" role="radiogroup" aria-label="Cum lucrează cu firma">
        {(Object.keys(HIRE_KINDS) as HireKind[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className="mjOpt" aria-pressed={kind === k} disabled={!can(k)} onClick={() => setKind(k)}>
            <b>{k === "membru" && !legit ? "Membru în birou" : HIRE_KINDS[k]}</b>
            <small>{HIRE_DESC[k]}{k === "membru" ? ` Ocupă un loc: ${seats.used} din ${seats.total} folosite.${full ? " Toate locurile sunt ocupate." : ""}` : !legit ? " Doar pentru evaluatorii cu legitimație." : ""}</small>
          </button>
        ))}
      </span>
      <div className="mbCard mcSwitches"><Toggle on={close} onChange={setClose} label="Postul e ocupat" sub={`Închide anunțul${others ? ` și trimite răspunsul celorlalți ${nr(others, "candidat", "candidați")}` : ""}.`} /></div>
      <small className="mcMuted">{name} acceptă invitația din aplicație și apare în Firma mea → Utilizatori → {HIRE_GROUP[kind]}. Contractul se semnează în afara UVALO.</small>
      {error && <small className="mbErr" role="alert">{error}</small>}
      <span className="mbGrid2">
        <button type="button" className="mbBtn" onClick={onClose}>Renunță</button>
        <button type="button" className="mbBtn gold" disabled={busy || !can(kind)} onClick={send}>{busy ? "Se trimite…" : "Trimite invitația"}</button>
      </span>
    </Sheet>
  );
}

function CloseSheet({ to, id, title, open, onClose, onDone }: { to: "ocupat" | "inchis"; id: string; title: string; open: number; onClose: () => void; onDone: (n: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    const r = await jcall({ action: "status", id, to });
    setBusy(false);
    if (r.error) setError(r.error); else onDone(Number(r.answered) || 0);
  };
  return (
    <Sheet title={to === "ocupat" ? "Postul e ocupat" : "Închizi anunțul?"} onClose={onClose}>
      <small className="mcMuted">Anunțul „{title}” iese din lista de posturi și nu mai primește cereri.{open ? ` ${open === 1 ? "Candidatul rămas primește" : `Cei ${nr(open, "candidat rămas primesc", "candidați rămași primesc")}`} automat, în aplicație și pe email:` : ""}</small>
      {open > 0 && <div className="mcB isMe mjPrev"><small className="mcBHead">RĂSPUNS LA CERERE</small>
        {to === "ocupat" ? rejectText("ocupat", title, "") : `Mulțumim pentru interesul arătat postului „${title}”. Firma a închis anunțul fără să mai continue selecția. Îți dorim succes!`}</div>}
      {error && <small className="mbErr" role="alert">{error}</small>}
      <span className="mbGrid2">
        <button type="button" className="mbBtn" onClick={onClose}>Renunță</button>
        <button type="button" className="mbBtn gold" disabled={busy} onClick={send}>{busy ? "Se închide…" : to === "ocupat" ? "Marchează ocupat" : "Închide anunțul"}</button>
      </span>
    </Sheet>
  );
}

function ExtendSheet({ id, cur, onClose, onDone }: { id: string; cur: string | null; onClose: () => void; onDone: () => void }) {
  const today = todayRoJ();
  const max = addDays(today, 90);
  const [date, setDate] = useState(cur && cur > today ? (addDays(cur, 30) > max ? max : addDays(cur, 30)) : addDays(today, 30));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    const r = await jcall({ action: "extend", id, deadline: date });
    setBusy(false);
    if (r.error) setError(r.error); else onDone();
  };
  return (
    <Sheet title="Prelungește anunțul" onClose={onClose}>
      <label className="mbField">Termen nou de aplicare<input className="mbIn" type="date" min={today} max={max} value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <small className="mcMuted">Cel mult 90 de zile de azi.{cur ? ` Termenul de acum: ${dm(cur)}.` : ""}</small>
      {error && <small className="mbErr" role="alert">{error}</small>}
      <span className="mbGrid2">
        <button type="button" className="mbBtn" onClick={onClose}>Renunță</button>
        <button type="button" className="mbBtn gold" disabled={busy || !date} onClick={send}>Prelungește</button>
      </span>
    </Sheet>
  );
}

/* ---------- alerts, notifications ---------- */

function AlertsScreen({ c }: { c: JCtx }) {
  const a = c.s.alerts;
  const [counties, setCounties] = useState<string[]>(a?.counties ?? (c.s.me.county && COUNTIES.includes(c.s.me.county) ? [c.s.me.county] : []));
  const [roles, setRoles] = useState<string[]>(a?.roles ?? []);
  const [rels, setRels] = useState<string[]>(a?.relations ?? []);
  const [push, setPush] = useState(a ? !!a.push : true);
  const [email, setEmail] = useState(a ? !!a.email : false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tog = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = async (off = false) => {
    if (off && !confirm("Oprești alertele? Nu mai primești posturile noi.")) return;
    setBusy(true); setError("");
    const r = await jcall({ action: "alerts", counties, roles, relations: rels, push, email, off });
    setBusy(false);
    if (r.error) return setError(r.error);
    await c.load();
    c.say(off ? "Alertele au fost oprite." : "Alertele au fost salvate.");
    c.back();
  };
  return (
    <>
      <header className="mbBar"><Back onClick={c.back} /><span><b>Alertele mele</b><small>Posturile noi care ți se potrivesc</small></span></header>
      <div className="mbBody">
        <small className="mcMuted">Posturile noi care se potrivesc te anunță în aplicație, pe telefon sau pe email. Alertele sunt separate de zonele din Colaborări.</small>
        <small className="mbCap">JUDEȚE · NICIUNUL = TOATĂ ȚARA</small>
        <span className="mcExtra">
          {counties.map((k) => <button key={k} type="button" className="mcChipX" aria-label={`Scoate ${k}`} onClick={() => setCounties(counties.filter((x) => x !== k))}>{k} ×</button>)}
          <select className="mbIn mcAddCounty" value="" aria-label="Adaugă un județ" onChange={(e) => { const v = e.target.value; if (v && !counties.includes(v)) setCounties([...counties, v]); }}>
            <option value="">+ Adaugă un județ</option>
            {COUNTIES.filter((k) => !counties.includes(k)).map((k) => <option key={k}>{k}</option>)}
          </select>
        </span>
        <small className="mbCap">ROLURI · NICIUNUL = ORICARE</small>
        <span className="mbOpts">{Object.entries(JOB_ROLES).map(([k, l]) => <button key={k} type="button" aria-pressed={roles.includes(k)} onClick={() => setRoles(tog(roles, k))}>{l}</button>)}</span>
        <small className="mbCap">RELAȚIA</small>
        <span className="mbOpts">{([["angajat", "Angajat"], ["colaborator", "Colaborator"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={rels.includes(k)} onClick={() => setRels(tog(rels, k))}>{l}</button>)}</span>
        <small className="mbCap">CUM AFLI</small>
        <div className="mbCard mcSwitches">
          <Toggle on={push} onChange={setPush} label="Pe telefon" sub="Notificare în aplicația UVALO, dacă ai pornit notificările." />
          <Toggle on={email} onChange={setEmail} label="Pe email, o dată pe zi" sub="Un singur email dimineața, cu posturile noi din ziua dinainte." />
        </div>
        {a && <button type="button" className="mbLink danger mcCenterLink" disabled={busy} onClick={() => save(true)}>Oprește alertele</button>}
      </div>
      <footer className="mbFoot">
        {error && <small className="mbErr" role="alert">{error}</small>}
        <button type="button" className="mbBtn gold big" disabled={busy} onClick={() => save()}>{busy ? "Se salvează…" : "Salvează alertele"}</button>
      </footer>
    </>
  );
}

/** The Angajare notifications, for the people who have Angajare without Colaborări (with Colaborări they are in its bell). */
function NotifsScreen({ c }: { c: JCtx }) {
  const list = c.s.notifs;
  const unread = list.filter((n) => !n.read).length;
  const [busy, setBusy] = useState(false);
  const open = (n: JobsState["notifs"][number]) => {
    if (!n.read) void jcall({ action: "read", id: n.id }).then(() => c.load());
    const v = jobsGo(n.go);
    if (v.sub) c.nav(v, true); else c.back();
  };
  const readAll = async () => {
    setBusy(true);
    const r = await jcall({ action: "read" });
    setBusy(false);
    if (r.error) c.say(r.error); else await c.load();
  };
  return (
    <>
      <header className="mbBar"><Back onClick={c.back} /><span><b>Notificări</b><small>{unread ? nr(unread, "necitită", "necitite") : "Totul e citit"}</small></span>
        {unread > 0 && <button type="button" className="mcBarBtn" disabled={busy} onClick={readAll}>Marchează citite</button>}</header>
      <div className="mbBody">
        {list.length === 0 && <p className="mbEmpty">Nicio notificare încă. Aici apar posturile noi din alertele tale, mesajele firmelor și răspunsurile la cereri.</p>}
        {list.map((n) => (
          <button key={n.id} type="button" className={`mbCard mcNotif${n.read ? "" : " unread"}`} onClick={() => open(n)}>
            <span className="mcNotifTop"><b>{cap(n.type.replace(/^Angajare · /, ""))}</b><small>{ago(n.created_at)}</small></span>
            <span className="mcNotifT">{n.text}</span>
          </button>
        ))}
      </div>
    </>
  );
}
