"use client";

// Colaborări → Angajare (web): the open job ads with the match against the Tablou and the profile, the alerts, applying
// with what UVALO already knows (and an optional CV), "Cererile mele" with the conversation, and — for the firms' owners
// and administrators — "Anunțurile firmei" (AngajareFirm.tsx). The screen is in the address (?view=jobs&post=…), so the
// browser's Back works and the notifications open the right screen.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { JobCard, JobsState, MyApp, PostView } from "@/lib/jobs";
import { AVAIL, AVAIL_OPTS, CAND_STEPS, candStatus, CV_MODES, HIRE_KINDS, JOB_ROLES, JOB_SPECS, RELATIONS, relGroup, SCHEDULES, startText } from "@/lib/jobs-shared";
import { COUNTIES, YEARS } from "@/lib/collab-shared";
import { nr } from "@/lib/plural";
import {
  ago, Ago, Bell, Check, dayText, dm, FirmLogo, interviewWhen, InterviewModal, jcall, jget, JobCardView, Modal, Multi, Pick, size, Steps, Thread, useNav, when, type JMsg,
} from "./AngajareBits";
import { CandScreen, FirmHome, InboxScreen, PostForm } from "./AngajareFirm";

type Flash = (m: ReactNode) => void;
export type JobsAccess = JobsState["access"];

/** The number on the "Angajare" tab: unread messages from firms + new applications / messages at the firm's ads. */
export const jobsBadge = (s: JobsState) => s.apps.reduce((n, a) => n + a.unread, 0) + (s.firm?.posts.reduce((n, p) => n + p.fresh + p.unread, 0) ?? 0);

/**
 * `initial` = the state the page came with (or the last one seen in Colaborări); `fresh` = it was made for this very screen, so no
 * second request at the start. `standalone` = the page without Colaborări (its own frame); `acts` = the bell and "+ Post nou" in the page header.
 */
export function Angajare({ initial, fresh = false, standalone = false, acts: withActs = standalone, onState }: {
  initial?: JobsState | null; fresh?: boolean; standalone?: boolean; acts?: boolean; onState?: (s: JobsState) => void;
}) {
  const { q } = useNav();
  const [s, setS] = useState<JobsState | null>(initial ?? null);
  const [toast, setToast] = useState<ReactNode>("");
  const formKey = useRef<{ edit: string; key: string } | null>(null);
  const reload = useCallback(async () => {
    const r = await jget<JobsState>("");
    if (!("error" in r)) setS(r);
  }, []);
  // once (reload is stable): a later visit to the tab shows the last state at once and refreshes it in the background
  useEffect(() => { if (!initial || !fresh) reload(); }, [reload]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") reload(); }, 45000);
    return () => clearInterval(t);
  }, [reload]);
  const flash = useCallback<Flash>((m) => { setToast(m); setTimeout(() => setToast((t) => (t === m ? "" : t)), 8000); }, []);
  useEffect(() => { if (s && onState) onState(s); }, [s, onState]);
  // the header actions of the page when Angajare stands alone (no Colaborări, or no Colaborări profile yet): the bell and "+ Post nou"
  const [head, setHead] = useState<HTMLElement | null | undefined>(undefined);
  useEffect(() => { if (withActs) setHead(document.getElementById("cbHead")); }, [withActs]);

  const post = q.get("post"), app = q.get("app"), cand = q.get("cand"), firm = q.get("firm"), edit = q.get("edit");
  const tab = (["open", "mine", "firm"] as const).find((t) => t === q.get("tab")) ?? "open";
  let body: ReactNode;
  if (!s) body = <div className="cbEmpty"><b>Se încarcă posturile…</b></div>;
  else if (post) body = <JobScreen key={post} id={post} s={s} reload={reload} flash={flash} />;
  else if (app) body = <AppScreen key={app} id={app} reload={reload} flash={flash} />;
  else if (cand) body = <CandScreen key={cand} id={cand} s={s} reload={reload} flash={flash} />;
  else if (firm) body = <InboxScreen key={firm} id={firm} s={s} reload={reload} flash={flash} />;
  else if (edit) {
    // a new ad gets its id at the first save: the address changes, the form stays the same (no new mount)
    const key = formKey.current?.edit === edit ? formKey.current.key : edit;
    body = <PostForm key={key} id={edit === "new" ? null : edit} s={s} reload={reload} flash={flash} onCreated={(nid) => { formKey.current = { edit: nid, key }; }} />;
  }
  else body = <JobsHome s={s} tab={tab} reload={reload} flash={flash} />;
  const acts = withActs && s ? <StandaloneActs s={s} reload={reload} /> : null;
  return (
    <div className={standalone ? "cb jb" : "jb"}>
      {acts && (head ? createPortal(acts, head) : head === null ? acts : null)}
      {s && s.mode !== "on" && (
        <div className="cbTest" role="note">
          <b>{s.mode === "test" ? "Mod test" : "Dezactivat pentru utilizatori"}</b>
          <span>{s.mode === "test" ? "Angajarea e deschisă doar unui grup de test. Anunțurile și cererile de acum se pot șterge de administratori." : "Doar administratorii UVALO văd Angajarea. Datele introduse acum sunt date de test."}</span>
        </div>
      )}
      {toast && <div className="cbToast" role="status"><span>{toast}</span><button type="button" className="linkBtn" onClick={() => setToast("")}>Închide</button></div>}
      {body}
    </div>
  );
}

/** Angajare without Colaborări (e.g. an assistant without an ANEVAR card): its own bell and "+ Post nou". */
function StandaloneActs({ s, reload }: { s: JobsState; reload: () => Promise<void> }) {
  const { nav } = useNav();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const k = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", k);
    return () => document.removeEventListener("mousedown", k);
  }, [open]);
  const unread = s.notifs.filter((n) => !n.read).length;
  return (
    <div className="cbHeadActs">
      <div className="cbNotifWrap" ref={wrap}>
        <button type="button" className="btn btnGhost cbBell" aria-label={`Notificări${unread ? `, ${unread} noi` : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Bell />{unread > 0 && <span className="cbBadge">{unread}</span>}
        </button>
        {open && (
          <div className="cbNotifs">
            <div className="cbNotifsHead"><b>Notificări</b>{unread > 0 && <button type="button" className="linkBtn" onClick={async () => { await jcall({ action: "read" }); reload(); }}>Marchează toate ca citite</button>}</div>
            <div className="cbNotifsList">
              {s.notifs.length === 0 && <p className="cbEmptySmall">Nicio notificare încă.</p>}
              {s.notifs.map((n) => (
                <button key={n.id} type="button" className={`cbNotif${n.read ? "" : " unread"}`} onClick={async () => {
                  setOpen(false);
                  goJob(nav, n.go);
                  if (!n.read) { await jcall({ action: "read", id: n.id }); reload(); }
                }}>
                  <span className="cbNotifText">{n.text}</span>
                  <span className="cbNotifMeta">{n.type} · <Ago iso={n.created_at} /></span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {s.access.ok && <button type="button" className="btn btnGold" onClick={() => nav({ edit: "new" })}>+ Post nou</button>}
    </div>
  );
}

/** Where an Angajare notification opens ({view: "jobs", sub: post | app | cand | inbox, id}). */
export function goJob(nav: (p: Record<string, string> | null) => void, g: Record<string, string>) {
  const id = g.id ?? "";
  if (g.sub === "post") nav({ post: id });
  else if (g.sub === "app") nav({ app: id });
  else if (g.sub === "cand") nav({ cand: id });
  else if (g.sub === "inbox") nav({ firm: id });
  else nav(null);
}

/* ---------- the lists ---------- */

function JobsHome({ s, tab, reload, flash }: { s: JobsState; tab: "open" | "mine" | "firm"; reload: () => Promise<void>; flash: Flash }) {
  const { nav } = useNav();
  const firmTab = !["noAdmin", "noOrg", "module"].includes(s.access.kind);
  const fresh = s.firm?.posts.reduce((n, p) => n + p.fresh + p.unread, 0) ?? 0;
  const activeApps = s.apps.filter((a) => ["nou", "discutie", "interviu", "oferta"].includes(a.stage) || (a.stage === "angajat" && a.hire_state === "pending"));
  const unread = s.apps.reduce((n, a) => n + a.unread, 0);
  return (
    <>
      <nav className="cbTabs jbSub" aria-label="Angajare">
        <button type="button" className="cbTab sm" aria-current={tab === "open" ? "page" : undefined} onClick={() => nav(null)}>Posturi deschise · {s.posts.length}</button>
        <button type="button" className="cbTab sm" aria-current={tab === "mine" ? "page" : undefined} onClick={() => nav({ tab: "mine" })}>
          Cererile mele · {activeApps.length}{unread > 0 && <span className="cbBadge">{unread}</span>}
        </button>
        {firmTab && (
          <button type="button" className="cbTab sm" aria-current={tab === "firm" ? "page" : undefined} onClick={() => nav({ tab: "firm" })}>
            Anunțurile firmei{fresh > 0 && <span className="cbBadge gold">{fresh}</span>}
          </button>
        )}
      </nav>
      {tab === "open" && <OpenJobs s={s} reload={reload} flash={flash} />}
      {tab === "mine" && <MyApps s={s} />}
      {tab === "firm" && firmTab && <FirmHome s={s} />}
    </>
  );
}

const applied = (p: JobCard) => !!p.app && p.app.stage !== "retras";
const alertsSummary = (a: JobsState["alerts"]) => (!a ? "" : a.counties.length ? a.counties.slice(0, 3).join(", ") + (a.counties.length > 3 ? ` +${a.counties.length - 3}` : "") : "toată țara");

function OpenJobs({ s, reload, flash }: { s: JobsState; reload: () => Promise<void>; flash: Flash }) {
  const { nav } = useNav();
  const [scope, setScope] = useState<"alerts" | "all" | "saved">(s.alerts ? "alerts" : "all");
  const [role, setRole] = useState("");
  const [rel, setRel] = useState("");
  const [spec, setSpec] = useState("");
  const [sort, setSort] = useState("noi");
  const [alertsOpen, setAlertsOpen] = useState(false);
  const list = s.posts
    .filter((p) => scope === "all" || (scope === "saved" ? p.saved : p.inAlerts || !!p.app || p.own))
    .filter((p) => (!role || p.role === role) && (!rel || relGroup(p.relation) === rel) && (!spec || p.specs_req.includes(spec)))
    .sort((a, b) => sort === "potrivire" ? (b.total ? b.met / b.total : 1) - (a.total ? a.met / a.total : 1) || (b.published_at ?? "").localeCompare(a.published_at ?? "")
      : sort === "termen" ? (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") : (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  const toggleSave = async (p: JobCard) => {
    const r = await jcall({ action: "save", id: p.id, on: !p.saved });
    if (r.error) flash(r.error); else reload();
  };
  const filtered = !!(role || rel || spec);
  return (
    <div className="cbFeedGrid">
      <div className="jbList">
        <div className="cbChips jbFilters">
          {s.alerts ? <button type="button" className="cbChip" aria-pressed={scope === "alerts"} onClick={() => setScope("alerts")}>Alertele mele · {alertsSummary(s.alerts)}</button>
            : <button type="button" className="cbChip" onClick={() => setAlertsOpen(true)}>+ Alertele mele</button>}
          <button type="button" className="cbChip" aria-pressed={scope === "all"} onClick={() => setScope("all")}>Toată țara</button>
          <ChipSel label="Rol" value={role} onChange={setRole} options={[["", "Orice rol"], ...Object.entries(JOB_ROLES)] as [string, string][]} />
          <button type="button" className="cbChip" aria-pressed={rel === "angajat"} onClick={() => setRel(rel === "angajat" ? "" : "angajat")}>Angajat</button>
          <button type="button" className="cbChip" aria-pressed={rel === "colaborator"} onClick={() => setRel(rel === "colaborator" ? "" : "colaborator")}>Colaborator</button>
          <ChipSel label="Specializare" value={spec} onChange={setSpec} options={[["", "Orice specializare"], ...JOB_SPECS.map((x) => [x, x])] as [string, string][]} />
          <button type="button" className="cbChip" aria-pressed={scope === "saved"} onClick={() => setScope("saved")}>Salvate · {s.saved.length}</button>
          <span className="jbGrow" />
          <ChipSel label="Ordonează" value={sort} onChange={setSort} plain options={[["noi", "Cele mai noi"], ["potrivire", "Potrivirea cu mine"], ["termen", "Termenul de aplicare"]]} />
        </div>
        {list.length === 0 && (
          <div className="cbEmpty">
            {scope === "alerts" ? <><b>Niciun post în alertele tale acum</b><span className="cbMuted">Te anunțăm când apare unul. Între timp, vezi posturile din toată țara.</span>
              <button type="button" className="btn btnGhost btnSm" onClick={() => setScope("all")}>Toată țara</button></>
              : scope === "saved" ? <><b>Niciun post salvat</b><span className="cbMuted">„Salvează” pe un anunț îl păstrează aici.</span></>
              : filtered ? <><b>Niciun post cu filtrele alese</b><button type="button" className="btn btnGhost btnSm" onClick={() => { setRole(""); setRel(""); setSpec(""); }}>Șterge filtrele</button></>
              : <><b>Încă nu sunt posturi deschise</b><span className="cbMuted">Firmele de evaluare publică aici anunțurile de angajare și de colaborare pe termen lung. Setează-ți alertele și te anunțăm când apare unul.</span>
                {!s.alerts && <button type="button" className="btn btnGold btnSm" onClick={() => setAlertsOpen(true)}>Setează alertele</button>}</>}
          </div>
        )}
        {list.map((p) => (
          <JobCardView key={p.id} p={p} onOpen={() => (applied(p) ? nav({ app: p.app!.id }) : nav({ post: p.id }))} onSave={p.own ? undefined : () => toggleSave(p)}
            tag={p.own ? "Postul firmei tale" : applied(p) ? `Ai aplicat · ${candStatus({ stage: p.app!.stage, seen_at: p.app!.seen_at }).label.toLowerCase()}` : s.alerts && !p.inAlerts ? "În afara alertelor tale" : null}
            tagTone={p.own ? "own" : applied(p) ? "applied" : "out"}
            foot={applied(p) ? `Cererea ta · ultima schimbare ${ago(p.app!.at)}` : undefined} cta={applied(p) ? "Vezi cererea" : "Vezi postul"} />
        ))}
      </div>
      <aside className="cbSide">
        <AlertsCard s={s} onEdit={() => setAlertsOpen(true)} />
        <SendsCard s={s} reload={reload} flash={flash} />
        {s.apps.length > 0 && (
          <div className="cbSideCard">
            <h2>Cererile mele</h2>
            {s.apps.slice(0, 4).map((a) => (
              <button key={a.id} type="button" className="jbMiniRow" onClick={() => nav({ app: a.id })}>
                <span>{a.title}</span><StatusTag a={a} />
              </button>
            ))}
            <button type="button" className="linkBtn" onClick={() => nav({ tab: "mine" })}>Toate cererile →</button>
          </div>
        )}
      </aside>
      {alertsOpen && <AlertsModal s={s} onClose={() => setAlertsOpen(false)} onSaved={async (m) => { setAlertsOpen(false); await reload(); flash(m); setScope("alerts"); }} />}
    </div>
  );
}

function ChipSel({ label, value, options, onChange, plain = false }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void; plain?: boolean }) {
  const cur = options.find(([v]) => v === value);
  return (
    <label className={`cbChip cbChipSel${value && !plain ? " on" : ""}`}>
      <span>{value || plain ? cur?.[1] ?? label : label}</span>
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m6 9 6 6 6-6" /></svg>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </label>
  );
}

function StatusTag({ a }: { a: { stage: string; seen_at: string | null; hire_state?: string | null; interview_at?: string | null } }) {
  const st = candStatus(a);
  const label = st.label === "Interviu" && a.interview_at ? `Interviu ${interviewWhen(a.interview_at)}` : st.label;
  return <span className={`cbSt${st.tone === "ok" ? " ok" : st.tone === "gold" ? " acc" : ""}`}>{label}</span>;
}

function AlertsCard({ s, onEdit }: { s: JobsState; onEdit: () => void }) {
  const a = s.alerts;
  if (!a) return (
    <div className="cbSideCard">
      <h2>Alertele mele</h2>
      <p>Primește posturile noi din județele și rolurile alese de tine: în aplicație, pe telefon sau pe email, o dată pe zi.</p>
      <button type="button" className="btn btnGold btnSm" onClick={onEdit}>Setează alertele</button>
    </div>
  );
  const rows: [string, string][] = [
    ["Județe", a.counties.length ? a.counties.join(", ") : "Toată țara"],
    ["Roluri", a.roles.length ? a.roles.map((r) => JOB_ROLES[r as keyof typeof JOB_ROLES] ?? r).join(", ") : "Oricare"],
    ["Relație", a.relations.length === 1 ? (a.relations[0] === "angajat" ? "Angajat" : "Colaborator") : "Angajat, colaborator"],
    ["Cum", [a.push ? "aplicație și telefon" : "aplicație", a.email ? "email o dată pe zi" : ""].filter(Boolean).join(" · ")],
  ];
  return (
    <div className="cbSideCard">
      <h2>Alertele mele</h2>
      <dl className="jbDl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <button type="button" className="btn btnGhost btnSm" onClick={onEdit}>Schimbă alertele</button>
    </div>
  );
}

function AlertsModal({ s, onClose, onSaved }: { s: JobsState; onClose: () => void; onSaved: (m: string) => void }) {
  const a = s.alerts;
  const [counties, setCounties] = useState<string[]>(a?.counties ?? (s.me.county && COUNTIES.includes(s.me.county) ? [s.me.county] : []));
  const [roles, setRoles] = useState<string[]>(a?.roles ?? []);
  const [rels, setRels] = useState<string[]>(a?.relations ?? []);
  const [push, setPush] = useState(a ? !!a.push : true);
  const [email, setEmail] = useState(a ? !!a.email : false);
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (off = false) => {
    setBusy(true); setError("");
    const r = await jcall({ action: "alerts", counties, roles, relations: rels, push, email, off });
    setBusy(false);
    if (r.error) setError(r.error); else onSaved(off ? "Alertele au fost oprite." : "Alertele au fost salvate.");
  };
  return (
    <Modal title="Alertele mele" sub="Posturile noi care se potrivesc te anunță în aplicație, pe telefon sau pe email. Alertele sunt separate de zonele din Colaborări." onClose={onClose}
      foot={<>
        {a && <button type="button" className="linkBtn danger" onClick={() => save(true)} disabled={busy}>Oprește alertele</button>}
        <span />
        <button type="button" className="btn btnGhost" onClick={onClose}>Renunță</button>
        <button type="button" className="btn btnGold" onClick={() => save()} disabled={busy}>{busy ? "Se salvează…" : "Salvează alertele"}</button>
      </>}>
      <div className="field"><span>Județe <small>(niciunul = toată țara)</small></span>
        <div className="cbChips">
          {counties.map((c) => <button key={c} type="button" className="cbChip" aria-pressed onClick={() => setCounties(counties.filter((x) => x !== c))}>{c} ×</button>)}
          <select className="select jbAdd" value={add} aria-label="Adaugă un județ" onChange={(e) => { const v = e.target.value; if (v && !counties.includes(v)) setCounties([...counties, v]); setAdd(""); }}>
            <option value="">+ Județ</option>{COUNTIES.filter((c) => !counties.includes(c)).map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      </div>
      <div className="field"><span>Roluri <small>(niciunul = oricare)</small></span><Multi label="Roluri" options={Object.entries(JOB_ROLES)} value={roles} onChange={setRoles} /></div>
      <div className="field"><span>Relația</span><Multi label="Relația" options={[["angajat", "Angajat"], ["colaborator", "Colaborator"]]} value={rels} onChange={setRels} /></div>
      <div className="jbToggles">
        <label className="cbChk"><input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} /><span><b>Pe telefon</b><small>Notificare în aplicația UVALO, dacă ai pornit notificările.</small></span></label>
        <label className="cbChk"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /><span><b>Pe email, o dată pe zi</b><small>Un singur email dimineața, cu posturile noi din ziua dinainte.</small></span></label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}

/** "Ce primesc firmele când aplici": the Tablou, the profile, the CV kept in the account (added or changed here). */
function SendsCard({ s, reload, flash }: { s: JobsState; reload: () => Promise<void>; flash: Flash }) {
  const me = s.me;
  const rows: [string, boolean, string][] = [
    ["Legitimația, specializările din Tablou", !!me.legit, me.legit ? "" : "fără legitimație în cont"],
    [`Experiența${me.exp ? ` · ${nr(me.exp, "firmă", "firme")}` : ""}`, me.exp > 0, me.exp ? "" : "nu e în profilul din Colaborări"],
    ["Despre tine", !!me.about, me.about ? "" : "o poți scrie la aplicare"],
  ];
  return (
    <div className="cbSideCard">
      <h2>Ce primesc firmele când aplici</h2>
      <ul className="jbSends">
        {rows.map(([l, ok, note]) => <li key={l} className={ok ? "ok" : ""}><span>{l}{note && <small>{note}</small>}</span>{ok ? <Check /> : <i>–</i>}</li>)}
        <li className={me.cv ? "ok" : ""}><span>CV{me.cv ? <small>{me.cv.name} · {size(me.cv.size)}</small> : <small>nu e încărcat</small>}</span>{me.cv ? <Check /> : <i>–</i>}</li>
      </ul>
      <CvButtons cv={me.cv} reload={reload} flash={flash} />
      <p className="cbMuted">Firmele văd profilul doar după ce aplici la ele. Firma la care lucrezi acum nu vede posturile la care aplici.</p>
    </div>
  );
}

function CvButtons({ cv, reload, flash }: { cv: JobsState["me"]["cv"]; reload: () => Promise<void>; flash: Flash }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (f: File) => {
    if (f.size > 5 * 1024 * 1024) { flash("CV-ul are mai mult de 5 MB. Trimite un PDF mai mic."); return; }
    setBusy(true);
    const fd = new FormData();
    fd.set("action", "cv");
    fd.set("file", f);
    const r = await jcall(fd);
    setBusy(false);
    if (r.error) flash(r.error); else { await reload(); flash("CV-ul a fost salvat în cont."); }
  };
  return (
    <div className="cbActs">
      <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
      <button type="button" className="btn btnGhost btnSm" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Se încarcă…" : cv ? "Schimbă CV-ul" : "Adaugă CV-ul"}</button>
      {cv && <a className="linkBtn" href="/api/angajare/cv?me=1" target="_blank" rel="noopener">Deschide</a>}
      {cv && <button type="button" className="linkBtn danger" onClick={async () => { const r = await jcall({ action: "cv_delete" }); if (r.error) flash(r.error); else { await reload(); flash("CV-ul a fost șters din cont."); } }}>Șterge</button>}
    </div>
  );
}

function MyApps({ s }: { s: JobsState }) {
  const { nav } = useNav();
  const open = s.apps.filter((a) => !["retras", "respins", "inchis"].includes(a.stage));
  const closed = s.apps.filter((a) => ["retras", "respins", "inchis"].includes(a.stage));
  if (!s.apps.length) return (
    <div className="cbEmpty">
      <b>Încă nu ai aplicat la niciun post</b>
      <span className="cbMuted">Când aplici, cererea apare aici: vezi când a văzut-o firma, mesajele, interviul și răspunsul. O poți retrage oricând.</span>
      <button type="button" className="btn btnGhost btnSm" onClick={() => nav(null)}>Vezi posturile</button>
    </div>
  );
  const row = (a: JobsState["apps"][number]) => {
    const st = candStatus(a);
    return (
      <article key={a.id} className="cbCard2 jbApp">
        <div className="jbAppHead">
          <FirmLogo firm={a.firm} size={40} />
          <div className="cbWho"><b>{a.title}</b><small>{a.firm.name}{a.place ? ` · ${a.place}` : ""} · {RELATIONS[a.relation as keyof typeof RELATIONS] ?? a.relation} · {a.pay}</small></div>
          <StatusTag a={a} />
        </div>
        {st.step >= 0 && <Steps steps={CAND_STEPS} now={st.step} />}
        <div className="cbPFoot">
          <span className="cbMuted">Cererea ta din {dm(a.created_at)} · ultima schimbare: <Ago iso={a.updated_at} />{a.post_status !== "activ" && a.post_status !== "pauza" ? " · anunțul s-a închis" : ""}</span>
          <span className="cbActs">
            {a.unread > 0 && <span className="cbBadge">{nr(a.unread, "mesaj nou", "mesaje noi")}</span>}
            <button type="button" className="btn btnGhost btnSm" onClick={() => nav({ app: a.id })}>Vezi cererea</button>
          </span>
        </div>
      </article>
    );
  };
  return (
    <div className="jbList narrow">
      {open.map(row)}
      {closed.length > 0 && <h2 className="jbH2">Închise și retrase</h2>}
      {closed.map(row)}
    </div>
  );
}

/* ---------- an ad and applying ---------- */

const REASON: Record<string, string> = {
  own: "Este un post al firmei tale.", closed: "Anunțul nu mai primește cereri.", late: "Termenul de aplicare a trecut.",
  legit: "Postul cere legitimație ANEVAR de membru titular. Dacă ai legitimație, adaug-o în Contul meu.",
};

function JobScreen({ id, s, reload, flash }: { id: string; s: JobsState; reload: () => Promise<void>; flash: Flash }) {
  const { nav } = useNav();
  const [d, setD] = useState<PostView | null>(null);
  const [error, setError] = useState("");
  const [report, setReport] = useState(false);
  const load = useCallback(async () => { const r = await jget<PostView>(`?post=${id}`); if ("error" in r) setError(r.error); else setD(r); }, [id]);
  useEffect(() => { load(); }, [load]);
  const back = <button type="button" className="linkBtn jbBack" onClick={() => nav(null)}>‹ Angajare</button>;
  if (error) return <>{back}<div className="cbEmpty"><b>{error}</b></div></>;
  if (!d) return <>{back}<div className="cbEmpty"><b>Se încarcă anunțul…</b></div></>;
  const p = d.post;
  const facts: [string, string][] = [
    ["Relația", RELATIONS[p.relation as keyof typeof RELATIONS] ?? p.relation],
    ["Remunerația", p.pay],
    ["Program", p.schedule.length ? p.schedule.map((x) => SCHEDULES[x as keyof typeof SCHEDULES] ?? x).join(", ") : "De discutat"],
    ["Teren", p.field_counties.length ? p.field_counties.join(", ") : p.county ?? "—"],
    ...(p.volume ? [["Volum", p.volume] as [string, string]] : []),
    ["Începere · termen", `${startText(p)}${p.deadline ? ` · ${dm(p.deadline)}` : ""}`],
    ...(p.seats > 1 ? [["Persoane căutate", String(p.seats)] as [string, string]] : []),
  ];
  const toggleSave = async () => { const r = await jcall({ action: "save", id: p.id, on: !d.saved }); if (r.error) flash(r.error); else { setD({ ...d, saved: !d.saved }); reload(); } };
  return (
    <>
      {back}
      <div className="jbDetail">
        <article className="cbCard jbPost">
          <div className="jbFirmHead">
            <FirmLogo firm={d.firm} size={52} />
            <div className="cbWho">
              <b className="big">{d.firm.name}</b>
              <small>{[d.firm.corp ? "membru corporativ ANEVAR" : null, d.firm.city, d.firm.members ? nr(d.firm.members, "evaluator în UVALO", "evaluatori în UVALO") : null,
                p.confidential && !d.firm.id ? "confidențial · numele apare în conversație" : null].filter(Boolean).join(" · ")}</small>
            </div>
            {!d.own && <button type="button" className="btn btnGhost btnSm" aria-pressed={d.saved} onClick={toggleSave}>{d.saved ? "Salvat" : "Salvează"}</button>}
          </div>
          <h1 className="jbTitle">{p.title}</h1>
          <dl className="jbFacts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          <section className="jbSec">
            <div className="jbSecHead"><h2>Cerințele și profilul tău</h2>{d.match.total > 0 && <span className={`jbMatch${d.match.met === d.match.total ? " ok" : ""}`}>îndeplinești {d.match.met} din {d.match.total}</span>}</div>
            {d.match.rows.length === 0 ? <p className="cbMuted">Anunțul nu are cerințe care se pot verifica. Detaliile sunt în descriere.</p> : (
              <ul className="jbReqs">
                {d.match.rows.map((r) => (
                  <li key={r.label} className={r.ok === null ? "ask" : r.ok ? "ok" : r.plus ? "plus" : "no"}>
                    <i aria-hidden="true">{r.ok === null ? "?" : r.ok ? "✓" : r.plus ? "+" : "×"}</i>
                    <span>{r.label}</span>
                    <small>{r.note ?? (r.plus ? (r.ok ? "o ai · un plus" : "nu o ai · nu contează la potrivire") : r.src === "Tablou" ? "din Tablou" : r.src === "Profil" ? "în profil" : "răspunsul tău")}</small>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {p.description && <section className="jbSec"><h2>Despre post</h2><p className="jbText">{p.description}</p></section>}
          {(p.work_types.length > 0 || p.benefits.length > 0 || p.other_req) && (
            <section className="jbSec">
              {p.work_types.length > 0 && <div className="jbTagRow"><span className="cbLabel">LUCRĂRI</span><div className="cbChips">{p.work_types.map((w) => <span key={w} className="jbTag">{w}</span>)}</div></div>}
              {p.benefits.length > 0 && <div className="jbTagRow"><span className="cbLabel">BENEFICII</span><div className="cbChips">{p.benefits.map((w) => <span key={w} className="jbTag">{w}</span>)}</div></div>}
              {p.other_req && <div className="jbTagRow"><span className="cbLabel">ALTE CERINȚE</span><span>{p.other_req}</span></div>}
            </section>
          )}
          {p.about && <section className="jbSec"><h2>Despre firmă</h2><p className="jbText">{p.about}</p></section>}
          <div className="cbPFoot">
            <span className="cbMuted">{p.published_at ? `Publicat ${dayText(p.published_at)}` : "Ciornă"}{d.author ? ` de ${d.author.name}, ${d.author.role}` : ""}</span>
            {!d.own && <button type="button" className="linkBtn" onClick={() => setReport(true)}>Raportează anunțul</button>}
          </div>
        </article>
        <aside className="jbSideCol">
          {d.canApply ? <ApplyForm d={d} onDone={async (appId) => { await reload(); flash("Cererea a fost trimisă. Te anunțăm când firma o vede și când îți scrie."); nav({ app: appId }, true); }} />
            : d.why === "applied" && d.app ? (
              <div className="cbSideCard">
                <h2>Ai aplicat pe {dm(d.app.created_at)}</h2>
                <StatusTag a={d.app} />
                <button type="button" className="btn btnGold" onClick={() => nav({ app: d.app!.id })}>Vezi cererea</button>
              </div>
            ) : (
              <div className="cbSideCard">
                <h2>{REASON[d.why ?? ""] ?? "Nu poți aplica la acest post."}</h2>
                {d.why === "own" && d.firmSide && <button type="button" className="btn btnGold btnSm" onClick={() => nav({ firm: p.id })}>Vezi cererile primite</button>}
                {d.why === "legit" && <a className="btn btnGhost btnSm" href="/cont">Contul meu</a>}
              </div>
            )}
        </aside>
      </div>
      {report && <ReportModal id={p.id} onClose={() => setReport(false)} onDone={() => { setReport(false); flash("Mulțumim! Echipa UVALO verifică anunțul."); }} />}
    </>
  );
}

function ReportModal({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title="Raportează anunțul" sub="Anunțul ajunge la echipa UVALO, care îl verifică. Firma nu află cine l-a raportat." onClose={onClose}
      foot={<><span /><button type="button" className="btn btnGhost" onClick={onClose}>Renunță</button>
        <button type="button" className="btn btnGold" disabled={busy} onClick={async () => { setBusy(true); const r = await jcall({ action: "report", id, note }); setBusy(false); if (r.error) setError(r.error); else onDone(); }}>Trimite</button></>}>
      <label className="field">Ce nu e în regulă? <small>(opțional)</small><textarea className="textarea" rows={3} value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} placeholder="ex. anunț înșelător, date de contact în text, nu e o firmă de evaluare" /></label>
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}

function ApplyForm({ d, onDone }: { d: PostView; onDone: (appId: string) => void }) {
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
  const [avail, setAvail] = useState("imediat");
  const [availNote, setAvailNote] = useState("");
  const [expect, setExpect] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const askYears = p.years_min > 0 || !pf.years;
  const askCar = p.car.includes("proprie"), askDriving = p.car.includes("permis");
  const send = async () => {
    setError("");
    for (const q of p.questions) if (q.type === "yesno" && !answers[q.id]) { setError(`Răspunde la întrebarea „${q.text}”.`); return; }
    if (askCar && !answers._car) { setError("Răspunde la întrebarea „Ai mașină proprie?”."); return; }
    if (p.cv === "cerut" && (cvMode === "none" || (cvMode === "new" && !file))) { setError("Firma cere CV-ul: atașează un PDF."); return; }
    if (file && file.size > 5 * 1024 * 1024) { setError("CV-ul are mai mult de 5 MB. Trimite un PDF mai mic."); return; }
    setBusy(true);
    const fd = new FormData();
    const set = (k: string, v: string) => fd.set(k, v);
    set("action", "apply"); set("post_id", p.id); set("message", msg); set("answers", JSON.stringify(answers)); set("about", about);
    if (years) set("years", years);
    if (askDriving) set("driving", driving ? "1" : "0");
    set("share_collab", shareCollab ? "1" : "0"); set("share_insp", shareInsp ? "1" : "0");
    set("cv", cvMode); if (cvMode === "new" && file) { fd.set("file", file); set("keep_cv", keep ? "1" : "0"); }
    set("available", avail); if (avail === "alta") set("available_note", availNote); set("expect", expect);
    const r = await jcall(fd);
    setBusy(false);
    if (r.error) setError(r.error); else onDone(String(r.id));
  };
  const yn = (v: string | undefined, on: (x: string) => void, label: string) => <Pick label={label} options={[["da", "Da"], ["nu", "Nu"]]} value={v ?? ""} onChange={on} />;
  return (
    <div className="cbSideCard jbApply">
      <h2>Aplică la post</h2>
      <div className="jbSends box">
        <span className="cbLabel">CE PRIMEȘTE FIRMA</span>
        <b>{pf.name}</b>
        <small>{pf.legit ? <>Evaluator autorizat · leg. {pf.legit} · verificată în Tablou</> : "Fără legitimație ANEVAR în cont"}</small>
        <small>{[pf.specs.join(", ") || null, pf.legit ? "membru titular" : null, years || pf.years, pf.experience ? nr(pf.experience, "firmă în experiență", "firme în experiență") : null,
          driving && askDriving ? "permis B" : null, pf.county].filter(Boolean).join(" · ")}</small>
        <label className="jbCheck"><input type="checkbox" checked={shareCollab} onChange={(e) => setShareCollab(e.target.checked)} />
          <span><b>Istoricul din Colaborări</b>: {pf.collab.jobs ? `${nr(pf.collab.jobs, "lucrare finalizată", "lucrări finalizate")}${pf.collab.good ? `, ${nr(pf.collab.good, "recomandare de la colegi", "recomandări de la colegi")}` : ""}` : "încă nicio lucrare finalizată"}</span></label>
        <label className="jbCheck"><input type="checkbox" checked={shareInsp} onChange={(e) => setShareInsp(e.target.checked)} />
          <span><b>Inspecțiile din aplicație</b>: {pf.insp ? `${nr(pf.insp, "inspecție finalizată", "inspecții finalizate")} în ultimele 12 luni` : "câte ai finalizat în ultimele 12 luni"}</span></label>
      </div>
      <label className="field">Mesaj pentru firmă<textarea className="textarea" rows={4} value={msg} maxLength={1500} onChange={(e) => setMsg(e.target.value)} placeholder="Câteva rânduri: ce faci acum, de ce te interesează postul." /></label>
      {askCar && <div className="field"><span>Ai mașină proprie?</span>{yn(answers._car, (v) => setAnswers({ ...answers, _car: v }), "Ai mașină proprie?")}</div>}
      {p.questions.map((q) => (
        <div key={q.id} className="field"><span>{q.text}</span>
          {q.type === "yesno" ? yn(answers[q.id], (v) => setAnswers({ ...answers, [q.id]: v }), q.text)
            : <input className="input" value={answers[q.id] ?? ""} maxLength={240} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />}
        </div>
      ))}
      {askYears && <label className="field">Experiența ta în evaluare<select className="select" value={years} onChange={(e) => setYears(e.target.value)}><option value="">Alege…</option>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></label>}
      {askDriving && <label className="jbCheck"><input type="checkbox" checked={driving} onChange={(e) => setDriving(e.target.checked)} /><span>Am permis de conducere categoria B</span></label>}
      {!pf.about && <label className="field">O frază despre tine <small>(opțional)</small><input className="input" value={about} maxLength={300} onChange={(e) => setAbout(e.target.value)} placeholder="ex. Garantări rezidențiale și spații comerciale în Timiș" /></label>}
      {p.cv !== "nu" && (
        <div className="field"><span>CV <small>({CV_MODES[p.cv as keyof typeof CV_MODES]?.toLowerCase()})</small></span>
          <div className="jbCvOpts">
            {pf.cv && <label className="jbCheck"><input type="radio" name="cv" checked={cvMode === "profile"} onChange={() => setCvMode("profile")} /><span>CV-ul din cont: {pf.cv.name} · {size(pf.cv.size)}</span></label>}
            <label className="jbCheck"><input type="radio" name="cv" checked={cvMode === "new"} onChange={() => setCvMode("new")} /><span>{pf.cv ? "Alt fișier" : "Atașez un PDF"}</span></label>
            {cvMode === "new" && (
              <div className="jbCvNew">
                <input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="CV în PDF" />
                <label className="jbCheck"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span>Păstrează-l în cont pentru alte cereri</span></label>
              </div>
            )}
            {p.cv === "optional" && <label className="jbCheck"><input type="radio" name="cv" checked={cvMode === "none"} onChange={() => setCvMode("none")} /><span>Fără CV</span></label>}
          </div>
        </div>
      )}
      <div className="field"><span>Disponibil</span><Pick label="Disponibil" options={AVAIL_OPTS} value={avail} onChange={setAvail} />
        {avail === "alta" && <input className="input" value={availNote} maxLength={80} onChange={(e) => setAvailNote(e.target.value)} placeholder="ex. din martie" aria-label="De când" />}
      </div>
      <label className="field">Ce aștepți <small>(opțional, doar firma vede)</small><input className="input" value={expect} maxLength={120} onChange={(e) => setExpect(e.target.value)} placeholder="ex. 7.500 lei net" /></label>
      <p className="cbMuted">Firma vede ce e mai sus. Telefonul îl vede după ce îți deschide conversația, emailul nu apare. Firma la care lucrezi acum nu află. Cererea se șterge la 6 luni după închiderea anunțului.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="btn btnGold" disabled={busy} onClick={send}>{busy ? "Se trimite…" : "Trimite cererea"}</button>
      <Steps steps={CAND_STEPS} now={-1} />
    </div>
  );
}

/* ---------- my application ---------- */

const HIRE_TEXT: Record<string, string> = {
  membru: "Lucrezi prin contul firmei și ocupi un loc în birou.",
  angajat: "Îți păstrezi contul și lucrările proprii. Primești inspecțiile firmei direct.",
  colaborator: "Îți păstrezi contul. Primești o solicitare pentru fiecare inspecție și o accepți.",
};

function AppScreen({ id, reload, flash }: { id: string; reload: () => Promise<void>; flash: Flash }) {
  const { nav } = useNav();
  const [d, setD] = useState<MyApp | null>(null);
  const [error, setError] = useState("");
  const [counter, setCounter] = useState<Record<string, unknown> | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await jget<MyApp>(`?app=${id}`); if ("error" in r) setError(r.error); else setD(r); }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 10000);
    return () => clearInterval(t);
  }, [load]);
  const back = <button type="button" className="linkBtn jbBack" onClick={() => nav({ tab: "mine" })}>‹ Cererile mele</button>;
  if (error) return <>{back}<div className="cbEmpty"><b>{error}</b></div></>;
  if (!d) return <>{back}<div className="cbEmpty"><b>Se încarcă cererea…</b></div></>;
  const a = d.app;
  const st = candStatus(a);
  const open = ["nou", "discutie", "interviu", "oferta"].includes(a.stage);
  const act = async (body: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    const r = await jcall(body);
    setBusy(false);
    if (r.error) { flash(r.error); return false; }
    await load(); reload();
    if (ok) flash(ok);
    return true;
  };
  const answers = Object.entries(a.answers).map(([k, v]) => [k === "_car" ? "Ai mașină proprie?" : d.post.questions.find((q) => q.id === k)?.text ?? k, v === "da" ? "Da" : v === "nu" ? "Nu" : v]);
  return (
    <>
      {back}
      <div className="jbDetail">
        <div className="jbMain">
          <article className="cbCard">
            <div className="jbAppHead">
              <FirmLogo firm={d.firm} size={48} />
              <div className="cbWho"><b className="big">{d.post.title}</b><small>{d.firm.name}{d.post.city ? ` · ${d.post.city}` : ""} · {RELATIONS[d.post.relation as keyof typeof RELATIONS] ?? d.post.relation} · {d.post.pay}</small></div>
              <StatusTag a={a} />
            </div>
            {st.step >= 0 && <Steps steps={CAND_STEPS} now={st.step} />}
            {a.interview_at && open && <div className="cbAsk"><span><b>Interviu: {interviewWhen(a.interview_at)}</b>{a.interview_place ? ` · ${a.interview_place}` : ""}. Primești un memento pe telefon cu o oră înainte.</span></div>}
            {a.stage === "angajat" && (
              <div className={`jbHire${a.hire_state === "pending" ? " gold" : ""}`}>
                {a.hire_state === "pending" ? <>
                  <span><b>{d.firm.name} te invită în birou ca {HIRE_KINDS[a.hire_kind as keyof typeof HIRE_KINDS]?.toLowerCase() ?? "membru"}.</b> {HIRE_TEXT[a.hire_kind ?? ""] ?? ""} Contractul se semnează în afara UVALO.</span>
                  <span className="cbActs">
                    <button type="button" className="btn btnGhost btnSm" disabled={busy} onClick={() => act({ action: "hire_answer", app_id: a.id, accept: false }, "Ai refuzat invitația. Firma a fost anunțată.")}>Refuz</button>
                    <button type="button" className="btn btnGold btnSm" disabled={busy} onClick={() => act({ action: "hire_answer", app_id: a.id, accept: true }, "Ai acceptat invitația. Bun venit în birou!")}>Accept invitația</button>
                  </span>
                </> : a.hire_state === "accepted" ? <span><b>Ai intrat în birou</b> ca {HIRE_KINDS[a.hire_kind as keyof typeof HIRE_KINDS]?.toLowerCase()}. Inspecțiile de la firmă îți apar în Inspecții și pe telefon.</span>
                  : <span><b>Ai refuzat invitația în birou.</b></span>}
              </div>
            )}
            {a.stage === "retras" && <div className="cbAsk soft"><span>Ai retras cererea: mesajul, răspunsurile și CV-ul au fost șterse. Poți aplica din nou cât timp anunțul e deschis.</span>
              {d.post.status === "activ" && <button type="button" className="btn btnGhost btnSm" onClick={() => nav({ post: d.post.id })}>Vezi postul</button>}</div>}
            {(a.stage === "respins" || a.stage === "inchis") && <div className="cbAsk soft"><span>Cererea s-a închis. Răspunsul firmei e mai jos, în conversație.</span></div>}
          </article>
          {a.stage !== "retras" && (
            <article className="cbCard jbConvCard">
              <div className="jbSecHead"><h2>Conversația cu firma</h2>{!a.opened_at && open && <span className="cbMuted">se deschide când firma îți scrie</span>}</div>
              <Thread messages={d.messages as JMsg[]} me="cand" canWrite={!!a.opened_at && (open || a.stage === "angajat")} sending={busy}
                writeNote={!a.opened_at && open ? "Poți scrie după ce firma îți deschide conversația. Te anunțăm când se întâmplă." : undefined}
                onSend={(body) => act({ action: "message", app_id: a.id, body })}
                onAccept={(msgId) => act({ action: "accept_slot", msg_id: msgId }, "Interviul a fost stabilit. Primești un memento cu o oră înainte.")}
                onCounter={(m) => setCounter(m)} />
            </article>
          )}
        </div>
        <aside className="jbSideCol">
          {a.stage !== "retras" && (
            <div className="cbSideCard">
              <h2>Ce ai trimis</h2>
              {a.message && <p className="cbQuote">„{a.message}”</p>}
              {answers.length > 0 && <dl className="jbDl">{answers.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
              <dl className="jbDl">
                {a.years && <div><dt>Experiența</dt><dd>{a.years}</dd></div>}
                <div><dt>Disponibil</dt><dd>{AVAIL[a.available as keyof typeof AVAIL] ?? "—"}{a.available_note ? ` · ${a.available_note}` : ""}</dd></div>
                {a.expect && <div><dt>Ce aștepți</dt><dd>{a.expect}</dd></div>}
                <div><dt>Istoricul din Colaborări</dt><dd>{a.share_collab ? "trimis" : "nu"}</dd></div>
                <div><dt>Inspecțiile din aplicație</dt><dd>{a.share_insp ? "trimise" : "nu"}</dd></div>
              </dl>
              {a.cv ? <a className="jbFile" href={`/api/angajare/cv?app=${a.id}`} target="_blank" rel="noopener"><span className="cbFileIco">PDF</span><span><b>{a.cv.name}</b><small>{size(a.cv.size)} · trimis cu cererea</small></span></a>
                : <span className="cbMuted">Fără CV.</span>}
              <p className="cbMuted">Trimisă {when(a.created_at)}. Cererea se șterge la 6 luni după închiderea anunțului.</p>
              {open && <button type="button" className="btn btnGhost btnSm" onClick={() => setConfirm(true)}>Retrage cererea</button>}
            </div>
          )}
          <div className="cbSideCard"><button type="button" className="linkBtn" onClick={() => nav({ post: d.post.id })}>Vezi anunțul →</button></div>
        </aside>
      </div>
      {counter && <InterviewModal who={d.firm.name} init={counter as never} onClose={() => setCounter(null)}
        onSend={async (m) => { const r = await jcall({ action: "slot", app_id: a.id, ...m }); if (r.error) return r.error; setCounter(null); await load(); flash("Ai propus altă oră. Firma e anunțată."); return null; }} />}
      {confirm && (
        <Modal title="Retragi cererea?" onClose={() => setConfirm(false)}
          foot={<><span /><button type="button" className="btn btnGhost" onClick={() => setConfirm(false)}>Renunță</button>
            <button type="button" className="btn btnGold" disabled={busy} onClick={async () => { if (await act({ action: "withdraw", id: a.id }, "Cererea a fost retrasă.")) { setConfirm(false); nav({ tab: "mine" }, true); } }}>Retrage cererea</button></>}>
          <p className="cbNote">Mesajul, răspunsurile și CV-ul se șterg imediat, iar firma vede „Retrasă”. Poți aplica din nou cât timp anunțul e deschis.</p>
        </Modal>
      )}
    </>
  );
}

/* ---------- "+ Publică anunț" in Colaborări: what to publish ---------- */

export function PublishChoice({ access, onCollab, onClose }: { access: JobsAccess; onCollab: () => void; onClose: () => void }) {
  const { nav } = useNav();
  const [why, setWhy] = useState("");
  const job = () => {
    if (access.ok) { onClose(); nav({ edit: "new" }); return; }
    if (access.kind === "noOffice" || access.kind === "plan") { onClose(); nav({ tab: "firm" }); return; }
    setWhy(access.kind === "noAdmin" ? "Anunțurile de angajare le publică titularul și administratorii firmei. Cere-le să publice postul." : "Anunțurile de angajare le publică firmele de evaluare din UVALO.");
  };
  return (
    <Modal title="Ce publici?" onClose={onClose}>
      <button type="button" className="jbChoice" onClick={() => { onClose(); onCollab(); }}>
        <b>Lucrare pentru un coleg</b>
        <span>Inspecție sau raport + inspecție, o singură dată. Gratuit, ca până acum.</span>
      </button>
      <button type="button" className="jbChoice" onClick={job}>
        <b>Post în firma ta <span className="jbFree">gratuit acum</span></b>
        <span>Angajare sau colaborare pe termen lung, cu cereri, profile și interviuri.</span>
      </button>
      {why && <p className="cbNote">{why}</p>}
    </Modal>
  );
}

